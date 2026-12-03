package br.app.finmy.update

import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.URI
import java.security.MessageDigest

/**
 * Versão mais recente do APK do celular (`version.json` da Release `app-latest`, servido também em
 * `GET /api/v1/app/android/latest`). [sha256] é o hash do arquivo em [apkUrl].
 */
data class AppRelease(
    val versionCode: Long,
    val versionName: String,
    val apkUrl: String,
    val sha256: String,
    val publishedAt: String?,
) {
    companion object {
        private val SHA256 = Regex("^[0-9a-f]{64}$")

        /** Lê e confere o manifesto; `null` se faltar campo, a URL não for https ou o hash não for SHA-256. */
        fun parse(json: String): AppRelease? = try {
            val o = JSONObject(json)
            val code = o.optLong("versionCode", 0L)
            val name = o.optString("versionName").trim()
            val url = o.optString("apkUrl").trim()
            val sha = o.optString("sha256").trim().lowercase()
            val https = runCatching { URI(url) }.getOrNull()?.let { it.scheme == "https" && !it.host.isNullOrEmpty() } == true
            if (code <= 0 || name.isEmpty() || !https || !SHA256.matches(sha)) {
                null
            } else {
                AppRelease(code, name, url, sha, o.optString("publishedAt").takeIf { it.isNotBlank() && it != "null" })
            }
        } catch (_: JSONException) {
            null
        }
    }
}

/** Versão instalada (PackageManager). */
data class InstalledVersion(val versionCode: Long, val versionName: String)

/** Há versão mais nova publicada? Compara só o versionCode (o versionName é texto para a pessoa). */
fun isNewer(installed: InstalledVersion, latest: AppRelease?): Boolean = latest != null && latest.versionCode > installed.versionCode

/** O que se sabe do APK baixado, lido pelo PackageManager (`getPackageArchiveInfo`). */
data class ApkInfo(val packageName: String, val versionCode: Long, val signerDigests: Set<String>)

/** Motivos de recusa/falha da atualização, enviados ao front como `reason`. */
enum class UpdateFailure(val code: String) {
    OFFLINE("offline"),
    NO_RELEASE("no_release"),
    DOWNLOAD_FAILED("download_failed"),
    SHA_MISMATCH("sha_mismatch"),
    INVALID_APK("invalid_apk"),
    WRONG_PACKAGE("wrong_package"),
    SIGNATURE_MISMATCH("signature_mismatch"),
    NOT_NEWER("not_newer"),
    PERMISSION_DENIED("permission_denied"),
    CANCELLED("cancelled"),
    INSTALL_FAILED("install_failed"),
    BUSY("busy"),
}

/**
 * Confere o APK baixado antes de pedir a instalação: o hash bate com o manifesto, é o mesmo pacote, assinado pela mesma
 * chave do app instalado e com versionCode maior. O Android também recusaria assinatura diferente, mas aqui o erro sai
 * claro e antes da tela do sistema. `null` = pode instalar.
 */
object ApkVerifier {
    fun verify(
        expectedSha256: String,
        actualSha256: String,
        apk: ApkInfo?,
        packageName: String,
        installed: InstalledVersion,
        installedSigners: Set<String>,
    ): UpdateFailure? = when {
        !expectedSha256.equals(actualSha256, ignoreCase = true) -> UpdateFailure.SHA_MISMATCH
        apk == null -> UpdateFailure.INVALID_APK
        apk.packageName != packageName -> UpdateFailure.WRONG_PACKAGE
        apk.signerDigests.isEmpty() || installedSigners.isEmpty() || apk.signerDigests != installedSigners -> UpdateFailure.SIGNATURE_MISMATCH
        apk.versionCode <= installed.versionCode -> UpdateFailure.NOT_NEWER
        else -> null
    }

    fun sha256Hex(file: File): String = file.inputStream().use { sha256Hex(it) }

    fun sha256Hex(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            digest.update(buffer, 0, read)
        }
        return digest.digest().toHex()
    }

    /** SHA-256 de um certificado de assinatura (bytes DER), como o `apksigner` mostra. */
    fun certDigest(der: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(der).toHex()

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}
