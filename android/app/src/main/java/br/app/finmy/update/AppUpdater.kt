package br.app.finmy.update

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import br.app.finmy.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Falha da atualização com o motivo enviado ao front. */
class UpdateException(val failure: UpdateFailure, message: String? = null) : Exception(message ?: failure.code)

/**
 * Atualização do app pelo próprio app (Perfil › App Android › Atualizar): lê o manifesto, baixa o APK da Release para o
 * cache privado (com progresso), confere hash, pacote, assinatura e versão e instala por uma sessão do PackageInstaller
 * (o Android mostra a confirmação). Depois da instalação o Android manda MY_PACKAGE_REPLACED e o leitor de notificações
 * é religado ([br.app.finmy.notifications.ListenerRebindReceiver]).
 */
class AppUpdater(
    private val context: Context,
    private val http: OkHttpClient = defaultHttp(),
    private val manifestUrls: List<String> = defaultManifestUrls(),
) {
    companion object {
        /** Mesmo arquivo publicado pelo deploy; usado se a API do Fin-My não responder. */
        const val GITHUB_MANIFEST_URL = "https://github.com/RafaelKC/fin-my/releases/download/app-latest/version.json"
        const val ACTION_INSTALL_STATUS = "br.app.finmy.update.INSTALL_STATUS"
        private const val DIR = "updates"

        fun defaultManifestUrls() = listOf("${BuildConfig.APP_URL}/api/v1/app/android/latest", GITHUB_MANIFEST_URL)

        /** Segue os redirecionamentos do GitHub (download → objects.githubusercontent.com). */
        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }

    private val updatesDir: File get() = File(context.cacheDir, DIR)

    fun installedVersion(): InstalledVersion {
        val info = packageInfo(0)
        return InstalledVersion(PackageInfoCompat.getLongVersionCode(info), info.versionName.orEmpty())
    }

    /** Pode pedir a instalação ("Instalar apps desconhecidos" liberado para o Fin-My)? */
    fun canInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Manifesto da versão mais recente: a API do Fin-My e, se falhar, o arquivo direto da Release. */
    suspend fun fetchLatest(): AppRelease = withContext(Dispatchers.IO) {
        var offline = false
        for (url in manifestUrls) {
            try {
                http.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use { response ->
                    if (response.isSuccessful) AppRelease.parse(response.body?.string().orEmpty())?.let { return@withContext it }
                }
            } catch (_: IOException) {
                offline = true
            } catch (_: IllegalArgumentException) {
                // URL inválida (ex.: APP_URL de desenvolvimento): tenta a próxima.
            }
        }
        throw UpdateException(if (offline) UpdateFailure.OFFLINE else UpdateFailure.NO_RELEASE)
    }

    /** Baixa o APK para o cache privado, avisando o progresso (0–100; -1 = tamanho desconhecido). Apaga APKs antigos antes. */
    suspend fun download(url: String, onProgress: (Int) -> Unit): File = withContext(Dispatchers.IO) {
        cleanup()
        val dir = updatesDir.apply { mkdirs() }
        val part = File(dir, "fin-my.apk.part")
        try {
            http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                val body = response.body
                if (!response.isSuccessful || body == null) throw UpdateException(UpdateFailure.DOWNLOAD_FAILED, "HTTP ${response.code}")
                val total = body.contentLength()
                var done = 0L
                var last = -2
                body.byteStream().use { input ->
                    part.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            output.write(buffer, 0, read)
                            done += read
                            val pct = if (total > 0) (done * 100 / total).toInt().coerceIn(0, 100) else -1
                            if (pct != last) {
                                last = pct
                                onProgress(pct)
                            }
                        }
                    }
                }
                if (total > 0 && done != total) throw UpdateException(UpdateFailure.DOWNLOAD_FAILED, "incompleto")
            }
            File(dir, "fin-my.apk").also { target ->
                target.delete()
                if (!part.renameTo(target)) throw UpdateException(UpdateFailure.DOWNLOAD_FAILED, "rename")
            }
        } catch (e: IOException) {
            part.delete()
            throw UpdateException(UpdateFailure.OFFLINE, e.message)
        } catch (e: UpdateException) {
            part.delete()
            throw e
        }
    }

    /** Confere o APK baixado ([ApkVerifier]); lança [UpdateException] se não puder instalar. */
    suspend fun verify(apk: File, expectedSha256: String) = withContext(Dispatchers.IO) {
        val failure = ApkVerifier.verify(
            expectedSha256 = expectedSha256,
            actualSha256 = ApkVerifier.sha256Hex(apk),
            apk = archiveInfo(apk),
            packageName = context.packageName,
            installed = installedVersion(),
            installedSigners = signers(packageInfo(signingFlag())),
        )
        if (failure != null) {
            apk.delete()
            throw UpdateException(failure)
        }
    }

    /** Abre uma sessão do PackageInstaller com o APK; o resultado chega em [UpdateInstallReceiver]. */
    suspend fun install(apk: File) = withContext(Dispatchers.IO) {
        try {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(context.packageName)
                setSize(apk.length())
                setInstallReason(PackageManager.INSTALL_REASON_USER)
                // Depois da primeira atualização pelo app (ele vira o instalador), o Android pode dispensar a confirmação.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
            val sessionId = installer.createSession(params)
            installer.openSession(sessionId).use { session ->
                session.openWrite("fin-my.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                val status = Intent(context, UpdateInstallReceiver::class.java).setAction(ACTION_INSTALL_STATUS).setPackage(context.packageName)
                // Mutável: o sistema preenche o resultado (e a tela de confirmação) nos extras. A intent é explícita.
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                    (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
                session.commit(PendingIntent.getBroadcast(context, sessionId, status, flags).intentSender)
            }
        } catch (e: IOException) {
            throw UpdateException(UpdateFailure.INSTALL_FAILED, e.message)
        } catch (e: SecurityException) {
            throw UpdateException(UpdateFailure.INSTALL_FAILED, e.message)
        }
    }

    /** Apaga APKs baixados (o instalado não precisa mais deles; um download pela metade também não serve). */
    fun cleanup() {
        updatesDir.listFiles()?.forEach { it.delete() }
    }

    private fun signingFlag(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else legacySignaturesFlag()

    @Suppress("DEPRECATION")
    @SuppressLint("PackageManagerGetSignatures") // Compara todos os certificados, não só o primeiro.
    private fun legacySignaturesFlag(): Int = PackageManager.GET_SIGNATURES

    private fun packageInfo(flags: Int): PackageInfo {
        val pm = context.packageManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, flags)
        }
    }

    private fun archiveInfo(apk: File): ApkInfo? {
        val pm = context.packageManager
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageArchiveInfo(apk.absolutePath, PackageManager.PackageInfoFlags.of(signingFlag().toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageArchiveInfo(apk.absolutePath, signingFlag())
        } ?: return null
        return ApkInfo(info.packageName, PackageInfoCompat.getLongVersionCode(info), signers(info))
    }

    /** SHA-256 dos certificados que assinam o conteúdo do APK (sem os anteriores de uma rotação de chave). */
    private fun signers(info: PackageInfo): Set<String> {
        val certs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners
        } else {
            @Suppress("DEPRECATION")
            info.signatures
        }
        return certs.orEmpty().map { ApkVerifier.certDigest(it.toByteArray()) }.toSet()
    }
}
