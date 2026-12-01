import { expect, test, type Locator, type Page } from '@playwright/test';
import { abrirFiltrosDoMes, aplicarFiltrosDoMes } from './navegacao';

// Issue #247 — extrato da visão do mês: lista única por dia, subtotal, saldo acumulado Previsto/Realizado,
// filtro de tipo, fatura que abre as compras ali mesmo e a escolha "Extrato | Por tipo" lembrada no aparelho.

const sessao = {
  accessToken: 'token',
  accessTokenExpiresAt: '2099-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Lia', email: 'lia@example.com' },
  tenant: { id: 't1', name: 'Espaço da Lia', role: 'owner' },
};
const HOJE = '2026-03-10T12:00:00-03:00';

const azul = {
  id: 'w-azul',
  name: 'Azul',
  type: 'checking',
  color: '#1E88E5',
  initialBalanceCents: 50000,
  initialBalanceDate: '2026-03-01',
  isPrimary: true,
  archived: false,
  currentBalanceCents: 50000,
  hasEntries: true,
  version: 1,
};
const cartao = {
  id: 'c-azul',
  name: 'Cartão Azul',
  closingDay: 18,
  dueDay: 25,
  paymentWalletId: 'w-azul',
  color: '#8E24AA',
  limitCents: null,
  archived: false,
  hasPurchases: true,
  version: 1,
  currentInvoice: null,
};

const lanc = (
  id: string,
  kind: 'income' | 'expense',
  description: string,
  amountCents: number,
  status: 'planned' | 'settled',
  date: string,
) => ({
  id,
  kind,
  description,
  amountCents,
  date,
  referenceMonth: '2026-03',
  status,
  walletId: 'w-azul',
  createdAt: '',
  version: 1,
  categoryId: null,
});

const fatura = {
  creditCardId: 'c-azul',
  creditCardName: 'Cartão Azul',
  dueMonth: '2026-03',
  closingDate: '2026-03-18',
  dueDate: '2026-03-25',
  id: 'f1',
  status: 'closed',
  totalCents: 20000,
  paidCents: 0,
  remainingCents: 20000,
  plannedCents: 20000,
  actualCents: 0,
};

const linha = (
  kind: string,
  refId: string,
  date: string,
  plannedCents: number,
  actualCents: number,
  plannedBalanceCents: number,
  actualBalanceCents: number,
) => ({ kind, refId, date, plannedCents, actualCents, plannedBalanceCents, actualBalanceCents });

function coluna(abertura: number, entradas: number, saidas: number) {
  return {
    openingBalanceCents: abertura,
    walletsInitialBalanceCents: abertura,
    incomeCents: entradas,
    expenseCents: saidas,
    resultCents: entradas - saidas,
    transfersInCents: 0,
    transfersOutCents: 0,
    finalBalanceCents: abertura + entradas - saidas,
  };
}

async function simular(page: Page) {
  await page.clock.setFixedTime(HOJE);
  await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ json: sessao }));
  await page.route('**/api/v1/wallets**', (r) => r.fulfill({ json: [azul] }));
  await page.route('**/api/v1/credit-cards?**', (r) => r.fulfill({ json: [cartao] }));
  await page.route('**/api/v1/credit-cards/c-azul/invoices/2026-03', (r) =>
    r.fulfill({
      json: {
        ...fatura,
        reconciledCents: 0,
        canCarryOver: false,
        payments: [],
        previousMonth: '2026-02',
        nextMonth: '2026-04',
        purchases: [
          {
            id: 'p1',
            creditCardId: 'c-azul',
            dueMonth: '2026-03',
            description: 'Mercado do Léo',
            displayDescription: 'Mercado do Léo',
            amountCents: 20000,
            nature: 'debit',
            date: '2026-03-08',
            origin: 'manual',
            reconciled: false,
            manuallyMoved: false,
            createdAt: '',
            version: 1,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/months/*', (r) =>
    r.fulfill({
      json: {
        month: '2026-03',
        today: '2026-03-10',
        walletIds: null,
        planned: coluna(50000, 151827, 101502),
        actual: coluna(50000, 150000, 4499),
        entries: [
          lanc('2', 'income', 'Duda', 1827, 'planned', '2026-03-02'),
          lanc('1', 'income', 'Salário', 150000, 'settled', '2026-03-05'),
          lanc('3', 'expense', 'Tim', 4499, 'settled', '2026-03-10'),
          lanc(
            '4',
            'expense',
            'Léo Casa com uma descrição bem comprida',
            77003,
            'planned',
            '2026-03-20',
          ),
        ],
        transfers: [],
        invoices: [fatura],
        pending: { count: 0, toReceiveCents: 0, toPayCents: 0 },
        timeline: [
          linha('entry', '2', '2026-03-02', 1827, 0, 51827, 50000),
          linha('entry', '1', '2026-03-05', 150000, 150000, 201827, 200000),
          linha('entry', '3', '2026-03-10', -4499, -4499, 197328, 195501),
          linha('entry', '4', '2026-03-20', -77003, 0, 120325, 195501),
          linha('invoice', 'c-azul', '2026-03-25', -20000, 0, 100325, 195501),
        ],
      },
    }),
  );
}

test.describe('extrato do mês (issue #247) — API simulada', () => {
  test('abre no extrato, por dia, com saldo Previsto e Realizado', async ({ page }) => {
    await simular(page);
    await page.goto('/mes/2026-03');

    const dias = page.getByTestId('extrato-dia');
    await expect(dias).toHaveCount(5);
    // Como no extrato do banco: mais recente em cima, saldo final no topo e inicial no pé.
    await expect(dias.first().locator('h3')).toContainText('25/03');
    await expect(dias.last().locator('h3')).toContainText('02/03');
    const topo = async (l: Locator) => (await l.boundingBox())!.y;
    expect(await topo(page.getByTestId('extrato-saldo-final'))).toBeLessThan(
      await topo(dias.first()),
    );
    expect(await topo(page.getByTestId('extrato-saldo-inicial'))).toBeGreaterThan(
      await topo(dias.last()),
    );
    await expect(page.getByTestId('extrato-saldo-inicial')).toContainText('R$ 500,00');
    await expect(dias.nth(3).getByTestId('extrato-dia-saldo')).toContainText('R$ 2.018,27');
    await expect(page.getByTestId('extrato-saldo-final')).toContainText('R$ 1.003,25');

    await page.getByTestId('extrato-leitura-actual').click();
    await expect(dias.nth(3).getByTestId('extrato-dia-saldo')).toContainText('R$ 2.000,00');
    await expect(page.getByTestId('extrato-saldo-final')).toContainText('R$ 1.955,01');

    // Sem rolagem horizontal no celular (e no computador).
    const sobra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sobra).toBeLessThanOrEqual(0);
  });

  test('fatura abre as compras ali mesmo e o filtro de tipo deixa só ela', async ({ page }) => {
    await simular(page);
    await page.goto('/mes/2026-03');

    await abrirFiltrosDoMes(page);
    await page.getByTestId('filtro-tipo-invoice').click();
    await aplicarFiltrosDoMes(page);
    await expect(page).toHaveURL(/tipo=invoice/);
    await expect(page.getByTestId('extrato-linha')).toHaveCount(1);

    await page.getByTestId('extrato-fatura-expandir').click();
    await expect(page.getByTestId('extrato-fatura-compra')).toContainText('Mercado do Léo');
    await expect(page.getByTestId('extrato-fatura-compra')).toContainText('-R$ 200,00');
    await page.getByTestId('extrato-ver-fatura').click();
    await expect(page).toHaveURL(/\/cartoes\/c-azul\/faturas\/2026-03$/);
  });

  test('"Por tipo" fica lembrado ao voltar para o mês', async ({ page }) => {
    await simular(page);
    await page.goto('/mes/2026-03');
    await page.getByTestId('layout-tipo').click();
    await expect(page.getByTestId('lancamento')).toHaveCount(4);

    await page.reload();
    await expect(page.getByTestId('layout-tipo')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('extrato')).toHaveCount(0);
  });
});
