using FinMy.Api.Endpoints.Transfers;
using FinMy.Api.Idempotency;
using FinMy.Application.Abstractions;
using FinMy.Application.Investments;
using FinMy.Domain.Common;

namespace FinMy.Api.Endpoints.Investments;

/// <summary>Investimentos e reservas (issue #287): <c>/api/v1/investments</c>.</summary>
public sealed class InvestmentEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/investments").WithTags("investments").RequireAuthorization();

        group.MapGet("/", async (string? archived, DateOnly? from, DateOnly? to, ListInvestmentsHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentListDto.Of(await handler.HandleAsync(archived, from, to, cancellationToken))));

        group.MapPost("/", async (InvestmentRequest body, CreateInvestmentHandler handler, CancellationToken cancellationToken) =>
        {
            var created = await handler.HandleAsync(body.ToInput(), cancellationToken);
            return Results.Created($"/api/v1/investments/{created.Id}", InvestmentDto.From(created));
        }).WithIdempotency();

        group.MapGet("/{id:guid}", async (Guid id, DateOnly? from, DateOnly? to, GetInvestmentHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentDetailDto.From(await handler.HandleAsync(id, from, to, cancellationToken))));

        group.MapPut("/{id:guid}", async (Guid id, InvestmentRequest body, UpdateInvestmentHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentDto.From(await handler.HandleAsync(id, body.ToInput(), body.Version, cancellationToken))));

        group.MapPost("/{id:guid}/archive", async (Guid id, ArchiveInvestmentHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentDto.From(await handler.HandleAsync(id, archive: true, cancellationToken))));

        group.MapPost("/{id:guid}/unarchive", async (Guid id, ArchiveInvestmentHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentDto.From(await handler.HandleAsync(id, archive: false, cancellationToken))));

        group.MapDelete("/{id:guid}", async (Guid id, DeleteInvestmentHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, cancellationToken);
            return Results.NoContent();
        });

        group.MapPost("/{id:guid}/contributions", async (Guid id, InvestmentFlowRequest body, AddInvestmentFlowHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentMovementResultDto.From(await handler.HandleAsync(id, contribution: true, body.ToInput(), cancellationToken))))
            .WithIdempotency();

        group.MapPost("/{id:guid}/withdrawals", async (Guid id, InvestmentFlowRequest body, AddInvestmentFlowHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentMovementResultDto.From(await handler.HandleAsync(id, contribution: false, body.ToInput(), cancellationToken))))
            .WithIdempotency();

        group.MapPost("/{id:guid}/valuations", async (Guid id, InvestmentValuationRequest body, AddInvestmentValuationHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentMovementResultDto.From(await handler.HandleAsync(id, body.ToInput(), cancellationToken))))
            .WithIdempotency();

        group.MapGet("/{id:guid}/valuation-preview", async (
            Guid id, string? balance, DateOnly? date, Guid? excludeMovementId, PreviewInvestmentValuationHandler handler, IClock clock, CancellationToken cancellationToken) =>
        {
            var (since, yield, cents) = await handler.HandleAsync(id, balance, date, excludeMovementId, clock.Today, cancellationToken);
            return Results.Ok(new InvestmentValuationPreviewDto(since, yield, cents));
        });

        group.MapPut("/{id:guid}/movements/{movementId:guid}", async (
            Guid id, Guid movementId, InvestmentMovementUpdateRequest body, UpdateInvestmentMovementHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentMovementResultDto.From(await handler.HandleAsync(id, movementId, body.ToInput(), cancellationToken))));

        group.MapPatch("/{id:guid}/movements/{movementId:guid}/status", async (
            Guid id, Guid movementId, InvestmentMovementStatusRequest body, SetInvestmentMovementStatusHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentMovementResultDto.From(await handler.HandleAsync(id, movementId, body.Status, body.Version, cancellationToken))));

        group.MapDelete("/{id:guid}/movements/{movementId:guid}", async (
            Guid id, Guid movementId, DeleteInvestmentMovementHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(new DeletionResponse(await handler.HandleAsync(id, movementId, cancellationToken))));

        group.MapPost("/{id:guid}/convert-entry", async (
            Guid id, ConvertEntryRequest body, ConvertToContributionHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentConversionDto.From(await handler.ConvertEntryAsync(id, Required(body.EntryId, "entryId"), cancellationToken))));

        group.MapPost("/{id:guid}/convert-recurrence", async (
            Guid id, ConvertRecurrenceToContributionRequest body, ConvertToContributionHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(InvestmentConversionDto.From(await handler.ConvertRecurrenceAsync(id, Required(body.RecurrenceId, "recurrenceId"), cancellationToken))));
    }

    private static Guid Required(Guid? id, string field) =>
        id is { } value && value != Guid.Empty
            ? value
            : throw new DomainException(InvestmentErrors.Field("validation_failed", field, "Informe o item a converter"));
}
