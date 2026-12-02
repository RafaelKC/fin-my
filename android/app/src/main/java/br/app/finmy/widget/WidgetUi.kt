package br.app.finmy.widget

import java.time.Instant
import java.time.ZoneId

/** O que o widget mostra, já em pt-BR. Os valores em R$ vêm formatados do servidor (os mesmos da tela da fatura, SC-002). */
sealed interface WidgetUi {
    /** Widget sem cartão escolhido (acabou de ser colocado na tela). */
    data object NotConfigured : WidgetUi

    data class Loading(val cardName: String, val offline: Boolean) : WidgetUi

    data object NeedsLogin : WidgetUi

    data object CardUnavailable : WidgetUi

    data class Content(
        val cardName: String,
        val cardColor: Int,
        val dueLabel: String,
        val statusLabel: String,
        val paid: Boolean,
        val totalText: String,
        val plannedText: String,
        val remainingText: String,
        val updatedLabel: String,
        val offline: Boolean,
        val appPath: String,
        /** Atual ÷ Planejado, de 0 a 1 (barra de progresso). */
        val progress: Float = 0f,
        val statusCode: String = "open",
        /** Barras do gráfico: as últimas faturas até a atual. */
        val chart: List<ChartBar> = emptyList(),
        /** Rótulo acima do valor: "Fatura atual" ou "Última não paga". */
        val heading: String = HEADING_CURRENT,
        /** Aviso abaixo do rótulo (pediu a última não paga e não há fatura fechada em aberto). */
        val note: String? = null,
    ) : WidgetUi

    companion object {
        const val HEADING_CURRENT = "Fatura atual"
        const val HEADING_LAST_UNPAID = "Última não paga"
        const val NOTE_NO_UNPAID = "sem fatura fechada em aberto"

        fun progress(totalCents: Long, plannedCents: Long): Float = when {
            plannedCents <= 0 -> if (totalCents > 0) 1f else 0f
            else -> (totalCents.toFloat() / plannedCents).coerceIn(0f, 1f)
        }

        fun from(snapshot: WidgetSnapshot?, zone: ZoneId = ZoneId.systemDefault()): WidgetUi {
            if (snapshot == null) return NotConfigured
            return when (snapshot.state) {
                SnapshotState.NEEDS_LOGIN -> NeedsLogin
                SnapshotState.CARD_UNAVAILABLE -> CardUnavailable
                SnapshotState.LOADING -> Loading(snapshot.cardName, snapshot.stale)
                SnapshotState.OK -> {
                    val data = snapshot.data ?: return Loading(snapshot.cardName, snapshot.stale)
                    WidgetLocale.use(data.preferences)
                    val invoice = data.invoice
                    val time = snapshot.updatedAtMillis?.let { PtBr.time(Instant.ofEpochMilli(it), zone) }
                    Content(
                        cardName = snapshot.cardName,
                        cardColor = PtBr.parseColor(snapshot.cardColor),
                        dueLabel = tr("Vence {data}", "data" to PtBr.shortDate(invoice.dueDate)),
                        statusLabel = PtBr.status(invoice.status),
                        paid = invoice.status == "paid",
                        totalText = invoice.totalText,
                        plannedText = invoice.plannedText,
                        remainingText = invoice.remainingText,
                        updatedLabel = if (time == null) "" else tr("atualizado às {hora}", "hora" to time),
                        offline = snapshot.stale,
                        appPath = data.appPath,
                        progress = progress(invoice.totalCents, invoice.plannedCents),
                        statusCode = invoice.status,
                        chart = data.history.map { ChartBar(PtBr.monthShort(it.dueMonth), it.totalCents, it.dueMonth == invoice.dueMonth) },
                        heading = tr(if (data.shown == "last_unpaid") HEADING_LAST_UNPAID else HEADING_CURRENT),
                        note = if (data.lastUnpaidMissing) tr(NOTE_NO_UNPAID) else null,
                    )
                }
            }
        }
    }
}

/** Uma barra do gráfico de faturas. */
data class ChartBar(val label: String, val cents: Long, val current: Boolean)

/** Formatação feita à mão (preferências da conta): o resultado não depende do locale nem do ICU do aparelho. */
object PtBr {
    const val FALLBACK_COLOR = 0xFF5B4FF0.toInt()

    /** 123456 → "R$ 1.234,56" (ou "R$ 1,234.56" com ponto decimal no Perfil). */
    fun cents(value: Long, dot: Boolean = WidgetLocale.current.dot): String {
        val abs = kotlin.math.abs(value)
        val (thousands, decimal) = if (dot) "," to "." else "." to ","
        val reais = (abs / 100).toString().reversed().chunked(3).joinToString(thousands).reversed()
        return "${if (value < 0) "-" else ""}R$ $reais$decimal${"%02d".format(abs % 100)}"
    }

    /** "2026-12-25" → "25/12" (ou "12/25", "12-25" conforme o formato de data do Perfil). */
    fun shortDate(iso: String, format: String = WidgetLocale.current.dateFormat): String {
        val parts = iso.split('-')
        if (parts.size != 3) return iso
        return when (format) {
            "MM/dd/yyyy" -> "${parts[1]}/${parts[2]}"
            "yyyy-MM-dd" -> "${parts[1]}-${parts[2]}"
            else -> "${parts[2]}/${parts[1]}"
        }
    }

    /** "14:05" (24 h). */
    fun time(instant: Instant, zone: ZoneId): String {
        val t = instant.atZone(zone)
        return "%02d:%02d".format(t.hour, t.minute)
    }

    private val MONTHS = listOf("jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez")
    private val MONTHS_EN = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    /** "2026-12" → "dez" (em inglês, "Dec"). */
    fun monthShort(yearMonth: String): String =
        yearMonth.substringAfter('-').toIntOrNull()
            ?.let { (if (WidgetLocale.current.english) MONTHS_EN else MONTHS).getOrNull(it - 1) } ?: yearMonth

    fun status(code: String): String = when (code) {
        "open" -> tr("Aberta")
        "closed" -> tr("Fechada")
        "paid" -> tr("Paga")
        "overdue" -> tr("Atrasada")
        else -> code
    }

    /** "#3b82f6" → ARGB; cor inválida cai na cor da marca. */
    fun parseColor(hex: String): Int {
        val clean = hex.removePrefix("#")
        val value = if (clean.length == 6) clean.toLongOrNull(16) else null
        return if (value == null) FALLBACK_COLOR else (0xFF000000 or value).toInt()
    }
}
