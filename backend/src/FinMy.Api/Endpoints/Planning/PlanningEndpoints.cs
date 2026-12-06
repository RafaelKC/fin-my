using FinMy.Api.Idempotency;
using FinMy.Application.Calendar;
using FinMy.Application.Planning;
using FinMy.Domain.Entries;

namespace FinMy.Api.Endpoints.Planning;

public sealed record PlanningCellDto(string Month, long PlannedCents, int ItemCount, bool AllSettled, bool Editable, Guid? EntryId);

/// <param name="LatestDay">Número da regra de dia da linha: o dia (<c>fixed</c>) ou o N (<c>business_day</c>); 31 nas de último dia.</param>
/// <param name="LatestDayRule">Regra de dia tirada das datas da linha, usada nos meses novos.</param>
public sealed record PlanningRowDto(
    string Kind,
    string Key,
    string Description,
    Guid? LatestWalletId,
    int LatestDay,
    IReadOnlyList<Guid> LatestTagIds,
    IReadOnlyList<PlanningCellDto> Cells,
    string LatestDayRule);

/// <param name="PlannedItemsCents">Soma dos itens de crédito que ainda contam no Previsto (fatura não fechou); já inclusa em <c>PlannedCents</c>.</param>
public sealed record InvoiceCellDto(string Month, long PlannedCents, long TotalCents, long? EstimateCents, bool Editable, long PlannedItemsCents);

/// <param name="Month">Mês de vencimento da fatura em que o gasto é previsto.</param>
/// <param name="Active">A fatura ainda não fechou: o item conta no Previsto dela.</param>
public sealed record CardCellDto(string Month, long PlannedCents, int ItemCount, bool Active, bool Editable);

/// <summary>Linha de crédito (<c>kind = card</c>): gasto previsto num cartão, que conta na fatura dele.</summary>
public sealed record CardRowDto(
    string Kind, string Key, Guid CreditCardId, string CreditCardName, bool Archived, string Description, IReadOnlyList<CardCellDto> Cells);

public sealed record InvoiceRowDto(Guid CreditCardId, string CreditCardName, bool Archived, IReadOnlyList<InvoiceCellDto> Cells);

public sealed record PlanningTotalsMonthDto(string Month, long IncomeCents, long ExpenseCents, long ResultCents, long FinalBalanceCents);

public sealed record PlanningTotalsDto(IReadOnlyList<PlanningTotalsMonthDto> Months);

/// <summary>Resposta de <c>GET /years/{yyyy}/planning</c> (007 contracts/api.md).</summary>
public sealed record PlanningGridDto(
    int Year,
    DateOnly Today,
    IReadOnlyList<PlanningRowDto> IncomeRows,
    IReadOnlyList<PlanningRowDto> ExpenseRows,
    IReadOnlyList<InvoiceRowDto> InvoiceRows,
    IReadOnlyList<CardRowDto> CardRows,
    PlanningTotalsDto Totals)
{
    public static PlanningGridDto From(PlanningGridResult r) => new(
        r.Year,
        r.Today,
        r.IncomeRows.Select(From).ToList(),
        r.ExpenseRows.Select(From).ToList(),
        r.InvoiceRows.Select(From).ToList(),
        r.CardRows.Select(From).ToList(),
        TotalsOf(r.Totals));

    public static CardRowDto From(CardRow row) => new(
        "card",
        row.Key,
        row.CreditCardId,
        row.CreditCardName,
        row.Archived,
        row.Description,
        row.Cells.Select(c => new CardCellDto(c.Month.ToString(), c.PlannedCents, c.ItemCount, c.Active, true)).ToList());

    public static PlanningTotalsDto TotalsOf(IReadOnlyList<PlanningTotalsMonth> totals) =>
        new(totals.Select(t => new PlanningTotalsMonthDto(t.Month.ToString(), t.IncomeCents, t.ExpenseCents, t.ResultCents, t.FinalBalanceCents)).ToList());

    public static InvoiceRowDto From(InvoiceRow row) => new(
        row.CreditCardId,
        row.CreditCardName,
        row.Archived,
        row.Cells.Select(c => new InvoiceCellDto(c.Month.ToString(), c.PlannedCents, c.TotalCents, c.EstimateCents, true, c.PlannedItemsCents)).ToList());

    public static PlanningRowDto From(PlanningRow row) => new(
        row.Kind == EntryKind.Income ? "income" : "expense",
        row.Key,
        row.Description,
        row.LatestWalletId,
        row.LatestDay,
        row.LatestTagIds,
        row.Cells.Select(c => new PlanningCellDto(c.Month.ToString(), c.PlannedCents, c.ItemCount, c.AllSettled, c.Editable, c.EntryId)).ToList(),
        DayRuleInput.ToText(row.LatestDayRule));
}

/// <summary>Corpo de <c>PUT /years/{yyyy}/planning/cells</c> (007 research R3).</summary>
public sealed record PlanningCellRequest(
    string? Kind, string? Description, Guid? CreditCardId, string? Month, string? Value, Guid? WalletId, int? Day, string? DayRule = null);

/// <summary>Corpo de <c>POST /years/{yyyy}/planning/fill</c> (007 research R3).</summary>
public sealed record PlanningFillRequest(
    string? Kind, string? Description, Guid? CreditCardId, string? Amount, IReadOnlyList<string>? Months, Guid? WalletId, int? Day, string? DayRule = null);

/// <summary>
/// Resposta da edição de célula: a linha (<c>PlanningRow</c>, <c>InvoiceRow</c> ou <c>CardRow</c>) e os totais; <c>deletionBatchId</c>
/// só ao apagar. No crédito, <c>invoiceRow</c> traz a fatura do cartão, cujo Previsto mudou junto.
/// </summary>
public sealed record PlanningCellResponse(object Row, PlanningTotalsDto Totals, Guid? DeletionBatchId, InvoiceRowDto? InvoiceRow)
{
    public static PlanningCellResponse From(SetPlanningCellResult r) =>
        new(RowOf(r.Outcome), PlanningGridDto.TotalsOf(r.Outcome.Totals), r.DeletionBatchId, CardInvoiceOf(r.Outcome));

    public static object RowOf(PlanningRowOutcome o) =>
        o.CardRow is { } card ? PlanningGridDto.From(card)
        : o.Row is { } row ? PlanningGridDto.From(row)
        : PlanningGridDto.From(o.InvoiceRow!);

    /// <summary>A fatura que acompanha uma linha de crédito; <c>null</c> nas demais (a fatura já é a própria linha).</summary>
    public static InvoiceRowDto? CardInvoiceOf(PlanningRowOutcome o) =>
        o.CardRow is not null && o.InvoiceRow is { } invoice ? PlanningGridDto.From(invoice) : null;
}

public sealed record PlanningFillResponse(int Created, int Skipped, object Row, PlanningTotalsDto Totals, InvoiceRowDto? InvoiceRow)
{
    public static PlanningFillResponse From(FillPlanningMonthsResult r) =>
        new(r.Created, r.Skipped, PlanningCellResponse.RowOf(r.Outcome), PlanningGridDto.TotalsOf(r.Outcome.Totals), PlanningCellResponse.CardInvoiceOf(r.Outcome));
}

public sealed record CopyCandidateCellDto(string Month, long PlannedCents, int ItemCount);

public sealed record CopyCandidateRowDto(
    string Key, string Kind, string Description, Guid? SettlementTagId, string? SettlementTagName, IReadOnlyList<CopyCandidateCellDto> Cells);

public sealed record CopyEstimateMonthDto(string Month, long EstimateCents);

public sealed record CopyEstimateCardDto(Guid CreditCardId, string CreditCardName, IReadOnlyList<CopyEstimateMonthDto> Months);

/// <summary>Resposta de <c>GET /years/{yyyy}/planning/copy-candidates</c> (007 contracts/api.md).</summary>
public sealed record CopyCandidatesDto(IReadOnlyList<CopyCandidateRowDto> Rows, IReadOnlyList<CopyEstimateCardDto> Estimates)
{
    public static CopyCandidatesDto From(CopyCandidatesResult r) => new(
        r.Rows.Select(row => new CopyCandidateRowDto(
            row.Key,
            row.Kind == EntryKind.Income ? "income" : "expense",
            row.Description,
            row.SettlementTagId,
            row.SettlementTagName,
            row.Cells.Select(c => new CopyCandidateCellDto(c.Month.ToString(), c.PlannedCents, c.ItemCount)).ToList())).ToList(),
        r.Estimates.Select(card => new CopyEstimateCardDto(
            card.CreditCardId,
            card.CreditCardName,
            card.Months.Select(m => new CopyEstimateMonthDto(m.Month.ToString(), m.EstimateCents)).ToList())).ToList());
}

/// <summary>Corpo de <c>POST /years/{yyyy}/planning/copy</c> (007 research R4).</summary>
public sealed record PlanningCopyRequest(IReadOnlyList<string>? RowKeys, bool? CopyEstimates);

public sealed record PlanningCopyResponse(int Created, int Skipped);

/// <summary>Grade do ano (007 US1): <c>/api/v1/years/{yyyy}/planning</c> (leitura, edição de célula, preenchimento e cópia).</summary>
public sealed class PlanningEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/years").WithTags("planning").RequireAuthorization();

        group.MapGet("/{year}/planning", async (string year, GetPlanningGridHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(year, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(PlanningGridDto.From(result));
        });

        group.MapGet("/{year}/planning/copy-candidates", async (string year, GetPlanningCopyCandidatesHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(year, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(CopyCandidatesDto.From(result));
        });

        group.MapPost("/{year}/planning/copy", async (string year, PlanningCopyRequest body, CopyPlanningHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(new CopyPlanningCommand(year, body.RowKeys, body.CopyEstimates), cancellationToken);
            return Results.Ok(new PlanningCopyResponse(result.Created, result.Skipped));
        }).WithIdempotency();

        group.MapPut("/{year}/planning/cells", async (string year, PlanningCellRequest body, SetPlanningCellHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(
                new SetPlanningCellCommand(year, body.Kind, body.Description, body.CreditCardId, body.Month, body.Value, body.WalletId, body.Day, body.DayRule),
                cancellationToken);
            return Results.Ok(PlanningCellResponse.From(result));
        });

        group.MapPost("/{year}/planning/fill", async (string year, PlanningFillRequest body, FillPlanningMonthsHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(
                new FillPlanningMonthsCommand(year, body.Kind, body.Description, body.CreditCardId, body.Amount, body.Months, body.WalletId, body.Day, body.DayRule),
                cancellationToken);
            return Results.Ok(PlanningFillResponse.From(result));
        }).WithIdempotency();
    }
}
