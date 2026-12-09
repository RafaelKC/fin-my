using FinMy.Domain.Common;

namespace FinMy.Domain.Settlements;

/// <summary>
/// Link do extrato de uma Tag de acerto: página só de leitura que a pessoa abre sem conta para ver o que deve e pagar pelo Pix.
/// Guarda só o hash do segredo (o link completo aparece uma vez, ao criar). Vale até <see cref="ExpiresAt"/> ou até ser
/// revogado; criar outro para a mesma tag revoga o anterior.
/// </summary>
public sealed class StatementLink : TenantEntity
{
    public const int TokenHashLength = 64;
    public static readonly TimeSpan Lifetime = TimeSpan.FromDays(90);

    private StatementLink()
    {
    }

    public Guid TagId { get; private set; }

    /// <summary>Quem criou o link: o Pix mostrado na página é o dessa pessoa.</summary>
    public Guid OwnerUserId { get; private set; }

    /// <summary>SHA-256 do segredo, em hexadecimal minúsculo.</summary>
    public string TokenHash { get; private set; } = string.Empty;

    public DateTimeOffset ExpiresAt { get; private set; }

    public DateTimeOffset? RevokedAt { get; private set; }

    public static StatementLink Create(Guid tagId, Guid ownerUserId, string tokenHash, DateTimeOffset now) => new()
    {
        TagId = tagId,
        OwnerUserId = ownerUserId,
        TokenHash = tokenHash,
        ExpiresAt = now + Lifetime,
    };

    public bool IsActive(DateTimeOffset now) => RevokedAt is null && ExpiresAt > now;

    public void Revoke(DateTimeOffset now) => RevokedAt ??= now;
}
