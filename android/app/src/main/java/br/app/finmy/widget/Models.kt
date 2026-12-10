package br.app.finmy.widget

import kotlinx.serialization.Serializable

/** Contrato `GET /api/v1/widget/credit-cards` (specs/009 contracts/api.md). */
@Serializable
data class CardsResponse(val today: String, val cards: List<CardItem>)

@Serializable
data class CardItem(
    val id: String,
    val name: String,
    val color: String,
    val closingDay: Int = 0,
    val dueDay: Int = 0,
)

/** Contrato `GET /api/v1/widget/credit-cards/{id}/current-invoice`. */
@Serializable
data class CurrentInvoiceResponse(
    val today: String,
    val card: CardRef,
    val invoice: InvoiceData,
    val appPath: String,
    /** As últimas faturas até a atual (gráfico). Snapshots antigos não têm: lista vazia. */
    val history: List<HistoryPoint> = emptyList(),
    /** Fatura mostrada: `current` (a atual, aberta) ou `last_unpaid` (a última fechada não paga). */
    val shown: String = "current",
    /** Pediu a última não paga, mas não há fatura fechada em aberto: veio a atual. */
    val lastUnpaidMissing: Boolean = false,
    /** Idioma e formatos da pessoa; servidor antigo não manda (vale o padrão). */
    val preferences: WidgetPreferences? = null,
)

@Serializable
data class HistoryPoint(val dueMonth: String, val totalCents: Long)

@Serializable
data class CardRef(val id: String, val name: String, val color: String)

@Serializable
data class InvoiceData(
    val dueMonth: String,
    val closingDate: String,
    val dueDate: String,
    val status: String,
    val totalCents: Long,
    val totalText: String,
    val plannedCents: Long,
    val plannedText: String,
    val estimateCents: Long? = null,
    val paidCents: Long = 0,
    val remainingCents: Long,
    val remainingText: String,
)

/** Resposta do endpoint de token do OAuth (008), só os campos usados. */
@Serializable
data class TokenResponse(
    val access_token: String,
    val refresh_token: String? = null,
    val expires_in: Long = 3600,
)

/** Tokens guardados (cifrados) no aparelho. `expiresAtMillis` é o instante em que o access token deixa de valer. */
@Serializable
data class Tokens(val accessToken: String, val refreshToken: String?, val expiresAtMillis: Long)

/**
 * Contrato `GET /api/v1/widget/suggestions/{id}` e `POST .../accept` (010): o que "Adicionar" grava. [targetKind] é
 * `credit_card` (compra no cartão), `wallet` (entrada/saída) ou `planned_entry` (Pix que paga uma Entrada Prevista,
 * que "Adicionar" marca como recebida); [status] é `pending`, `added` ou `dismissed`.
 */
@Serializable
data class SuggestionPlan(
    val id: String,
    val kind: String,
    val description: String,
    val amount: Money,
    val date: String,
    val status: String,
    val targetKind: String,
    val targetId: String,
    val targetName: String,
)
