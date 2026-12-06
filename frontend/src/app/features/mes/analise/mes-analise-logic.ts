import type { MonthReading } from '../../../core/prefs/device-prefs.service';
import type { MonthView } from '../month.models';

export interface PontoSaldo {
  /** Dia do mês (1..31). */
  dia: number;
  previstoCents: number;
  realizadoCents: number;
}

/**
 * Saldo ao fim de cada dia do mês, a partir do extrato (já com o saldo acumulado do servidor): do
 * dia 1 ao último, repetindo o saldo dos dias sem movimento. Vazio quando o extrato vem sem saldo
 * (filtro de tags/categorias).
 */
export function saldoDiaADia(visao: MonthView): PontoSaldo[] {
  const linhas = visao.timeline ?? [];
  if (linhas.some((l) => l.plannedBalanceCents === null || l.actualBalanceCents === null))
    return [];
  const [ano, mes] = visao.month.split('-').map(Number);
  const dias = new Date(ano, mes, 0).getDate();
  const fimDoDia = new Map<number, { p: number; a: number }>();
  for (const l of linhas) {
    fimDoDia.set(Number(l.date.slice(8, 10)), {
      p: l.plannedBalanceCents!,
      a: l.actualBalanceCents!,
    });
  }
  let previsto = visao.planned.openingBalanceCents;
  let realizado = visao.actual.openingBalanceCents;
  const pontos: PontoSaldo[] = [];
  for (let dia = 1; dia <= dias; dia++) {
    const fim = fimDoDia.get(dia);
    if (fim) {
      previsto = fim.p;
      realizado = fim.a;
    }
    pontos.push({ dia, previstoCents: previsto, realizadoCents: realizado });
  }
  return pontos;
}

export interface MaiorGasto {
  id: string;
  descricao: string;
  /** Fatura do cartão ou lançamento da carteira. */
  tipo: 'fatura' | 'saida';
  cents: number;
}

/** As maiores saídas do mês (lançamentos e faturas pelo vencimento), na leitura escolhida. */
export function maioresGastos(visao: MonthView, leitura: MonthReading, n = 5): MaiorGasto[] {
  const saidas: MaiorGasto[] = visao.entries
    .filter((e) => e.kind === 'expense' && (leitura === 'planned' || e.status === 'settled'))
    .map((e) => ({
      id: e.id,
      descricao: e.description,
      tipo: 'saida' as const,
      cents: e.amountCents,
    }));
  const faturas: MaiorGasto[] = (visao.invoices ?? []).map((f) => ({
    id: `fatura:${f.creditCardId}`,
    descricao: f.creditCardName,
    tipo: 'fatura' as const,
    cents: leitura === 'planned' ? f.plannedCents : f.actualCents,
  }));
  return [...saidas, ...faturas]
    .filter((g) => g.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.descricao.localeCompare(b.descricao))
    .slice(0, n);
}

/** Quanto do previsto já se realizou, de 0 a 100 (limitado). */
export function percentualRealizado(previstoCents: number, realizadoCents: number): number {
  if (previstoCents <= 0) return realizadoCents > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (realizadoCents / previstoCents) * 100));
}
