using FinMy.Api.Composition;
using FinMy.Api.Endpoints.Auth;
using FinMy.Application.Profile;
using FinMy.Application.Widget;

namespace FinMy.Api.Endpoints.Widget;

/// <summary>
/// Rotas somente leitura do widget Android (009 contracts/api.md): só aceitam o token do cliente <c>finmy-android</c>
/// (recurso <c>&lt;APP_URL&gt;/api/v1/widget</c>, FR-004); o JWT do app e o token do Claude recebem 401.
/// </summary>
public sealed class WidgetEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup(AuthenticationSetup.WidgetPath).WithTags("widget").RequireAuthorization(AuthenticationSetup.WidgetResourcePolicy).ExcludeFromDescription();

        group.MapGet("/credit-cards", async (ListWidgetCardsHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(WidgetCardsResponse.From(await handler.HandleAsync(cancellationToken))));

        // `?invoice=last-unpaid`: a última fatura fechada ainda não paga (sem nenhuma, a atual); padrão `current`, a aberta.
        // Os textos de valor seguem o separador decimal da pessoa; `preferences` leva idioma e formatos para o app.
        group.MapGet("/credit-cards/{id:guid}/current-invoice", async (Guid id, string? invoice, GetWidgetCurrentInvoiceHandler handler, GetMeHandler me, CancellationToken cancellationToken) =>
        {
            var view = await handler.HandleAsync(id, WidgetCurrentInvoiceResponse.ParseChoice(invoice), cancellationToken);
            return Results.Ok(WidgetCurrentInvoiceResponse.From(view, await PreferencesAsync(me, cancellationToken)));
        });

        // Widgets "Mês atual", "Próximos vencimentos" e "Acertos" (010).
        group.MapGet("/overview", async (GetWidgetOverviewHandler handler, GetMeHandler me, CancellationToken cancellationToken) =>
        {
            var view = await handler.HandleAsync(cancellationToken);
            return Results.Ok(WidgetOverviewResponse.From(view, await PreferencesAsync(me, cancellationToken)));
        });

        // Escritas do token do app Android (010): lançamento rápido e marcar como pago/recebido (relógio) e as sugestões das notificações.
        group.MapPost("/entries", async (WidgetCreateEntryRequest body, CreateWidgetEntryHandler handler, CancellationToken cancellationToken) =>
        {
            var created = await handler.HandleAsync(body.Kind, body.Description, body.Amount, cancellationToken);
            return Results.Created($"/api/v1/entries/{created.Id}", WidgetCreatedEntryResponse.From(created));
        });
        // Notificações de banco lidas no celular (010) viram sugestões de lançamento.
        group.MapPost("/suggestions", async (WidgetSuggestionRequest body, FinMy.Application.Suggestions.SubmitSuggestionHandler handler, CancellationToken cancellationToken) =>
        {
            var (view, created) = await handler.HandleAsync(body.ToInput(), cancellationToken);
            var response = FinMy.Api.Endpoints.Suggestions.SuggestionResponse.From(view);
            return created ? Results.Created($"/api/v1/suggestions/{view.Id}", response) : Results.Ok(response);
        });
        // "Adicionar" na notificação da sugestão (010): plano para a confirmação, gravar sem abrir o app e descartar.
        group.MapGet("/suggestions/{id:guid}", async (Guid id, GetWidgetSuggestionHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(WidgetSuggestionPlanResponse.From(await handler.HandleAsync(id, cancellationToken))));
        // Corpo opcional: `{ "description": "..." }` vem do "Adicionar com descrição" (resposta digitada na notificação).
        group.MapPost("/suggestions/{id:guid}/accept", async (Guid id, WidgetAcceptSuggestionRequest? body, AcceptWidgetSuggestionHandler handler, CancellationToken cancellationToken) =>
        {
            var accepted = await handler.HandleAsync(id, body?.Description, cancellationToken);
            var path = accepted.Plan.TargetKind == "credit_card" ? $"/api/v1/card-purchases/{accepted.LinkedId}" : $"/api/v1/entries/{accepted.LinkedId}";
            return Results.Created(path, WidgetAcceptedSuggestionResponse.From(accepted));
        });
        group.MapPost("/suggestions/{id:guid}/dismiss", async (Guid id, DismissWidgetSuggestionHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, cancellationToken);
            return Results.NoContent();
        });
        group.MapPost("/entries/{id:guid}/settle", async (Guid id, SettleWidgetEntryHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, cancellationToken);
            return Results.NoContent();
        });
    }

    private static async Task<PreferencesDto> PreferencesAsync(GetMeHandler me, CancellationToken cancellationToken)
        => UserDto.From((await me.HandleAsync(cancellationToken)).User).Preferences;
}
