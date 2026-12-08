using FinMy.Application.Auth;
using FinMy.Application.Profile;
using FinMy.Domain.Identity;

namespace FinMy.Application.Abstractions;

/// <summary>Persistência do perfil (US5): nome da pessoa, senha e nome do Espaço.</summary>
public interface IProfileStore
{
    /// <summary>Usuário e Espaço da pessoa, ou <c>null</c> se a conta não existe mais.</summary>
    Task<MeResult?> GetAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// Altera o nome (quando não <c>null</c>) e as preferências do usuário (calculadas a partir das atuais) e devolve o usuário e o
    /// Espaço, ou <c>null</c> se a conta não existe mais.
    /// </summary>
    Task<MeResult?> UpdateUserAsync(
        Guid userId, string? name, Func<UserPreferences, UserPreferences> preferences, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Dados do Pix das cobranças, ou <c>null</c> se a conta não existe mais.</summary>
    Task<PixSettings?> GetPixAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Grava os dados do Pix (chave nula apaga tudo) e os devolve, ou <c>null</c> se a conta não existe mais.</summary>
    Task<PixSettings?> UpdatePixAsync(Guid userId, PixSettings pix, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Hash da senha atual, ou <c>null</c> se a conta não existe mais.</summary>
    Task<string?> GetPasswordHashAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Grava o novo hash e renova o <c>security_stamp</c>.</summary>
    Task ChangePasswordAsync(Guid userId, string newPasswordHash, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>Renomeia o Espaço e devolve-o com o papel da pessoa, ou <c>null</c> se a pessoa não participa dele.</summary>
    Task<TenantSummary?> RenameTenantAsync(Guid tenantId, Guid userId, string name, CancellationToken cancellationToken);
}
