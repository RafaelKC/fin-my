import { expect, test, type Page } from '@playwright/test';
import { comecarEmSaida, usarCalculadora } from './navegacao';

// API simulada: idioma inglês, data mm/dd/aaaa e ponto decimal (Perfil › Idioma e formatos).

const HOJE = '2026-03-10T12:00:00-03:00';

const usuario = (preferences: object) => ({
  id: 'u1',
  name: 'Lia',
  email: 'lia@example.com',
  preferences,
});
const PT = { language: 'pt-BR', dateFormat: 'dd/MM/yyyy', decimalSeparator: 'comma' };
const EN = { language: 'en', dateFormat: 'MM/dd/yyyy', decimalSeparator: 'dot' };
const tenant = { id: 't1', name: 'Espaço da Lia', role: 'owner' };
const sessao = (preferences: object) => ({
  accessToken: 'token',
  accessTokenExpiresAt: '2099-01-01T00:00:00Z',
  user: usuario(preferences),
  tenant,
});

const azul = {
  id: 'w-azul',
  name: 'Azul',
  type: 'checking',
  color: '#1E88E5',
  initialBalanceCents: 50000,
  initialBalanceDate: '2026-03-01',
  isPrimary: true,
  archived: false,
  currentBalanceCents: 195501,
  hasEntries: true,
  version: 1,
};

const coluna = {
  openingBalanceCents: 50000,
  walletsInitialBalanceCents: 50000,
  incomeCents: 150000,
  expenseCents: 4499,
  resultCents: 145501,
  transfersInCents: 0,
  transfersOutCents: 0,
  finalBalanceCents: 195501,
};

async function simular(page: Page, preferencias: object) {
  const envios: { metodo: string; url: string; corpo: unknown }[] = [];
  let prefs = preferencias;
  await comecarEmSaida(page);
  await page.clock.setFixedTime(HOJE);
  await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ json: sessao(prefs) }));
  await page.route('**/api/v1/me', (r) => {
    const corpo = r.request().postDataJSON() as object;
    envios.push({ metodo: r.request().method(), url: r.request().url(), corpo });
    prefs = { ...prefs, ...corpo };
    return r.fulfill({ json: { user: usuario(prefs), tenant } });
  });
  await page.route('**/api/v1/me/connected-apps', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/wallets**', (r) => r.fulfill({ json: [azul] }));
  await page.route('**/api/v1/entries/suggestions**', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/v1/entries', (r) => {
    if (r.request().method() !== 'POST') return r.fulfill({ json: [] });
    const corpo = r.request().postDataJSON() as Record<string, string>;
    envios.push({ metodo: 'POST', url: r.request().url(), corpo });
    return r.fulfill({
      status: 201,
      json: {
        id: 'e1',
        kind: corpo['kind'],
        description: corpo['description'],
        amountCents: 123450,
        date: corpo['date'],
        referenceMonth: corpo['date'].slice(0, 7),
        status: 'settled',
        walletId: corpo['walletId'],
        createdAt: '2026-03-10T15:00:00Z',
        version: 1,
      },
    });
  });
  await page.route('**/api/v1/months/*', (r) =>
    r.fulfill({
      json: {
        month: '2026-03',
        today: '2026-03-10',
        walletIds: null,
        planned: coluna,
        actual: coluna,
        entries: [
          {
            id: '1',
            kind: 'income',
            description: 'Salário',
            amountCents: 150000,
            date: '2026-03-05',
            referenceMonth: '2026-03',
            status: 'settled',
            walletId: 'w-azul',
            createdAt: '',
            version: 1,
          },
        ],
        transfers: [],
        pending: { count: 0, toReceiveCents: 0, toPayCents: 0 },
      },
    }),
  );
  return envios;
}

test.describe('idioma e formatos — API simulada', () => {
  test('preferências da conta em inglês, mm/dd/aaaa e ponto: mês, navegação e valores', async ({
    page,
  }) => {
    await simular(page, EN);
    await page.goto('/mes/2026-03');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('March 2026');
    await expect(page.getByTestId('destaque-rotulo')).toHaveText('Current balance');
    await expect(page.getByTestId('destaque-valor')).toHaveText('R$ 1,955.01');
    await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('Month');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('Lançar com ponto decimal envia o valor na forma canônica da API', async ({ page }) => {
    const envios = await simular(page, EN);
    await page.goto('/mes/2026-03');
    await page.getByTestId('lancar').click();
    await expect(page.getByRole('radiogroup', { name: 'Entry type' })).toBeVisible();

    // Modo centavos: o valor colado aparece formatado com o ponto decimal escolhido.
    await page.getByLabel('Amount', { exact: true }).fill('1,234.5');
    await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('1,234.50');
    await page.getByRole('textbox', { name: 'Description' }).fill('Rent');
    await expect(page.getByLabel('Date')).toHaveValue('03/10/2026');
    await page.getByTestId('salvar').click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    const post = envios.find((e) => e.metodo === 'POST');
    expect(post?.corpo).toMatchObject({ amount: '1234,50', date: '2026-03-10' });
  });

  test('calculadora com ponto decimal: a conta vai na forma canônica da API', async ({ page }) => {
    const envios = await simular(page, EN);
    await page.goto('/mes/2026-03');
    await page.getByTestId('lancar').click();
    await usarCalculadora(page);

    await page.getByLabel('Amount', { exact: true }).fill('1,234.5+1');
    await expect(page.getByText('= R$ 1,235.50')).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('Rent');
    await page.getByTestId('salvar').click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    const post = envios.find((e) => e.metodo === 'POST');
    expect(post?.corpo).toMatchObject({ amount: '1.234,5+1' });
  });

  test('trocar para English e ponto no Perfil traduz na hora e grava na conta', async ({
    page,
  }) => {
    const envios = await simular(page, PT);
    await page.goto('/perfil/preferencias');
    await expect(page.getByRole('heading', { name: 'Idioma e formatos' })).toBeVisible();

    await page.getByLabel('Idioma', { exact: true }).selectOption('en');
    await expect(page.getByRole('heading', { name: 'Language and formats' })).toBeVisible();
    await page.getByLabel('Decimal separator').selectOption('dot');
    await expect(page.getByLabel('Decimal separator')).toHaveValue('dot');

    expect(envios.filter((e) => e.metodo === 'PATCH').map((e) => e.corpo)).toEqual([
      { language: 'en' },
      { decimalSeparator: 'dot' },
    ]);

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Month' })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('March 2026');
    await expect(page.getByTestId('destaque-valor')).toHaveText('R$ 1,955.01');
  });
});
