using FinMy.Domain.Settlements;

namespace FinMy.Application.Abstractions;

/// <summary>Persistência de <see cref="StatementLink"/>.</summary>
public interface IStatementLinkStore
{
    /// <summary>Links ainda não revogados da tag no Espaço <paramref name="tenantId"/> (sempre o do contexto).</summary>
    Task<IReadOnlyList<StatementLink>> ListUnrevokedAsync(Guid tenantId, Guid tagId, CancellationToken cancellationToken);

    /// <summary>O link com esse hash (a página aberta sem conta ainda não tem Espaço), ou <c>null</c>.</summary>
    Task<StatementLink?> FindByHashAsync(string tokenHash, CancellationToken cancellationToken);

    void Add(StatementLink link);

    Task SaveAsync(CancellationToken cancellationToken);
}
