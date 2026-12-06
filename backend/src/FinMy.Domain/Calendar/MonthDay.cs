using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Calendar;

/// <summary>
/// Dia de um lançamento mensal: a regra e o número que ela usa (o dia, em <see cref="DayRule.Fixed"/>; o N, em
/// <see cref="DayRule.BusinessDay"/>). Nas regras de último dia o número é ignorado e guardado como 31.
/// </summary>
public readonly record struct MonthDay(DayRule Rule, int Day)
{
    /// <summary>Maior N aceito em "N-ésimo dia útil" (nenhum mês tem mais que 23 dias úteis).</summary>
    public const int MaxBusinessDay = 23;

    public static MonthDay Fixed(int day) => new(DayRule.Fixed, day);

    /// <summary>Valida a regra e o número (erro <paramref name="code"/> no campo <paramref name="field"/>).</summary>
    public static MonthDay Create(DayRule rule, int? day, string code, string field)
    {
        switch (rule)
        {
            case DayRule.Fixed:
                if (day is not (>= 1 and <= 31))
                {
                    throw Rules.Invalid(code, field, "O dia do mês deve ficar entre 1 e 31");
                }

                return new(rule, day.Value);
            case DayRule.BusinessDay:
                if (day is not (>= 1 and <= MaxBusinessDay))
                {
                    throw Rules.Invalid(code, field, $"O dia útil deve ficar entre 1 e {MaxBusinessDay}");
                }

                return new(rule, day.Value);
            case DayRule.LastDay:
            case DayRule.LastBusinessDay:
                return new(rule, 31);
            default:
                throw Rules.Invalid("dayRule.invalid", "dayRule", "Regra de dia inválida");
        }
    }

    /// <summary>A data no mês.</summary>
    public DateOnly Resolve(YearMonth month)
    {
        switch (Rule)
        {
            case DayRule.LastDay:
                return month.LastDay;
            case DayRule.LastBusinessDay:
                return BusinessCalendar.BusinessDays(month).Last();
            case DayRule.BusinessDay:
                var days = BusinessCalendar.BusinessDays(month).ToList();
                return days[Math.Min(Day, days.Count) - 1];
            default:
                return new DateOnly(month.Year, month.Month, Math.Min(Day, month.LastDay.Day));
        }
    }

    /// <summary>
    /// A regra que explica as datas (uma por mês), para lançamentos sem regra gravada (a linha do planejamento). Com uma data
    /// só, ou quando o dia fixo também explica todas, é dia fixo; senão, a primeira regra de dia útil que explica todas.
    /// </summary>
    public static MonthDay Infer(IReadOnlyCollection<DateOnly> dates, DateOnly latest)
    {
        if (dates.Count < 2 || dates.Select(d => d.Day).Distinct().Count() == 1)
        {
            return Fixed(latest.Day);
        }

        if (dates.All(d => d == YearMonth.From(d).LastDay))
        {
            return new(DayRule.LastDay, 31);
        }

        var last = new MonthDay(DayRule.LastBusinessDay, 31);
        if (dates.All(d => last.Resolve(YearMonth.From(d)) == d))
        {
            return last;
        }

        var position = BusinessCalendar.BusinessDays(YearMonth.From(latest)).ToList().IndexOf(latest) + 1;
        if (position > 0)
        {
            var nth = new MonthDay(DayRule.BusinessDay, position);
            if (dates.All(d => nth.Resolve(YearMonth.From(d)) == d))
            {
                return nth;
            }
        }

        return Fixed(latest.Day);
    }
}
