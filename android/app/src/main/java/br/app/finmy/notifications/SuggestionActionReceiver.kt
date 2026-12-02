package br.app.finmy.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import br.app.finmy.widget.ApiResult
import br.app.finmy.widget.WidgetServices
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Botões da notificação da sugestão (010): Adicionar → pergunta na própria notificação; Confirmar → grava pelo token do
 * app Android (`/api/v1/widget/suggestions/{id}/accept`, canal android_widget) sem abrir o app; Cancelar → volta à
 * sugestão; Descartar → descarta; Com descrição → grava direto com o texto respondido na notificação. O trabalho de rede
 * roda com [goAsync], dentro do prazo de um broadcast.
 */
class SuggestionActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val info = SuggestionInfo.from(intent) ?: return
        val action = intent.action ?: return
        val typed = SuggestionActions.typedDescription(intent)
        val pending = goAsync()
        scope.launch {
            try {
                SuggestionActions.handle(context.applicationContext, action, info, typed)
            } finally {
                pending.finish()
            }
        }
    }

    private companion object {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}

object SuggestionActions {
    /** Abaixo dos 10 s de um broadcast: sem resposta até lá, a notificação manda conferir no app. */
    const val TIMEOUT_MS = 9_000L

    /** Mesmo limite da descrição de um lançamento no servidor; o excedente (ditado longo no relógio) é cortado. */
    const val DESCRIPTION_MAX = 80

    /** Texto do campo de resposta ("Com descrição") ou, em "Tentar de novo", o que já tinha sido digitado. */
    fun typedDescription(intent: Intent): String? =
        RemoteInput.getResultsFromIntent(intent)?.getCharSequence(SuggestionNotifications.KEY_DESCRIPTION)?.toString()
            ?: intent.getStringExtra(SuggestionNotifications.EXTRA_TYPED_DESCRIPTION)

    /** Aparada e cortada no limite; vazia → nula (o servidor mantém a descrição da notificação). */
    fun cleanDescription(typed: String?): String? = typed?.trim()?.take(DESCRIPTION_MAX)?.trim()?.takeIf { it.isNotEmpty() }

    suspend fun handle(context: Context, action: String, info: SuggestionInfo, typed: String? = null, timeoutMs: Long = TIMEOUT_MS) {
        val api = WidgetServices.get(context).api
        when (action) {
            SuggestionNotifications.ACTION_ADD -> {
                SuggestionNotifications.showWorking(context, info, "Preparando ${info.amountText}…")
                when (val plan = withTimeoutOrNull(timeoutMs) { api.suggestionPlan(info.id) } ?: ApiResult.Offline) {
                    is ApiResult.Ok ->
                        if (plan.value.status == "pending") {
                            SuggestionNotifications.showConfirm(context, info, plan.value)
                        } else {
                            SuggestionNotifications.showError(context, info, ALREADY_RESOLVED)
                        }
                    else -> SuggestionNotifications.showError(context, info, messageFor(plan))
                }
            }
            SuggestionNotifications.ACTION_CONFIRM -> {
                SuggestionNotifications.showWorking(context, info, "Lançando ${info.amountText}…")
                when (val accepted = withTimeoutOrNull(timeoutMs) { api.acceptSuggestion(info.id) }) {
                    is ApiResult.Ok -> SuggestionNotifications.showDone(context, info, accepted.value)
                    // Sem resposta a tempo o pedido pode ter chegado: o app mostra se já foi lançada.
                    null -> SuggestionNotifications.showError(context, info, "Sem resposta do Fin-My. Confira no app.")
                    else -> SuggestionNotifications.showError(context, info, messageFor(accepted))
                }
            }
            SuggestionNotifications.ACTION_ADD_WITH_DESCRIPTION -> {
                // Enviar a resposta já é a confirmação: grava direto, sem a pergunta do Adicionar.
                val description = cleanDescription(typed)
                val shown = info.copy(description = description ?: info.description)
                SuggestionNotifications.showWorking(context, shown, "Lançando ${info.amountText}…")
                when (val accepted = withTimeoutOrNull(timeoutMs) { api.acceptSuggestion(info.id, description) }) {
                    is ApiResult.Ok -> SuggestionNotifications.showDone(context, shown.copy(description = accepted.value.description), accepted.value)
                    null -> SuggestionNotifications.showError(context, shown, "Sem resposta do Fin-My. Confira no app.")
                    // Sem rede: vai para a fila do WorkManager e lança quando a conexão voltar.
                    ApiResult.Offline -> {
                        SuggestionAcceptWorker.enqueue(context, shown, description)
                        SuggestionNotifications.showQueued(context, shown)
                    }
                    else -> SuggestionNotifications.showError(
                        context, shown, messageFor(accepted), retryDescription = (description ?: "").takeIf { isTransient(accepted) },
                    )
                }
            }
            SuggestionNotifications.ACTION_CANCEL -> SuggestionNotifications.showSuggestion(context, info)
            SuggestionNotifications.ACTION_DISMISS -> {
                SuggestionNotifications.cancel(context, info)
                val result = withTimeoutOrNull(timeoutMs) { api.dismissSuggestion(info.id) } ?: ApiResult.Offline
                // Já resolvida ou inexistente: não há o que descartar; só avisa falhas que deixam a sugestão pendente.
                if (result !is ApiResult.Ok && !isGone(result)) {
                    SuggestionNotifications.showError(context, info, "Não deu para descartar: ${messageFor(result).replaceFirstChar { it.lowercase() }}")
                }
            }
        }
    }

    const val ALREADY_RESOLVED = "Essa sugestão já foi lançada ou descartada."

    /** Falha que pode passar sozinha (servidor fora, limite de pedidos): vale "Tentar de novo". */
    fun isTransient(result: ApiResult<*>): Boolean {
        if (result == ApiResult.Offline) return true
        val code = (result as? ApiResult.Failure)?.message?.let { Regex("""HTTP (\d{3})""").find(it) }?.groupValues?.get(1)?.toIntOrNull()
        return code != null && (code == 408 || code == 429 || code >= 500)
    }

    private fun isGone(result: ApiResult<*>) = result is ApiResult.Failure && (result.message == "not_found" || result.message == "HTTP 409")

    fun messageFor(result: ApiResult<*>): String = when (result) {
        is ApiResult.Ok -> ""
        ApiResult.NeedsLogin -> "Entre de novo no app Fin-My."
        ApiResult.Offline -> "Sem conexão com o Fin-My."
        ApiResult.CardUnavailable -> "Cartão indisponível. Lance pelo app."
        is ApiResult.Failure -> when (result.message) {
            "HTTP 409" -> ALREADY_RESOLVED
            "not_found" -> "Sugestão não encontrada."
            "invalid" -> "Não deu para lançar direto. Lance pelo app."
            else -> "Não foi possível falar com o Fin-My agora."
        }
    }
}
