import { EntradaPreenchida } from '../../lancamento/lancamento.sheet';
import { montarCobranca } from '../acertos-logic';
import {
  ChargedItemRef,
  PendingChargeItem,
  SettlementItem,
  SettlementRow,
} from '../settlement.models';

/**
 * Linha da cobrança do mês: um gasto ainda não cobrado ou uma Entrada já prevista (recorrência, cobrança lançada antes)
 * que a pessoa ainda não pagou. `month` é o mês em que conta nos acertos.
 */
export interface LinhaCobranca {
  type: 'expense' | 'card_purchase' | 'income';
  id: string;
  description: string;
  date: string;
  month: string;
  signedCents: number;
}

/** Chave de uma linha na seleção (o id sozinho pode repetir entre Saída, compra e Entrada). */
export function chaveItem(item: Pick<LinhaCobranca, 'type' | 'id'>): string {
  return `${item.type}:${item.id}`;
}

/**
 * Entradas da tag no mês ainda não recebidas: o que já está combinado (recorrências como "parcela do notebook" ou
 * "YT Music", cobranças lançadas antes). Entram na cobrança do mês sem criar nada novo.
 */
export function previstasDoMes(itens: readonly SettlementItem[], month: string): LinhaCobranca[] {
  return itens
    .filter((i) => i.group === 'charged' && i.received === false)
    .map((i) => ({
      type: 'income' as const,
      id: i.id,
      description: i.description,
      date: i.date,
      month,
      signedCents: i.signedCents,
    }));
}

/** Linhas de um mês, na ordem recebida (data, depois criação). */
export interface GrupoMes<T extends LinhaCobranca = LinhaCobranca> {
  month: string;
  itens: T[];
}

/** Agrupa por mês: `recentesPrimeiro` para a lista da tela; cronológico (padrão) para o extrato. */
export function agruparPorMes<T extends LinhaCobranca>(
  itens: readonly T[],
  recentesPrimeiro = false,
): GrupoMes<T>[] {
  const grupos = new Map<string, T[]>();
  for (const item of itens) {
    const lista = grupos.get(item.month);
    if (lista) lista.push(item);
    else grupos.set(item.month, [item]);
  }
  const meses = [...grupos.keys()].sort();
  if (recentesPrimeiro) meses.reverse();
  return meses.map((month) => ({ month, itens: grupos.get(month)! }));
}

export function selecionados<T extends LinhaCobranca>(
  itens: readonly T[],
  marcados: ReadonlySet<string>,
): T[] {
  return itens.filter((i) => marcados.has(chaveItem(i)));
}

/** Ordena por data dentro do mês (previstas e gastos misturados no extrato). */
export function porData<T extends LinhaCobranca>(itens: readonly T[]): T[] {
  return [...itens].sort((a, b) => a.date.localeCompare(b.date));
}

/** Soma das linhas marcadas (crédito de compra entra negativo). */
export function totalCentavos(itens: readonly Pick<LinhaCobranca, 'signedCents'>[]): number {
  return itens.reduce((soma, i) => soma + i.signedCents, 0);
}

/**
 * Cobrança dos gastos escolhidos: a Entrada de sempre do "Gerar cobrança" (descrição, data e Mês de referência do mês
 * aberto), com o valor da soma e os gastos que ela cobre, para que não voltem a aparecer como pendentes.
 */
export function montarCobrancaDosItens(
  row: SettlementRow,
  month: string,
  hoje: string,
  itens: readonly PendingChargeItem[],
): EntradaPreenchida {
  const chargedItems: ChargedItemRef[] = itens.map((i) => ({ type: i.type, id: i.id }));
  return { ...montarCobranca(row, month, hoje), amountCents: totalCentavos(itens), chargedItems };
}

/** Meses dos gastos, em ordem: um só ("03/2026") ou o intervalo ("01/2026 a 03/2026") no extrato. */
export function intervaloDeMeses(itens: readonly LinhaCobranca[]): [string, string] | null {
  if (itens.length === 0) return null;
  const meses = itens.map((i) => i.month).sort();
  return [meses[0], meses[meses.length - 1]];
}
