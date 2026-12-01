using FinMy.Api.Idempotency;
using FinMy.Application.Migration;

namespace FinMy.Api.Endpoints.Migration;

/// <summary>Importação em lote (migração de outro app): <c>POST /api/v1/imports/batch</c>. Mande um <c>Idempotency-Key</c> para poder repetir com segurança.</summary>
public sealed class ImportEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/imports").WithTags("imports").RequireAuthorization();

        group.MapPost("/batch", async (ImportBatchCommand body, ImportBatchHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(await handler.HandleAsync(body, cancellationToken))).WithIdempotency();
    }
}
