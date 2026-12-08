import { PendingChargeItem } from '../settlement.models';
import { linha } from '../testing';
import {
  agruparPorMes,
  chaveItem,
  intervaloDeMeses,
  montarCobrancaDosItens,
  previstasDoMes,
  selecionados,
  totalCentavos,
} from './cobranca-logic';

function item(parcial: Partial<PendingChargeItem>): PendingChargeItem {
  return {
    type: 'expense',
    id: 'e1',
    description: 'Pizza',
    date: '2026-03-10',
    month: '2026-03',
    signedCents: 5000,
    ...parcial,
  };
}

const pizza = item({});
const estorno = item({
  type: 'card_purchase',
  id: 'c1',
  description: 'Estorno',
  signedCents: -953,
});
const cinema = item({
  id: 'e2',
  description: 'Cinema',
  date: '2026-02-03',
  month: '2026-02',
  signedCents: 3000,
});

describe('cobrança dos gastos escolhidos', () => {
  it('agrupa por mês: cronológico no extrato e recentes primeiro na tela', () => {
    expect(agruparPorMes([cinema, pizza, estorno]).map((g) => g.month)).toEqual([
      '2026-02',
      '2026-03',
    ]);
    expect(agruparPorMes([cinema, pizza, estorno], true).map((g) => g.month)).toEqual([
      '2026-03',
      '2026-02',
    ]);
    expect(agruparPorMes([cinema, pizza, estorno])[1].itens).toEqual([pizza, estorno]);
  });

  it('total soma os marcados, com crédito negativo', () => {
    const marcados = new Set([chaveItem(pizza), chaveItem(estorno)]);
    const escolhidos = selecionados([cinema, pizza, estorno], marcados);
    expect(escolhidos).toEqual([pizza, estorno]);
    expect(totalCentavos(escolhidos)).toBe(4047);
  });

  it('a Entrada leva o valor da soma e os gastos cobrados', () => {
    const entrada = montarCobrancaDosItens(linha(), '2026-03', '2026-03-15', [pizza, estorno]);
    expect(entrada.amountCents).toBe(4047);
    expect(entrada.tagIds).toEqual(['t-bruna']);
    expect(entrada.referenceMonth).toBe('2026-03');
    expect(entrada.chargedItems).toEqual([
      { type: 'expense', id: 'e1' },
      { type: 'card_purchase', id: 'c1' },
    ]);
  });

  it('intervalo dos meses escolhidos', () => {
    expect(intervaloDeMeses([pizza, cinema])).toEqual(['2026-02', '2026-03']);
    expect(intervaloDeMeses([])).toBeNull();
  });
});

describe('previstas do mês', () => {
  it('só as Entradas ainda não recebidas, no mês aberto', () => {
    const previstas = previstasDoMes(
      [
        {
          group: 'spent',
          type: 'expense',
          id: 'x',
          description: 'Gasto',
          date: '2026-03-01',
          signedCents: 100,
        },
        {
          group: 'charged',
          type: 'income',
          id: 'r1',
          description: 'YT Music',
          date: '2026-03-15',
          signedCents: 2990,
          received: false,
        },
        {
          group: 'charged',
          type: 'income',
          id: 'r2',
          description: 'Pago',
          date: '2026-03-02',
          signedCents: 500,
          received: true,
        },
      ],
      '2026-03',
    );
    expect(previstas).toEqual([
      {
        type: 'income',
        id: 'r1',
        description: 'YT Music',
        date: '2026-03-15',
        month: '2026-03',
        signedCents: 2990,
      },
    ]);
    expect(chaveItem(previstas[0])).toBe('income:r1');
  });
});
