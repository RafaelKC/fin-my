package br.app.finmy.notifications

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import androidx.core.app.RemoteInput
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import br.app.finmy.widget.InMemoryTokenStore
import br.app.finmy.widget.TestRig
import br.app.finmy.widget.WidgetServices
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Botões da notificação da sugestão (010), contra um servidor simulado; valores fictícios. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SuggestionActionsTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val manager = context.getSystemService(NotificationManager::class.java)
    private lateinit var server: MockWebServer
    private val info = SuggestionInfo(ID, "R$ 45,90", "Padaria X", "PicPay")

    @Before
    fun setUp() {
        server = MockWebServer().also { it.start() }
        WidgetServices.install(TestRig(server, InMemoryTokenStore(TestRig.valid())).components())
        WorkManagerTestInitHelper.initializeTestWorkManager(context)
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    }

    @After
    fun tearDown() {
        WidgetServices.install(null)
        server.shutdown()
    }

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun plan(
        status: String = "pending", kind: String = "card_purchase", targetKind: String = "credit_card", target: String = "PicPay",
        description: String = "Padaria X",
    ) =
        """{"id":"$ID","kind":"$kind","description":"$description","amount":{"cents":4590,"text":"R${'$'} 45,90"},"date":"2026-03-20",
            "status":"$status","targetKind":"$targetKind","targetId":"22222222-2222-2222-2222-222222222222","targetName":"$target","linkedId":"x"}"""

    private fun posted(): Notification? = shadowOf(manager).getNotification(SuggestionNotifications.notificationId(ID))

    private fun title(n: Notification?) = n?.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()

    private fun actions(n: Notification?) = n?.actions.orEmpty().map { it.title.toString() }

    private fun text(n: Notification?) = n?.extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()

    private fun handle(action: String) = runBlocking { SuggestionActions.handle(context, action, info) }

    /** O que o sistema entrega ao receiver quando a pessoa responde na notificação. */
    private fun reply(typed: String): Intent {
        val intent = info.putInto(Intent(context, SuggestionActionReceiver::class.java).setAction(SuggestionNotifications.ACTION_ADD_WITH_DESCRIPTION))
        val input = RemoteInput.Builder(SuggestionNotifications.KEY_DESCRIPTION).build()
        RemoteInput.addResultsToIntent(arrayOf(input), intent, Bundle().apply { putCharSequence(SuggestionNotifications.KEY_DESCRIPTION, typed) })
        return intent
    }

    /** Mesmo caminho do [SuggestionActionReceiver.onReceive]: lê a resposta do Intent e trata a ação. */
    private fun receive(intent: Intent) = runBlocking {
        SuggestionActions.handle(context, intent.action!!, SuggestionInfo.from(intent)!!, SuggestionActions.typedDescription(intent))
    }

    @Test
    fun `sugestao mostra Adicionar, Com descricao e Descartar e o toque abre o app`() {
        SuggestionNotifications.showSuggestion(context, info)

        val n = posted()
        assertEquals("Lançar R$ 45,90?", title(n))
        assertEquals(listOf("Adicionar", "Com descrição", "Descartar"), actions(n))
        assertTrue(n!!.contentIntent != null)
    }

    @Test
    fun `Com descricao tem campo de resposta, PendingIntent mutavel e unico por sugestao`() {
        SuggestionNotifications.showSuggestion(context, info)
        val describe = posted()!!.actions[1]

        assertEquals(SuggestionNotifications.KEY_DESCRIPTION, describe.remoteInputs.single().resultKey)
        assertEquals("Descrição", describe.remoteInputs.single().label.toString())
        val pending = shadowOf(describe.actionIntent)
        assertTrue(pending.flags and PendingIntent.FLAG_MUTABLE != 0)
        assertEquals(SuggestionNotifications.ACTION_ADD_WITH_DESCRIPTION, pending.savedIntent.action)

        val other = info.copy(id = "22222222-aaaa-bbbb-cccc-222222222222")
        SuggestionNotifications.showSuggestion(context, other)
        val otherDescribe = shadowOf(manager).getNotification(SuggestionNotifications.notificationId(other.id)).actions[1]
        assertNotEquals(pending.requestCode, shadowOf(otherDescribe.actionIntent).requestCode)
    }

    @Test
    fun `resposta na notificacao grava direto com a descricao digitada, sem perguntar`() {
        server.enqueue(json(plan(status = "added", description = "Café da manhã"), 201))

        receive(reply("  Café da manhã  "))

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/widget/suggestions/$ID/accept", request.path)
        assertEquals("""{"description":"Café da manhã"}""", request.body.readUtf8())
        assertEquals("Compra de R$ 45,90 lançada no cartão PicPay", title(posted()))
        assertEquals("Café da manhã · PicPay", text(posted()))
        assertEquals(emptyList<String>(), actions(posted()))
    }

    @Test
    fun `resposta vazia mantem a descricao da notificacao e longa demais e cortada no limite`() {
        server.enqueue(json(plan(status = "added"), 201))
        receive(reply("   "))
        assertEquals("{}", server.takeRequest().body.readUtf8())
        assertEquals("Padaria X · PicPay", text(posted()))

        server.enqueue(json(plan(status = "added"), 201))
        receive(reply("a".repeat(100)))
        assertEquals("""{"description":"${"a".repeat(SuggestionActions.DESCRIPTION_MAX)}"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun `servidor fora mostra Tentar de novo com a mesma descricao`() {
        server.enqueue(json("{}", 503))

        receive(reply("Mercado"))

        assertEquals("Não foi possível falar com o Fin-My agora.", title(posted()))
        assertEquals(listOf("Tentar de novo", "Abrir no app"), actions(posted()))
        val retry = shadowOf(posted()!!.actions[0].actionIntent).savedIntent
        assertEquals("Mercado", SuggestionActions.typedDescription(retry))

        server.enqueue(json(plan(status = "added", description = "Mercado"), 201))
        receive(retry)
        assertEquals("""{"description":"Mercado"}""", server.takeRequest().body.readUtf8())
        assertEquals("Mercado · PicPay", text(posted()))
    }

    @Test
    fun `descricao em sugestao ja resolvida nao oferece Tentar de novo`() {
        server.enqueue(json("""{"code":"suggestion.already_resolved"}""", 409))
        receive(reply("Mercado"))
        assertEquals(SuggestionActions.ALREADY_RESOLVED, title(posted()))
        assertEquals(listOf("Abrir no app"), actions(posted()))
    }

    @Test
    fun `sem rede a descricao vai para a fila e lanca quando a conexao volta`() {
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))

        receive(reply("Feira"))

        server.takeRequest()
        assertEquals("Sem conexão. Lança R$ 45,90 quando a rede voltar.", title(posted()))
        val work = WorkManager.getInstance(context).getWorkInfosForUniqueWork(SuggestionAcceptWorker.workName(ID)).get().single()
        assertEquals(WorkInfo.State.ENQUEUED, work.state)

        server.enqueue(json(plan(status = "added", description = "Feira"), 201))
        val worker = TestListenableWorkerBuilder<SuggestionAcceptWorker>(context)
            .setInputData(SuggestionAcceptWorker.data(info.copy(description = "Feira"), "Feira"))
            .build()
        assertEquals(ListenableWorker.Result.success(), runBlocking { worker.doWork() })
        assertEquals("""{"description":"Feira"}""", server.takeRequest().body.readUtf8())
        assertEquals("Compra de R$ 45,90 lançada no cartão PicPay", title(posted()))
    }

    @Test
    fun `Adicionar pergunta na notificacao com o cartao que o servidor vai usar`() {
        server.enqueue(json(plan()))

        handle(SuggestionNotifications.ACTION_ADD)

        assertEquals("/api/v1/widget/suggestions/$ID", server.takeRequest().path)
        assertEquals("Confirmar R$ 45,90 no cartão PicPay?", title(posted()))
        assertEquals(listOf("Confirmar", "Cancelar"), actions(posted()))
    }

    @Test
    fun `Pix que paga uma entrada prevista pergunta se marca como recebida e confirma`() {
        server.enqueue(json(plan(kind = "income", targetKind = "planned_entry", target = "NICOLAS | PC")))
        handle(SuggestionNotifications.ACTION_ADD)
        assertEquals("Marcar NICOLAS | PC (R$ 45,90) como recebida?", title(posted()))

        server.enqueue(json(plan(status = "added", kind = "income", targetKind = "planned_entry", target = "NICOLAS | PC"), 201))
        handle(SuggestionNotifications.ACTION_CONFIRM)
        assertEquals("NICOLAS | PC marcada como recebida", title(posted()))
    }

    @Test
    fun `Confirmar grava pela rota do widget e mostra o sucesso sem botoes`() {
        server.enqueue(json(plan(status = "added", kind = "expense", targetKind = "wallet", target = "Cofre"), 201))

        handle(SuggestionNotifications.ACTION_CONFIRM)

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/v1/widget/suggestions/$ID/accept", request.path)
        assertEquals("Bearer acesso-1", request.getHeader("Authorization"))
        assertEquals("Saída de R$ 45,90 lançada na carteira Cofre", title(posted()))
        assertEquals(emptyList<String>(), actions(posted()))
    }

    @Test
    fun `falha ao confirmar mostra o motivo e Abrir no app`() {
        server.enqueue(json("""{"code":"invoice.paid_confirmation_required"}""", 422))

        handle(SuggestionNotifications.ACTION_CONFIRM)

        assertEquals("Não deu para lançar direto. Lance pelo app.", title(posted()))
        assertEquals(listOf("Abrir no app"), actions(posted()))
    }

    @Test
    fun `ja lancada mostra o aviso em vez de perguntar de novo`() {
        server.enqueue(json(plan(status = "added")))
        handle(SuggestionNotifications.ACTION_ADD)
        assertEquals(SuggestionActions.ALREADY_RESOLVED, title(posted()))

        server.enqueue(json("""{"code":"suggestion.already_resolved"}""", 409))
        handle(SuggestionNotifications.ACTION_CONFIRM)
        assertEquals(SuggestionActions.ALREADY_RESOLVED, title(posted()))
    }

    @Test
    fun `sem rede ao adicionar oferece abrir no app`() {
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AT_START))

        handle(SuggestionNotifications.ACTION_ADD)

        assertEquals("Sem conexão com o Fin-My.", title(posted()))
        assertEquals(listOf("Abrir no app"), actions(posted()))
    }

    @Test
    fun `Cancelar volta a sugestao e Descartar tira a notificacao`() {
        handle(SuggestionNotifications.ACTION_CANCEL)
        assertEquals("Lançar R$ 45,90?", title(posted()))

        server.enqueue(MockResponse().setResponseCode(204))
        handle(SuggestionNotifications.ACTION_DISMISS)

        assertEquals("/api/v1/widget/suggestions/$ID/dismiss", server.takeRequest().path)
        assertNull(posted())
    }

    private companion object {
        const val ID = "11111111-aaaa-bbbb-cccc-111111111111"
    }
}
