package br.app.finmy.notifications

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import br.app.finmy.widget.ApiResult
import br.app.finmy.widget.WidgetServices
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.Instant
import java.util.concurrent.TimeUnit

/** Uma sugestão a enviar ao Fin-My; viaja (em JSON) nos dados do [SuggestionSubmitWorker] até chegar. */
@Serializable
data class PendingSuggestion(
    val source: String,
    val bank: String? = null,
    val kind: String,
    val description: String,
    val amountCents: Long,
    val occurredAtMillis: Long,
    val cardLast4: String? = null,
    val rawText: String,
    /** Mesma notificação → mesma chave: o servidor devolve a sugestão já criada em vez de repetir (reenvio idempotente). */
    val dedupeKey: String,
    /** Entrada do [NotificationLog] a atualizar. */
    val logId: String,
    val createdAtMillis: Long = System.currentTimeMillis(),
) {
    fun body(): String = buildJsonObject {
        put("source", source)
        bank?.let { put("bank", it) }
        put("kind", kind)
        put("description", description)
        put("amountCents", amountCents)
        put("occurredAt", Instant.ofEpochMilli(occurredAtMillis).toString())
        cardLast4?.let { put("cardLast4", it) }
        put("rawText", rawText.take(500))
        put("dedupeKey", dedupeKey)
    }.toString()
}

sealed interface SubmitOutcome {
    data object Delivered : SubmitOutcome

    /** Vale tentar de novo depois (sem rede, servidor fora, sessão a renovar). */
    data class Retry(val reason: String) : SubmitOutcome

    /** Não adianta repetir (o servidor recusou a sugestão). */
    data class Fatal(val reason: String) : SubmitOutcome
}

/**
 * Envia a sugestão (010). Antes, qualquer falha (sem rede, tempo esgotado, sessão expirada) descartava a sugestão em
 * silêncio; agora a sugestão fica numa tarefa do WorkManager (persistida, sobrevive a reinício e atualização do app) que
 * repete com rede e espera crescente até chegar. O [br.app.finmy.widget.WidgetApi] já renova o token num 401 e repete.
 */
object SuggestionSubmitter {
    /** Primeira repetição: dá tempo do envio direto terminar; se ele chegar antes, a tarefa é cancelada. */
    const val FIRST_RETRY_DELAY_SECONDS = 60L
    const val BACKOFF_SECONDS = 60L

    /** Depois disso (≈ 3 dias com a espera crescente do WorkManager, máx. 5 h), desiste e avisa no diagnóstico. */
    const val MAX_ATTEMPTS = 20
    const val MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000L

    private val json = Json { ignoreUnknownKeys = true }

    fun workName(item: PendingSuggestion) = "finmy-suggestion-${item.dedupeKey}"

    /** Envio direto, com a rede de segurança já agendada: se o processo morrer no meio, a tarefa envia depois. */
    suspend fun submitNow(context: Context, item: PendingSuggestion): SubmitOutcome {
        enqueue(context, item)
        val outcome = submit(context, item)
        when (outcome) {
            SubmitOutcome.Delivered, is SubmitOutcome.Fatal -> WorkManager.getInstance(context).cancelUniqueWork(workName(item))
            is SubmitOutcome.Retry -> NotificationLog.update(context, item.logId, NotificationLog.RETRYING, outcome.reason)
        }
        return outcome
    }

    fun enqueue(context: Context, item: PendingSuggestion) {
        val request = OneTimeWorkRequestBuilder<SuggestionSubmitWorker>()
            .setInputData(workDataOf(SuggestionSubmitWorker.KEY_ITEM to encode(item)))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInitialDelay(FIRST_RETRY_DELAY_SECONDS, TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, BACKOFF_SECONDS, TimeUnit.SECONDS)
            .addTag(SuggestionSubmitWorker.TAG)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(workName(item), ExistingWorkPolicy.KEEP, request)
    }

    fun encode(item: PendingSuggestion): String = json.encodeToString(PendingSuggestion.serializer(), item)

    fun decode(data: String?): PendingSuggestion? =
        data?.let { runCatching { json.decodeFromString(PendingSuggestion.serializer(), it) }.getOrNull() }

    /** Uma tentativa: chegou → mostra "Lançar R$ …?" e registra; falhou → diz se vale repetir. */
    suspend fun submit(context: Context, item: PendingSuggestion): SubmitOutcome =
        when (val result = WidgetServices.get(context).api.submitSuggestion(item.body())) {
            is ApiResult.Ok -> {
                delivered(context, item, result.value)
                SubmitOutcome.Delivered
            }
            ApiResult.Offline -> SubmitOutcome.Retry("offline")
            // Sem sessão do app Android (ou recusada mesmo depois de renovar): ao abrir o app logado, ele reconecta.
            ApiResult.NeedsLogin -> SubmitOutcome.Retry("needs_login")
            ApiResult.CardUnavailable -> SubmitOutcome.Fatal("invalid")
            is ApiResult.Failure -> classify(result.message)
        }

    private fun classify(message: String): SubmitOutcome {
        val code = Regex("""HTTP (\d{3})""").find(message)?.groupValues?.get(1)?.toIntOrNull()
        return when {
            message == "invalid" || message == "not_found" -> SubmitOutcome.Fatal("invalid")
            code == null -> SubmitOutcome.Retry("server")
            code == 408 || code == 429 || code >= 500 -> SubmitOutcome.Retry("server")
            else -> SubmitOutcome.Fatal("invalid")
        }
    }

    private fun delivered(context: Context, item: PendingSuggestion, response: String) {
        val obj = runCatching { Json.parseToJsonElement(response).jsonObject }.getOrNull()
        val id = obj?.get("id")?.jsonPrimitive?.content
        val amount = obj?.get("amountText")?.jsonPrimitive?.content
        val status = obj?.get("status")?.jsonPrimitive?.content ?: "pending"
        // A mesma notificação de novo devolve a sugestão existente: já lançada ou descartada não volta a aparecer.
        if (status != "pending") {
            NotificationLog.update(context, item.logId, NotificationLog.ALREADY_RESOLVED, null)
            return
        }
        NotificationLog.update(context, item.logId, NotificationLog.SUGGESTED, null)
        if (id != null && amount != null) {
            SuggestionNotifications.showSuggestion(context, SuggestionInfo(id, amount, item.description, item.source))
        }
    }
}

/** Reenvia uma sugestão que não chegou (sem rede, servidor fora, sessão a renovar), com espera crescente. */
class SuggestionSubmitWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val item = SuggestionSubmitter.decode(inputData.getString(KEY_ITEM)) ?: return Result.failure()
        return when (val outcome = SuggestionSubmitter.submit(applicationContext, item)) {
            SubmitOutcome.Delivered -> Result.success()
            is SubmitOutcome.Fatal -> {
                NotificationLog.update(applicationContext, item.logId, NotificationLog.FAILED, outcome.reason)
                Result.failure()
            }
            is SubmitOutcome.Retry -> {
                val tooOld = System.currentTimeMillis() - item.createdAtMillis > SuggestionSubmitter.MAX_AGE_MS
                if (tooOld || runAttemptCount + 1 >= SuggestionSubmitter.MAX_ATTEMPTS) {
                    NotificationLog.update(applicationContext, item.logId, NotificationLog.FAILED, "gave_up")
                    Result.failure()
                } else {
                    NotificationLog.update(applicationContext, item.logId, NotificationLog.RETRYING, outcome.reason)
                    Result.retry()
                }
            }
        }
    }

    companion object {
        const val KEY_ITEM = "item"
        const val TAG = "finmy-suggestion"
    }
}
