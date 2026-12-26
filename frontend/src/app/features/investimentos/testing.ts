import { Investment, InvestmentMovement } from './investment.models';

export function investimento(parcial: Partial<Investment> = {}): Investment {
  return {
    id: 'i-reserva',
    name: 'Reserva de emergência',
    type: 'reserve',
    color: '#43A047',
    bank: null,
    initialBalanceCents: 100000,
    initialBalanceDate: '2026-03-31',
    balanceCents: 131300,
    plannedBalanceCents: 131300,
    investedCents: 130000,
    lastValuationDate: '2026-04-30',
    goalCents: null,
    goalDate: null,
    archived: false,
    version: 3,
    period: {
      from: '2026-04-01',
      to: '2026-04-30',
      startDate: '2026-03-31',
      startBalanceCents: 100000,
      endDate: '2026-04-30',
      endBalanceCents: 131300,
      contributionsCents: 50000,
      withdrawalsCents: 20000,
      yieldCents: 1300,
      rate: 0.010263,
    },
    ...parcial,
  };
}

export function movimento(parcial: Partial<InvestmentMovement> = {}): InvestmentMovement {
  return {
    id: 'm-1',
    source: 'transfer',
    kind: 'contribution',
    amountCents: 50000,
    date: '2026-04-10',
    status: 'settled',
    walletId: 'w-azul',
    description: 'Aporte em Reserva de emergência',
    notes: null,
    yieldCents: null,
    recurrenceId: null,
    createdAt: '2026-04-10T12:00:00Z',
    createdVia: 'app',
    version: 1,
    ...parcial,
  };
}
