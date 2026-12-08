using FinMy.Api.Endpoints.Splits;
using FinMy.Api.Endpoints.Transfers;
using FinMy.Api.Idempotency;
using FinMy.Application.Abstractions;
using FinMy.Application.Entries;
using FinMy.Application.Splits;

namespace FinMy.Api.Endpoints.Entries;

/// <summary>
/// Entradas e Saídas (US2, US6.1, US6.2): <c>POST /entries</c>, <c>GET|PUT /entries/{id}</c>,
/// <c>PATCH /entries/{id}/status</c>, <c>DELETE /entries/{id}</c>, <c>POST /entries/{id}/duplicate</c>, <c>GET /entries/search</c> (US6.3–US6.5),
/// <c>GET /entries/suggestions</c>, <c>GET /entries/pending</c>, <c>POST /entries/bulk</c> e <c>POST /entries/split</c> (004 US4) (contracts/openapi.yaml).
/// </summary>
public sealed class EntryEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/entries").WithTags("entries").RequireAuthorization();

        group.MapPost("/", async (EntryCreateRequest body, CreateEntryHandler handler, CancellationToken cancellationToken) =>
        {
            var entry = await handler.HandleAsync(
                new CreateEntryCommand(body.Kind, body.Description, body.Amount, body.Date, body.WalletId, body.Status, body.ReferenceMonth, body.Notes, body.TagIds, body.CategoryId,
                    body.ChargedItems?.Select(i => new ChargedItemRef(i.Type ?? string.Empty, i.Id)).ToList()),
                cancellationToken);
            return Results.Created($"/api/v1/entries/{entry.Id}", EntryResponse.From(entry));
        }).WithIdempotency();

        group.MapPost("/split", async (EntrySplitRequest body, SplitEntryHandler handler, CancellationToken cancellationToken) =>
        {
            var entries = (await handler.HandleAsync(body.ToCommand(), body.Split?.ToCommand(), cancellationToken)).Select(EntryResponse.From).ToList();
            return Results.Created($"/api/v1/entries/{entries[0].Id}", entries);
        }).WithIdempotency();

        // Antes de "/{id}" só por clareza: o literal já vence o parâmetro, e o id exige GUID.
        group.MapGet("/suggestions", async (string? q, string? kind, SuggestEntriesHandler handler, CancellationToken cancellationToken) =>
        {
            var suggestions = await handler.HandleAsync(q, kind, cancellationToken);
            return Results.Ok(suggestions.Select(s => new EntrySuggestionResponse(s.Description, s.Uses, s.WalletId, s.CreditCardId, s.TagIds ?? [])));
        });

        group.MapGet("/pending", async (ListPendingEntriesHandler handler, CancellationToken cancellationToken) =>
            Results.Ok((await handler.HandleAsync(cancellationToken)).Select(EntryResponse.From)));

        group.MapPost("/bulk", async (EntryBulkRequest body, BulkEntriesHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(body.Ids, body.Action, cancellationToken);
            return Results.Ok(new EntryBulkResponse(result.Affected, result.DeletionBatchId));
        });

        group.MapGet("/search", async (
            string? q, string? kinds, string? walletIds, string? tagIds, string? status, DateOnly? from, DateOnly? to, string? cursor, int? limit,
            SearchLedgerHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(new SearchLedgerCommand(q, kinds, walletIds, status, from, to, cursor, limit, tagIds), cancellationToken);
            return Results.Ok(new LedgerSearchResponse(
                result.Items.Select(LedgerItemResponse.From).ToList(), result.TotalCents, result.TotalCount, result.NextCursor));
        });

        group.MapGet("/{id:guid}", async (Guid id, GetEntryHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(EntryResponse.From(await handler.HandleAsync(id, cancellationToken))));

        group.MapPut("/{id:guid}", async (Guid id, EntryUpdateRequest body, UpdateEntryHandler handler, CancellationToken cancellationToken) =>
        {
            var entry = await handler.HandleAsync(
                new UpdateEntryCommand(id, body.Kind, body.Description, body.Amount, body.Date, body.WalletId, body.Status, body.ReferenceMonth, body.Notes, body.Version, body.TagIds, body.CategoryId),
                cancellationToken);
            return Results.Ok(EntryResponse.From(entry));
        });

        group.MapPatch("/{id:guid}/status", async (Guid id, EntryStatusRequest body, ChangeEntryStatusHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(EntryResponse.From(await handler.HandleAsync(id, body.Status, cancellationToken))));

        group.MapDelete("/{id:guid}", async (Guid id, DeleteEntryHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(new DeletionResponse(await handler.HandleAsync(id, cancellationToken))));

        group.MapPost("/{id:guid}/duplicate", async (Guid id, EntryDuplicateRequest body, DuplicateEntryHandler handler, CancellationToken cancellationToken) =>
        {
            var entry = await handler.HandleAsync(id, body.Date, cancellationToken);
            return Results.Created($"/api/v1/entries/{entry.Id}", EntryResponse.From(entry));
        }).WithIdempotency();
    }
}
