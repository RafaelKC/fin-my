package br.app.finmy.update

import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AppUpdaterTest {
    private val context = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val server = MockWebServer()
    private val sha = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    private val manifest = """{"versionCode":44,"versionName":"1.0.44","apkUrl":"https://x.test/fin-my.apk","sha256":"$sha"}"""

    @Before fun start() = server.start()

    @After fun stop() = server.shutdown()

    private fun updater(vararg paths: String) = AppUpdater(context, AppUpdater.defaultHttp(), paths.map { server.url(it).toString() })

    @Test
    fun `le o manifesto da API do Fin-My`() = runTest {
        server.enqueue(MockResponse().setBody(manifest))
        val release = updater("/api/v1/app/android/latest", "/github/version.json").fetchLatest()
        assertEquals(44L, release.versionCode)
        assertEquals("/api/v1/app/android/latest", server.takeRequest().path)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `se a API falhar, le o arquivo da Release`() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        server.enqueue(MockResponse().setBody(manifest))
        val release = updater("/api", "/github/version.json").fetchLatest()
        assertEquals("1.0.44", release.versionName)
        assertEquals("/github/version.json", server.run { takeRequest(); takeRequest().path })
    }

    @Test
    fun `sem manifesto valido responde no_release, sem rede responde offline`() = runTest {
        server.enqueue(MockResponse().setBody("{}"))
        assertFailure(UpdateFailure.NO_RELEASE) { updater("/a").fetchLatest() }
        val offline = AppUpdater(context, AppUpdater.defaultHttp(), listOf("http://127.0.0.1:1/version.json"))
        assertFailure(UpdateFailure.OFFLINE) { offline.fetchLatest() }
    }

    @Test
    fun `baixa o APK seguindo o redirecionamento do GitHub, com progresso, e apaga o antigo`() = runTest {
        val bytes = ByteArray(300_000) { (it % 251).toByte() }
        server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", server.url("/objects/fin-my.apk")))
        server.enqueue(MockResponse().setBody(Buffer().write(bytes)))
        val old = File(context.cacheDir, "updates/velho.apk").apply { parentFile!!.mkdirs(); writeText("x") }
        val progress = mutableListOf<Int>()

        val apk = updater().download(server.url("/releases/download/app-latest/fin-my.apk").toString()) { progress += it }

        assertArrayEquals(bytes, apk.readBytes())
        assertFalse(old.exists())
        assertEquals(100, progress.last())
        assertEquals(progress.sorted(), progress)
        assertEquals(ApkVerifier.sha256Hex(bytes.inputStream()), ApkVerifier.sha256Hex(apk))
        assertTrue(apk.startsWith(context.cacheDir))
    }

    @Test
    fun `download com erro nao deixa arquivo pela metade`() = runTest {
        server.enqueue(MockResponse().setResponseCode(404))
        assertFailure(UpdateFailure.DOWNLOAD_FAILED) { updater().download(server.url("/x.apk").toString()) {} }
        assertTrue(File(context.cacheDir, "updates").listFiles().orEmpty().isEmpty())
    }

    @Test
    fun `limpeza apaga os APKs baixados`() {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        File(dir, "fin-my.apk").writeText("x")
        File(dir, "fin-my.apk.part").writeText("y")
        updater().cleanup()
        assertTrue(dir.listFiles().orEmpty().isEmpty())
    }

    @Test
    fun `versao instalada vem do PackageManager`() {
        val installed = updater().installedVersion()
        assertTrue(installed.versionCode >= 1)
    }

    private suspend fun assertFailure(expected: UpdateFailure, block: suspend () -> Unit) {
        try {
            block()
            fail("esperava $expected")
        } catch (e: UpdateException) {
            assertEquals(expected, e.failure)
        }
    }
}
