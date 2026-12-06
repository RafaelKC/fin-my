using FinMy.Domain.Calendar;
using FinMy.Domain.Common;

namespace FinMy.Application.Calendar;

/// <summary>Texto da regra de dia na borda: <c>fixed</c> (padrão), <c>last_day</c>, <c>last_business_day</c> ou <c>business_day</c>.</summary>
public static class DayRuleInput
{
    public static DayRule Parse(string? text) => text switch
    {
        null or "" or "fixed" => DayRule.Fixed,
        "last_day" => DayRule.LastDay,
        "last_business_day" => DayRule.LastBusinessDay,
        "business_day" => DayRule.BusinessDay,
        _ => throw new DomainException(new DomainError(
            "dayRule.invalid",
            "Escolha dia fixo, último dia, último dia útil ou N-ésimo dia útil",
            DomainErrorKind.Validation,
            new Dictionary<string, string[]> { ["dayRule"] = ["Escolha dia fixo, último dia, último dia útil ou N-ésimo dia útil"] })),
    };

    public static string ToText(DayRule rule) => rule switch
    {
        DayRule.LastDay => "last_day",
        DayRule.LastBusinessDay => "last_business_day",
        DayRule.BusinessDay => "business_day",
        _ => "fixed",
    };
}
