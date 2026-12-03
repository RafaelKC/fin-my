package br.app.finmy.update

/**
 * Andamento da atualização, repassado ao front pelo [AppUpdatePlugin] (evento `updateProgress`).
 * [state]: downloading, verifying, waiting_permission, installing, waiting_user, installed, failed.
 */
data class UpdateEvent(val state: String, val progress: Int? = null, val reason: UpdateFailure? = null, val message: String? = null)

object UpdateEvents {
    @Volatile
    var listener: ((UpdateEvent) -> Unit)? = null

    fun emit(event: UpdateEvent) {
        listener?.invoke(event)
    }
}
