package br.app.finmy.notifications

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import br.app.finmy.widget.ApiResult
import br.app.finmy.widget.WidgetServices
import java.util.concurrent.TimeUnit

/**
 * "Com descrição" enviado sem rede (010): o pedido fica numa tarefa do WorkManager (persistida, como o reenvio das
 * sugestões em [SuggestionSubmitter]) que lança quando a conexão voltar e troca a notificação pelo resultado. Repetir é
 * seguro: o servidor só aceita sugestões pendentes (uma segunda chegada vira 409, "já lançada").
 */
class SuggestionAcceptWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val info = info(inputData) ?: return Result.failure()
        val description = inputData.getString(KEY_TYPED)
        val result = WidgetServices.get(applicationContext).api.acceptSuggestion(info.id, description)
        return when {
            result is ApiResult.Ok -> {
                SuggestionNotifications.showDone(applicationContext, info.copy(description = result.value.description), result.value)
                Result.success()
            }
            SuggestionActions.isTransient(result) && runAttemptCount + 1 < MAX_ATTEMPTS -> Result.retry()
            else -> {
                val retry = (description ?: "").takeIf { SuggestionActions.isTransient(result) }
                SuggestionNotifications.showError(applicationContext, info, SuggestionActions.messageFor(result), retry)
                Result.failure()
            }
        }
    }

    companion object {
        const val TAG = "finmy-suggestion-accept"

        /** Com a espera crescente (30 s, 1 min, 2 min…), cerca de um dia antes de desistir e oferecer "Tentar de novo". */
        const val MAX_ATTEMPTS = 12
        private const val BACKOFF_SECONDS = 30L

        private const val KEY_ID = "id"
        private const val KEY_AMOUNT = "amount"
        private const val KEY_DESCRIPTION = "description"
        private const val KEY_SOURCE = "source"
        private const val KEY_TYPED = "typed"

        fun workName(id: String) = "finmy-suggestion-accept-$id"

        fun enqueue(context: Context, info: SuggestionInfo, description: String?) {
            val request = OneTimeWorkRequestBuilder<SuggestionAcceptWorker>()
                .setInputData(data(info, description))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, BACKOFF_SECONDS, TimeUnit.SECONDS)
                .addTag(TAG)
                .build()
            // A última descrição enviada vale: um novo envio da mesma sugestão substitui o que estava na fila.
            WorkManager.getInstance(context).enqueueUniqueWork(workName(info.id), ExistingWorkPolicy.REPLACE, request)
        }

        fun data(info: SuggestionInfo, description: String?): Data = workDataOf(
            KEY_ID to info.id,
            KEY_AMOUNT to info.amountText,
            KEY_DESCRIPTION to info.description,
            KEY_SOURCE to info.source,
            KEY_TYPED to description,
        )

        private fun info(data: Data): SuggestionInfo? {
            val id = data.getString(KEY_ID) ?: return null
            return SuggestionInfo(id, data.getString(KEY_AMOUNT).orEmpty(), data.getString(KEY_DESCRIPTION).orEmpty(), data.getString(KEY_SOURCE).orEmpty())
        }
    }
}
