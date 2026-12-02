package br.app.finmy

import br.app.finmy.widget.ApiResult
import br.app.finmy.widget.AuthConfig
import br.app.finmy.widget.Pkce
import br.app.finmy.widget.WidgetServices
import br.app.finmy.widget.WidgetState
import br.app.finmy.widget.WidgetWork
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.Settings
import androidx.core.content.edit
import androidx.core.graphics.drawable.toBitmap
import androidx.core.net.toUri
import br.app.finmy.notifications.BankApps
import br.app.finmy.notifications.BankNotificationParser
import br.app.finmy.notifications.ListenerRebinder
import br.app.finmy.notifications.NotificationLog
import br.app.finmy.notifications.ParseOutcome
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Ponte do widget para o front (010). O front, logado, chama `begin` (recebe o `code_challenge`), cria o ticket de
 * consentimento com a sessão do app e chama `complete` com o ticket; o nativo troca o ticket por tokens do cliente
 * `finmy-android`. Assim o widget usa a mesma conta sem pedir outro login.
 */
@CapacitorPlugin(name = "WidgetBridge")
class WidgetBridgePlugin : Plugin() {
    private companion object {
        const val PREFS = "finmy_widget_bridge"
        const val KEY_TENANT = "tenant_id"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var pending: Pkce? = null

    @PluginMethod
    fun status(call: PluginCall) {
        scope.launch {
            val connected = WidgetServices.get(context).session.hasSession()
            val tenant = context.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getString(KEY_TENANT, null)
            call.resolve(JSObject().put("connected", connected).put("tenantId", if (connected) tenant else null))
        }
    }

    @PluginMethod
    fun begin(call: PluginCall) {
        val pkce = Pkce.create().also { pending = it }
        call.resolve(
            JSObject()
                .put("clientId", AuthConfig.CLIENT_ID)
                .put("redirectUri", AuthConfig.REDIRECT_URI)
                .put("codeChallenge", pkce.challenge),
        )
    }

    @PluginMethod
    fun complete(call: PluginCall) {
        val ticket = call.getString("ticket")
        val tenantId = call.getString("tenantId")
        val pkce = pending
        if (ticket.isNullOrBlank() || pkce == null) {
            call.reject("Chame begin antes de complete, com o ticket.")
            return
        }
        pending = null
        scope.launch {
            when (val result = WidgetServices.get(context).connector.connect(ticket, pkce)) {
                is ApiResult.Ok -> {
                    // De qual Espaço é a conexão: se o app entrar em outra conta, o front reconecta.
                    context.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit { putString(KEY_TENANT, tenantId) }
                    WidgetWork.schedule(context)
                    WidgetState.refreshAll(context)
                    br.app.finmy.widget.OverviewState.refreshAll(context)
                    call.resolve(JSObject().put("connected", true))
                }
                ApiResult.Offline -> call.reject("Sem conexão com o Fin-My.", "offline")
                else -> call.reject("Não foi possível conectar o widget ($result).", "failed")
            }
        }
    }

    /** Cor de destaque escolhida no app (Perfil › Aparência): widgets e relógio passam a usá-la. */
    @PluginMethod
    fun setAccent(call: PluginCall) {
        val id = call.getString("id")
        scope.launch {
            br.app.finmy.widget.AccentStore.save(context, id.orEmpty())
            call.resolve()
        }
    }

    /**
     * Leitura de notificações de banco (010): acesso liberado, leitor ligado de fato, otimização de bateria, apps de banco
     * instalados (lidos ou não) e o diagnóstico local das últimas notificações. Se o acesso está liberado mas o leitor
     * não está ligado (comum depois de atualizar o app), pede para o Android religar.
     */
    @PluginMethod
    fun notificationStatus(call: PluginCall) {
        ListenerRebinder.ensureBoundAsync(context)
        call.resolve(notificationStatusJson())
    }

    private fun notificationStatusJson(): JSObject {
        val apps = JSArray()
        BankApps.installed(context).forEach { app ->
            apps.put(
                JSObject()
                    .put("package", app.packageName)
                    .put("label", app.label)
                    .put("bank", app.bank)
                    .put("enabled", BankApps.isEnabled(context, app.packageName))
                    .put("added", false),
            )
        }
        // Apps que a pessoa adicionou (outro app do mesmo banco, banco fora da lista).
        BankApps.extras(context).sortedBy { BankApps.label(context, it).lowercase() }.forEach { pkg ->
            apps.put(
                JSObject()
                    .put("package", pkg)
                    .put("label", BankApps.label(context, pkg))
                    .put("bank", BankApps.bankFor(context, pkg))
                    .put("enabled", true)
                    .put("added", true),
            )
        }
        val banks = JSArray()
        BankApps.KNOWN.distinctBy { it.bank }.forEach { banks.put(JSObject().put("bank", it.bank).put("label", it.label)) }
        val log = JSArray()
        NotificationLog.entries(context).forEach { e ->
            log.put(
                JSObject()
                    .put("id", e.id)
                    .put("at", java.time.Instant.ofEpochMilli(e.at).toString())
                    .put("app", e.app)
                    .put("outcome", e.outcome)
                    .put("reason", e.reason)
                    .put("amountCents", e.amountCents)
                    .put("description", e.description)
                    .put("cardLast4", e.cardLast4)
                    .put("package", e.packageName),
            )
        }
        return JSObject()
            .put("listenerEnabled", ListenerRebinder.permissionGranted(context))
            .put("listenerConnected", ListenerRebinder.connected())
            .put("batteryUnrestricted", ListenerRebinder.batteryUnrestricted(context))
            .put("apps", apps)
            .put("banks", banks)
            .put("log", log)
    }

    /** "Reconectar leitor": pede o religamento (e, se preciso, desliga e liga o leitor) e devolve o estado. */
    @PluginMethod
    fun rebindListener(call: PluginCall) {
        scope.launch {
            ListenerRebinder.ensureBound(context)
            call.resolve(notificationStatusJson())
        }
    }

    /** "Testar leitura": passa um texto pelo leitor, só no aparelho (nada é enviado nem registrado). */
    @PluginMethod
    fun testNotification(call: PluginCall) {
        val result = JSObject()
        when (val outcome = BankNotificationParser.analyze(call.getString("title"), call.getString("text"))) {
            is ParseOutcome.Transaction -> result
                .put("transaction", true)
                .put("kind", outcome.parsed.kind)
                .put("amountCents", outcome.parsed.amountCents)
                .put("description", outcome.parsed.description)
                .put("cardLast4", outcome.parsed.cardLast4)
            is ParseOutcome.Ignored -> result.put("transaction", false).put("reason", outcome.reason.code)
        }
        call.resolve(result)
    }

    /** Abre a tela do Android "Acesso a notificações" para liberar o Fin-My. */
    @PluginMethod
    fun openNotificationAccess(call: PluginCall) {
        start(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        call.resolve()
    }

    /**
     * Pede para tirar o Fin-My da otimização de bateria (o Android deixa de "congelar" o leitor). Se o aparelho não
     * tiver o pedido direto, abre a lista de apps da otimização de bateria.
     */
    @SuppressLint("BatteryLife")
    @PluginMethod
    fun openBatterySettings(call: PluginCall) {
        val direct = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, "package:${context.packageName}".toUri())
        if (!start(direct)) start(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        call.resolve()
    }

    /** Detalhes do app no Android (bateria "Sem restrições", início automático em alguns aparelhos). */
    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri()))
        call.resolve()
    }

    @PluginMethod
    fun clearNotificationLog(call: PluginCall) {
        NotificationLog.clear(context)
        call.resolve()
    }

    private fun start(intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }

    /** Liga/desliga um app (conhecido ou qualquer outro) e, para os adicionados, de qual banco ele é. */
    @PluginMethod
    fun setBankApp(call: PluginCall) {
        val pkg = call.getString("package")
        if (pkg.isNullOrBlank()) {
            call.reject("package obrigatório")
            return
        }
        val enabled = call.getBoolean("enabled", true) == true
        BankApps.setEnabled(context, pkg, enabled)
        if (enabled && call.data.has("bank")) BankApps.setBank(context, pkg, call.getString("bank"))
        call.resolve()
    }

    /** Apps com ícone na tela inicial, para adicionar um app de banco fora da lista (nome e ícone, só no aparelho). */
    @PluginMethod
    fun listApps(call: PluginCall) {
        scope.launch {
            val apps = withContext(Dispatchers.Default) {
                val pm = context.packageManager
                JSArray().also { list ->
                    BankApps.launchable(context).forEach { (pkg, label) ->
                        list.put(JSObject().put("package", pkg).put("label", label).put("icon", iconDataUrl(pm, pkg)))
                    }
                }
            }
            call.resolve(JSObject().put("apps", apps))
        }
    }

    private fun iconDataUrl(pm: android.content.pm.PackageManager, pkg: String): String? = runCatching {
        val size = 64
        val bitmap = pm.getApplicationIcon(pkg).toBitmap(size, size)
        val out = java.io.ByteArrayOutputStream()
        bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        "data:image/png;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
    }.getOrNull()

    @PluginMethod
    fun disconnect(call: PluginCall) {
        scope.launch {
            WidgetServices.get(context).session.signOut()
            WidgetState.refreshAll(context)
            br.app.finmy.widget.OverviewState.refreshAll(context)
            call.resolve()
        }
    }
}
