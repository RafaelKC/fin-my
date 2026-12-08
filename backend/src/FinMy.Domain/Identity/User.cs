using FinMy.Domain.Common;

namespace FinMy.Domain.Identity;

/// <summary>Conta de usuário (<c>users</c>). Tabela global: não pertence a um Espaço e não tem auditoria de autor.</summary>
public sealed class User : IEntity
{
    // Construtor para o EF Core.
    private User()
    {
    }

    public User(string name, string email, string passwordHash, DateTimeOffset now)
    {
        Id = Guid.CreateVersion7();
        Name = name.Trim();
        Email = email.Trim();
        EmailNormalized = NormalizeEmail(email);
        PasswordHash = passwordHash;
        SecurityStamp = Guid.NewGuid();
        CreatedAt = now;
        UpdatedAt = now;
    }

    public Guid Id { get; private set; }

    public string Name { get; private set; } = string.Empty;

    /// <summary>E-mail como digitado (sem espaços nas pontas).</summary>
    public string Email { get; private set; } = string.Empty;

    /// <summary><c>lower(trim(email))</c>; único no banco.</summary>
    public string EmailNormalized { get; private set; } = string.Empty;

    public string PasswordHash { get; private set; } = string.Empty;

    /// <summary>Novo valor a cada troca ou redefinição de senha.</summary>
    public Guid SecurityStamp { get; private set; }

    /// <summary>Idioma da interface (<see cref="UserPreferences.Languages"/>).</summary>
    public string Language { get; private set; } = UserPreferences.Default.Language;

    /// <summary>Formato de exibição das datas (<see cref="UserPreferences.DateFormats"/>).</summary>
    public string DateFormat { get; private set; } = UserPreferences.Default.DateFormat;

    /// <summary>Separador decimal dos valores (<see cref="UserPreferences.DecimalSeparators"/>).</summary>
    public string DecimalSeparator { get; private set; } = UserPreferences.Default.DecimalSeparator;

    /// <summary>Preferências de exibição atuais.</summary>
    public UserPreferences Preferences => new(Language, DateFormat, DecimalSeparator);

    /// <summary>Chave Pix que vai no QR Code das cobranças dos acertos; nula = sem Pix.</summary>
    public string? PixKey { get; private set; }

    /// <summary>Nome de quem recebe, como o Pix mostra para quem paga (até 25 caracteres).</summary>
    public string? PixName { get; private set; }

    /// <summary>Cidade de quem recebe (até 15 caracteres), exigida pelo QR Code do Pix.</summary>
    public string? PixCity { get; private set; }

    public DateTimeOffset CreatedAt { get; private set; }

    public DateTimeOffset UpdatedAt { get; private set; }

    /// <summary>Altera o nome de exibição (já validado pela Application).</summary>
    public void Rename(string name, DateTimeOffset now)
    {
        Name = name.Trim();
        UpdatedAt = now;
    }

    /// <summary>Altera as preferências de exibição (valores já validados pela Application).</summary>
    public void ChangePreferences(UserPreferences preferences, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(preferences);
        if (!UserPreferences.IsLanguage(preferences.Language)
            || !UserPreferences.IsDateFormat(preferences.DateFormat)
            || !UserPreferences.IsDecimalSeparator(preferences.DecimalSeparator))
        {
            throw new ArgumentException("Preferências inválidas.", nameof(preferences));
        }

        Language = preferences.Language;
        DateFormat = preferences.DateFormat;
        DecimalSeparator = preferences.DecimalSeparator;
        UpdatedAt = now;
    }

    /// <summary>Define (ou, com a chave nula, apaga) os dados do Pix das cobranças; valores já validados pela Application.</summary>
    public void ChangePix(string? key, string? name, string? city, DateTimeOffset now)
    {
        PixKey = key;
        PixName = key is null ? null : name;
        PixCity = key is null ? null : city;
        UpdatedAt = now;
    }

    /// <summary>Troca a senha e renova o <see cref="SecurityStamp"/>.</summary>
    public void ChangePassword(string passwordHash, DateTimeOffset now)
    {
        PasswordHash = passwordHash;
        SecurityStamp = Guid.NewGuid();
        UpdatedAt = now;
    }

    public static string NormalizeEmail(string email) => email.Trim().ToLowerInvariant();
}
