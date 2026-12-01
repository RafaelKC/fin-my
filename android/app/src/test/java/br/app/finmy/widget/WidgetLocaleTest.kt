package br.app.finmy.widget

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WidgetLocaleTest {
    @After
    fun tearDown() = WidgetLocale.reset()

    @Test
    fun `padrao pt-BR, dd-MM e virgula`() {
        assertEquals("R$ 1.234,56", PtBr.cents(123456))
        assertEquals("25/12", PtBr.shortDate("2026-12-25"))
        assertEquals("Mês atual", tr("Mês atual"))
        assertEquals("Novembro", monthName("2026-11"))
    }

    @Test
    fun `preferencias da conta em ingles, mm-dd e ponto`() {
        WidgetLocale.use(WidgetPreferences(language = "en", dateFormat = "MM/dd/yyyy", decimalSeparator = "dot"))
        assertEquals("R$ 1,234.56", PtBr.cents(123456))
        assertEquals("-R$ 0.05", PtBr.cents(-5))
        assertEquals("12/25", PtBr.shortDate("2026-12-25"))
        assertEquals("This month", tr("Mês atual"))
        assertEquals("{valor} left to pay".replace("{valor}", "R$ 1.00"), tr("Falta pagar {valor}", "valor" to "R$ 1.00"))
        assertEquals("Overdue", PtBr.status("overdue"))
        assertEquals("November", monthName("2026-11"))
        assertEquals("Dec", PtBr.monthShort("2026-12"))
    }

    @Test
    fun `formato ISO usa mes-dia com hifen`() {
        WidgetLocale.use(WidgetPreferences(dateFormat = "yyyy-MM-dd"))
        assertEquals("12-25", PtBr.shortDate("2026-12-25"))
    }

    @Test
    fun `resumo sem preferences (servidor antigo) decodifica com padrao nulo`() {
        val json = """
            {"today":"2026-03-10","month":"2026-03",
             "plannedIncome":{"cents":1,"text":"R$ 0,01"},"plannedExpense":{"cents":1,"text":"R$ 0,01"},
             "plannedFinal":{"cents":1,"text":"R$ 0,01"},"actualIncome":{"cents":1,"text":"R$ 0,01"},
             "actualExpense":{"cents":1,"text":"R$ 0,01"},"actualFinal":{"cents":1,"text":"R$ 0,01"},
             "totalBalance":{"cents":1,"text":"R$ 0,01"},
             "pending":{"count":0,"toReceive":{"cents":0,"text":"R$ 0,00"},"toPay":{"cents":0,"text":"R$ 0,00"}},
             "monthPath":"/mes/2026-03","settlementsPath":"/acertos/2026-03"}
        """.trimIndent()
        assertNull(WidgetJson.decodeFromString(OverviewResponse.serializer(), json).preferences)
        val comPrefs = json.replace("\"monthPath\"", "\"preferences\":{\"language\":\"en\",\"dateFormat\":\"MM/dd/yyyy\",\"decimalSeparator\":\"dot\"},\"monthPath\"")
        assertEquals("en", WidgetJson.decodeFromString(OverviewResponse.serializer(), comPrefs).preferences?.language)
    }
}
