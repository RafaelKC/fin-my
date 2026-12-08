using FinMy.Application.Abstractions;
using FinMy.Application.Auth;
using FinMy.Application.Profile;
using FinMy.Domain.Identity;
using FinMy.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Auth;

/// <summary>Grava as alterações de perfil: nome do usuário, senha e nome do Espaço.</summary>
public sealed class ProfileStore(FinMyDbContext db) : IProfileStore
{
    public async Task<MeResult?> GetAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(u => u.Id == userId, cancellationToken);
        return user is null ? null : await WithTenantAsync(user, cancellationToken);
    }

    public async Task<MeResult?> UpdateUserAsync(
        Guid userId, string? name, Func<UserPreferences, UserPreferences> preferences, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(preferences);
        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user is null)
        {
            return null;
        }

        if (name is not null)
        {
            user.Rename(name, now);
        }

        var next = preferences(user.Preferences);
        if (next != user.Preferences)
        {
            user.ChangePreferences(next, now);
        }

        await db.SaveChangesAsync(cancellationToken);

        return await WithTenantAsync(user, cancellationToken);
    }

    private async Task<MeResult?> WithTenantAsync(User user, CancellationToken cancellationToken)
    {
        var tenant = await db.Set<TenantMember>()
            .AsNoTracking()
            .Where(m => m.UserId == user.Id)
            .Join(db.Set<Tenant>().AsNoTracking(), m => m.TenantId, t => t.Id, (m, t) => new TenantSummary(t.Id, t.Name, m.Role))
            .SingleOrDefaultAsync(cancellationToken);

        return tenant is null ? null : new MeResult(UserSummary.From(user), tenant);
    }

    public Task<PixSettings?> GetPixAsync(Guid userId, CancellationToken cancellationToken)
        => db.Set<User>().AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new PixSettings(u.PixKey, u.PixName, u.PixCity))
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<PixSettings?> UpdatePixAsync(Guid userId, PixSettings pix, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(pix);
        var user = await db.Set<User>().SingleOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user is null)
        {
            return null;
        }

        user.ChangePix(pix.Key, pix.Name, pix.City, now);
        await db.SaveChangesAsync(cancellationToken);
        return new PixSettings(user.PixKey, user.PixName, user.PixCity);
    }

    public Task<string?> GetPasswordHashAsync(Guid userId, CancellationToken cancellationToken)
        => db.Set<User>().AsNoTracking().Where(u => u.Id == userId).Select(u => (string?)u.PasswordHash).SingleOrDefaultAsync(cancellationToken);

    public async Task ChangePasswordAsync(Guid userId, string newPasswordHash, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var user = await db.Set<User>().SingleAsync(u => u.Id == userId, cancellationToken);
        user.ChangePassword(newPasswordHash, now);
        await db.SaveChangesAsync(cancellationToken);
    }

    public async Task<TenantSummary?> RenameTenantAsync(Guid tenantId, Guid userId, string name, CancellationToken cancellationToken)
    {
        var member = await db.Set<TenantMember>().AsNoTracking()
            .SingleOrDefaultAsync(m => m.TenantId == tenantId && m.UserId == userId, cancellationToken);
        if (member is null)
        {
            return null;
        }

        var tenant = await db.Set<Tenant>().SingleAsync(t => t.Id == tenantId, cancellationToken);
        tenant.Rename(name);
        await db.SaveChangesAsync(cancellationToken);
        return new TenantSummary(tenant.Id, tenant.Name, member.Role);
    }
}
