using FinMy.Domain.Categories;

namespace FinMy.Application.Abstractions;

/// <summary>Categoria como a API devolve.</summary>
public sealed record CategoryView(Guid Id, string Name, CategoryKind Kind, string Icon, string Color, bool IsDefault, bool Archived, long Version, long? MonthlyBudgetCents = null);

/// <summary>Persistência de <see cref="Category"/>.</summary>
public interface ICategoryStore
{
    Task<Category?> FindAsync(Guid id, CancellationToken cancellationToken);

    Task<IReadOnlyList<Category>> ListEntitiesAsync(CancellationToken cancellationToken);

    Task<Guid?> FindIdByNormalizedNameAsync(CategoryKind kind, string normalizedName, Guid? exceptId, CancellationToken cancellationToken);

    Task<IReadOnlyList<CategoryView>> ListAsync(bool includeArchived, CancellationToken cancellationToken);

    Task<CategoryView?> GetAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Tira a categoria dos lançamentos, compras e recorrências (voltam para a padrão do tipo).</summary>
    Task ClearUsageAsync(Guid id, CancellationToken cancellationToken);

    void ExpectVersion(Category category, long version);

    void Add(Category category);

    void Remove(Category category);

    Task SaveAsync(CancellationToken cancellationToken);
}
