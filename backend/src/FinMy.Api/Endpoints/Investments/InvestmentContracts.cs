using FinMy.Application.Entries;
using FinMy.Application.Investments;
using FinMy.Domain.Investments;

namespace FinMy.Api.Endpoints.Investments;

/// <summary>Corpo de <c>POST /investments</c> e <c>PUT /investments/{id}</c> (com <c>version</c>); valores são texto (RT-05).</summary>
public sealed record InvestmentRequest(
    string? Name,
    string? Type,
    string? Color,
    string? Bank,
    string? InitialBalance,
    DateOnly? InitialBalanceDate,
    string? GoalAmount,
    DateOnly? GoalDate,
    long? Version = null)
{
    internal InvestmentInput ToInput() => new(Name, Type, Color, Bank, InitialBalance, InitialBalanceDate, GoalAmount, GoalDate);
}

/// <summary>Rendimento de um período: valores conhecidos usados ("valor de dd/mm"), aportes, saques, rendimento e rentabilidade.</summary>
/// <param name="Rate">Fração (0,0103 = 1,03%); <c>null</c> = base zero ou negativa ("—").</param>
public sealed record InvestmentPeriodDto(
    DateOnly From,
    DateOnly To,
    DateOnly StartDate,
    long StartBalanceCents,
    DateOnly EndDate,
    long EndBalanceCents,
    long ContributionsCents,
    long WithdrawalsCents,
    long YieldCents,
    decimal? Rate)
{
    internal static InvestmentPeriodDto Of(DateOnly from, DateOnly to, InvestmentPeriodResult r) => new(
        from, to, r.StartDate, r.StartBalanceCents, r.EndDate, r.EndBalanceCents, r.ContributionsCents, r.WithdrawalsCents, r.YieldCents, r.Rate);
}

/// <summary>Item de investimento na resposta.</summary>
public sealed record InvestmentDto(
    Guid Id,
    string Name,
    string Type,
    string Color,
    string? Bank,
    long InitialBalanceCents,
    DateOnly InitialBalanceDate,
    long BalanceCents,
    long PlannedBalanceCents,
    long InvestedCents,
    DateOnly? LastValuationDate,
    long? GoalCents,
    DateOnly? GoalDate,
    bool Archived,
    long Version,
    InvestmentPeriodDto Period)
{
    internal static InvestmentDto From(DateOnly from, DateOnly to, InvestmentItemView v) => new(
        v.Id, v.Name, InvestmentViewBuilder.TypeText(v.Type), v.Color, v.Bank, v.InitialBalanceCents, v.InitialBalanceDate, v.BalanceCents,
        v.PlannedBalanceCents, v.InvestedCents, v.LastValuationDate, v.GoalCents, v.GoalDate, v.Archived, v.Version,
        InvestmentPeriodDto.Of(from, to, v.Period));

    internal static InvestmentDto From(InvestmentItemView v) => From(v.Period.StartDate, v.Period.EndDate, v);
}

/// <summary>Resposta de <c>GET /investments</c>.</summary>
public sealed record InvestmentListDto(DateOnly From, DateOnly To, long SavedCents, long YieldCents, IReadOnlyList<InvestmentDto> Items)
{
    internal static InvestmentListDto Of(InvestmentListView v) =>
        new(v.From, v.To, v.SavedCents, v.YieldCents, v.Items.Select(i => InvestmentDto.From(v.From, v.To, i)).ToList());
}

/// <summary>Linha do extrato do item.</summary>
public sealed record InvestmentMovementDto(
    Guid Id,
    string Source,
    string Kind,
    long AmountCents,
    DateOnly Date,
    string Status,
    Guid? WalletId,
    string? Description,
    string? Notes,
    long? YieldCents,
    Guid? RecurrenceId,
    DateTimeOffset CreatedAt,
    string CreatedVia,
    long Version)
{
    internal static InvestmentMovementDto From(InvestmentStatementItem s) => new(
        s.Id, s.Source, s.Kind, s.AmountCents, s.Date, EntryInput.ToText(s.Status), s.WalletId, s.Description, s.Notes, s.YieldCents,
        s.RecurrenceId, s.CreatedAt, ChannelText.Of(s.CreatedVia), s.Version);
}

/// <summary>Ponto do gráfico: saldo e total aportado.</summary>
public sealed record InvestmentSeriesPointDto(DateOnly Date, long BalanceCents, long InvestedCents);

/// <summary>Resposta de <c>GET /investments/{id}</c>.</summary>
public sealed record InvestmentDetailDto(
    InvestmentDto Investment,
    IReadOnlyList<InvestmentSeriesPointDto> Series,
    IReadOnlyList<InvestmentMovementDto> Movements)
{
    internal static InvestmentDetailDto From(InvestmentDetailView v) => new(
        InvestmentDto.From(v.From, v.To, v.Item),
        v.Series.Select(p => new InvestmentSeriesPointDto(p.Date, p.BalanceCents, p.InvestedCents)).ToList(),
        v.Statement.Select(InvestmentMovementDto.From).ToList());
}

/// <summary>Corpo de <c>POST /investments/{id}/contributions</c> e <c>/withdrawals</c>.</summary>
public sealed record InvestmentFlowRequest(string? Amount, DateOnly? Date, Guid? WalletId, string? Status, string? Description, string? Notes)
{
    internal InvestmentFlowInput ToInput() => new(Amount, Date, WalletId, Status, Description, Notes);
}

/// <summary>Corpo de <c>POST /investments/{id}/valuations</c>: quanto o item tem agora.</summary>
public sealed record InvestmentValuationRequest(string? Balance, DateOnly? Date, string? Notes)
{
    internal InvestmentValuationInput ToInput() => new(Balance, Date, Notes);
}

/// <summary>Corpo de <c>PUT /investments/{id}/movements/{movementId}</c>.</summary>
public sealed record InvestmentMovementUpdateRequest(string? Amount, DateOnly? Date, Guid? WalletId, string? Description, string? Notes, long? Version)
{
    internal UpdateInvestmentMovementInput ToInput() => new(Amount, Date, WalletId, Description, Notes, Version);
}

/// <summary>Corpo de <c>PATCH /investments/{id}/movements/{movementId}/status</c>.</summary>
public sealed record InvestmentMovementStatusRequest(string? Status, long? Version);

/// <summary>Movimento criado/alterado e o item recalculado.</summary>
public sealed record InvestmentMovementResultDto(InvestmentMovementDto Movement, InvestmentDto Investment)
{
    internal static InvestmentMovementResultDto From(InvestmentMovementResult r) =>
        new(InvestmentMovementDto.From(r.Movement), InvestmentDto.From(r.Investment));
}

/// <summary>Resposta de <c>GET /investments/{id}/valuation-preview</c>: "Rendeu R$ X desde dd/mm".</summary>
public sealed record InvestmentValuationPreviewDto(DateOnly Since, long YieldCents, long BalanceCents);

/// <summary>Corpo de <c>POST /investments/{id}/convert-entry</c>.</summary>
public sealed record ConvertEntryRequest(Guid? EntryId);

/// <summary>Corpo de <c>POST /investments/{id}/convert-recurrence</c>.</summary>
public sealed record ConvertRecurrenceToContributionRequest(Guid? RecurrenceId);

/// <summary>Resposta das conversões.</summary>
public sealed record InvestmentConversionDto(int ConvertedCount, InvestmentDto Investment, Guid? RecurrenceId)
{
    internal static InvestmentConversionDto From(InvestmentConversionResult r) => new(r.ConvertedCount, InvestmentDto.From(r.Investment), r.RecurrenceId);
}
