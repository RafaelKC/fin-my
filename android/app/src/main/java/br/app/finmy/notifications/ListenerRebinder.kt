package br.app.finmy.notifications

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.PowerManager
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Religa o leitor de notificações (010). Depois de atualizar o APK (ou o sistema matar o processo), o Android muitas
 * vezes não volta a ligar o NotificationListenerService — sobretudo Samsung e Xiaomi — embora "Acesso a notificações"
 * continue marcado: parece que o app "perdeu a configuração". Aqui se pede o religamento e, se não vier, desliga e liga o
 * componente do leitor, o que obriga o sistema a ligá-lo de novo.
 */
object ListenerRebinder {
    const val WAIT_MS = 3_000L

    fun component(context: Context) = ComponentName(context, BankNotificationListener::class.java)

    /** "Acesso a notificações" liberado para o Fin-My. */
    fun permissionGranted(context: Context): Boolean = NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    /** O sistema ligou o leitor neste processo (está recebendo notificações agora). */
    fun connected(): Boolean = BankNotificationListener.connected

    /** Fora da otimização de bateria: o Android não "congela" o app e o leitor continua ligado. */
    fun batteryUnrestricted(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(context.packageName) == true

    fun requestRebind(context: Context) {
        if (!permissionGranted(context)) return
        runCatching { NotificationListenerService.requestRebind(component(context)) }
    }

    /** Desliga e liga o componente do leitor (sem matar o app): o sistema solta a ligação velha e liga de novo. */
    fun toggleComponent(context: Context) {
        val pm = context.packageManager
        val component = component(context)
        runCatching {
            pm.setComponentEnabledSetting(component, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
            pm.setComponentEnabledSetting(component, PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, PackageManager.DONT_KILL_APP)
        }
    }

    /** Pede o religamento; se o leitor não ligar em [waitMs], força com [toggleComponent]. Devolve se ficou ligado. */
    suspend fun ensureBound(context: Context, waitMs: Long = WAIT_MS): Boolean {
        if (!permissionGranted(context)) return false
        if (connected()) return true
        requestRebind(context)
        delay(waitMs)
        if (connected()) return true
        toggleComponent(context)
        requestRebind(context)
        delay(waitMs)
        return connected()
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Ao abrir o app: confere o leitor em segundo plano. */
    fun ensureBoundAsync(context: Context) {
        val app = context.applicationContext
        if (!permissionGranted(app) || connected()) return
        scope.launch { ensureBound(app) }
    }
}

/** Depois de atualizar o app ou ligar o aparelho, religa o leitor de notificações ([ListenerRebinder]). */
class ListenerRebindReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED && intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val app = context.applicationContext
        val pending = goAsync()
        scope.launch {
            try {
                // Dentro do prazo de um broadcast (10 s): duas esperas de 3 s no pior caso.
                ListenerRebinder.ensureBound(app)
            } finally {
                pending.finish()
            }
        }
    }

    private companion object {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    }
}
