using FinMy.Domain.Calendar;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Recurrences;
using Dinheiro = FinMy.Domain.Monetary.Money;

namespace FinMy.Domain.Tests.Calendar;

public class MonthDayTests
{
    private static DateOnly D(int year, int month, int day) => new(year, month, day);

    [Theory]
    [InlineData(2026, 4, 5)]
    [InlineData(2027, 3, 28)]
    [InlineData(2024, 3, 31)]
    public void Pascoa_pelo_algoritmo_de_Meeus(int year, int month, int day) =>
        BusinessCalendar.Easter(year).ShouldBe(D(year, month, day));

    [Fact]
    public void Feriados_nacionais_fixos_e_moveis_nao_sao_dia_util()
    {
        BusinessCalendar.IsBusinessDay(D(2026, 1, 1)).ShouldBeFalse();
        BusinessCalendar.IsBusinessDay(D(2026, 2, 16)).ShouldBeFalse(); // Carnaval (segunda)
        BusinessCalendar.IsBusinessDay(D(2026, 2, 17)).ShouldBeFalse(); // Carnaval (terça)
        BusinessCalendar.IsBusinessDay(D(2026, 4, 3)).ShouldBeFalse(); // Sexta-feira Santa
        BusinessCalendar.IsBusinessDay(D(2026, 6, 4)).ShouldBeFalse(); // Corpus Christi
        BusinessCalendar.IsBusinessDay(D(2026, 11, 20)).ShouldBeFalse(); // Consciência Negra
        BusinessCalendar.IsBusinessDay(D(2023, 11, 20)).ShouldBeTrue(); // antes de virar feriado nacional
        BusinessCalendar.IsBusinessDay(D(2026, 12, 5)).ShouldBeFalse(); // sábado
        BusinessCalendar.IsBusinessDay(D(2026, 12, 7)).ShouldBeTrue();
    }

    [Fact]
    public void Dia_fixo_usa_o_ultimo_dia_em_mes_mais_curto() =>
        MonthDay.Fixed(31).Resolve(YearMonth.Of(2027, 2)).ShouldBe(D(2027, 2, 28));

    [Fact]
    public void Ultimo_dia_do_mes()
    {
        var rule = MonthDay.Create(DayRule.LastDay, null, "day.invalid", "day");
        rule.Resolve(YearMonth.Of(2028, 2)).ShouldBe(D(2028, 2, 29));
        rule.Resolve(YearMonth.Of(2026, 4)).ShouldBe(D(2026, 4, 30));
    }

    [Fact]
    public void Ultimo_dia_util_pula_fim_de_semana_e_feriado()
    {
        var rule = MonthDay.Create(DayRule.LastBusinessDay, null, "day.invalid", "day");
        rule.Resolve(YearMonth.Of(2026, 5)).ShouldBe(D(2026, 5, 29)); // 30 e 31 caem no fim de semana
        rule.Resolve(YearMonth.Of(2026, 12)).ShouldBe(D(2026, 12, 31));
        rule.Resolve(YearMonth.Of(2027, 10)).ShouldBe(D(2027, 10, 29));
    }

    [Fact]
    public void Quinto_dia_util_conta_so_dias_uteis()
    {
        var rule = MonthDay.Create(DayRule.BusinessDay, 5, "day.invalid", "day");
        rule.Resolve(YearMonth.Of(2026, 12)).ShouldBe(D(2026, 12, 7)); // 1(ter) 2 3 4 7
        rule.Resolve(YearMonth.Of(2027, 1)).ShouldBe(D(2027, 1, 8)); // 1º de janeiro é feriado
        rule.Resolve(YearMonth.Of(2026, 2)).ShouldBe(D(2026, 2, 6)); // antes do Carnaval
    }

    [Fact]
    public void N_maior_que_os_dias_uteis_do_mes_usa_o_ultimo() =>
        MonthDay.Create(DayRule.BusinessDay, 23, "day.invalid", "day").Resolve(YearMonth.Of(2026, 2)).ShouldBe(D(2026, 2, 27));

    [Theory]
    [InlineData(DayRule.Fixed, 0)]
    [InlineData(DayRule.Fixed, 32)]
    [InlineData(DayRule.BusinessDay, 0)]
    [InlineData(DayRule.BusinessDay, 24)]
    public void Numero_fora_da_faixa_e_recusado(DayRule rule, int day) =>
        Should.Throw<DomainException>(() => MonthDay.Create(rule, day, "day.invalid", "day")).Error.Code.ShouldBe("day.invalid");

    [Fact]
    public void Inferencia_reconhece_o_quinto_dia_util()
    {
        var rule = MonthDay.Create(DayRule.BusinessDay, 5, "day.invalid", "day");
        var dates = new[] { YearMonth.Of(2026, 12), YearMonth.Of(2027, 1), YearMonth.Of(2027, 2) }.Select(rule.Resolve).ToList();

        MonthDay.Infer(dates, dates[^1]).ShouldBe(new MonthDay(DayRule.BusinessDay, 5));
    }

    [Fact]
    public void Inferencia_reconhece_ultimo_dia_e_ultimo_dia_util()
    {
        MonthDay.Infer([D(2027, 1, 31), D(2027, 2, 28), D(2027, 4, 30)], D(2027, 4, 30)).Rule.ShouldBe(DayRule.LastDay);
        MonthDay.Infer([D(2026, 5, 29), D(2026, 6, 30), D(2026, 7, 31)], D(2026, 7, 31)).Rule.ShouldBe(DayRule.LastBusinessDay);
    }

    [Fact]
    public void Inferencia_com_uma_data_ou_dias_iguais_e_dia_fixo()
    {
        MonthDay.Infer([D(2026, 12, 7)], D(2026, 12, 7)).ShouldBe(MonthDay.Fixed(7));
        MonthDay.Infer([D(2026, 11, 10), D(2026, 12, 10)], D(2026, 12, 10)).ShouldBe(MonthDay.Fixed(10));
        MonthDay.Infer([D(2026, 11, 3), D(2026, 12, 17)], D(2026, 12, 17)).ShouldBe(MonthDay.Fixed(17));
    }

    [Fact]
    public void Recorrencia_no_quinto_dia_util_gera_cada_mes_pela_regra()
    {
        var rec = Recurrence.Create(
            RecurrenceKind.Income, "Salário", new Dinheiro(500_000), 5, Guid.CreateVersion7(), null, null, YearMonth.Of(2026, 12),
            RecurrenceEndType.AfterCount, null, 3, ReferenceMonthRule.SameMonth, DayRule.BusinessDay);

        RecurrenceScheduler.Occurrences(rec, null, D(2026, 12, 1)).Select(o => o.Date)
            .ShouldBe([D(2026, 12, 7), D(2027, 1, 8), D(2027, 2, 5)]);
    }

    [Fact]
    public void Recorrencia_no_ultimo_dia_guarda_31()
    {
        var rec = Recurrence.Create(
            RecurrenceKind.Expense, "Aluguel", new Dinheiro(100_000), 3, Guid.CreateVersion7(), null, null, YearMonth.Of(2027, 2),
            RecurrenceEndType.None, null, null, ReferenceMonthRule.SameMonth, DayRule.LastDay);

        rec.DayOfMonth.ShouldBe(31);
        rec.DayRule.ShouldBe(DayRule.LastDay);
    }
}
