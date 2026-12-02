using FinMy.Api.Endpoints.Auth;
using FinMy.Application.Widget;
using FinMy.Domain.Cards;
using FinMy.Domain.Common;

namespace FinMy.Api.Endpoints.Widget;

/// <summary>Cartão da escolha do widget (009 contracts/api.md).</summary>
public sealed record WidgetCardResponse(Guid Id, string Name, string Color, int ClosingDay, int DueDay);

/// <summary>Resposta de <c>GET /api/v1/widget/credit-cards</c>.</summary>
public sealed record WidgetCardsResponse(DateOnly Today, IReadOnlyList<WidgetCardResponse> Cards)
{
    public static WidgetCardsResponse From(WidgetCardsView v) =>
        new(v.Today, v.Cards.Select(c => new WidgetCardResponse(c.Id, c.Name, c.Color, c.ClosingDay, c.DueDay)).ToList());
}

public sealed record WidgetCardRef(Guid Id, string Name, string Color);

public sealed record WidgetInvoiceResponse(
    string DueMonth,
    DateOnly ClosingDate,
    DateOnly DueDate,
    string Status,
    long TotalCents,
    string TotalText,
    long PlannedCents,
    string PlannedText,
    long? EstimateCents,
    long PaidCents,
    long RemainingCents,
    string RemainingText);

/// <summary>Total de uma fatura no gráfico do widget.</summary>
public sealed record WidgetHistoryResponse(string DueMonth, long TotalCents);

/// <summary>
/// Resposta de <c>GET /api/v1/widget/credit-cards/{id}/current-invoice[?invoice=current|last-unpaid]</c>; <c>History</c> = as
/// últimas faturas até a atual; <c>Shown</c> = a fatura mostrada (<c>current</c> ou <c>last_unpaid</c>);
/// <c>LastUnpaidMissing</c> = pediu a última não paga, mas não há fatura fechada em aberto (veio a atual).
/// </summary>
public sealed record WidgetCurrentInvoiceResponse(
    DateOnly Today,
    WidgetCardRef Card,
    WidgetInvoiceResponse Invoice,
    string AppPath,
    IReadOnlyList<WidgetHistoryResponse> History,
    string Shown,
    bool LastUnpaidMissing,
    PreferencesDto Preferences)
{
    /// <summary>Valor de <c>?invoice=</c>: vazio ou <c>current</c> = a atual; <c>last-unpaid</c> = a última não paga.</summary>
    public static WidgetInvoiceChoice ParseChoice(string? value) => value?.Trim().ToLowerInvariant() switch
    {
        null or "" or "current" => WidgetInvoiceChoice.Current,
        "last-unpaid" or "last_unpaid" => WidgetInvoiceChoice.LastUnpaid,
        _ => throw new DomainException(FinMy.Application.Cards.InvoiceErrors.Field(
            "widget.invoice.invalid", "invoice", "Use invoice=current ou invoice=last-unpaid.")),
    };

    public static WidgetCurrentInvoiceResponse From(WidgetInvoiceView v, PreferencesDto preferences) => new(
        v.Today,
        new WidgetCardRef(v.CardId, v.CardName, v.CardColor),
        new WidgetInvoiceResponse(
            v.DueMonth, v.ClosingDate, v.DueDate, v.Status,
            v.TotalCents, FinMy.Application.Cards.InvoiceErrors.FormatBrl(v.TotalCents, preferences.DecimalSeparator),
            v.PlannedCents, FinMy.Application.Cards.InvoiceErrors.FormatBrl(v.PlannedCents, preferences.DecimalSeparator),
            v.EstimateCents, v.PaidCents,
            v.RemainingCents, FinMy.Application.Cards.InvoiceErrors.FormatBrl(v.RemainingCents, preferences.DecimalSeparator)),
        $"/cartoes/{v.CardId}/faturas/{v.DueMonth}",
        v.History.Select(h => new WidgetHistoryResponse(h.DueMonth, h.TotalCents)).ToList(),
        v.Shown == WidgetInvoiceChoice.LastUnpaid ? "last_unpaid" : "current",
        v.LastUnpaidMissing,
        preferences);
}

/// <summary>Resposta de <c>GET /api/v1/widget/overview</c> (010): valores em centavos e já formatados.</summary>
public sealed record WidgetOverviewResponse(
    DateOnly Today,
    string Month,
    WidgetMoney PlannedIncome,
    WidgetMoney PlannedExpense,
    WidgetMoney PlannedFinal,
    WidgetMoney ActualIncome,
    WidgetMoney ActualExpense,
    WidgetMoney ActualFinal,
    WidgetMoney TotalBalance,
    WidgetPendingResponse Pending,
    IReadOnlyList<WidgetUpcomingResponse> Upcoming,
    IReadOnlyList<WidgetSettlementResponse> Settlements,
    string MonthPath,
    string SettlementsPath,
    PreferencesDto Preferences)
{
    public static WidgetOverviewResponse From(WidgetOverviewView v, PreferencesDto preferences)
    {
        ArgumentNullException.ThrowIfNull(v);
        ArgumentNullException.ThrowIfNull(preferences);
        WidgetMoney Of(long cents) => WidgetMoney.Of(cents, preferences.DecimalSeparator);
        return Build(v, Of, preferences);
    }

    private static WidgetOverviewResponse Build(WidgetOverviewView v, Func<long, WidgetMoney> money, PreferencesDto preferences) => new(
        v.Today,
        v.Month,
        money(v.Figures.PlannedIncomeCents),
        money(v.Figures.PlannedExpenseCents),
        money(v.Figures.PlannedFinalCents),
        money(v.Figures.ActualIncomeCents),
        money(v.Figures.ActualExpenseCents),
        money(v.Figures.ActualFinalCents),
        money(v.TotalBalanceCents),
        new WidgetPendingResponse(v.Pending.Count, money(v.Pending.ToReceiveCents), money(v.Pending.ToPayCents)),
        v.Upcoming.Select(u => new WidgetUpcomingResponse(u.Kind, u.Description, u.Date, money(u.AmountCents), u.Overdue, u.EntryId)).ToList(),
        v.Settlements.Select(s => new WidgetSettlementResponse(s.TagId, s.Name, s.Color, money(s.AmountCents))).ToList(),
        $"/mes/{v.Month}",
        $"/acertos/{v.Month}",
        preferences);
}

/// <summary>Valor em centavos com o texto formatado (o mesmo formato das telas, no separador decimal da pessoa).</summary>
public sealed record WidgetMoney(long Cents, string Text)
{
    public static WidgetMoney Of(long cents) => new(cents, FinMy.Application.Cards.InvoiceErrors.FormatBrl(cents));

    public static WidgetMoney Of(long cents, string decimalSeparator) =>
        new(cents, FinMy.Application.Cards.InvoiceErrors.FormatBrl(cents, decimalSeparator));
}

public sealed record WidgetPendingResponse(int Count, WidgetMoney ToReceive, WidgetMoney ToPay);

public sealed record WidgetUpcomingResponse(string Kind, string Description, DateOnly Date, WidgetMoney Amount, bool Overdue, Guid? EntryId);

public sealed record WidgetSettlementResponse(Guid TagId, string Name, string Color, WidgetMoney Amount);

/// <summary>Corpo de <c>POST /api/v1/widget/entries</c> (relógio, 010).</summary>
public sealed record WidgetCreateEntryRequest(string? Kind, string? Description, string? Amount);

/// <summary>Resposta do lançamento rápido do relógio.</summary>
public sealed record WidgetCreatedEntryResponse(Guid Id, string Kind, string Description, WidgetMoney Amount, DateOnly Date, string Status, string Wallet)
{
    public static WidgetCreatedEntryResponse From(WidgetCreatedEntry e) =>
        new(e.Id, e.Kind, e.Description, WidgetMoney.Of(e.AmountCents), e.Date, e.Status, e.WalletName);
}

/// <summary>Corpo de <c>POST /api/v1/widget/suggestions</c>: notificação de banco lida no celular (010).</summary>
public sealed record WidgetSuggestionRequest(
    string? Source, string? Bank, string? Kind, string? Description, long AmountCents, DateTimeOffset? OccurredAt,
    string? CardLast4, string? RawText, string? DedupeKey)
{
    public FinMy.Application.Suggestions.SubmitSuggestionInput ToInput() =>
        new(Source, Bank, Kind, Description, AmountCents, OccurredAt, CardLast4, RawText, DedupeKey);
}

/// <summary>Resposta de <c>GET /api/v1/widget/suggestions/{id}</c>: o que "Adicionar" vai gravar e onde (010).</summary>
public sealed record WidgetSuggestionPlanResponse(
    Guid Id, string Kind, string Description, WidgetMoney Amount, DateOnly Date, string Status, string TargetKind, Guid TargetId, string TargetName)
{
    public static WidgetSuggestionPlanResponse From(WidgetSuggestionPlan p) =>
        new(p.Id, p.Kind, p.Description, WidgetMoney.Of(p.AmountCents), p.Date, p.Status, p.TargetKind, p.TargetId, p.TargetName);
}

/// <summary>
/// Corpo (opcional) de <c>POST /api/v1/widget/suggestions/{id}/accept</c>: a descrição digitada na notificação; vazia ou
/// ausente mantém a da sugestão.
/// </summary>
public sealed record WidgetAcceptSuggestionRequest(string? Description);

/// <summary>Resposta de <c>POST /api/v1/widget/suggestions/{id}/accept</c>: o plano gravado e o id criado.</summary>
public sealed record WidgetAcceptedSuggestionResponse(
    Guid Id, string Kind, string Description, WidgetMoney Amount, DateOnly Date, string Status, string TargetKind, Guid TargetId, string TargetName, Guid LinkedId)
{
    public static WidgetAcceptedSuggestionResponse From(WidgetAcceptedSuggestion a) => new(
        a.Plan.Id, a.Plan.Kind, a.Plan.Description, WidgetMoney.Of(a.Plan.AmountCents), a.Plan.Date, a.Plan.Status,
        a.Plan.TargetKind, a.Plan.TargetId, a.Plan.TargetName, a.LinkedId);
}
