using FinMy.Application.Abstractions;
using FinMy.Domain.Settlements;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Persistence;

public sealed class StatementLinkStore(FinMyDbContext db) : IStatementLinkStore
{
    public async Task<IReadOnlyList<StatementLink>> ListUnrevokedAsync(Guid tenantId, Guid tagId, CancellationToken cancellationToken) =>
        await db.Set<StatementLink>().Where(l => l.TenantId == tenantId && l.TagId == tagId && l.RevokedAt == null).ToListAsync(cancellationToken);

    public Task<StatementLink?> FindByHashAsync(string tokenHash, CancellationToken cancellationToken) =>
        db.Set<StatementLink>().AsNoTracking().SingleOrDefaultAsync(l => l.TokenHash == tokenHash, cancellationToken);

    public void Add(StatementLink link) => db.Set<StatementLink>().Add(link);

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);
}
