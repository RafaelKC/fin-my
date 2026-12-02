package br.app.finmy.notifications

import android.app.Notification
import android.content.Context
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.security.MessageDigest

/**
 * Lê as notificações dos apps de banco ligados ([BankApps]) e, quando são uma movimentação ([BankNotificationParser]),
 * envia uma sugestão ao Fin-My e mostra "Lançar R$ 45,90?" — o toque abre o formulário pré-preenchido; Adicionar grava
 * direto, depois de confirmar na própria notificação, e Descartar descarta ([SuggestionNotifications], 010).
 * O texto da notificação só sai do aparelho como sugestão do próprio Espaço.
 */
class BankNotificationListener : NotificationListenerService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onListenerConnected() {
        super.onListenerConnected()
        connected = true
        // As que chegaram enquanto o leitor estava desligado (atualização do app, processo morto) e ainda estão na barra.
        val active = runCatching { activeNotifications }.getOrNull().orEmpty()
        val since = System.currentTimeMillis() - BankNotificationReader.RESCAN_WINDOW_MS
        active.filter { it.postTime >= since }.forEach { handle(it) }
    }

    override fun onListenerDisconnected() {
        connected = false
        super.onListenerDisconnected()
        // Sem isso o Android pode deixar o leitor desligado até reiniciar o aparelho.
        ListenerRebinder.requestRebind(applicationContext)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        handle(sbn)
    }

    private fun handle(sbn: StatusBarNotification) {
        val incoming = BankNotificationReader.incoming(sbn) ?: return
        val context = applicationContext
        BankNotificationReader.read(context, incoming).forEach { item ->
            scope.launch { SuggestionSubmitter.submitNow(context, item) }
        }
    }

    override fun onDestroy() {
        connected = false
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        /** O sistema ligou o leitor neste processo; o Perfil mostra "leitor ligado" e o app religa se preciso. */
        @Volatile
        var connected: Boolean = false

        /** Mesma notificação (app, texto e minuto) → mesma chave; o servidor não repete a sugestão. */
        fun dedupeKey(pkg: String, raw: String, postTime: Long): String {
            val digest = MessageDigest.getInstance("SHA-256").digest("$pkg|$raw|${postTime / 60_000}".toByteArray())
            return digest.joinToString("") { "%02x".format(it) }.take(40)
        }
    }
}

/** O que interessa de uma notificação postada: de quem, qual (chave), quando e os textos. */
data class IncomingNotification(
    val packageName: String,
    val key: String,
    val postTime: Long,
    val isGroupSummary: Boolean,
    val title: String?,
    val text: String?,
    /** Estilo "caixa de entrada" (`EXTRA_TEXT_LINES`): cada linha costuma ser uma movimentação. */
    val lines: List<String> = emptyList(),
)

/** Decide o que fazer com cada notificação de banco e registra no [NotificationLog] (sem Android Service, para testar). */
object BankNotificationReader {
    /** Ao religar, relê as notificações na barra postadas nas últimas 12 h. */
    const val RESCAN_WINDOW_MS = 12 * 60 * 60 * 1000L

    fun incoming(sbn: StatusBarNotification): IncomingNotification? {
        val notification = sbn.notification ?: return null
        return fromExtras(
            sbn.packageName,
            sbn.key,
            sbn.postTime,
            notification.flags and Notification.FLAG_GROUP_SUMMARY != 0,
            notification.extras ?: return null,
        )
    }

    fun fromExtras(pkg: String, key: String, postTime: Long, groupSummary: Boolean, extras: Bundle): IncomingNotification {
        val title = (extras.getCharSequence(Notification.EXTRA_TITLE_BIG) ?: extras.getCharSequence(Notification.EXTRA_TITLE))?.toString()
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES).orEmpty().map { it.toString() }.filter { it.isNotBlank() }
        return IncomingNotification(pkg, key, postTime, groupSummary, title, text, lines)
    }

    /** Sugestões a enviar desta notificação (nenhuma se não for de banco, repetida, aviso ou resumo de grupo). */
    fun read(context: Context, n: IncomingNotification, now: Long = System.currentTimeMillis()): List<PendingSuggestion> {
        if (n.packageName == context.packageName || n.packageName in BankApps.NEVER_SUGGEST) return emptyList()
        val app = BankApps.find(n.packageName)
        val enabled = BankApps.isEnabled(context, n.packageName)
        // O resumo do grupo repete as notificações que já chegaram uma a uma.
        if (n.isGroupSummary) return emptyList()
        val label = if (enabled) BankApps.label(context, n.packageName) else ""
        val candidates = if (n.lines.isNotEmpty()) n.lines.map { n.title to it } else listOf(n.title to n.text)

        return candidates.mapNotNull { (title, text) ->
            val raw = listOfNotNull(title, text).filter { it.isNotBlank() }.joinToString(" · ")
            if (raw.isBlank()) return@mapNotNull null
            val seenKey = SeenNotifications.hash(n.packageName, n.key, raw)
            if (!enabled) {
                notEnabled(context, n, app, title, text, "off:$seenKey", now)
                return@mapNotNull null
            }
            // A mesma notificação atualizada/repostada (ou relida ao religar) não vira outra sugestão.
            if (!SeenNotifications.markNew(context, seenKey, now)) return@mapNotNull null
            when (val outcome = BankNotificationParser.analyze(title, text)) {
                is ParseOutcome.Ignored -> {
                    NotificationLog.record(context, LogEntry(seenKey, now, label, NotificationLog.IGNORED, outcome.reason.code, packageName = n.packageName))
                    null
                }
                is ParseOutcome.Transaction -> {
                    val p = outcome.parsed
                    NotificationLog.record(
                        context,
                        LogEntry(seenKey, now, label, NotificationLog.SENDING, null, p.amountCents, p.description, p.cardLast4, n.packageName),
                    )
                    PendingSuggestion(
                        source = label,
                        bank = BankApps.bankFor(context, n.packageName),
                        kind = p.kind,
                        description = p.description,
                        amountCents = p.amountCents,
                        occurredAtMillis = n.postTime,
                        cardLast4 = p.cardLast4,
                        rawText = raw,
                        dedupeKey = BankNotificationListener.dedupeKey(n.packageName, raw, n.postTime),
                        logId = seenKey,
                        createdAtMillis = now,
                    )
                }
            }
        }
    }

    /**
     * App não lido (conhecido e desligado, ou qualquer outro app) que avisou uma movimentação: nada vai ao servidor; fica
     * só no diagnóstico, com o botão "Ligar este app" no Perfil. Assim um app de banco fora da lista (outro app do mesmo
     * banco, por exemplo) aparece para a pessoa ligar. De app desconhecido guarda só o valor, não o nome lido.
     */
    private fun notEnabled(context: Context, n: IncomingNotification, app: BankApp?, title: String?, text: String?, key: String, now: Long) {
        val parsed = (BankNotificationParser.analyze(title, text) as? ParseOutcome.Transaction)?.parsed ?: return
        if (!SeenNotifications.markNew(context, key, now)) return
        val entry = if (app != null) {
            LogEntry(key, now, app.label, NotificationLog.APP_DISABLED, null, parsed.amountCents, parsed.description, parsed.cardLast4, n.packageName)
        } else {
            LogEntry(key, now, BankApps.label(context, n.packageName), NotificationLog.APP_NOT_ENABLED, null, parsed.amountCents, packageName = n.packageName)
        }
        NotificationLog.record(context, entry)
    }
}
