using FinMy.Application.Catalog;
using FinMy.Application.Categories;
using FinMy.Domain.Categories;

namespace FinMy.Api.Mcp;

/// <summary>Categoria pelo nome nas ferramentas de lançamento; ausente = a padrão do tipo.</summary>
public sealed class McpCategories(ListCategoriesHandler list)
{
    public async Task<Guid?> ResolveAsync(string? name, CategoryKind kind, string field, CancellationToken cancellationToken)
    {
        if (McpArgs.NullIfBlank(name) is not { } wanted)
        {
            return null;
        }

        var items = (await list.HandleAsync(null, cancellationToken)).Where(c => c.Kind == kind).Select(c => (c.Id, c.Name));
        return CatalogResolver.PickCategory(items, wanted, field);
    }
}
