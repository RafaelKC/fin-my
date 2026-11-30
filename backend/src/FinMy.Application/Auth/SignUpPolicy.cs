namespace FinMy.Application.Auth;

/// <summary>
/// Quem pode criar conta. Com <see cref="AllowedEmails"/> vazio (padrão), qualquer e-mail; com a lista preenchida
/// (configuração <c>SignUp:AllowedEmails</c>, ex. <c>SignUp__AllowedEmails__0</c> no <c>.env</c>), só esses e-mails,
/// sem diferenciar maiúsculas. A lista fica só na configuração do servidor, nunca no repositório.
/// </summary>
public sealed class SignUpPolicy(IEnumerable<string>? allowedEmails = null)
{
    public const string NotAllowedCode = "signup_not_allowed";

    private readonly HashSet<string> _allowed = new(
        (allowedEmails ?? []).Select(e => e.Trim()).Where(e => e.Length > 0),
        StringComparer.OrdinalIgnoreCase);

    public static SignUpPolicy Open { get; } = new();

    public bool IsRestricted => _allowed.Count > 0;

    public bool Allows(string? email) => !IsRestricted || (email is not null && _allowed.Contains(email.Trim()));
}
