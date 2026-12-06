namespace FinMy.Domain.Calendar;

/// <summary>Como achar o dia de um lançamento em cada mês.</summary>
public enum DayRule
{
    /// <summary>Dia fixo de 1 a 31; mês mais curto usa o último dia (RT-03).</summary>
    Fixed,

    /// <summary>Último dia do mês.</summary>
    LastDay,

    /// <summary>Último dia útil do mês.</summary>
    LastBusinessDay,

    /// <summary>N-ésimo dia útil do mês (ex.: 5º dia útil); mês com menos dias úteis usa o último.</summary>
    BusinessDay,
}
