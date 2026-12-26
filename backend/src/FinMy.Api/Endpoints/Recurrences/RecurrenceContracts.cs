using System.Text.Json.Serialization;
using FinMy.Application.Calendar;
using FinMy.Application.Recurrences;

namespace FinMy.Api.Endpoints.Recurrences;

/// <summary>Corpo de <c>POST /recurrences</c> (<c>RecurrenceInput</c>); <c>amount</c> é texto (RT-05) e os meses são <c>AAAA-MM</c>.</summary>
public sealed record RecurrenceRequest(
    string? Kind,
    string? Description,
    string? Amount,
    int? DayOfMonth,
    Guid? WalletId,
    Guid? CreditCardId,
    IReadOnlyList<Guid>? TagIds,
    string? StartMonth,
    string? EndType,
    string? EndMonth,
    int? OccurrenceLimit,
    string? ReferenceMonthRule,
    Guid? CategoryId = null,
    string? DayRule = null,
    Guid? InvestmentId = null)
{
    public CreateRecurrenceCommand ToCreateCommand() => new(
        Kind, Description, Amount, DayOfMonth, WalletId, CreditCardId, TagIds, StartMonth, EndType, EndMonth, OccurrenceLimit, ReferenceMonthRule, CategoryId, DayRule, InvestmentId);
}

/// <summary>
/// Corpo de <c>PUT /recurrences/{id}</c>: o modelo completo + <c>fromMonth</c> (<c>AAAA-MM</c>, padrão o mês de hoje) + <c>version</c>.
/// O tipo pode trocar entre <c>income</c> e <c>expense</c> (vale das ocorrências elegíveis de <c>fromMonth</c> em diante); entre
/// carteira e cartão é recusado (<c>recurrence.kind_immutable</c>: use <c>POST /recurrences/{id}/convert</c>). O mês inicial não é
/// lido: ele nunca muda.
/// </summary>
public sealed record RecurrenceUpdateRequest(
    string? Kind,
    string? Description,
    string? Amount,
    int? DayOfMonth,
    Guid? WalletId,
    Guid? CreditCardId,
    IReadOnlyList<Guid>? TagIds,
    string? EndType,
    string? EndMonth,
    int? OccurrenceLimit,
    string? ReferenceMonthRule,
    string? FromMonth,
    long? Version,
    Guid? CategoryId = null,
    string? DayRule = null,
    Guid? InvestmentId = null)
{
    public UpdateRecurrenceCommand ToCommand(Guid id) => new(
        id, Kind, Description, Amount, DayOfMonth, WalletId, CreditCardId, TagIds, EndType, EndMonth, OccurrenceLimit, ReferenceMonthRule, FromMonth, Version, CategoryId, DayRule, InvestmentId);
}

/// <summary>Corpo de <c>POST /recurrences/from-item</c>: o lançamento a repetir (<c>type</c> <c>entry</c> ou <c>card_purchase</c>) e o término.</summary>
public sealed record RecurrenceFromItemRequest(string? Type, Guid? Id, string? EndType, string? EndMonth, int? OccurrenceLimit)
{
    public CreateRecurrenceFromItemCommand ToCommand() => new(Type, Id, EndType, EndMonth, OccurrenceLimit);
}

/// <summary>
/// Corpo de <c>POST /recurrences/{id}/convert</c>: o modelo da recorrência nova (como <c>POST /recurrences</c>, sem
/// <c>startMonth</c>) + <c>fromMonth</c> (<c>AAAA-MM</c>, padrão o mês de hoje) + <c>version</c> da atual.
/// </summary>
public sealed record RecurrenceConvertRequest(
    string? Kind,
    string? Description,
    string? Amount,
    int? DayOfMonth,
    Guid? WalletId,
    Guid? CreditCardId,
    IReadOnlyList<Guid>? TagIds,
    string? EndType,
    string? EndMonth,
    int? OccurrenceLimit,
    string? ReferenceMonthRule,
    string? FromMonth,
    long? Version,
    Guid? CategoryId = null,
    string? DayRule = null)
{
    public ConvertRecurrenceCommand ToCommand(Guid id) => new(
        id,
        new CreateRecurrenceCommand(
            Kind, Description, Amount, DayOfMonth, WalletId, CreditCardId, TagIds, FromMonth, EndType, EndMonth, OccurrenceLimit, ReferenceMonthRule, CategoryId, DayRule),
        FromMonth,
        Version);
}

/// <summary>Resposta de <c>POST /recurrences/{id}/convert</c>: a nova, a anterior encerrada (nula se foi excluída) e quantas ocorrências saíram.</summary>
public sealed record RecurrenceConvertResponse(RecurrenceResponse Recurrence, RecurrenceResponse? Previous, int DeletedCount);

/// <summary>Corpo de <c>POST /recurrences/{id}/end</c>.</summary>
public sealed record RecurrenceEndRequest(string? FromMonth);

/// <summary>Resposta de <c>POST /recurrences/{id}/end</c>.</summary>
public sealed record RecurrenceEndResponse(RecurrenceResponse Recurrence, int DeletedCount, Guid DeletionBatchId);

/// <summary>Resposta de <c>DELETE /recurrences/{id}</c>.</summary>
public sealed record RecurrenceDeleteResponse(int DeletedCount, int UnlinkedCount);

/// <summary>Recorrência na resposta (<c>Recurrence</c>); dinheiro em centavos.</summary>
public sealed record RecurrenceResponse(
    Guid Id,
    string Kind,
    string Description,
    long AmountCents,
    int DayOfMonth,
    Guid? WalletId,
    Guid? CreditCardId,
    IReadOnlyList<Guid> TagIds,
    string StartMonth,
    string EndType,
    string? EndMonth,
    int? OccurrenceLimit,
    string? ReferenceMonthRule,
    string? GeneratedUntilMonth,
    string Status,
    DateOnly? NextOccurrenceDate,
    bool NeedsReview,
    string? ReviewReason,
    long Version,
    Guid? CategoryId,
    string DayRule,
    Guid? InvestmentId = null)
{
    /// <summary>Quantas ocorrências a alteração alcançou; só vem na resposta de <c>PUT /recurrences/{id}</c>.</summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? AffectedCount { get; init; }

    public static RecurrenceResponse From(RecurrenceView r) => new(
        r.Id,
        RecurrenceInput.ToText(r.Kind),
        r.Description,
        r.AmountCents,
        r.DayOfMonth,
        r.WalletId,
        r.CreditCardId,
        r.TagIds,
        r.StartMonth.ToString(),
        RecurrenceInput.ToText(r.EndType),
        r.EndMonth?.ToString(),
        r.OccurrenceLimit,
        r.ReferenceMonthRule is { } rule ? RecurrenceInput.ToText(rule) : null,
        r.GeneratedUntilMonth?.ToString(),
        r.Status,
        r.NextOccurrenceDate,
        r.NeedsReview,
        r.ReviewReason,
        r.Version,
        r.CategoryId,
        DayRuleInput.ToText(r.DayRule),
        r.InvestmentId);
}

/// <summary>Resposta de <c>GET /recurrences</c>: itens e o total mensal previsto das ativas.</summary>
public sealed record RecurrenceListResponse(
    IReadOnlyList<RecurrenceResponse> Items, long MonthlyIncomeCents, long MonthlyExpenseCents, long MonthlyContributionCents = 0);
