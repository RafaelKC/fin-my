package br.app.finmy.notifications

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import br.app.finmy.widget.InMemoryTokenStore
import br.app.finmy.widget.TestRig
import br.app.finmy.widget.WidgetServices
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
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
        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    }

    @After
    fun tearDown() {
        WidgetServices.install(null)
        server.shutdown()
    }

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun plan(status: String = "pending", kind: String = "card_purchase", targetKind: String = "credit_card", target: String = "PicPay") =
        """{"id":"$ID","kind":"$kind","description":"Padaria X","amount":{"cents":4590,"text":"R${'$'} 45,90"},"date":"2026-03-20",
            "status":"$status","targetKind":"$targetKind","targetId":"22222222-2222-2222-2222-222222222222","targetName":"$target","linkedId":"x"}"""

    private fun posted(): Notification? = shadowOf(manager).getNotification(SuggestionNotifications.notificationId(ID))

    private fun title(n: Notification?) = n?.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()

    private fun actions(n: Notification?) = n?.actions.orEmpty().map { it.title.toString() }

    private fun handle(action: String) = runBlocking { SuggestionActions.handle(context, action, info) }

    @Test
    fun `sugestao mostra Adicionar e Descartar e o toque abre o app`() {
        SuggestionNotifications.showSuggestion(context, info)

        val n = posted()
        assertEquals("Lançar R$ 45,90?", title(n))
        assertEquals(listOf("Adicionar", "Descartar"), actions(n))
        assertTrue(n!!.contentIntent != null)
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
