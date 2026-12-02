package br.app.finmy.notifications

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import androidx.work.workDataOf
import br.app.finmy.widget.Fixtures
import br.app.finmy.widget.InMemoryTokenStore
import br.app.finmy.widget.TestRig
import br.app.finmy.widget.WidgetServices
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Leitura das notificações, diagnóstico local e reenvio das sugestões (010); textos e valores fictícios. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NotificationReadingTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private lateinit var server: MockWebServer
    private lateinit var store: InMemoryTokenStore

    @Before
    fun setUp() {
        server = MockWebServer().also { it.start() }
        store = InMemoryTokenStore(TestRig.valid())
        WidgetServices.install(TestRig(server, store).components())
        WorkManagerTestInitHelper.initializeTestWorkManager(context)
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        NotificationLog.clear(context)
    }

    @After
    fun tearDown() {
        WidgetServices.install(null)
        server.shutdown()
    }

    private fun incoming(
        text: String?,
        pkg: String = PICPAY,
        key: String = "0|$pkg|1|null|10001",
        title: String? = "PicPay",
        lines: List<String> = emptyList(),
        summary: Boolean = false,
    ) = IncomingNotification(pkg, key, NOW, summary, title, text, lines)

    private fun read(n: IncomingNotification) = BankNotificationReader.read(context, n, NOW)

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun suggestion(status: String = "pending") = """{"id":"$ID","amountText":"R${'$'} 45,90","status":"$status"}"""

    private fun shown() = shadowOf(context.getSystemService(NotificationManager::class.java)).getNotification(SuggestionNotifications.notificationId(ID))

    // --- Leitura ---

    @Test
    fun `compra vira sugestao a enviar e entra no diagnostico sem o texto da notificacao`() {
        val items = read(incoming("Compra de R$ 45,90 aprovada em PADARIA X no cartão final 1234. Limite disponível: R$ 900,00"))

        assertEquals(1, items.size)
        assertEquals(4590, items[0].amountCents)
        assertEquals("380", items[0].bank)
        val entry = NotificationLog.entries(context).single()
        assertEquals(NotificationLog.SENDING, entry.outcome)
        assertEquals("PicPay", entry.app)
        assertEquals(4590L, entry.amountCents)
        assertEquals("Padaria X", entry.description)
        assertEquals("1234", entry.cardLast4)
    }

    @Test
    fun `mesma notificacao atualizada ou relida ao religar nao repete a sugestao`() {
        val n = incoming("Você pagou R$ 32,50 para Lanchonete Boa")
        assertEquals(1, read(n).size)
        assertEquals(0, read(n.copy(postTime = NOW + 90_000)).size)
        // Outra notificação (outra chave) com outro texto é outra movimentação.
        assertEquals(1, read(incoming("Você pagou R$ 12,00 para Lanchonete Boa", key = "0|$PICPAY|2|null|10001")).size)
    }

    @Test
    fun `resumo de grupo e ignorado e caixa de entrada le cada linha`() {
        assertTrue(read(incoming("2 novas notificações", summary = true)).isEmpty())

        val items = read(
            incoming(
                null,
                title = "Nubank",
                pkg = NUBANK,
                lines = listOf("Compra de R$ 10,00 aprovada em CAFE UM", "Compra de R$ 20,00 aprovada em CAFE DOIS"),
            ),
        )
        assertEquals(listOf(1000L, 2000L), items.map { it.amountCents })
        assertEquals(listOf("Cafe Um", "Cafe Dois"), items.map { it.description })
        // Uma linha nova na mesma notificação: só ela vira sugestão.
        val again = read(
            incoming(
                null,
                title = "Nubank",
                pkg = NUBANK,
                lines = listOf("Compra de R$ 10,00 aprovada em CAFE UM", "Compra de R$ 20,00 aprovada em CAFE DOIS", "Compra de R$ 5,00 aprovada em BANCA"),
            ),
        )
        assertEquals(listOf(500L), again.map { it.amountCents })
    }

    @Test
    fun `aviso ignorado fica no diagnostico com o motivo`() {
        assertTrue(read(incoming("Sua fatura de R$ 1.200,00 fechou.")).isEmpty())
        val entry = NotificationLog.entries(context).single()
        assertEquals(NotificationLog.IGNORED, entry.outcome)
        assertEquals("notice", entry.reason)
        assertNull(entry.amountCents)
    }

    @Test
    fun `app de banco desligado fica no diagnostico sem enviar nada`() {
        BankApps.setEnabled(context, PICPAY, false)
        try {
            val n = incoming("Você pagou R$ 32,50 para Lanchonete Boa")
            assertTrue(read(n).isEmpty())
            assertTrue(read(n).isEmpty())
            val entry = NotificationLog.entries(context).single()
            assertEquals(NotificationLog.APP_DISABLED, entry.outcome)
            assertEquals(PICPAY, entry.packageName)
            // Aviso (não movimentação) de app desligado nem aparece.
            assertTrue(read(incoming("Seu código de segurança é 123456", key = "outra")).isEmpty())
            assertEquals(1, NotificationLog.entries(context).size)
        } finally {
            BankApps.setEnabled(context, PICPAY, true)
        }
    }

    @Test
    fun `app fora da lista com movimentacao sugere ligar e guarda so o valor`() {
        val sicrediX = "br.com.exemplo.sicredix"
        assertTrue(read(incoming("Compra de R$ 45,90 aprovada em PADARIA X", pkg = sicrediX, title = "Sicredi X")).isEmpty())
        val entry = NotificationLog.entries(context).single()
        assertEquals(NotificationLog.APP_NOT_ENABLED, entry.outcome)
        assertEquals(sicrediX, entry.packageName)
        assertEquals(4590L, entry.amountCents)
        assertNull(entry.description)

        // Sem valor/movimentação, ou app de conversa: nada no diagnóstico.
        assertTrue(read(incoming("Nova mensagem", pkg = "br.com.exemplo.jogo", key = "j")).isEmpty())
        assertTrue(read(incoming("Te mandei o Pix de R$ 50,00", pkg = "com.whatsapp", key = "w")).isEmpty())
        assertEquals(1, NotificationLog.entries(context).size)
    }

    @Test
    fun `app adicionado pela pessoa e lido com o banco escolhido`() {
        val sicrediX = "br.com.exemplo.sicredix"
        BankApps.setEnabled(context, sicrediX, true)
        BankApps.setBank(context, sicrediX, "748")

        val item = read(incoming("Compra de R$ 45,90 aprovada em PADARIA X", pkg = sicrediX, title = "Sicredi X")).single()
        assertEquals("748", item.bank)
        assertEquals(setOf(sicrediX), BankApps.extras(context))

        BankApps.setEnabled(context, sicrediX, false)
        assertTrue(BankApps.extras(context).isEmpty())
        assertNull(BankApps.bankFor(context, sicrediX))
    }

    @Test
    fun `preferencia dos apps de banco fica gravada e e relida`() {
        BankApps.setEnabled(context, PICPAY, false)
        assertFalse(BankApps.isEnabled(context, PICPAY))
        assertTrue(BankApps.isEnabled(context, NUBANK))
        BankApps.setEnabled(context, PICPAY, true)
        assertTrue(BankApps.isEnabled(context, PICPAY))
    }

    @Test
    fun `diagnostico guarda so as ultimas 30`() {
        repeat(35) { i -> NotificationLog.record(context, LogEntry("e$i", NOW + i, "PicPay", NotificationLog.IGNORED, "notice")) }
        val entries = NotificationLog.entries(context)
        assertEquals(NotificationLog.MAX, entries.size)
        assertEquals("e34", entries.first().id)
    }

    @Test
    fun `le titulo e linhas dos extras da notificacao`() {
        val extras = Bundle().apply {
            putCharSequence(Notification.EXTRA_TITLE, "Inter")
            putCharSequence(Notification.EXTRA_TEXT, "2 movimentações")
            putCharSequenceArray(Notification.EXTRA_TEXT_LINES, arrayOf("Pix de R$ 5,00 para Ana", " "))
        }
        val n = BankNotificationReader.fromExtras("br.com.intermedium", "k", NOW, false, extras)
        assertEquals("Inter", n.title)
        assertEquals(listOf("Pix de R$ 5,00 para Ana"), n.lines)
    }

    // --- Envio e reenvio ---

    private fun pending(): PendingSuggestion = read(incoming("Compra de R$ 45,90 aprovada em PADARIA X")).single()

    private fun work(item: PendingSuggestion) = WorkManager.getInstance(context).getWorkInfosForUniqueWork(SuggestionSubmitter.workName(item)).get()

    @Test
    fun `envio direto chega, mostra a sugestao e cancela a tarefa de reenvio`() {
        val item = pending()
        server.enqueue(json(suggestion(), 201))

        val outcome = runBlocking { SuggestionSubmitter.submitNow(context, item) }

        assertEquals(SubmitOutcome.Delivered, outcome)
        assertEquals("/api/v1/widget/suggestions", server.takeRequest().path)
        assertEquals(NotificationLog.SUGGESTED, NotificationLog.entries(context).single().outcome)
        assertEquals("Lançar R$ 45,90?", shown()?.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString())
        assertEquals(WorkInfo.State.CANCELLED, work(item).single().state)
    }

    @Test
    fun `sem rede a sugestao fica guardada para reenviar em vez de sumir`() {
        val item = pending()
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))

        val outcome = runBlocking { SuggestionSubmitter.submitNow(context, item) }

        assertEquals(SubmitOutcome.Retry("offline"), outcome)
        assertEquals(WorkInfo.State.ENQUEUED, work(item).single().state)
        val entry = NotificationLog.entries(context).single()
        assertEquals(NotificationLog.RETRYING, entry.outcome)
        assertEquals("offline", entry.reason)
        assertNull(shown())
    }

    @Test
    fun `sessao expirada renova o token e envia`() {
        val item = pending()
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(json(Fixtures.tokenJson()))
        server.enqueue(json(suggestion(), 201))

        assertEquals(SubmitOutcome.Delivered, runBlocking { SuggestionSubmitter.submit(context, item) })
        server.takeRequest()
        server.takeRequest()
        assertEquals("Bearer acesso-2", server.takeRequest().getHeader("Authorization"))
    }

    private fun worker(item: PendingSuggestion, attempt: Int = 0) = TestListenableWorkerBuilder<SuggestionSubmitWorker>(context)
        .setInputData(workDataOf(SuggestionSubmitWorker.KEY_ITEM to SuggestionSubmitter.encode(item)))
        .setRunAttemptCount(attempt)
        .build()

    @Test
    fun `reenvio que chega mostra a sugestao`() {
        val item = pending()
        server.enqueue(json(suggestion(), 201))

        assertEquals(ListenableWorker.Result.success(), runBlocking { worker(item).doWork() })
        assertEquals(NotificationLog.SUGGESTED, NotificationLog.entries(context).single().outcome)
        assertTrue(shown() != null)
    }

    @Test
    fun `reenvio ja resolvido nao mostra a sugestao de novo`() {
        val item = pending()
        server.enqueue(json(suggestion(status = "added"), 200))

        assertEquals(ListenableWorker.Result.success(), runBlocking { worker(item).doWork() })
        assertEquals(NotificationLog.ALREADY_RESOLVED, NotificationLog.entries(context).single().outcome)
        assertNull(shown())
    }

    @Test
    fun `reenvio sem sessao ou com servidor fora tenta de novo e desiste depois de muitas tentativas`() {
        val item = pending()
        store.tokens = null
        assertEquals(ListenableWorker.Result.retry(), runBlocking { worker(item).doWork() })
        assertEquals("needs_login", NotificationLog.entries(context).single().reason)

        store.tokens = TestRig.valid()
        server.enqueue(MockResponse().setResponseCode(503))
        assertEquals(ListenableWorker.Result.retry(), runBlocking { worker(item).doWork() })
        assertEquals("server", NotificationLog.entries(context).single().reason)

        server.enqueue(MockResponse().setResponseCode(503))
        assertEquals(ListenableWorker.Result.failure(), runBlocking { worker(item, SuggestionSubmitter.MAX_ATTEMPTS).doWork() })
        val entry = NotificationLog.entries(context).single()
        assertEquals(NotificationLog.FAILED, entry.outcome)
        assertEquals("gave_up", entry.reason)
    }

    @Test
    fun `reenvio recusado pelo servidor nao repete`() {
        val item = pending()
        server.enqueue(json("""{"code":"validation"}""", 422))

        assertEquals(ListenableWorker.Result.failure(), runBlocking { worker(item).doWork() })
        assertEquals(NotificationLog.FAILED, NotificationLog.entries(context).single().outcome)
    }

    // --- Religar o leitor ---

    @Test
    fun `religar desliga e liga o componente do leitor sem deixa-lo desligado`() {
        ListenerRebinder.toggleComponent(context)
        assertEquals(
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
            context.packageManager.getComponentEnabledSetting(ListenerRebinder.component(context)),
        )
        // Sem "Acesso a notificações" não há o que religar.
        assertFalse(runBlocking { ListenerRebinder.ensureBound(context, waitMs = 0) })
    }

    private companion object {
        const val PICPAY = "com.picpay"
        const val NUBANK = "com.nu.production"
        const val ID = "11111111-aaaa-bbbb-cccc-111111111111"
        // Agora de verdade: o reenvio desiste de sugestões com mais de 3 dias.
        val NOW = System.currentTimeMillis()
    }
}
