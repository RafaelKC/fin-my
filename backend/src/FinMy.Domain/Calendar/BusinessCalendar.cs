using FinMy.Domain.Monetary;

namespace FinMy.Domain.Calendar;

/// <summary>
/// Dias úteis (bancários) no Brasil: segunda a sexta, fora os feriados nacionais. Entram os fixos (Confraternização,
/// Tiradentes, Dia do Trabalho, Independência, Aparecida, Finados, Proclamação da República, Consciência Negra desde 2024 e
/// Natal) e os móveis em que os bancos não abrem (Carnaval segunda e terça, Sexta-feira Santa e Corpus Christi).
/// Feriados estaduais e municipais não entram.
/// </summary>
public static class BusinessCalendar
{
    public static bool IsBusinessDay(DateOnly date) =>
        date.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) && !IsHoliday(date);

    public static bool IsHoliday(DateOnly date)
    {
        switch ((date.Month, date.Day))
        {
            case (1, 1):
            case (4, 21):
            case (5, 1):
            case (9, 7):
            case (10, 12):
            case (11, 2):
            case (11, 15):
            case (12, 25):
                return true;
            case (11, 20):
                return date.Year >= 2024;
        }

        var easter = Easter(date.Year);
        return date == easter.AddDays(-48) // Carnaval (segunda)
            || date == easter.AddDays(-47) // Carnaval (terça)
            || date == easter.AddDays(-2) // Sexta-feira Santa
            || date == easter.AddDays(60); // Corpus Christi
    }

    /// <summary>Dias úteis do mês, em ordem.</summary>
    public static IEnumerable<DateOnly> BusinessDays(YearMonth month)
    {
        for (var day = month.FirstDay; day <= month.LastDay; day = day.AddDays(1))
        {
            if (IsBusinessDay(day))
            {
                yield return day;
            }
        }
    }

    /// <summary>Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano).</summary>
    public static DateOnly Easter(int year)
    {
        var a = year % 19;
        var b = year / 100;
        var c = year % 100;
        var d = b / 4;
        var e = b % 4;
        var f = (b + 8) / 25;
        var g = (b - f + 1) / 3;
        var h = ((19 * a) + b - d - g + 15) % 30;
        var i = c / 4;
        var k = c % 4;
        var l = (32 + (2 * e) + (2 * i) - h - k) % 7;
        var m = (a + (11 * h) + (22 * l)) / 451;
        var month = (h + l - (7 * m) + 114) / 31;
        var day = ((h + l - (7 * m) + 114) % 31) + 1;
        return new DateOnly(year, month, day);
    }
}
