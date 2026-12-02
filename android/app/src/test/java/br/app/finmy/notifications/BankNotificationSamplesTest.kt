package br.app.finmy.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Formatos comuns das notificações de Inter, PicPay, Sicredi, Nubank, Itaú, C6 e Mercado Pago (010). Textos fictícios,
 * modelados no jeito de cada banco escrever: nomes, valores e finais de cartão são inventados.
 */
class BankNotificationSamplesTest {
    private fun tx(title: String?, text: String?) =
        BankNotificationParser.parse(title, text) ?: throw AssertionError("deveria ler: $title · $text (${BankNotificationParser.analyze(title, text)})")

    private fun check(title: String?, text: String, kind: String, cents: Long, description: String, last4: String? = null) {
        val p = tx(title, text)
        assertEquals("tipo: $text", kind, p.kind)
        assertEquals("valor: $text", cents, p.amountCents)
        assertEquals("nome: $text", description, p.description)
        assertEquals("final: $text", last4, p.cardLast4)
    }

    private fun ignored(title: String?, text: String, reason: IgnoreReason? = null) {
        val outcome = BankNotificationParser.analyze(title, text)
        if (outcome !is ParseOutcome.Ignored) throw AssertionError("deveria ignorar: $text → $outcome")
        reason?.let { assertEquals(text, it, outcome.reason) }
    }

    // --- Compras com limite/fatura junto: antes eram ignoradas inteiras. ---

    @Test
    fun `compra com limite disponivel no fim usa o valor da compra`() {
        check("Compra aprovada", "Compra no crédito de R$ 89,90 aprovada em LOJA AZUL. Limite disponível: R$ 2.310,10", "card_purchase", 8990, "Loja Azul")
        check(
            "C6 Bank",
            "Compra de R$ 59,90 aprovada no cartão final 2468, em LIVRARIA LUA. Limite disponível de R$ 1.940,10.",
            "card_purchase", 5990, "Livraria Lua", "2468",
        )
        check("Sicredi", "Seu limite disponível é R$ 900,00. Compra aprovada de R$ 100,00 em POSTO SERRA.", "card_purchase", 10000, "Posto Serra")
    }

    @Test
    fun `compra que cita a fatura continua sendo compra`() {
        check(
            "Compra aprovada",
            "Compra de R$ 120,00 aprovada em POSTO BOA VIAGEM. Ela entra na fatura de dezembro.",
            "card_purchase", 12000, "Posto Boa Viagem",
        )
        check("Inter", "Compra de R$ 33,00 em FARMACIA SOL lançada na fatura atual do cartão final 1357", "card_purchase", 3300, "Farmacia Sol", "1357")
    }

    // --- Inter ---

    @Test
    fun inter() {
        check("Compra aprovada", "Compra de R$ 45,90 aprovada em PADARIA X no cartão final 1234.", "card_purchase", 4590, "Padaria X", "1234")
        check("Pix enviado", "Você fez um Pix de R$ 50,00 para Carla Souza.", "expense", 5000, "Carla Souza")
        check("Pix recebido!", "Você recebeu R$ 120,00 de Léo Lima.", "income", 12000, "Léo Lima")
        check("Compra no débito aprovada", "Compra no débito de R$ 18,50 em CAFE DA ESQUINA", "expense", 1850, "Cafe da Esquina")
    }

    // --- PicPay ---

    @Test
    fun picpay() {
        check("Pagamento realizado", "Você pagou R$ 32,50 para Lanchonete Boa", "expense", 3250, "Lanchonete Boa")
        check("Dinheiro na conta", "Você recebeu R$ 25,00 de Ana Lima", "income", 2500, "Ana Lima")
        check("PicPay Card", "Compra aprovada no PicPay Card: R$ 19,90 em MERCADINHO SOL. Final 4321", "card_purchase", 1990, "Mercadinho Sol", "4321")
        check("Pix realizado", "Pix realizado com sucesso. Você enviou R$ 15,00 para Bruno Reis", "expense", 1500, "Bruno Reis")
    }

    // --- Sicredi ---

    @Test
    fun sicredi() {
        check(
            "Cartão Sicredi",
            "Compra no crédito aprovada em MERCADO AZUL LTDA no valor de R$ 1.234,56. Cartão final 9876",
            "card_purchase", 123456, "Mercado Azul Ltda", "9876",
        )
        check("Cartão Sicredi", "Compra no débito aprovada: R$ 12,00 em FARMACIA VERDE, cartão final 5555", "expense", 1200, "Farmacia Verde", "5555")
        check("Sicredi", "Pix de R$ 70,00 para Marina Alves realizado.", "expense", 7000, "Marina Alves")
    }

    // --- Nubank ---

    @Test
    fun nubank() {
        check("Compra aprovada", "Compra de R$ 45,90 APROVADA em PADARIA X para o cartão com final 1234.", "card_purchase", 4590, "Padaria X", "1234")
        check("Transferência enviada", "Você transferiu R$ 75,00 para Pedro Alves.", "expense", 7500, "Pedro Alves")
        check("Transferência recebida", "Você recebeu uma transferência de R$ 300,00 de Joana Dias.", "income", 30000, "Joana Dias")
        check("Pix recebido", "Você recebeu uma transferência de FULANO DE TAL no valor de R$ 42,00", "income", 4200, "Fulano de Tal")
    }

    // --- Itaú ---

    @Test
    fun itau() {
        check(
            "Itaú",
            "Compra aprovada no cartão final 1234 de R$ 45,90 em 12/03 às 14:32 no estabelecimento PADARIA X.",
            "card_purchase", 4590, "Padaria X", "1234",
        )
        check("Itaú", "Compra aprovada no cartão final 8642 - DROGARIA BEM - R$ 27,80", "card_purchase", 2780, "Drogaria Bem", "8642")
        check("Itaú", "Pix enviado: R$ 200,00 para Roberto Lima", "expense", 20000, "Roberto Lima")
    }

    // --- C6 ---

    @Test
    fun c6() {
        check("C6 Bank", "Compra aprovada de R$59,90 em LOJA LUZ no cartão final 2468", "card_purchase", 5990, "Loja Luz", "2468")
        check("C6 Bank", "Pix recebido de R$ 1.500,00 de EMPRESA FICTICIA LTDA", "income", 150000, "Empresa Ficticia Ltda")
    }

    // --- Mercado Pago ---

    @Test
    fun mercadoPago() {
        check("Pagamento aprovado", "Você pagou R$ 23,40 para PADARIA PAO QUENTE com dinheiro em conta.", "expense", 2340, "Padaria Pao Quente")
        check("Pix recebido", "Você recebeu R$ 80,00 de Bruno Reis via Pix.", "income", 8000, "Bruno Reis")
        check("Compra aprovada", "Compra aprovada com seu cartão de crédito: R$ 150,00 em LOJA TAL", "card_purchase", 15000, "Loja Tal")
        check("Mercado Pago", "Você pagou R$ 9,90 a Sorveteria Gelo", "expense", 990, "Sorveteria Gelo")
    }

    // --- Formatos de valor ---

    @Test
    fun `valores sem espaco, sem ponto de milhar, negativos e sem centavos`() {
        assertEquals(123456, tx("Pix enviado", "Pix de R$1234,56 para Carla").amountCents)
        assertEquals(5000, tx("Pix enviado", "-R$ 50,00 para Carla Souza").amountCents)
        assertEquals(5000, tx("Pix enviado", "Pix de R$ -50,00 para Carla Souza").amountCents)
        assertEquals(20000, tx("Pix enviado", "Você fez um Pix de R$ 200 para Carla").amountCents)
        assertEquals(1_234_567_89, tx("Transferência recebida", "Você recebeu R$ 1.234.567,89 de Empresa X").amountCents)
    }

    @Test
    fun `espaco nao separavel entre R$ e o valor`() {
        assertEquals(4590, tx("Compra aprovada", "Compra de R$ 45,90 aprovada em PADARIA X").amountCents)
    }

    // --- Avisos que não são movimentação ---

    @Test
    fun `avisos de fatura, limite, boleto e promocao sao ignorados`() {
        ignored("Fatura fechada", "Sua fatura de R$ 1.200,00 fechou.", IgnoreReason.NOTICE)
        ignored("Fatura", "Fatura disponível: R$ 980,00, vencimento em 10/12. Pagamento via Pix ou boleto.", IgnoreReason.NOTICE)
        ignored("Boa notícia!", "Seu limite aumentou para R$ 5.000,00", IgnoreReason.NOTICE)
        ignored("Boleto", "Seu boleto de R$ 150,00 está disponível", IgnoreReason.NOTICE)
        ignored("Promoção", "Ganhe R$ 20,00 de cashback no Pix", IgnoreReason.NOTICE)
        ignored("Oferta", "Empréstimo pré-aprovado de R$ 10.000,00", IgnoreReason.NOTICE)
        ignored("Fatura paga", "Pagamento da fatura de R$ 500,00 recebido", IgnoreReason.NOTICE)
        ignored("Lembrete", "Sua conta de R$ 100,00 vence amanhã", IgnoreReason.NOTICE)
    }

    @Test
    fun `compra negada, Pix agendado e codigo de seguranca sao ignorados`() {
        ignored("Compra negada", "Compra de R$ 45,00 negada em LOJA X: saldo insuficiente", IgnoreReason.NOTICE)
        ignored("Pix agendado", "Pix agendado de R$ 100,00 para 10/12", IgnoreReason.NOTICE)
        ignored("Segurança", "Seu código de segurança é 123456", IgnoreReason.NOTICE)
    }

    @Test
    fun `so saldo ou limite nao tem valor de movimentacao`() {
        ignored("Conta", "Seu saldo é R$ 10,00", IgnoreReason.NO_AMOUNT)
        ignored("Limite", "Seu limite disponível é R$ 3.000,00", IgnoreReason.NO_AMOUNT)
        ignored("Oi!", "Que tal conhecer o novo app?", IgnoreReason.NO_AMOUNT)
        ignored("Resumo", "Você gastou R$ 300,00 esta semana", IgnoreReason.NO_TRANSACTION)
    }

    @Test
    fun `sem nome usa o titulo`() {
        val p = tx("Compra aprovada", "Compra de R$ 10,00 aprovada")
        assertEquals("Compra aprovada", p.description)
        assertNull(p.cardLast4)
    }
}
