package br.app.finmy.update

import android.content.Intent
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.net.toUri
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Atualizar o app pelo Perfil › App Android: versão instalada, procurar atualização e baixar/instalar, com o andamento
 * no evento `updateProgress` ([UpdateEvent]). O relógio (Wear OS) continua por adb.
 */
@CapacitorPlugin(name = "AppUpdate")
class AppUpdatePlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val updater by lazy { AppUpdater(context) }
    private val running = AtomicBoolean(false)
    private var latest: AppRelease? = null

    override fun load() {
        UpdateEvents.listener = { event -> notifyListeners("updateProgress", event.toJs()) }
        // Aberto de novo depois de atualizar: o APK baixado não serve mais.
        scope.launch(Dispatchers.IO) { runCatching { updater.cleanup() } }
    }

    override fun handleOnDestroy() {
        UpdateEvents.listener = null
        scope.cancel()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getAppVersion(call: PluginCall) {
        call.resolve(updater.installedVersion().toJs())
    }

    @PluginMethod
    fun checkUpdate(call: PluginCall) {
        scope.launch {
            val installed = updater.installedVersion()
            try {
                val release = updater.fetchLatest().also { latest = it }
                call.resolve(
                    JSObject()
                        .put("installed", installed.toJs())
                        .put("latest", release.toJs())
                        .put("updateAvailable", isNewer(installed, release)),
                )
            } catch (e: UpdateException) {
                call.reject(e.message, e.failure.code)
            }
        }
    }

    @PluginMethod
    fun canInstall(call: PluginCall) {
        call.resolve(JSObject().put("allowed", updater.canInstall()))
    }

    /** Abre "Instalar apps desconhecidos" do Fin-My. */
    @PluginMethod
    fun openInstallSettings(call: PluginCall) {
        startActivityForResult(call, installSettingsIntent(), "onInstallSettingsClosed")
    }

    @ActivityCallback
    private fun onInstallSettingsClosed(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        call?.resolve(JSObject().put("allowed", updater.canInstall()))
    }

    /**
     * Baixa e instala. `url`/`sha256` opcionais (padrão: o manifesto lido no aparelho). Sem a permissão de instalar,
     * abre a tela do Android e continua ao voltar. Resolve quando a instalação foi entregue ao sistema (que mostra a
     * confirmação); o resultado final chega pelo evento `updateProgress`.
     */
    @PluginMethod
    fun downloadAndInstall(call: PluginCall) {
        if (!running.compareAndSet(false, true)) {
            call.reject("Já há uma atualização em andamento.", UpdateFailure.BUSY.code)
            return
        }
        if (!updater.canInstall()) {
            UpdateEvents.emit(UpdateEvent("waiting_permission"))
            startActivityForResult(call, installSettingsIntent(), "onInstallPermission")
            return
        }
        run(call)
    }

    @ActivityCallback
    private fun onInstallPermission(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        if (call == null) {
            running.set(false)
            return
        }
        if (updater.canInstall()) {
            run(call)
        } else {
            fail(call, UpdateException(UpdateFailure.PERMISSION_DENIED))
        }
    }

    private fun run(call: PluginCall) {
        scope.launch {
            try {
                val url = call.getString("url")?.takeIf { it.startsWith("https://") }
                val sha = call.getString("sha256")?.trim()?.lowercase()
                val (apkUrl, apkSha) = if (url != null && sha != null) {
                    url to sha
                } else {
                    val release = latest ?: updater.fetchLatest().also { latest = it }
                    if (!isNewer(updater.installedVersion(), release)) throw UpdateException(UpdateFailure.NOT_NEWER)
                    release.apkUrl to release.sha256
                }
                UpdateEvents.emit(UpdateEvent("downloading", progress = 0))
                val apk = updater.download(apkUrl) { pct -> UpdateEvents.emit(UpdateEvent("downloading", progress = pct)) }
                UpdateEvents.emit(UpdateEvent("verifying"))
                updater.verify(apk, apkSha)
                UpdateEvents.emit(UpdateEvent("installing"))
                updater.install(apk)
                running.set(false)
                call.resolve(JSObject().put("state", "installing"))
            } catch (e: UpdateException) {
                fail(call, e)
            }
        }
    }

    private fun fail(call: PluginCall, e: UpdateException) {
        running.set(false)
        UpdateEvents.emit(UpdateEvent("failed", reason = e.failure, message = e.message))
        call.reject(e.message, e.failure.code)
    }

    private fun installSettingsIntent() = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:${context.packageName}".toUri())

    private fun InstalledVersion.toJs() = JSObject().put("versionCode", versionCode).put("versionName", versionName)

    private fun AppRelease.toJs() = JSObject()
        .put("versionCode", versionCode)
        .put("versionName", versionName)
        .put("apkUrl", apkUrl)
        .put("sha256", sha256)
        .put("publishedAt", publishedAt)

    private fun UpdateEvent.toJs() = JSObject()
        .put("state", state)
        .put("progress", progress)
        .put("reason", reason?.code)
        .put("message", message)
}
