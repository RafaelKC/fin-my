package br.app.finmy.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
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
 * sugestão; Descartar → descarta. O trabalho de rede roda com [goAsync], dentro do prazo de um broadcast.
 */
class SuggestionActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val info = SuggestionInfo.from(intent) ?: return
        val action = intent.action ?: return
        val pending = goAsync()
        scope.launch {
            try {
                SuggestionActions.handle(context.applicationContext, action, info)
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

    suspend fun handle(context: Context, action: String, info: SuggestionInfo, timeoutMs: Long = TIMEOUT_MS) {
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
