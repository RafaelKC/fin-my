package br.app.finmy.share

import android.content.ClipData
import android.content.Intent
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * Acertos › Gerar cobrança › Compartilhar: a WebView do Capacitor não tem o compartilhar da web (`navigator.share`). O
 * front manda o PNG do extrato (base64) e o texto (Pix copia e cola); aqui ele vira um arquivo no cache, servido por
 * FileProvider, num ACTION_SEND com a imagem e o texto. No WhatsApp o texto vai como legenda da imagem.
 */
@CapacitorPlugin(name = "ShareImage")
class ShareImagePlugin : Plugin() {
    @PluginMethod
    fun share(call: PluginCall) {
        val base64 = call.getString("base64")
        if (base64.isNullOrEmpty()) {
            call.reject("Imagem vazia")
            return
        }
        val name = (call.getString("fileName") ?: "cobranca.png").replace(Regex("[^A-Za-z0-9._-]"), "_")
        val text = call.getString("text")
        val title = call.getString("title") ?: "Compartilhar"

        try {
            val dir = File(context.cacheDir, "compartilhar").apply { mkdirs() }
            // Só o último extrato fica no cache.
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, name)
            file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.compartilhar", file)

            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                if (!text.isNullOrEmpty()) putExtra(Intent.EXTRA_TEXT, text)
                clipData = ClipData.newRawUri(name, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, title).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            activity.startActivity(chooser)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Não foi possível compartilhar", e)
        }
    }
}
