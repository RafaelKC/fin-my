namespace FinMy.Domain.Identity;

/// <summary>
/// Preferências de exibição da pessoa (idioma, formato de data e separador decimal), gravadas no usuário para valerem em
/// todos os aparelhos. A moeda continua sendo o real (R$).
/// </summary>
public sealed record UserPreferences(string Language, string DateFormat, string DecimalSeparator)
{
    public const string LanguagePtBr = "pt-BR";
    public const string LanguageEn = "en";

    public const string DateFormatDayMonthYear = "dd/MM/yyyy";
    public const string DateFormatMonthDayYear = "MM/dd/yyyy";
    public const string DateFormatIso = "yyyy-MM-dd";

    /// <summary>Vírgula decimal e ponto de milhar: <c>1.234,56</c>.</summary>
    public const string DecimalComma = "comma";

    /// <summary>Ponto decimal e vírgula de milhar: <c>1,234.56</c>.</summary>
    public const string DecimalDot = "dot";

    public static IReadOnlyList<string> Languages { get; } = [LanguagePtBr, LanguageEn];

    public static IReadOnlyList<string> DateFormats { get; } = [DateFormatDayMonthYear, DateFormatMonthDayYear, DateFormatIso];

    public static IReadOnlyList<string> DecimalSeparators { get; } = [DecimalComma, DecimalDot];

    /// <summary>Padrão de conta nova: português do Brasil, <c>dd/MM/yyyy</c> e vírgula.</summary>
    public static UserPreferences Default { get; } = new(LanguagePtBr, DateFormatDayMonthYear, DecimalComma);

    public static bool IsLanguage(string? value) => value is not null && Languages.Contains(value);

    public static bool IsDateFormat(string? value) => value is not null && DateFormats.Contains(value);

    public static bool IsDecimalSeparator(string? value) => value is not null && DecimalSeparators.Contains(value);
}
