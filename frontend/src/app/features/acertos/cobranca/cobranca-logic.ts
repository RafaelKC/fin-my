import { EntradaPreenchida } from '../../lancamento/lancamento.sheet';
import { montarCobranca } from '../acertos-logic';
import { ChargedItemRef, PendingChargeItem, SettlementRow } from '../settlement.models';

/** Chave de um gasto na seleção (o id sozinho pode repetir entre Saída e compra). */
export function chaveItem(item: Pick<PendingChargeItem, 'type' | 'id'>): string {
  return `${item.type}:${item.id}`;
}

/** Gastos de um mês, na ordem em que o servidor mandou (data, depois criação). */
export interface GrupoMes {
  month: string;
  itens: PendingChargeItem[];
}

/** Agrupa por mês: `recentesPrimeiro` para a lista da tela; cronológico (padrão) para o extrato. */
export function agruparPorMes(
  itens: readonly PendingChargeItem[],
  recentesPrimeiro = false,
): GrupoMes[] {
  const grupos = new Map<string, PendingChargeItem[]>();
  for (const item of itens) {
    const lista = grupos.get(item.month);
    if (lista) lista.push(item);
    else grupos.set(item.month, [item]);
  }
  const meses = [...grupos.keys()].sort();
  if (recentesPrimeiro) meses.reverse();
  return meses.map((month) => ({ month, itens: grupos.get(month)! }));
}

export function selecionados(
  itens: readonly PendingChargeItem[],
  marcados: ReadonlySet<string>,
): PendingChargeItem[] {
  return itens.filter((i) => marcados.has(chaveItem(i)));
}

/** Soma dos gastos marcados (crédito de compra entra negativo). */
export function totalCentavos(itens: readonly PendingChargeItem[]): number {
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
export function intervaloDeMeses(itens: readonly PendingChargeItem[]): [string, string] | null {
  if (itens.length === 0) return null;
  const meses = itens.map((i) => i.month).sort();
  return [meses[0], meses[meses.length - 1]];
}
