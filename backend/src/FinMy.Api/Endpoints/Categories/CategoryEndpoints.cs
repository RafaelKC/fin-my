using FinMy.Api.Idempotency;
using FinMy.Application.Abstractions;
using FinMy.Application.Categories;
using Microsoft.AspNetCore.Mvc;

namespace FinMy.Api.Endpoints.Categories;

/// <summary>Corpo de <c>POST</c> e <c>PUT /categories</c>. No PUT, o tipo é ignorado.</summary>
public sealed record CategoryRequest(string? Name, string? Kind, string? Icon, string? Color, long? Version)
{
    public CategoryInput ToInput() => new(Name, Kind, Icon, Color, Version);
}

/// <summary>Resposta <c>Category</c>.</summary>
public sealed record CategoryResponse(
    Guid Id, string Name, string Kind, string Icon, string Color, bool IsDefault, bool Archived, long Version, long? MonthlyBudgetCents)
{
    public static CategoryResponse From(CategoryView c) =>
        new(c.Id, c.Name, CategoryErrors.ToText(c.Kind), c.Icon, c.Color, c.IsDefault, c.Archived, c.Version, c.MonthlyBudgetCents);
}

/// <summary>Categorias: <c>/categories*</c>. Lançamento sem categoria conta como a padrão do tipo.</summary>
public sealed class CategoryEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/categories").WithTags("categories").RequireAuthorization();

        group.MapGet("/", async ([FromQuery] string? archived, ListCategoriesHandler handler, CancellationToken cancellationToken) =>
            Results.Ok((await handler.HandleAsync(archived, cancellationToken)).Select(CategoryResponse.From)));

        group.MapPost("/", async (CategoryRequest body, CreateCategoryHandler handler, CancellationToken cancellationToken) =>
        {
            var category = CategoryResponse.From(await handler.HandleAsync(body.ToInput(), cancellationToken));
            return Results.Created($"/api/v1/categories/{category.Id}", category);
        }).WithIdempotency();

        group.MapPut("/{id:guid}", async (Guid id, CategoryRequest body, UpdateCategoryHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(CategoryResponse.From(await handler.HandleAsync(id, body.ToInput(), cancellationToken))));

        group.MapDelete("/{id:guid}", async (Guid id, DeleteCategoryHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, cancellationToken);
            return Results.NoContent();
        });

        group.MapPost("/{id:guid}/archive", async (Guid id, ArchiveCategoryHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(CategoryResponse.From(await handler.HandleAsync(id, archive: true, cancellationToken))));

        group.MapPost("/{id:guid}/unarchive", async (Guid id, ArchiveCategoryHandler handler, CancellationToken cancellationToken) =>
            Results.Ok(CategoryResponse.From(await handler.HandleAsync(id, archive: false, cancellationToken))));
    }
}
