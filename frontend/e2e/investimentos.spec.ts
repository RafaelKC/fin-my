import { expect, test, type Page } from '@playwright/test';

const sessao = {
  accessToken: 'token',
  accessTokenExpiresAt: '2099-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Lia', email: 'lia@example.com' },
  tenant: { id: 't1', name: 'Espaço da Lia', role: 'owner' },
};

const periodo = {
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
};

const reserva = {
  id: 'i1',
  name: 'Reserva de emergência',
  type: 'reserve',
  color: '#43A047',
  bank: null,
  initialBalanceCents: 100000,
  initialBalanceDate: '2026-03-31',
  balanceCents: 130000,
  plannedBalanceCents: 130000,
  investedCents: 130000,
  lastValuationDate: null as string | null,
  goalCents: null,
  goalDate: null,
  archived: false,
  version: 1,
  period: { ...periodo, yieldCents: 0, rate: 0, endBalanceCents: 130000 },
};

/** API de investimentos em memória: o exemplo da issue #287 (aporte 500, saque 200, vale 1.313 → rendeu 13,00 e 1,03%). */
async function simularApi(page: Page) {
  const item = { ...reserva };
  const movimentos: Record<string, unknown>[] = [];
  let valuationBody: Record<string, unknown> | null = null;

  await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ json: sessao }));
  await page.route('**/api/v1/wallets**', (route) =>
    route.fulfill({
      json: [
        {
          id: 'w1',
          name: 'Azul',
          type: 'checking',
          color: '#1E88E5',
          initialBalanceCents: 0,
          initialBalanceDate: '2026-01-01',
          isPrimary: true,
          archived: false,
          currentBalanceCents: -30000,
          hasEntries: true,
          version: 1,
        },
      ],
    }),
  );
  await page.route('**/api/v1/investments**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const caminho = url.pathname.replace('/api/v1/investments', '');
    if (caminho === '' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          from: '2026-04-01',
          to: '2026-04-30',
          savedCents: item.balanceCents,
          yieldCents: item.period.yieldCents,
          items: [item],
        },
      });
    }
    if (caminho === '/i1/valuation-preview') {
      expect(url.searchParams.get('balance')).toBe('1313,00');
      return route.fulfill({
        json: { since: '2026-03-31', yieldCents: 1300, balanceCents: 131300 },
      });
    }
    if (caminho === '/i1/valuations' && req.method() === 'POST') {
      valuationBody = req.postDataJSON();
      Object.assign(item, {
        balanceCents: 131300,
        plannedBalanceCents: 131300,
        lastValuationDate: '2026-04-30',
        period: periodo,
      });
      const m = {
        id: 'm3',
        source: 'movement',
        kind: 'valuation',
        amountCents: 131300,
        date: '2026-04-30',
        status: 'settled',
        walletId: null,
        description: null,
        notes: null,
        yieldCents: 1300,
        recurrenceId: null,
        createdAt: '2026-04-30T12:00:00Z',
        createdVia: 'app',
        version: 1,
      };
      movimentos.unshift(m);
      return route.fulfill({ status: 201, json: { movement: m, investment: item } });
    }
    if (caminho === '/i1' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          investment: item,
          series: [
            { date: '2026-03-31', balanceCents: 100000, investedCents: 100000 },
            { date: '2026-04-10', balanceCents: 150000, investedCents: 150000 },
            { date: '2026-04-20', balanceCents: 130000, investedCents: 130000 },
            ...(item.lastValuationDate
              ? [{ date: '2026-04-30', balanceCents: 131300, investedCents: 130000 }]
              : []),
          ],
          movements: movimentos,
        },
      });
    }
    return route.fulfill({ status: 404, json: { status: 404, code: 'investment.not_found' } });
  });
  return { corpoDaAtualizacao: () => valuationBody };
}

test.describe('Investimentos e reservas (issue #287)', () => {
  test('Atualizar valor mostra "Rendeu R$ 13,00 desde 31/03" e o período passa a render 1,03%', async ({
    page,
  }) => {
    const api = await simularApi(page);
    await page.goto('/investimentos');

    await expect(page.getByTestId('total-guardado')).toHaveText('R$ 1.300,00');
    await page.getByTestId('investimento').click();
    await expect(page.getByTestId('saldo-investimento')).toHaveText('R$ 1.300,00');

    await page.getByTestId('atualizar-valor').click();
    await page.getByTestId('mov-valor').fill('1313');
    await page.getByTestId('mov-data').fill('2026-04-30');
    await expect(page.getByTestId('previa-rendimento')).toContainText(
      'Rendeu R$ 13,00 desde 31/03',
    );
    await page.getByTestId('mov-salvar').click();

    await expect(page.getByTestId('saldo-investimento')).toHaveText('R$ 1.313,00');
    await expect(page.getByTestId('rendimento-periodo')).toContainText('R$ 13,00 · 1,03%');
    await expect(page.getByTestId('movimento').first()).toContainText('rendeu R$ 13,00');
    expect(api.corpoDaAtualizacao()).toMatchObject({ balance: '1313', date: '2026-04-30' });
  });
});
