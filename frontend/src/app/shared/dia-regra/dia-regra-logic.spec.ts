import {
  descreverRegra,
  ehDiaUtil,
  erroDoDia,
  numeroDaRegra,
  pascoa,
  resolverDia,
} from './dia-regra-logic';

describe('dia-regra-logic (#273)', () => {
  it('Páscoa e feriados móveis batem com o calendário', () => {
    expect(pascoa(2026)).toBe('2026-04-05');
    expect(pascoa(2027)).toBe('2027-03-28');
    expect(ehDiaUtil('2026-04-03')).toBe(false); // Sexta-feira Santa
    expect(ehDiaUtil('2026-02-16')).toBe(false); // Carnaval
    expect(ehDiaUtil('2026-06-04')).toBe(false); // Corpus Christi
    expect(ehDiaUtil('2026-11-20')).toBe(false); // Consciência Negra
    expect(ehDiaUtil('2026-04-06')).toBe(true);
    expect(ehDiaUtil('2026-04-04')).toBe(false); // sábado
  });

  it('resolve as regras no mês', () => {
    expect(resolverDia('fixed', 31, '2026-02')).toBe('2026-02-28');
    expect(resolverDia('last_day', 31, '2026-04')).toBe('2026-04-30');
    // maio/2026 termina num domingo: último dia útil é sexta 29
    expect(resolverDia('last_business_day', 31, '2026-05')).toBe('2026-05-29');
    // janeiro/2027: dia 1 é feriado; 5º dia útil é 8
    expect(resolverDia('business_day', 5, '2027-01')).toBe('2027-01-08');
    expect(resolverDia('business_day', 23, '2026-02')).toBe('2026-02-27');
    expect(resolverDia('business_day', 0, '2026-02')).toBeNull();
  });

  it('valida o número só nas regras que o usam e manda 31 nas de último dia', () => {
    expect(erroDoDia('fixed', '32')).toContain('1 a 31');
    expect(erroDoDia('business_day', '24')).toContain('1 a 23');
    expect(erroDoDia('last_day', '')).toBeNull();
    expect(numeroDaRegra('last_business_day', '')).toBe(31);
    expect(numeroDaRegra('business_day', '5')).toBe(5);
  });

  it('descreve a regra', () => {
    expect(descreverRegra(undefined, 10)).toBe('Dia 10');
    expect(descreverRegra('business_day', 5)).toBe('5º dia útil');
    expect(descreverRegra('last_business_day', 31)).toBe('Último dia útil');
  });
});
