package br.app.finmy.notifications

import android.content.Context
import androidx.core.content.edit
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.security.MessageDigest

/**
 * Uma notificação de app de banco vista pelo leitor e o que aconteceu com ela. Guarda só o necessário para a pessoa
 * entender o diagnóstico (app, valor, estabelecimento, final do cartão) — nunca o texto da notificação.
 */
@Serializable
data class LogEntry(
    val id: String,
    val at: Long,
    val app: String,
    val outcome: String,
    val reason: String? = null,
    val amountCents: Long? = null,
    val description: String? = null,
    val cardLast4: String? = null,
    /** Pacote do app (para "Ligar este app" no Perfil). */
    val packageName: String? = null,
)

/**
 * Diagnóstico da leitura de notificações (010): as últimas [MAX] notificações de apps de banco e o resultado. Fica só no
 * aparelho (SharedPreferences, fora do backup) e aparece no Perfil › Notificações do banco; nunca é enviado.
 */
object NotificationLog {
    const val MAX = 30

    /** Lida como movimentação; enviando ao Fin-My. */
    const val SENDING = "sending"

    /** Virou sugestão (a notificação "Lançar R$ …?" apareceu). */
    const val SUGGESTED = "suggested"

    /** Já existia (lançada ou descartada antes): não aparece de novo. */
    const val ALREADY_RESOLVED = "already_resolved"

    /** O leitor achou que não é movimentação ([reason] = [IgnoreReason.code]). */
    const val IGNORED = "ignored"

    /** Não deu para enviar agora; o aparelho tenta de novo sozinho ([reason]: offline, needs_login, server). */
    const val RETRYING = "retrying"

    /** Desistiu de enviar ([reason]: invalid, gave_up). */
    const val FAILED = "failed"

    /** App de banco conhecido desligado no Perfil avisou uma movimentação (nada foi enviado). */
    const val APP_DISABLED = "app_disabled"

    /** App fora da lista (não ligado) avisou algo com valor e "compra/Pix/pagamento": "app não ligado — ligar?". */
    const val APP_NOT_ENABLED = "app_not_enabled"

    private const val PREFS = "finmy_notification_log"
    private const val KEY = "entries"
    private val json = Json { ignoreUnknownKeys = true }
    private val serializer = ListSerializer(LogEntry.serializer())

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun entries(context: Context): List<LogEntry> = synchronized(this) { load(context) }

    /** Registra (ou atualiza, pelo [LogEntry.id]) e mantém só as [MAX] mais recentes. */
    fun record(context: Context, entry: LogEntry) = synchronized(this) {
        val list = load(context).toMutableList()
        val index = list.indexOfFirst { it.id == entry.id }
        if (index >= 0) list[index] = entry else list.add(0, entry)
        prefs(context).edit { putString(KEY, json.encodeToString(serializer, list.take(MAX))) }
    }

    /** Muda só o resultado de uma entrada já registrada (envio repetido em segundo plano). */
    fun update(context: Context, id: String, outcome: String, reason: String?) = synchronized(this) {
        val list = load(context)
        val entry = list.firstOrNull { it.id == id } ?: return@synchronized
        record(context, entry.copy(outcome = outcome, reason = reason))
    }

    fun clear(context: Context) = synchronized(this) { prefs(context).edit { remove(KEY) } }

    private fun load(context: Context): List<LogEntry> =
        prefs(context).getString(KEY, null)?.let { runCatching { json.decodeFromString(serializer, it) }.getOrNull() } ?: emptyList()
}

/**
 * Notificações já lidas (app + notificação + texto), para não repetir a sugestão quando o banco atualiza ou reposta a
 * mesma notificação, nem quando o leitor reconecta e relê as que estão na barra. Guarda só um hash, por [TTL_MS].
 */
object SeenNotifications {
    const val TTL_MS = 24 * 60 * 60 * 1000L
    private const val MAX = 300
    private const val PREFS = "finmy_notification_seen"
    private const val KEY = "seen"
    private val serializer = MapSerializer(String.serializer(), Long.serializer())

    fun hash(vararg parts: String): String =
        MessageDigest.getInstance("SHA-256").digest(parts.joinToString("|").toByteArray()).joinToString("") { "%02x".format(it) }.take(32)

    /** `true` se é a primeira vez (e marca como vista); `false` se já foi lida nas últimas [TTL_MS]. */
    fun markNew(context: Context, key: String, now: Long = System.currentTimeMillis()): Boolean = synchronized(this) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val map = prefs.getString(KEY, null)?.let { runCatching { Json.decodeFromString(serializer, it) }.getOrNull() }
            ?.filterValues { now - it < TTL_MS }
            ?.toMutableMap() ?: mutableMapOf()
        if (key in map) return@synchronized false
        map[key] = now
        val kept = map.entries.sortedByDescending { it.value }.take(MAX).associate { it.key to it.value }
        prefs.edit { putString(KEY, Json.encodeToString(serializer, kept)) }
        true
    }
}
