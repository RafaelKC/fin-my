import { traduzivel } from '@/core/i18n';
import { today } from '../../core/money';

export type Periodo = 'mes' | '3m' | '12m' | 'ano' | 'tudo';

export const PERIODOS: readonly { value: Periodo; label: string }[] = [
  { value: 'mes', label: traduzivel('Este mês') },
  { value: '3m', label: traduzivel('3 meses') },
  { value: '12m', label: traduzivel('12 meses') },
  { value: 'ano', label: traduzivel('Este ano') },
  { value: 'tudo', label: traduzivel('Desde o início') },
];

/** Intervalo `{from, to}` (AAAA-MM-DD) do período escolhido, terminando em hoje. */
export function intervalo(p: Periodo, hoje: string = today()): { from: string; to: string } {
  const [ano, mes] = [Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7))];
  const inicioDoMes = (a: number, m: number) => {
    const d = new Date(Date.UTC(a, m - 1, 1));
    return d.toISOString().slice(0, 10);
  };
  switch (p) {
    case 'mes':
      return { from: inicioDoMes(ano, mes), to: hoje };
    case '3m':
      return { from: inicioDoMes(ano, mes - 2), to: hoje };
    case '12m':
      return { from: inicioDoMes(ano, mes - 11), to: hoje };
    case 'ano':
      return { from: `${ano}-01-01`, to: hoje };
    case 'tudo':
      return { from: '2000-01-01', to: hoje };
  }
}
