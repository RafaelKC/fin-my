import type { MonthReading } from '../../../core/prefs/device-prefs.service';
import type { CardPurchase } from '../../lancamento/card-purchase.models';
import type { Entry } from '../../lancamento/entry.models';
import { type FiltroSituacao, maisRecentesPrimeiro } from '../mes-logic';
import type { MonthInvoiceLine, MonthTimelineItem, MonthView, Transfer } from '../month.models';

/** Tipos do filtro do extrato (query `tipo`): Entradas, Saídas, Transferências, Faturas e Compras. */
export type TipoExtrato = 'income' | 'expense' | 'transfer' | 'invoice' | 'purchase';
export type FiltroTipo = TipoExtrato | null;

export const TIPOS_EXTRATO: readonly { id: TipoExtrato; rotulo: string }[] = [
  { id: 'income', rotulo: 'Entradas' },
  { id: 'expense', rotulo: 'Saídas' },
  { id: 'transfer', rotulo: 'Transferências' },
  { id: 'invoice', rotulo: 'Faturas' },
  { id: 'purchase', rotulo: 'Compras' },
];

/** `?tipo=` só aceita os tipos do extrato; qualquer outra coisa = todos. */
export function lerTipo(valor: string | null): FiltroTipo {
  return TIPOS_EXTRATO.some((t) => t.id === valor) ? (valor as TipoExtrato) : null;
}

interface LinhaBase {
  /** Chave estável da linha (`tipo:refId`). */
  chave: string;
  item: MonthTimelineItem;
}

export type LinhaExtrato =
  | (LinhaBase & { tipo: 'income' | 'expense'; entry: Entry })
  | (LinhaBase & { tipo: 'transfer'; transfer: Transfer })
  | (LinhaBase & { tipo: 'invoice'; fatura: MonthInvoiceLine })
  | (LinhaBase & { tipo: 'purchase'; compra: CardPurchase });

export interface DiaExtrato {
  data: string;
  linhas: LinhaExtrato[];
  /** Soma, na leitura escolhida, das linhas visíveis do dia. */
  subtotalCents: number;
  /** Saldo acumulado no fim do dia (com todas as linhas, filtradas ou não); `null` sem saldo. */
  saldoCents: number | null;
}

/** Quanto a linha mexe no saldo na leitura escolhida. */
export function valorNaLeitura(item: MonthTimelineItem, leitura: MonthReading): number {
  return leitura === 'planned' ? item.plannedCents : item.actualCents;
}

export function saldoNaLeitura(item: MonthTimelineItem, leitura: MonthReading): number | null {
  return leitura === 'planned' ? item.plannedBalanceCents : item.actualBalanceCents;
}

/** Junta cada linha do `timeline` ao item que ela referencia; linhas sem item (não deveria haver) caem fora. */
export function linhasDoExtrato(visao: MonthView): LinhaExtrato[] {
  const entries = new Map(visao.entries.map((e) => [e.id, e]));
  const transfers = new Map(visao.transfers.map((t) => [t.id, t]));
  const faturas = new Map((visao.invoices ?? []).map((f) => [f.creditCardId, f]));
  const compras = new Map((visao.purchases ?? []).map((c) => [c.id, c]));
  const linhas: LinhaExtrato[] = [];
  for (const item of visao.timeline ?? []) {
    const chave = `${item.kind}:${item.refId}`;
    switch (item.kind) {
      case 'entry': {
        const entry = entries.get(item.refId);
        if (entry) linhas.push({ chave, item, tipo: entry.kind, entry });
        break;
      }
      case 'transfer': {
        const transfer = transfers.get(item.refId);
        if (transfer) linhas.push({ chave, item, tipo: 'transfer', transfer });
        break;
      }
      case 'invoice': {
        const fatura = faturas.get(item.refId);
        if (fatura) linhas.push({ chave, item, tipo: 'invoice', fatura });
        break;
      }
      case 'purchase': {
        const compra = compras.get(item.refId);
        if (compra) linhas.push({ chave, item, tipo: 'purchase', compra });
        break;
      }
    }
  }
  return linhas;
}

/**
 * Filtro de situação no extrato, com o mesmo sentido das listas por tipo: lançamento pela situação;
 * transferência é sempre efetivada; fatura "realizada" = Paga; compras não têm situação.
 */
export function passaNaSituacao(linha: LinhaExtrato, situacao: FiltroSituacao): boolean {
  if (situacao === null) return true;
  switch (linha.tipo) {
    case 'income':
    case 'expense':
      return linha.entry.status === situacao;
    case 'transfer':
      return situacao === 'settled';
    case 'invoice':
      return (linha.fatura.status === 'paid') === (situacao === 'settled');
    case 'purchase':
      return true;
  }
}

/**
 * Agrupa o extrato por dia. O servidor manda o `timeline` em ordem cronológica, com o saldo
 * acumulado de cada linha; o agrupamento percorre nessa ordem (o saldo do dia é o acumulado depois
 * da última linha do dia, filtrada ou não: é o saldo das carteiras) e só no fim inverte a exibição,
 * dias e linhas do dia, para o mais recente ficar em cima. O subtotal soma só o que passou nos filtros.
 */
export function agruparPorDia(
  linhas: readonly LinhaExtrato[],
  tipo: FiltroTipo,
  situacao: FiltroSituacao,
  leitura: MonthReading,
): DiaExtrato[] {
  const dias: DiaExtrato[] = [];
  let atual: DiaExtrato | null = null;
  for (const linha of linhas) {
    if (atual === null || atual.data !== linha.item.date) {
      atual = { data: linha.item.date, linhas: [], subtotalCents: 0, saldoCents: null };
      dias.push(atual);
    }
    atual.saldoCents = saldoNaLeitura(linha.item, leitura);
    if ((tipo === null || linha.tipo === tipo) && passaNaSituacao(linha, situacao)) {
      atual.linhas.push(linha);
      atual.subtotalCents += valorNaLeitura(linha.item, leitura);
    }
  }
  return maisRecentesPrimeiro(
    dias
      .filter((d) => d.linhas.length > 0)
      .map((d) => ({ ...d, linhas: maisRecentesPrimeiro(d.linhas) })),
  );
}

/** Tipos presentes no extrato, para mostrar só os filtros que fazem sentido. */
export function tiposPresentes(linhas: readonly LinhaExtrato[]): Set<TipoExtrato> {
  return new Set(linhas.map((l) => l.tipo));
}

const DIAS_DA_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** `2026-03-05` → `Qui, 05/03` (dia da semana pelo calendário, sem fuso). */
export function rotuloDia(data: string): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  const semana = DIAS_DA_SEMANA[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()];
  return `${semana}, ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
}

/** Valor mostrado na linha (com sinal): lançamentos e compras pelo valor, fatura pela leitura. */
export function valorDaLinha(linha: LinhaExtrato, leitura: MonthReading): number {
  switch (linha.tipo) {
    case 'income':
      return linha.entry.amountCents;
    case 'expense':
      return -linha.entry.amountCents;
    case 'transfer':
      // Entre carteiras do filtro não mexe no saldo: mostra o valor sem sinal.
      return linha.item.plannedCents !== 0 ? linha.item.plannedCents : linha.transfer.amountCents;
    case 'invoice':
      return valorNaLeitura(linha.item, leitura);
    case 'purchase':
      return linha.compra.nature === 'credit'
        ? Math.abs(linha.compra.amountCents)
        : -Math.abs(linha.compra.amountCents);
  }
}

/** A linha não conta na leitura escolhida (ex.: Prevista no Realizado). */
export function foraDaLeitura(linha: LinhaExtrato, leitura: MonthReading): boolean {
  return (
    (linha.tipo === 'income' || linha.tipo === 'expense') &&
    valorNaLeitura(linha.item, leitura) === 0
  );
}
