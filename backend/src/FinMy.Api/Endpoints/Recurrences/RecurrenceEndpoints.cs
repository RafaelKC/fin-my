using FinMy.Api.Idempotency;
using FinMy.Application.Recurrences;

namespace FinMy.Api.Endpoints.Recurrences;

/// <summary>Recorrências (005 US1): <c>/recurrences</c>: listar, criar, criar a partir de um lançamento, obter, alterar a partir de um mês, converter (carteira ↔ cartão), encerrar e excluir (specs/005 contracts/api.md).</summary>
public sealed class RecurrenceEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/recurrences").WithTags("recurrences").RequireAuthorization();

        group.MapGet("/", async (string? status, ListRecurrencesHandler handler, CancellationToken cancellationToken) =>
        {
            var list = await handler.HandleAsync(status, cancellationToken);
            return Results.Ok(new RecurrenceListResponse(
                list.Items.Select(RecurrenceResponse.From).ToList(), list.MonthlyIncomeCents, list.MonthlyExpenseCents, list.MonthlyContributionCents));
        });

        group.MapPost("/", async (RecurrenceRequest body, CreateRecurrenceHandler handler, CancellationToken cancellationToken) =>
        {
            var recurrence = RecurrenceResponse.From(await handler.HandleAsync(body.ToCreateCommand(), cancellationToken));
            return Results.Created($"/api/v1/recurrences/{recurrence.Id}", recurrence);
        }).WithIdempotency();

        group.MapPost("/from-item", async (RecurrenceFromItemRequest body, CreateRecurrenceFromItemHandler handler, CancellationToken cancellationToken) =>
        {
            var recurrence = RecurrenceResponse.From(await handler.HandleAsync(body.ToCommand(), cancellationToken));
            return Results.Created($"/api/v1/recurrences/{recurrence.Id}", recurrence);
        }).WithIdempotency();

        group.MapGet("/{id:guid}", async (Guid id, GetRecurrenceHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(RecurrenceResponse.From(await handler.HandleAsync(id, cancellationToken))));

        group.MapPut("/{id:guid}", async (Guid id, RecurrenceUpdateRequest body, UpdateRecurrenceHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(body.ToCommand(id), cancellationToken);
            return Results.Ok(RecurrenceResponse.From(result.Recurrence) with { AffectedCount = result.AffectedCount });
        });

        group.MapPost("/{id:guid}/convert", async (Guid id, RecurrenceConvertRequest body, ConvertRecurrenceHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(body.ToCommand(id), cancellationToken);
            var recurrence = RecurrenceResponse.From(result.Recurrence);
            return Results.Created(
                $"/api/v1/recurrences/{recurrence.Id}",
                new RecurrenceConvertResponse(recurrence, result.Previous is { } previous ? RecurrenceResponse.From(previous) : null, result.DeletedCount));
        }).WithIdempotency();

        group.MapPost("/{id:guid}/end", async (Guid id, RecurrenceEndRequest body, EndRecurrenceHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(new EndRecurrenceCommand(id, body.FromMonth), cancellationToken);
            return Results.Ok(new RecurrenceEndResponse(RecurrenceResponse.From(result.Recurrence), result.DeletedCount, result.DeletionBatchId));
        });

        group.MapDelete("/{id:guid}", async (Guid id, DeleteRecurrenceHandler handler, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(id, cancellationToken);
            return Results.Ok(new RecurrenceDeleteResponse(result.DeletedCount, result.UnlinkedCount));
        });
    }
}
