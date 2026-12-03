package br.app.finmy.update

import android.content.pm.PackageInstaller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AppUpdateLogicTest {
    private val sha = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    private val manifest =
        """{"versionCode":44,"versionName":"1.0.44","sha":"abc1234","apkUrl":"https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk","sha256":"${sha.uppercase()}","publishedAt":"2026-12-01T10:00:00Z"}"""

    @Test
    fun `le o manifesto publicado pelo deploy`() {
        val release = AppRelease.parse(manifest)!!
        assertEquals(44L, release.versionCode)
        assertEquals("1.0.44", release.versionName)
        assertEquals("https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk", release.apkUrl)
        assertEquals(sha, release.sha256)
        assertEquals("2026-12-01T10:00:00Z", release.publishedAt)
    }

    @Test
    fun `recusa manifesto incompleto ou inseguro`() {
        listOf(
            "não é json",
            "{}",
            """{"versionCode":0,"versionName":"1.0.0","apkUrl":"https://x.test/a.apk","sha256":"$sha"}""",
            """{"versionCode":3,"versionName":"","apkUrl":"https://x.test/a.apk","sha256":"$sha"}""",
            """{"versionCode":3,"versionName":"1.0.3","apkUrl":"http://x.test/a.apk","sha256":"$sha"}""",
            """{"versionCode":3,"versionName":"1.0.3","apkUrl":"https://x.test/a.apk","sha256":"abc"}""",
            """{"versionCode":3,"versionName":"1.0.3","sha256":"$sha"}""",
        ).forEach { assertNull(it, AppRelease.parse(it)) }
    }

    @Test
    fun `so ha atualizacao com versionCode maior`() {
        val release = AppRelease.parse(manifest)!!
        assertTrue(isNewer(InstalledVersion(43, "1.0.43"), release))
        assertFalse(isNewer(InstalledVersion(44, "1.0.44"), release))
        assertFalse(isNewer(InstalledVersion(50, "1.0.50"), release))
        assertFalse(isNewer(InstalledVersion(1, "0.1.0"), null))
    }

    private val installed = InstalledVersion(43, "1.0.43")
    private val key = setOf("aa11")
    private fun apk(pkg: String = "br.app.finmy", code: Long = 44, signers: Set<String> = key) = ApkInfo(pkg, code, signers)
    private fun verify(actualSha: String = sha, apk: ApkInfo? = apk(), installedSigners: Set<String> = key) =
        ApkVerifier.verify(sha, actualSha, apk, "br.app.finmy", installed, installedSigners)

    @Test
    fun `aceita o APK com o mesmo hash, pacote, assinatura e versao maior`() {
        assertNull(verify())
        assertNull(verify(actualSha = sha.uppercase()))
    }

    @Test
    fun `recusa o APK que nao bate`() {
        assertEquals(UpdateFailure.SHA_MISMATCH, verify(actualSha = "0".repeat(64)))
        assertEquals(UpdateFailure.INVALID_APK, verify(apk = null))
        assertEquals(UpdateFailure.WRONG_PACKAGE, verify(apk = apk(pkg = "com.outro")))
        assertEquals(UpdateFailure.SIGNATURE_MISMATCH, verify(apk = apk(signers = setOf("bb22"))))
        assertEquals(UpdateFailure.SIGNATURE_MISMATCH, verify(apk = apk(signers = emptySet()), installedSigners = emptySet()))
        assertEquals(UpdateFailure.SIGNATURE_MISMATCH, verify(apk = apk(signers = setOf("aa11", "bb22"))))
        assertEquals(UpdateFailure.NOT_NEWER, verify(apk = apk(code = 43)))
        assertEquals(UpdateFailure.NOT_NEWER, verify(apk = apk(code = 10)))
    }

    @Test
    fun `sha256 do arquivo e do certificado em hexadecimal`() {
        assertEquals(sha, ApkVerifier.sha256Hex("test".byteInputStream()))
        assertEquals(sha, ApkVerifier.certDigest("test".toByteArray()))
    }

    @Test
    fun `status da sessao do PackageInstaller vira evento para o front`() {
        assertEquals(UpdateEvent("waiting_user"), UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_PENDING_USER_ACTION, null) { true })
        assertEquals(UpdateFailure.INSTALL_FAILED, UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_PENDING_USER_ACTION, null) { false }.reason)
        assertEquals("installed", UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_SUCCESS, null) { error("não pede") }.state)
        assertEquals(UpdateFailure.CANCELLED, UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_FAILURE_ABORTED, null) { true }.reason)
        assertEquals(UpdateFailure.SIGNATURE_MISMATCH, UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_FAILURE_CONFLICT, "x") { true }.reason)
        val other = UpdateInstallReceiver.eventFor(PackageInstaller.STATUS_FAILURE_STORAGE, "sem espaço") { true }
        assertEquals(UpdateEvent("failed", reason = UpdateFailure.INSTALL_FAILED, message = "sem espaço"), other)
    }
}
