using FinMy.Application.Abstractions;
using FinMy.Application.Settlements;

namespace FinMy.Api.Endpoints.Settlements;

/// <summary>Linha de acerto (contracts/openapi.yaml <c>/settlements/{month}</c>); dinheiro em centavos.</summary>
public sealed record SettlementRowResponse(
    Guid TagId,
    string TagName,
    string TagColor,
    bool Archived,
    long SpentCents,
    long ChargedCents,
    long ReceivedCents,
    long ToChargeCents,
    long ToReceiveCents,
    long AccumulatedCents)
{
    public static SettlementRowResponse From(SettlementRow row) => new(
        row.TagId,
        row.TagName,
        row.TagColor,
        row.Archived,
        row.Figures.SpentCents,
        row.Figures.ChargedCents,
        row.Figures.ReceivedCents,
        row.Figures.ToChargeCents,
        row.Figures.ToReceiveCents,
        row.Figures.AccumulatedToReceiveCents);
}

/// <summary>Lançamento que compõe um número dos acertos; <c>group</c> é <c>spent</c> ou <c>charged</c>.</summary>
public sealed record SettlementItemResponse(
    string Group, string Type, Guid Id, string Description, DateOnly Date, long SignedCents, bool? Received, Guid? CreditCardId)
{
    public static SettlementItemResponse From(SettlementItem item) => new(
        item.Group == SettlementGroup.Spent ? "spent" : "charged",
        item.Type,
        item.Id,
        item.Description,
        item.Date,
        item.SignedCents,
        item.Received,
        item.CreditCardId);
}

/// <summary>Gasto ainda não cobrado que o "Gerar cobrança" oferece; <c>month</c> é o mês em que ele conta nos acertos.</summary>
public sealed record PendingChargeItemResponse(
    string Type, Guid Id, string Description, DateOnly Date, string Month, long SignedCents, Guid? CreditCardId)
{
    public static PendingChargeItemResponse From(PendingChargeItem item) => new(
        item.Type, item.Id, item.Description, item.Date, item.Month.ToString(), item.SignedCents, item.CreditCardId);
}

/// <summary>Corpo de <c>POST /settlements/tags/{tagId}/settled-items</c>; <c>settled</c> ausente = <c>true</c>.</summary>
public sealed record SettledItemsRequest(IReadOnlyList<SettledItemRequest>? Items, bool? Settled);

/// <summary>Gasto marcado como "já acertado" (<c>type</c>: <c>expense</c> ou <c>card_purchase</c>).</summary>
public sealed record SettledItemRequest(string? Type, Guid Id);

/// <summary>Acertos por Tag de acerto (004 US2): <c>/settlements/*</c> de contracts/openapi.yaml.</summary>
public sealed class SettlementEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/settlements").WithTags("settlements").RequireAuthorization();

        group.MapGet("/{month}", async (string month, GetSettlementsHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var rows = await handler.HandleAsync(month, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(rows.Select(SettlementRowResponse.From));
        });

        group.MapGet("/{month}/tags/{tagId:guid}/items", async (string month, Guid tagId, GetSettlementItemsHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var items = await handler.HandleAsync(month, tagId, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(items.Select(SettlementItemResponse.From));
        });

        group.MapGet("/{month}/tags/{tagId:guid}/pending", async (string month, Guid tagId, GetPendingChargeItemsHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var items = await handler.HandleAsync(month, tagId, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(items.Select(PendingChargeItemResponse.From));
        });

        // Link do extrato (página só de leitura, sem conta): criar (revoga o anterior), ver o ativo e revogar.
        group.MapPost("/tags/{tagId:guid}/statement-link", async (Guid tagId, CreateStatementLinkHandler handler, CancellationToken cancellationToken) =>
        {
            var created = await handler.HandleAsync(tagId, cancellationToken);
            return Results.Ok(new { token = created.Token, expiresAt = created.ExpiresAt });
        });

        group.MapGet("/tags/{tagId:guid}/statement-link", async (Guid tagId, GetStatementLinkHandler handler, CancellationToken cancellationToken) =>
        {
            var status = await handler.HandleAsync(tagId, cancellationToken);
            return Results.Ok(new { active = status is not null, createdAt = status?.CreatedAt, expiresAt = status?.ExpiresAt });
        });

        group.MapDelete("/tags/{tagId:guid}/statement-link", async (Guid tagId, RevokeStatementLinkHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(tagId, cancellationToken);
            return Results.NoContent();
        });

        group.MapPost("/tags/{tagId:guid}/settled-items", async (Guid tagId, SettledItemsRequest body, MarkSettledItemsHandler handler, CancellationToken cancellationToken) =>
        {
            var items = body.Items?.Select(i => new ChargedItemRef(i.Type ?? string.Empty, i.Id)).ToList();
            var affected = await handler.HandleAsync(tagId, new MarkSettledItemsCommand(items, body.Settled ?? true), cancellationToken);
            return Results.Ok(new { affected });
        });
    }
}
