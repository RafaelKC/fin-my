import { AnaliseCategorias } from './analise.models';

/** Análise fictícia: Mercado no cartão e no débito, Lazer no débito, Salário; março a junho de 2026. */
export function analiseExemplo(): AnaliseCategorias {
  return {
    from: '2026-01',
    to: '2026-12',
    today: '2026-06-15',
    categories: [
      {
        id: 'c-saida',
        name: 'Saída',
        kind: 'expense',
        icon: 'tag',
        color: '#607D8B',
        isDefault: true,
        archived: false,
      },
      {
        id: 'c-entrada',
        name: 'Entrada',
        kind: 'income',
        icon: 'tag',
        color: '#2E7D6B',
        isDefault: true,
        archived: false,
      },
      {
        id: 'c-mercado',
        name: 'Mercado',
        kind: 'expense',
        icon: 'shopping-cart',
        color: '#E07A1F',
        isDefault: false,
        archived: false,
      },
      {
        id: 'c-lazer',
        name: 'Lazer',
        kind: 'expense',
        icon: 'gamepad-2',
        color: '#8E5BB5',
        isDefault: false,
        archived: false,
      },
      {
        id: 'c-salario',
        name: 'Salário',
        kind: 'income',
        icon: 'briefcase',
        color: '#3A6EA5',
        isDefault: false,
        archived: false,
      },
    ],
    items: [
      item('2026-03', 'expense', 'c-mercado', 'card', 30000, 30000),
      item('2026-04', 'expense', 'c-mercado', 'card', 30000, 30000),
      item('2026-05', 'expense', 'c-mercado', 'card', 30000, 30000),
      item('2026-06', 'expense', 'c-mercado', 'card', 60000, 60000),
      item('2026-06', 'expense', 'c-mercado', 'wallet', 10000, 10000),
      item('2026-06', 'expense', 'c-lazer', 'wallet', 20000, 0),
      item('2026-05', 'expense', 'c-lazer', 'wallet', 30000, 30000),
      item('2026-06', 'income', 'c-salario', 'wallet', 500000, 500000),
    ],
  };
}

function item(
  month: string,
  kind: 'income' | 'expense',
  categoryId: string,
  source: 'wallet' | 'card',
  cents: number,
  settledCents: number,
) {
  return {
    month,
    kind,
    categoryId,
    source,
    walletId: source === 'wallet' ? 'w-azul' : null,
    creditCardId: source === 'card' ? 'k-azul' : null,
    cents,
    settledCents,
  };
}
