package br.app.finmy.notifications

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import br.app.finmy.BuildConfig
import br.app.finmy.R
import br.app.finmy.widget.SuggestionPlan

/** O que a notificação da sugestão mostra; viaja nos extras das ações para refazer a notificação em "Cancelar". */
data class SuggestionInfo(val id: String, val amountText: String, val description: String, val source: String) {
    fun putInto(intent: Intent): Intent = intent
        .putExtra(EXTRA_ID, id)
        .putExtra(EXTRA_AMOUNT, amountText)
        .putExtra(EXTRA_DESCRIPTION, description)
        .putExtra(EXTRA_SOURCE, source)

    companion object {
        private const val EXTRA_ID = "br.app.finmy.suggestion.ID"
        private const val EXTRA_AMOUNT = "br.app.finmy.suggestion.AMOUNT"
        private const val EXTRA_DESCRIPTION = "br.app.finmy.suggestion.DESCRIPTION"
        private const val EXTRA_SOURCE = "br.app.finmy.suggestion.SOURCE"

        fun from(intent: Intent): SuggestionInfo? {
            val id = intent.getStringExtra(EXTRA_ID) ?: return null
            return SuggestionInfo(
                id,
                intent.getStringExtra(EXTRA_AMOUNT).orEmpty(),
                intent.getStringExtra(EXTRA_DESCRIPTION).orEmpty(),
                intent.getStringExtra(EXTRA_SOURCE).orEmpty(),
            )
        }
    }
}

/**
 * Notificações da sugestão de lançamento (010): "Lançar R$ 45,90?" com Adicionar, Com descrição e Descartar; Adicionar
 * pergunta "Confirmar R$ 45,90 em PicPay?" na própria notificação (Confirmar/Cancelar) e grava sem abrir o app. Com
 * descrição abre um campo de resposta na notificação (como num app de mensagens; no relógio, voz ou teclado): enviar já é a
 * confirmação e grava com a descrição digitada. O toque abre o formulário pré-preenchido, como antes.
 */
object SuggestionNotifications {
    const val CHANNEL = "sugestoes"
    const val ACTION_ADD = "br.app.finmy.suggestion.ADD"
    const val ACTION_CONFIRM = "br.app.finmy.suggestion.CONFIRM"
    const val ACTION_CANCEL = "br.app.finmy.suggestion.CANCEL"
    const val ACTION_DISMISS = "br.app.finmy.suggestion.DISMISS"
    const val ACTION_ADD_WITH_DESCRIPTION = "br.app.finmy.suggestion.ADD_WITH_DESCRIPTION"

    /** Chave do texto digitado no campo de resposta ([RemoteInput]). */
    const val KEY_DESCRIPTION = "br.app.finmy.suggestion.TYPED_DESCRIPTION"

    /** Descrição já digitada, para "Tentar de novo" sem pedir de novo. */
    const val EXTRA_TYPED_DESCRIPTION = "br.app.finmy.suggestion.TYPED"

    /** Sucesso some sozinho depois de um tempo. */
    const val DONE_TIMEOUT_MS = 10_000L

    fun notificationId(id: String): Int = id.hashCode()

    /** A sugestão recém-lida (e de volta depois de "Cancelar"). */
    fun showSuggestion(context: Context, info: SuggestionInfo) = post(context, info) {
        setContentTitle("Lançar ${info.amountText}?")
            .setContentText(subtitle(info))
            .setAutoCancel(true)
            .addAction(0, context.getString(R.string.sugestao_adicionar), action(context, ACTION_ADD, info))
            .addAction(describeAction(context, info))
            .addAction(0, context.getString(R.string.sugestao_descartar), action(context, ACTION_DISMISS, info))
    }

    /** "Confirmar R$ 45,90 em PicPay?" com o cartão/carteira que o servidor vai usar. */
    fun showConfirm(context: Context, info: SuggestionInfo, plan: SuggestionPlan) = post(context, info) {
        val title = confirmTitle(plan)
        setContentTitle(title)
            .setContentText(subtitle(info))
            .setStyle(NotificationCompat.BigTextStyle().bigText("$title\n${subtitle(info)}"))
            .addAction(0, context.getString(R.string.sugestao_confirmar), action(context, ACTION_CONFIRM, info))
            .addAction(0, context.getString(R.string.sugestao_cancelar), action(context, ACTION_CANCEL, info))
    }

    /** Enquanto fala com o Fin-My: sem botões, para um segundo toque não repetir o pedido. */
    fun showWorking(context: Context, info: SuggestionInfo, text: String) = post(context, info) {
        setContentTitle(text)
            .setContentText(subtitle(info))
            .setProgress(0, 0, true)
            .setOngoing(true)
    }

    fun showDone(context: Context, info: SuggestionInfo, plan: SuggestionPlan) = post(context, info) {
        setContentTitle(doneTitle(plan))
            .setContentText(subtitle(info))
            .setAutoCancel(true)
            .setTimeoutAfter(DONE_TIMEOUT_MS)
    }

    /**
     * Falha: diz o motivo e oferece abrir o formulário pré-preenchido no app. Com [retryDescription] (falha passageira do
     * "Com descrição"), oferece também "Tentar de novo" com a mesma descrição, sem digitar outra vez.
     */
    fun showError(context: Context, info: SuggestionInfo, message: String, retryDescription: String? = null) = post(context, info) {
        setContentTitle(message)
            .setContentText("${info.amountText} · ${subtitle(info)}")
            .setAutoCancel(true)
            .apply {
                if (retryDescription != null) {
                    addAction(0, context.getString(R.string.sugestao_tentar_de_novo), retryAction(context, info, retryDescription))
                }
            }
            .addAction(0, context.getString(R.string.sugestao_abrir_no_app), openApp(context, info.id))
    }

    /** Sem rede ao enviar a descrição: fica na fila do WorkManager e lança quando a conexão voltar. */
    fun showQueued(context: Context, info: SuggestionInfo) = post(context, info) {
        setContentTitle("Sem conexão. Lança ${info.amountText} quando a rede voltar.")
            .setContentText(subtitle(info))
            .addAction(0, context.getString(R.string.sugestao_abrir_no_app), openApp(context, info.id))
    }

    fun cancel(context: Context, info: SuggestionInfo) = NotificationManagerCompat.from(context).cancel(notificationId(info.id))

    /** Pix que paga uma Entrada Prevista (`planned_entry`): "Adicionar" marca a Entrada como recebida. */
    fun confirmTitle(plan: SuggestionPlan): String =
        if (plan.targetKind == PLANNED_ENTRY) "Marcar ${plan.targetName} (${plan.amount.text}) como recebida?"
        else "Confirmar ${plan.amount.text} ${preposition(plan)} ${plan.targetName}?"

    fun doneTitle(plan: SuggestionPlan): String = if (plan.targetKind == PLANNED_ENTRY) "${plan.targetName} marcada como recebida" else when (plan.kind) {
        "income" -> "Entrada de ${plan.amount.text} lançada ${preposition(plan)} ${plan.targetName}"
        "card_purchase" -> "Compra de ${plan.amount.text} lançada ${preposition(plan)} ${plan.targetName}"
        else -> "Saída de ${plan.amount.text} lançada ${preposition(plan)} ${plan.targetName}"
    }

    private const val PLANNED_ENTRY = "planned_entry"

    private fun preposition(plan: SuggestionPlan) = if (plan.targetKind == "credit_card") "no cartão" else "na carteira"

    private fun subtitle(info: SuggestionInfo) = listOf(info.description, info.source).filter { it.isNotBlank() }.joinToString(" · ")

    private fun post(context: Context, info: SuggestionInfo, content: NotificationCompat.Builder.() -> NotificationCompat.Builder) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.channel_sugestoes), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentIntent(openApp(context, info.id))
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            // Os passos (confirmar, lançando, lançado) trocam a mesma notificação sem tocar de novo.
            .setOnlyAlertOnce(true)
            .content()
            .build()
        NotificationManagerCompat.from(context).notify(notificationId(info.id), notification)
    }

    private fun action(context: Context, action: String, info: SuggestionInfo): PendingIntent {
        val intent = info.putInto(Intent(context, SuggestionActionReceiver::class.java).setAction(action))
        return PendingIntent.getBroadcast(
            context, "$action|${info.id}".hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    /**
     * "Com descrição": campo de resposta na própria notificação. O sistema preenche o texto no Intent, então o PendingIntent
     * precisa ser mutável (Android 12+); o código de pedido é único por sugestão. Não é local-only: o relógio pareado
     * mostra a ação com voz/teclado.
     */
    private fun describeAction(context: Context, info: SuggestionInfo): NotificationCompat.Action {
        val intent = info.putInto(Intent(context, SuggestionActionReceiver::class.java).setAction(ACTION_ADD_WITH_DESCRIPTION))
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val pending = PendingIntent.getBroadcast(
            context, "$ACTION_ADD_WITH_DESCRIPTION|${info.id}".hashCode(), intent, mutable or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val input = RemoteInput.Builder(KEY_DESCRIPTION).setLabel(context.getString(R.string.sugestao_descricao_hint)).build()
        return NotificationCompat.Action.Builder(0, context.getString(R.string.sugestao_com_descricao), pending)
            .addRemoteInput(input)
            .setAllowGeneratedReplies(false)
            .setShowsUserInterface(false)
            .build()
    }

    private fun retryAction(context: Context, info: SuggestionInfo, description: String): PendingIntent {
        val intent = info.putInto(Intent(context, SuggestionActionReceiver::class.java).setAction(ACTION_ADD_WITH_DESCRIPTION))
            .putExtra(EXTRA_TYPED_DESCRIPTION, description)
        return PendingIntent.getBroadcast(
            context, "$ACTION_ADD_WITH_DESCRIPTION|retry|${info.id}".hashCode(), intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private fun openApp(context: Context, id: String): PendingIntent {
        val open = Intent(Intent.ACTION_VIEW, "${BuildConfig.APP_URL}/sugestoes/$id".toUri())
            .setComponent(ComponentName(context, "br.app.finmy.MainActivity"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
}
