using FinMy.Application.Abstractions;
using FinMy.Domain.Categories;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Categories;

/// <summary>Campos de <c>POST /categories</c> e <c>PUT /categories/{id}</c>.</summary>
public sealed record CategoryInput(string? Name, string? Kind, string? Icon, string? Color, long? Version = null);

public static class CategoryErrors
{
    public static readonly DomainError NotFound = new("not_found", "Categoria não encontrada.", DomainErrorKind.NotFound);

    public static readonly DomainError NameTaken = new("category.name_taken", "Já existe uma categoria com esse nome.", DomainErrorKind.Conflict);

    public static readonly DomainError ConcurrencyConflict = new(
        "concurrency_conflict", "Esta categoria foi alterada em outro aparelho. Recarregue.", DomainErrorKind.Conflict);

    public static readonly DomainError DefaultLocked = Invalid("category.default_locked", "id", "As categorias padrão não podem ser excluídas.");

    public static readonly DomainError KindMismatch = Invalid(
        "category.kind_mismatch", "categoryId", "Escolha uma categoria do mesmo tipo do lançamento (entrada ou saída).");

    public static readonly DomainError Archived = Invalid("category.archived", "categoryId", "Esta categoria está arquivada.");

    public static readonly DomainError InvalidKind = Invalid("category.kind_invalid", "kind", "Use income (entrada) ou expense (saída).");

    public static DomainError Invalid(string code, string field, string message) =>
        new(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] });

    public static CategoryKind ParseKind(string? kind) => kind?.Trim().ToLowerInvariant() switch
    {
        "income" => CategoryKind.Income,
        "expense" => CategoryKind.Expense,
        _ => throw new DomainException(InvalidKind),
    };

    public static string ToText(CategoryKind kind) => kind == CategoryKind.Income ? "income" : "expense";
}

/// <summary>Garante as categorias padrão do Espaço ("Entrada" e "Saída") e valida a categoria escolhida num lançamento.</summary>
public sealed class CategoryDefaultsHandler(ICategoryStore store)
{
    public async Task EnsureAsync(CancellationToken cancellationToken)
    {
        var all = await store.ListEntitiesAsync(cancellationToken);
        var changed = false;
        foreach (var kind in new[] { CategoryKind.Income, CategoryKind.Expense })
        {
            if (!all.Any(c => c.IsDefault && c.Kind == kind))
            {
                store.Add(Category.CreateDefault(kind));
                changed = true;
            }
        }

        if (changed)
        {
            await store.SaveAsync(cancellationToken);
        }
    }

    /// <summary>Mantém a categoria atual se ela ainda serve para o tipo; senão volta para a padrão (nula).</summary>
    public async Task<Guid?> KeepAsync(Guid? currentId, CategoryKind kind, CancellationToken cancellationToken)
    {
        if (currentId is not { } id)
        {
            return null;
        }

        var category = await store.FindAsync(id, cancellationToken);
        return category is not null && category.Kind == kind ? id : null;
    }

    public static CategoryKind KindOf(Domain.Entries.EntryKind kind) =>
        kind == Domain.Entries.EntryKind.Income ? CategoryKind.Income : CategoryKind.Expense;

    /// <summary>Confere que a categoria existe, está ativa e é do tipo certo; nula passa (vale a padrão).</summary>
    public async Task<Guid?> ValidateAsync(Guid? categoryId, CategoryKind kind, CancellationToken cancellationToken)
    {
        if (categoryId is not { } id)
        {
            return null;
        }

        var category = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
        if (category.Kind != kind)
        {
            throw new DomainException(CategoryErrors.KindMismatch);
        }

        if (category.IsArchived)
        {
            throw new DomainException(CategoryErrors.Archived);
        }

        return category.IsDefault ? null : category.Id;
    }
}

public sealed class ListCategoriesHandler(ICategoryStore store, CategoryDefaultsHandler defaults)
{
    public async Task<IReadOnlyList<CategoryView>> HandleAsync(string? archived, CancellationToken cancellationToken)
    {
        await defaults.EnsureAsync(cancellationToken);
        var all = await store.ListAsync(includeArchived: archived is "true" or "all", cancellationToken);
        return archived == "true" ? all.Where(c => c.Archived).ToList() : all;
    }
}

public sealed class CreateCategoryHandler(ICategoryStore store, CategoryDefaultsHandler defaults)
{
    public async Task<CategoryView> HandleAsync(CategoryInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);
        await defaults.EnsureAsync(cancellationToken);
        var kind = CategoryErrors.ParseKind(input.Kind);
        var category = Category.Create(input.Name ?? string.Empty, kind, input.Icon ?? "tag", string.IsNullOrWhiteSpace(input.Color) ? "#607D8B" : input.Color);
        if (await store.FindIdByNormalizedNameAsync(kind, category.NameNormalized, null, cancellationToken) is not null)
        {
            throw new DomainException(CategoryErrors.NameTaken);
        }

        store.Add(category);
        await store.SaveAsync(cancellationToken);
        return await store.GetAsync(category.Id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
    }
}

/// <summary>Edita nome, ícone e cor (o tipo não muda).</summary>
public sealed class UpdateCategoryHandler(ICategoryStore store)
{
    public async Task<CategoryView> HandleAsync(Guid id, CategoryInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);
        var category = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
        if (input.Version is { } version)
        {
            store.ExpectVersion(category, version);
        }

        if (input.Name is not null)
        {
            category.Rename(input.Name);
            if (await store.FindIdByNormalizedNameAsync(category.Kind, category.NameNormalized, category.Id, cancellationToken) is not null)
            {
                throw new DomainException(CategoryErrors.NameTaken);
            }
        }

        if (input.Icon is not null)
        {
            category.ChangeIcon(input.Icon);
        }

        if (input.Color is not null)
        {
            category.ChangeColor(input.Color);
        }

        await store.SaveAsync(cancellationToken);
        return await store.GetAsync(category.Id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
    }
}

/// <summary>Exclui; os lançamentos com ela voltam para a categoria padrão do tipo.</summary>
public sealed class DeleteCategoryHandler(ICategoryStore store)
{
    public async Task HandleAsync(Guid id, CancellationToken cancellationToken)
    {
        var category = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
        if (category.IsDefault)
        {
            throw new DomainException(CategoryErrors.DefaultLocked);
        }

        await store.ClearUsageAsync(id, cancellationToken);
        store.Remove(category);
        await store.SaveAsync(cancellationToken);
    }
}

public sealed class ArchiveCategoryHandler(ICategoryStore store, IClock clock)
{
    public async Task<CategoryView> HandleAsync(Guid id, bool archive, CancellationToken cancellationToken)
    {
        var category = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
        if (archive)
        {
            category.Archive(clock.UtcNow);
        }
        else
        {
            category.Unarchive();
        }

        await store.SaveAsync(cancellationToken);
        return await store.GetAsync(category.Id, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
    }
}
