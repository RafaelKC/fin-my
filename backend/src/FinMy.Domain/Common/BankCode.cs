namespace FinMy.Domain.Common;

/// <summary>
/// Banco de uma carteira ou cartão (logo e cor no app): o código COMPE (3 dígitos) ou, para emissores de benefício que não estão
/// na COMPE (VR/VA), <c>ben:&lt;emissor&gt;</c>, como <c>ben:alelo</c>. Vazio = sem banco.
/// </summary>
public static class BankCode
{
    /// <summary>Prefixo dos emissores de benefício.</summary>
    public const string BenefitPrefix = "ben:";

    /// <summary>Emissores de benefício aceitos (depois de <see cref="BenefitPrefix"/>).</summary>
    public static readonly IReadOnlyList<string> BenefitProviders = ["alelo", "ifood", "pluxee", "ticket", "vr", "caju", "flash"];

    public static bool IsBenefit(string? code) => code is not null && code.StartsWith(BenefitPrefix, StringComparison.Ordinal);

    public static string? Normalize(string? code)
    {
        var trimmed = code?.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return null;
        }

        var benefit = trimmed.ToLowerInvariant();
        if (IsBenefit(benefit) && BenefitProviders.Contains(benefit[BenefitPrefix.Length..]))
        {
            return benefit;
        }

        return trimmed.Length == 3 && trimmed.All(char.IsAsciiDigit)
            ? trimmed
            : throw new DomainException(new DomainError("bank.invalid", "Banco inválido.", DomainErrorKind.Validation));
    }
}
