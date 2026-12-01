package br.app.finmy.widget

import android.content.Context
import kotlinx.serialization.Serializable

/**
 * Preferências de exibição da pessoa (Perfil › Idioma e formatos), vindas da API dos widgets (`preferences`). Respostas
 * antigas não trazem: vale o padrão pt-BR, dd/MM/yyyy e vírgula.
 */
@Serializable
data class WidgetPreferences(
    val language: String = "pt-BR",
    val dateFormat: String = "dd/MM/yyyy",
    val decimalSeparator: String = "comma",
) {
    val english get() = language == "en"
    val dot get() = decimalSeparator == "dot"
}

/**
 * Idioma e formatos dos widgets. Com dados do servidor, valem as preferências da conta; antes disso (carregando, conectar,
 * Lançar), o idioma do aparelho. Os textos de origem são em pt-BR e [tr] traduz para o inglês quando é o idioma escolhido.
 */
object WidgetLocale {
    @Volatile
    var current: WidgetPreferences = WidgetPreferences()
        private set

    @Volatile
    private var fromServer = false

    /** Sem preferência do servidor ainda: segue o idioma do aparelho. */
    fun init(context: Context) {
        if (fromServer) return
        val language = context.resources.configuration.locales[0]?.language
        current = WidgetPreferences(language = if (language == "en") "en" else "pt-BR")
    }

    /** Preferências que vieram com os dados (o servidor é a fonte da verdade). */
    fun use(preferences: WidgetPreferences?) {
        if (preferences == null) return
        current = preferences
        fromServer = true
    }

    /** Volta ao padrão (testes). */
    fun reset(preferences: WidgetPreferences = WidgetPreferences()) {
        current = preferences
        fromServer = false
    }

    /** Texto pt-BR → idioma atual; `{chave}` é trocado pelos argumentos. */
    fun tr(pt: String, vararg args: Pair<String, Any>): String {
        val base = if (current.english) EN[pt] ?: pt else pt
        return args.fold(base) { acc, (k, v) -> acc.replace("{$k}", v.toString()) }
    }

    private val EN = mapOf(
        "Atualizar" to "Refresh",
        "Conecte o widget" to "Connect the widget",
        "Toque e abra o app Fin-My" to "Tap and open the Fin-My app",
        "Sem conexão. Toque para tentar de novo" to "No connection. Tap to try again",
        "Carregando…" to "Loading…",
        "Mês atual" to "This month",
        "Saldo previsto no fim do mês" to "Planned balance at month end",
        "Entradas" to "Income",
        "Saídas" to "Expenses",
        "Falta pagar {valor}" to "{valor} left to pay",
        "receber {valor}" to "receive {valor}",
        "Próximos vencimentos" to "Upcoming due dates",
        "{n} em atraso" to "{n} overdue",
        "Tudo em dia por aqui" to "All caught up",
        "Acertos" to "Settlements",
        "A receber {valor}" to "To receive {valor}",
        "Ninguém deve nada" to "Nobody owes anything",
        "deve para você" to "owes you",
        "tem crédito" to "has credit",
        "Lançar" to "Add",
        "sem conexão · atualizado às {hora}" to "offline · updated at {hora}",
        "atualizado às {hora}" to "updated at {hora}",
        "Fatura do cartão" to "Card bill",
        "Toque para escolher o cartão" to "Tap to choose the card",
        "Cartão indisponível" to "Card unavailable",
        "Toque para escolher outro" to "Tap to choose another",
        "Planejado {valor}" to "Planned {valor}",
        "Últimas faturas: " to "Latest bills: ",
        "Falta {valor}" to "{valor} left",
        "sem conexão" to "offline",
        "Vence {data}" to "Due {data}",
        "Fatura atual" to "Current bill",
        "Última não paga" to "Last unpaid",
        "sem fatura fechada em aberto" to "no closed bill open",
        "Aberta" to "Open",
        "Fechada" to "Closed",
        "Paga" to "Paid",
        "Atrasada" to "Overdue",
    )
}

/** Atalho de [WidgetLocale.tr]. */
internal fun tr(pt: String, vararg args: Pair<String, Any>) = WidgetLocale.tr(pt, *args)
