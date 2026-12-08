using System.Security.Claims;
using FinMy.Api.Composition;
using FinMy.Api.Endpoints.Auth;
using FinMy.Application.Auth;
using FinMy.Application.OAuth;
using FinMy.Application.Profile;
using FinMy.Infrastructure.Auth;

namespace FinMy.Api.Endpoints.Profile;

/// <summary>Contexto e perfil (US2/US5): <c>GET /me</c>, <c>PATCH /me</c> (nome e preferências), <c>GET|PUT /me/pix</c>, <c>POST /me/password</c> e <c>PATCH /tenant</c> (contracts/openapi.yaml).</summary>
public sealed class MeEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1").WithTags("me").RequireAuthorization();

        group.MapGet("/me", async (GetMeHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new MeResponse(ToDto(result.User), ToDto(result.Tenant)));
        });

        group.MapPatch("/me", async (UpdateMeRequest body, UpdateMeHandler handler, CancellationToken cancellationToken) =>
        {
            var command = new UpdateMeCommand(body.Name, body.Language, body.DateFormat, body.DecimalSeparator);
            var result = await handler.HandleAsync(command, cancellationToken);
            return Results.Ok(new MeResponse(ToDto(result.User), ToDto(result.Tenant)));
        });

        // Pix das cobranças dos acertos: entra no QR Code e no "Pix copia e cola" do extrato da cobrança.
        group.MapGet("/me/pix", async (GetPixHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var pix = await handler.HandleAsync(cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new PixRequest(pix.Key, pix.Name, pix.City));
        });

        group.MapPut("/me/pix", async (PixRequest body, UpdatePixHandler handler, CancellationToken cancellationToken) =>
        {
            var pix = await handler.HandleAsync(new UpdatePixCommand(body.Key, body.Name, body.City), cancellationToken);
            return Results.Ok(new PixRequest(pix.Key, pix.Name, pix.City));
        });

        // A senha atual é conferida a cada pedido: o mesmo limite por IP do /auth contém tentativas com token roubado.
        group.MapPost("/me/password", async (ChangePasswordRequest body, ClaimsPrincipal user, ChangePasswordHandler handler, CancellationToken cancellationToken) =>
        {
            var sessionId = Guid.TryParse(user.FindFirst(TokenClaims.Session)?.Value, out var sid) ? sid : Guid.Empty;
            await handler.HandleAsync(new ChangePasswordCommand(body.CurrentPassword, body.NewPassword, sessionId), cancellationToken);
            return Results.NoContent();
        }).RequireRateLimiting(RateLimitPolicies.Auth);

        // Aplicativos conectados (008 FR-003): os conectores autorizados (Claude), com o último uso; desconectar encerra o acesso na hora.
        group.MapGet("/me/connected-apps", async (ListConnectedAppsHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var apps = await handler.HandleAsync(cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(apps.Select(a => new ConnectedAppResponse(a.Id, a.Name, a.ConnectedAt, a.LastUsedAt)));
        });

        group.MapDelete("/me/connected-apps/{id}", async (string id, DisconnectConnectedAppHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, cancellationToken);
            return Results.NoContent();
        });

        group.MapPatch("/tenant", async (RenameRequest body, RenameTenantHandler handler, CancellationToken cancellationToken) =>
        {
            var tenant = await handler.HandleAsync(new RenameTenantCommand(body.Name), cancellationToken);
            return Results.Ok(ToDto(tenant));
        });
    }

    private static UserDto ToDto(UserSummary user) => UserDto.From(user);

    private static TenantDto ToDto(TenantSummary tenant) => new(tenant.Id, tenant.Name, tenant.Role.ToString().ToLowerInvariant());
}
