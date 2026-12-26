import { canonico, diaMes, formatarTaxa, progressoMeta } from './investment.models';
import { intervalo } from './periodo';

describe('investment.models (issue #287)', () => {
  it('formata a rentabilidade e usa "—" sem base', () => {
    expect(formatarTaxa(0.010263)).toBe('1,03%');
    expect(formatarTaxa(-0.05)).toBe('-5,00%');
    expect(formatarTaxa(null)).toBe('—');
  });

  it('dd/mm, valor canônico e progresso da meta', () => {
    expect(diaMes('2026-04-30')).toBe('30/04');
    expect(canonico(131300)).toBe('1313,00');
    expect(canonico(-5)).toBe('-0,05');
    expect(progressoMeta({ balanceCents: 2500, goalCents: 10000 })).toBe(25);
    expect(progressoMeta({ balanceCents: 20000, goalCents: 10000 })).toBe(100);
    expect(progressoMeta({ balanceCents: 1, goalCents: null })).toBeNull();
  });

  it('períodos terminam hoje e voltam por meses inteiros', () => {
    expect(intervalo('mes', '2026-04-15')).toEqual({ from: '2026-04-01', to: '2026-04-15' });
    expect(intervalo('3m', '2026-02-15')).toEqual({ from: '2025-12-01', to: '2026-02-15' });
    expect(intervalo('12m', '2026-04-15')).toEqual({ from: '2025-05-01', to: '2026-04-15' });
    expect(intervalo('ano', '2026-04-15')).toEqual({ from: '2026-01-01', to: '2026-04-15' });
  });
});
