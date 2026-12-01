import type { Entry } from '../../lancamento/entry.models';
import type { MonthTimelineItem, MonthView } from '../month.models';
import {
  agruparPorDia,
  foraDaLeitura,
  lerTipo,
  linhasDoExtrato,
  rotuloDia,
  tiposPresentes,
  valorDaLinha,
} from './extrato-logic';

const entry = (id: string, p: Partial<Entry> = {}): Entry => ({
  id,
  kind: 'expense',
  description: 'Tim',
  amountCents: 1000,
  date: '2026-03-05',
  referenceMonth: '2026-03',
  status: 'settled',
  walletId: 'w-azul',
  createdAt: '',
  version: 1,
  ...p,
});
const item = (
  kind: MonthTimelineItem['kind'],
  refId: string,
  date: string,
  planned: number,
  actual: number,
  plannedBalance: number | null,
  actualBalance: number | null,
): MonthTimelineItem => ({
  kind,
  refId,
  date,
  plannedCents: planned,
  actualCents: actual,
  plannedBalanceCents: plannedBalance,
  actualBalanceCents: actualBalance,
});
const col = {
  openingBalanceCents: 0,
  walletsInitialBalanceCents: 0,
  incomeCents: 0,
  expenseCents: 0,
  resultCents: 0,
  transfersInCents: 0,
  transfersOutCents: 0,
  finalBalanceCents: 0,
};
const visao = (p: Partial<MonthView>): MonthView => ({
  month: '2026-03',
  today: '2026-03-10',
  walletIds: null,
  planned: col,
  actual: col,
  entries: [],
  transfers: [],
  pending: { count: 0, toReceiveCents: 0, toPayCents: 0 },
  ...p,
});

describe('extrato-logic', () => {
  const v = visao({
    entries: [
      entry('a', { kind: 'income', amountCents: 5000 }),
      entry('b', { status: 'planned', amountCents: 2000 }),
      entry('c', { date: '2026-03-06' }),
    ],
    transfers: [
      {
        id: 't',
        fromWalletId: 'w-azul',
        toWalletId: 'w-verde',
        amountCents: 700,
        date: '2026-03-06',
        description: 'Transferência',
        createdAt: '',
        version: 1,
      },
    ],
    timeline: [
      item('entry', 'a', '2026-03-05', 5000, 5000, 5000, 5000),
      item('entry', 'b', '2026-03-05', -2000, 0, 3000, 5000),
      item('entry', 'c', '2026-03-06', -1000, -1000, 2000, 4000),
      item('transfer', 't', '2026-03-06', -700, -700, 1300, 3300),
      item('entry', 'sumiu', '2026-03-07', -1, -1, 1299, 3299),
    ],
  });
  const linhas = linhasDoExtrato(v);

  it('junta o timeline aos itens e ignora referências que não existem', () => {
    expect(linhas.map((l) => l.tipo)).toEqual(['income', 'expense', 'expense', 'transfer']);
    expect(tiposPresentes(linhas)).toEqual(new Set(['income', 'expense', 'transfer']));
  });

  it('agrupa por dia, mais recente em cima: subtotal das linhas visíveis, saldo do fim do dia mesmo filtrado', () => {
    const todos = agruparPorDia(linhas, null, null, 'planned');
    expect(todos.map((d) => [d.data, d.subtotalCents, d.saldoCents])).toEqual([
      ['2026-03-06', -1700, 1300],
      ['2026-03-05', 3000, 3000],
    ]);
    // Dentro do dia também: a última linha do servidor vem primeiro.
    expect(todos[1].linhas.map((l) => l.tipo)).toEqual(['expense', 'income']);
    const soSaidas = agruparPorDia(linhas, 'expense', null, 'actual');
    expect(soSaidas.map((d) => [d.data, d.subtotalCents, d.saldoCents])).toEqual([
      ['2026-03-06', -1000, 3300],
      ['2026-03-05', 0, 5000],
    ]);
    expect(agruparPorDia(linhas, null, 'planned', 'planned').map((d) => d.data)).toEqual([
      '2026-03-05',
    ]);
  });

  it('valor da linha tem sinal; prevista no Realizado fica de fora', () => {
    expect(linhas.map((l) => valorDaLinha(l, 'planned'))).toEqual([5000, -2000, -1000, -700]);
    expect(foraDaLeitura(linhas[1], 'actual')).toBe(true);
    expect(foraDaLeitura(linhas[1], 'planned')).toBe(false);
  });

  it('transferência entre carteiras do filtro mostra o valor sem sinal', () => {
    const interna = linhasDoExtrato(
      visao({
        transfers: v.transfers,
        timeline: [item('transfer', 't', '2026-03-06', 0, 0, 0, 0)],
      }),
    );
    expect(valorDaLinha(interna[0], 'planned')).toBe(700);
  });

  it('lê o tipo da query e escreve o dia com o dia da semana', () => {
    expect(lerTipo('invoice')).toBe('invoice');
    expect(lerTipo('outro')).toBeNull();
    expect(lerTipo(null)).toBeNull();
    expect(rotuloDia('2026-03-01')).toBe('Dom, 01/03');
    expect(rotuloDia('2026-12-25')).toBe('Sex, 25/12');
  });
});
