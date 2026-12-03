package br.app.finmy.update

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/**
 * Resultado da sessão do PackageInstaller ([AppUpdater.install]). Só o próprio app dispara (não exportado). Pedindo
 * confirmação, abre a tela do sistema "Atualizar este app?"; os demais resultados viram eventos para o front.
 */
class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != AppUpdater.ACTION_INSTALL_STATUS) return
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        UpdateEvents.emit(eventFor(intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE), message) {
            val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return@eventFor false
            try {
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (_: ActivityNotFoundException) {
                false
            }
        })
    }

    companion object {
        /** Traduz o status da sessão em evento; [confirm] abre a tela de confirmação e diz se conseguiu. */
        fun eventFor(status: Int, message: String?, confirm: () -> Boolean): UpdateEvent = when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                if (confirm()) UpdateEvent("waiting_user") else UpdateEvent("failed", reason = UpdateFailure.INSTALL_FAILED, message = message)
            PackageInstaller.STATUS_SUCCESS -> UpdateEvent("installed")
            PackageInstaller.STATUS_FAILURE_ABORTED -> UpdateEvent("failed", reason = UpdateFailure.CANCELLED, message = message)
            // Conflito com o app instalado: em geral, assinatura diferente (ex.: build de desenvolvimento).
            PackageInstaller.STATUS_FAILURE_CONFLICT -> UpdateEvent("failed", reason = UpdateFailure.SIGNATURE_MISMATCH, message = message)
            else -> UpdateEvent("failed", reason = UpdateFailure.INSTALL_FAILED, message = message)
        }
    }
}
