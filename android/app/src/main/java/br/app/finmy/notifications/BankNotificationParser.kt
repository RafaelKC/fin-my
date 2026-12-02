package br.app.finmy.notifications

import java.util.Locale

/** O que dá para tirar de uma notificação de banco: tipo, valor, estabelecimento/pessoa e final do cartão. */
data class ParsedNotification(val kind: String, val amountCents: Long, val description: String, val cardLast4: String?)

/** Resultado da leitura: a movimentação ou por que a notificação foi deixada de lado (diagnóstico no Perfil). */
sealed interface ParseOutcome {
    data class Transaction(val parsed: ParsedNotification) : ParseOutcome

    data class Ignored(val reason: IgnoreReason) : ParseOutcome
}

enum class IgnoreReason(val code: String) {
    /** Aviso que não é movimentação: fatura fechou, limite aumentou, boleto disponível, código, promoção... */
    NOTICE("notice"),

    /** Nenhum valor em R$ (depois de tirar o limite/saldo informados junto). */
    NO_AMOUNT("no_amount"),

    /** Tem valor, mas não fala de compra, Pix, pagamento, transferência nem recebimento. */
    NO_TRANSACTION("no_transaction"),
}

/**
 * Extrator genérico das notificações de banco (010): valor "R$ 1.234,56", tipo por palavras-chave (compra no cartão,
 * Pix/pagamento enviado, recebimento) e o nome depois de "em"/"para"/"de".
 *
 * Muitas notificações de compra trazem também "Limite disponível: R$ …" ou "entra na fatura de …": essas informações saem
 * antes de escolher o valor, e a notificação inteira só é ignorada quando é um aviso (fatura fechou, limite aumentou,
 * boleto disponível, promoção, código) — nunca só por citar "limite" ou "fatura".
 */
object BankNotificationParser {
    /** "R$ 1.234,56", "R$1234,56", "-R$ 50,00", "R$ -50,00", "R$ 50". */
    private val AMOUNT = Regex("""(?:-\s?)?R\$\s?-?\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?(?!\d)""")

    /** Fim de "compra de", "Pix de", "no valor de", "você pagou": o valor que vem logo depois é o da movimentação. */
    private val AMOUNT_AFTER_KEYWORD = Regex(
        """(?:compra|pix|pagamento|pagou|transfer[eê]ncia|transferiu|enviou|recebeu|valor|saque|estorno|reembolso)""" +
            """(?:\s+(?:aprovad[ao]|realizad[ao]|enviad[ao]|recebid[ao]|no cr[eé]dito|no d[eé]bito|de|um|uma|no valor))*""" +
            """\s*:?\s*(?:de\s+)?(?=(?:-\s?)?R\$)""",
        RegexOption.IGNORE_CASE,
    )

    /** Limite/saldo informados junto da movimentação: saem antes de procurar o valor. */
    private val INFO = Regex(
        """(?:(?:seu|sua|o)\s+)?(?:novo\s+)?(?:limite|saldo)(?:\s+(?:dispon[ií]vel|atual|restante|em conta|do cart[aã]o|total))*""" +
            """\s*(?:(?:é|e|de|ficou em|agora é|passou a ser)\s*)?:?\s*(?:de\s+)?(?:-\s?)?R\$\s?-?\s?[\d.]+(?:,\d{2})?""" +
            """|dispon[ií]vel\s*:\s*R\$\s?[\d.]+(?:,\d{2})?""",
        RegexOption.IGNORE_CASE,
    )

    /** Avisos que nunca são movimentação, mesmo citando valor, "pagamento" ou "Pix". */
    private val NOTICE = Regex(
        listOf(
            """\btoken\b""",
            """c[oó]digo (?:de )?(?:seguran[cç]a|verifica[cç][aã]o|acesso|confirma[cç][aã]o)""",
            """\bsenha\b""",
            """negad[ao]|recusad[ao]|n[aã]o (?:foi )?(?:aprovad|autorizad|conclu[ií]d|realizad|efetuad)""",
            """agendad[ao]""",
            """pagamento (?:da|de) (?:sua )?fatura|fatura (?:foi )?paga""",
            // "Sua fatura de R$ 1.200,00 fechou", "fatura disponível"; não "entra na fatura atual, que vence em…" (vírgula).
            """fatura\b(?:[^.,;!]|(?<=\d)[.,](?=\d)){0,40}?\b(?:fechou|fechada|vence|venceu|vencida|atrasada|dispon[ií]vel|est[aá] (?:fechada|dispon))""",
            """boleto (?:de R\$\s?[\d.,]+ )?(?:est[aá] )?(?:dispon|gerado|vence|vencid)""",
            """limite (?:aumentou|foi aumentado|maior|extra|pr[eé]-aprovado|liberado)""",
            """novo limite""",
            """\bpromo(?:[cç][aã]o|cional)\b|\boferta""",
            """cashback (?:dispon|de at[eé])|\bganhe\b""",
            """empr[eé]stimo""",
            """investimento|rendeu|rendimento""",
            """lembrete|vence hoje|vence amanh[aã]|vencendo|a vencer""",
        ).joinToString("|"),
        RegexOption.IGNORE_CASE,
    )

    /** Algo aconteceu com dinheiro: compra, Pix, pagamento, transferência, recebimento. */
    private val TRANSACTION = Regex(
        """compra|\bpix\b|pagamento|\bpagou\b|transfer[eê]ncia|transferiu|enviou|enviad[ao]|receb(?:eu|ido|ida)|""" +
            """caiu na (?:sua )?conta|dep[oó]sito|\bsaque|d[eé]bito|debitad[ao]|estorn|reembolso|cr[eé]dito em conta""",
        RegexOption.IGNORE_CASE,
    )
    private val INCOME = Regex(
        """receb(?:eu|ido|ida)|caiu na (?:sua )?conta|dep[oó]sito|estorn|reembolso|cr[eé]dito em conta""",
        RegexOption.IGNORE_CASE,
    )
    private val CARD = Regex("""compra|cart[aã]o""", RegexOption.IGNORE_CASE)
    private val DEBIT = Regex("""d[eé]bito""", RegexOption.IGNORE_CASE)
    private val LAST4 = Regex("""(?:final|terminado em|[*•]{2,})\s*:?\s*(\d{4})\b""", RegexOption.IGNORE_CASE)
    private val STOP = Regex(
        """\s+(?:com|no|na|nos|às|as|via|usando|aprovad[ao]|realizad[ao]|efetuad[ao]|enviad[ao]|recebid[ao]|lan[cç]ad[ao]|foi|hoje|ontem)\b""" +
            """|\s+(?:para|pra) (?:o |seu |sua )?cart|[.,:;!\n·|]|\s+-\s|\s+cart[aã]o|\s+final|\s+\d{1,2}/\d{2}|\s+R\$|\s+\(""",
        RegexOption.IGNORE_CASE,
    )
    private val EXPENSE_WORDS = listOf(" em ", " no estabelecimento ", " para ", " pra ")
    private val INCOME_WORDS = listOf(" de ", " do ", " da ", " por ")

    /** "Você pagou R$ 23,40 a Padaria": só quando nenhuma das palavras acima levou a um nome. */
    private val LAST_RESORT_WORDS = listOf(" a ")
    private val SEGMENT_SPLIT = Regex("""\s+[-–·|]\s+""")

    /** Trecho que fala da movimentação, não de quem/onde. */
    private val GENERIC = Regex(
        """compra|\bpix\b|pagamento|transfer|cart[aã]o|\bfinal\b|aprovad|realizad|enviad|recebid|R\$|\bconta\b|limite|saldo|fatura""",
        RegexOption.IGNORE_CASE,
    )
    private val GENERIC_START = Regex("""^(?:(?:o|a|seu|sua|um|uma)\s+)?(?:$GENERIC)""", RegexOption.IGNORE_CASE)

    fun parse(title: String?, text: String?): ParsedNotification? = (analyze(title, text) as? ParseOutcome.Transaction)?.parsed

    fun analyze(title: String?, text: String?): ParseOutcome {
        val full = normalize(listOfNotNull(title, text).filter { it.isNotBlank() }.joinToString(". "))
        if (full.isBlank()) return ParseOutcome.Ignored(IgnoreReason.NO_AMOUNT)
        if (NOTICE.containsMatchIn(full)) return ParseOutcome.Ignored(IgnoreReason.NOTICE)
        // Limite/saldo informados junto da compra não são o valor nem motivo para ignorar.
        val body = normalize(INFO.replace(full, " "))
        val amount = pickAmount(body) ?: return ParseOutcome.Ignored(IgnoreReason.NO_AMOUNT)
        val cents = amount.groupValues[1].replace(".", "").toLong() * 100 + amount.groupValues[2].ifEmpty { "0" }.toLong()
        if (cents <= 0) return ParseOutcome.Ignored(IgnoreReason.NO_AMOUNT)
        if (!TRANSACTION.containsMatchIn(body)) return ParseOutcome.Ignored(IgnoreReason.NO_TRANSACTION)

        val kind = when {
            INCOME.containsMatchIn(body) -> "income"
            CARD.containsMatchIn(body) && !DEBIT.containsMatchIn(body) -> "card_purchase"
            else -> "expense"
        }
        val words = if (kind == "income") INCOME_WORDS else EXPENSE_WORDS
        val afterAmount = body.substring(amount.range.last + 1)
        val beforeAmount = body.substring(0, amount.range.first)
        val description = after(afterAmount, words)
            ?: after(beforeAmount, words)
            ?: (if (kind == "income") null else after(afterAmount, LAST_RESORT_WORDS) ?: after(beforeAmount, LAST_RESORT_WORDS))
            ?: segment(body)
            ?: title?.trim().orEmpty()
        return ParseOutcome.Transaction(ParsedNotification(kind, cents, pretty(description), LAST4.find(full)?.groupValues?.get(1)))
    }

    private fun normalize(text: String) = text.replace(' ', ' ').replace(' ', ' ').replace(Regex("""[ \t]+"""), " ").trim()

    /** Prefere o valor logo depois de "compra"/"Pix"/"de"; senão, o primeiro. */
    private fun pickAmount(body: String): MatchResult? {
        val all = AMOUNT.findAll(body).toList()
        if (all.isEmpty()) return null
        val preferred = AMOUNT_AFTER_KEYWORD.findAll(body).map { it.range.last + 1 }.toSet()
        return all.firstOrNull { it.range.first in preferred } ?: all.first()
    }

    /** Nome depois da primeira palavra-chave que leva a um nome de verdade (com letras, sem ser valor nem "cartão final"). */
    private fun after(text: String, keywords: List<String>): String? {
        // Com um espaço na frente, " em " também casa no começo do trecho.
        val lower = " " + text.lowercase(Locale.ROOT)
        val hits = keywords.flatMap { k -> Regex(Regex.escape(k)).findAll(lower).map { it.range.last }.toList() }.sorted()
        for (hit in hits) {
            val rest = text.substring(hit.coerceAtMost(text.length))
            val end = STOP.find(rest)?.range?.first ?: rest.length
            val name = rest.substring(0, end).trim()
            if (name.length >= 2 && name.any { it.isLetter() } && !GENERIC_START.containsMatchIn(name)) return name
        }
        return null
    }

    /** Formato "Compra aprovada - PADARIA X - R$ 45,90": o trecho entre separadores que parece um nome. */
    private fun segment(body: String): String? = body.split(SEGMENT_SPLIT)
        .map { it.trim().trimEnd('.', ',', ';') }
        .firstOrNull { it.length >= 2 && it.any(Char::isLetter) && !GENERIC.containsMatchIn(it) }

    /** "PADARIA X LTDA" → "Padaria X Ltda"; mantém o que já vem com caixa misturada. */
    private fun pretty(raw: String): String {
        val text = raw.replace(Regex("""\s+"""), " ").trim().take(60)
        if (text.any { it.isLowerCase() }) return text
        return text.lowercase(Locale.ROOT).split(' ').joinToString(" ") { w ->
            if (w.length <= 2 && w in setOf("de", "da", "do", "e")) w else w.replaceFirstChar { it.titlecase(Locale.ROOT) }
        }
    }
}
