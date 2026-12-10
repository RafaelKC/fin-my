using FinMy.Application.Abstractions;
using FinMy.Application.Categories;
using FinMy.Domain.Cards;
using FinMy.Domain.Categories;
using FinMy.Domain.Entries;
using FinMy.Domain.Recurrences;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FinMy.Infrastructure.Persistence;

internal sealed class CategoryStore(FinMyDbContext db) : ICategoryStore
{
    private const string VersionColumn = "xmin";

    public Task<Category?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        db.Set<Category>().FirstOrDefaultAsync(c => c.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Category>> ListEntitiesAsync(CancellationToken cancellationToken) =>
        await db.Set<Category>().ToListAsync(cancellationToken);

    public Task<Guid?> FindIdByNormalizedNameAsync(CategoryKind kind, string normalizedName, Guid? exceptId, CancellationToken cancellationToken) =>
        db.Set<Category>().Where(c => c.Kind == kind && c.NameNormalized == normalizedName && c.Id != exceptId)
            .Select(c => (Guid?)c.Id).FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<CategoryView>> ListAsync(bool includeArchived, CancellationToken cancellationToken)
    {
        var rows = await db.Set<Category>().AsNoTracking()
            .Where(c => includeArchived || c.ArchivedAt == null)
            .Select(c => new { Category = c, Version = EF.Property<uint>(c, VersionColumn) })
            .ToListAsync(cancellationToken);
        return rows
            .OrderBy(r => r.Category.Kind).ThenByDescending(r => r.Category.IsDefault).ThenBy(r => r.Category.NameNormalized, StringComparer.Ordinal)
            .Select(r => View(r.Category, r.Version)).ToList();
    }

    public async Task<CategoryView?> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        var row = await db.Set<Category>().AsNoTracking().Where(c => c.Id == id)
            .Select(c => new { Category = c, Version = EF.Property<uint>(c, VersionColumn) })
            .FirstOrDefaultAsync(cancellationToken);
        return row is null ? null : View(row.Category, row.Version);
    }

    public async Task ClearUsageAsync(Guid id, CancellationToken cancellationToken)
    {
        await db.Set<Entry>().Where(e => e.CategoryId == id).ExecuteUpdateAsync(s => s.SetProperty(e => e.CategoryId, (Guid?)null), cancellationToken);
        await db.Set<CardPurchase>().Where(p => p.CategoryId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.CategoryId, (Guid?)null), cancellationToken);
        await db.Set<Recurrence>().Where(r => r.CategoryId == id).ExecuteUpdateAsync(s => s.SetProperty(r => r.CategoryId, (Guid?)null), cancellationToken);
    }

    public void ExpectVersion(Category category, long version) =>
        db.Entry(category).Property<uint>(VersionColumn).OriginalValue = (uint)version;

    public void Add(Category category) => db.Set<Category>().Add(category);

    public void Remove(Category category) => db.Set<Category>().Remove(category);

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new Domain.Common.DomainException(CategoryErrors.ConcurrencyConflict);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new Domain.Common.DomainException(CategoryErrors.NameTaken);
        }
    }

    private static CategoryView View(Category c, uint version) =>
        new(c.Id, c.Name, c.Kind, c.Icon, c.Color, c.IsDefault, c.ArchivedAt is not null, version, c.MonthlyBudgetCents);
}
