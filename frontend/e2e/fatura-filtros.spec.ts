import { expect, test, type Page } from '@playwright/test';
import { HOJE, TAGS, carteiraAzul, sessao } from './tags-api';
import { abrirFiltrosDoMes, aplicarFiltrosDoMes } from './navegacao';

// Fatura: filtros no mesmo painel da visão do mês (conferência, compra, categorias e tags, com
// chips e a URL) e a lista na ordem da data da compra original, como no app do banco. A API
// simulada filtra como o servidor e devolve o total filtrado. Dados fictícios.

const SHOTS = process.env['E2E_SHOTS'];

const cartao = {
  id: 'c-verde',
  name: 'Verde',
  closingDay: 18,
  dueDay: 25,
  paymentWalletId: 'w-azul',
  color: '#43A047',
  limitCents: null,
  archived: false,
  hasPurchases: true,
  version: 1,
  availableLimitCents: null,
};

const categorias = [
  { id: 'k-saida', name: 'Saída', kind: 'expense', isDefault: true },
  { id: 'k-mercado', name: 'Mercado', kind: 'expense', isDefault: false },
  { id: 'k-casa', name: 'Casa', kind: 'expense', isDefault: false },
  { id: 'k-salario', name: 'Salário', kind: 'income', isDefault: false },
].map((c) => ({ ...c, icon: 'tag', color: '#8193FF', archived: false, version: 1 }));

interface Compra {
  id: string;
  descricao: string;
  centavos: number;
  data: string;
  original: string;
  categoria: string | null;
  tags: string[];
  conferida: boolean;
  parcela: [number, number] | null;
}

// Ordem do servidor: pela data da compra original.
const compras: Compra[] = [
  {
    id: 'p1',
    descricao: 'TV',
    centavos: 19108,
    data: '2026-03-15',
    original: '2026-01-15',
    categoria: 'k-casa',
    tags: ['t-casa'],
    conferida: true,
    parcela: [3, 10],
  },
  {
    id: 'p2',
    descricao: 'Guarda-roupa',
    centavos: 9783,
    data: '2026-02-21',
    original: '2026-02-21',
    categoria: 'k-casa',
    tags: [],
    conferida: false,
    parcela: [2, 4],
  },
  {
    id: 'p3',
    descricao: 'Feira',
    centavos: 4000,
    data: '2026-02-20',
    original: '2026-02-20',
    categoria: 'k-mercado',
    tags: ['t-bruna'],
    conferida: false,
    parcela: null,
  },
  {
    id: 'p4',
    descricao: 'Padaria',
    centavos: 1200,
    data: '2026-03-02',
    original: '2026-03-02',
    categoria: null,
    tags: [],
    conferida: true,
    parcela: null,
  },
];

const dto = (c: Compra) => ({
  id: c.id,
  creditCardId: 'c-verde',
  dueMonth: '2026-03',
  description: c.descricao,
  displayDescription: c.parcela ? `${c.descricao} ${c.parcela[0]}/${c.parcela[1]}` : c.descricao,
  amountCents: c.centavos,
  nature: 'debit',
  date: c.data,
  originalDate: c.original,
  origin: c.parcela ? 'installment' : 'manual',
  reconciled: c.conferida,
  manuallyMoved: false,
  notes: null,
  installmentPlanId: c.parcela ? `pl-${c.id}` : null,
  installmentNumber: c.parcela?.[0] ?? null,
  installmentTotal: c.parcela?.[1] ?? null,
  createdAt: '2026-03-01T12:00:00Z',
  createdVia: 'app',
  version: 1,
  tagIds: c.tags,
  settlementTagId: c.tags.includes('t-bruna') ? 't-bruna' : null,
  splitGroupId: null,
  splitCount: 0,
  categoryId: c.categoria,
});

async function simular(page: Page): Promise<string[]> {
  const consultas: string[] = [];
  await page.clock.setFixedTime(HOJE);
  await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ json: sessao }));
  await page.route('**/api/v1/wallets**', (route) => route.fulfill({ json: [carteiraAzul] }));
  await page.route('**/api/v1/tags**', (route) => route.fulfill({ json: TAGS }));
  await page.route('**/api/v1/categories**', (route) => route.fulfill({ json: categorias }));
  await page.route('**/api/v1/credit-cards/c-verde', (route) => route.fulfill({ json: cartao }));
  await page.route('**/api/v1/credit-cards/c-verde/invoices/*', (route) => {
    const url = new URL(route.request().url());
    const mes = url.pathname.split('/').at(-1)!;
    consultas.push(`${mes}${url.search}`);
    const lista = (nome: string) => url.searchParams.get(nome)?.split(',') ?? [];
    const tags = lista('tagIds');
    const cats = lista('categoryIds');
    const conferida = url.searchParams.get('reconciled');
    const parcelada = url.searchParams.get('installment');
    const doMes = mes === '2026-03' ? compras : [];
    const filtradas = doMes.filter(
      (c) =>
        (tags.length === 0 || c.tags.some((t) => tags.includes(t))) &&
        (cats.length === 0 || cats.includes(c.categoria ?? 'k-saida')) &&
        (conferida === null || c.conferida === (conferida === 'true')) &&
        (parcelada === null || (c.parcela !== null) === (parcelada === 'true')),
    );
    const total = doMes.reduce((s, c) => s + c.centavos, 0);
    const filtrado = url.search !== '';
    return route.fulfill({
      json: {
        creditCardId: 'c-verde',
        dueMonth: mes,
        closingDate: `${mes}-18`,
        dueDate: `${mes}-25`,
        id: 'f1',
        status: 'closed',
        totalCents: total,
        paidCents: 0,
        remainingCents: total,
        reconciledCents: 0,
        canCarryOver: false,
        purchases: filtradas.map(dto),
        payments: [],
        previousMonth: '2026-02',
        nextMonth: '2026-04',
        filteredTotalCents: filtrado ? filtradas.reduce((s, c) => s + c.centavos, 0) : null,
        settlementSubtotals: [],
      },
    });
  });
  return consultas;
}

const descricoes = (page: Page) => page.getByTestId('descricao').allTextContents();

test.describe('fatura: filtros e ordem da compra original — API simulada', () => {
  test('lista pela compra original, a mais recente em cima, com a data dela na parcela', async ({
    page,
  }) => {
    await simular(page);
    await page.goto('/cartoes/c-verde/faturas/2026-03');
    await expect(page.getByTestId('compra')).toHaveCount(4);
    expect(await descricoes(page)).toEqual(['Padaria', 'Feira', 'Guarda-roupa', 'TV']);
    const tv = page.getByTestId('compra').last();
    await expect(tv.getByTestId('data-compra')).toHaveText('15/01');
    await expect(tv.getByTestId('parcela')).toHaveText('3/10');
    if (SHOTS) {
      await page.waitForTimeout(500); // fim das animações
      await page.screenshot({ path: `${SHOTS}/fatura2-lista-${test.info().project.name}.png` });
    }
  });

  test('painel "Filtros": conferência, compra, categoria e tag com chips, URL e total filtrado', async ({
    page,
  }) => {
    const consultas = await simular(page);
    await page.goto('/cartoes/c-verde/faturas/2026-03');
    await expect(page.getByTestId('compra')).toHaveCount(4);
    await expect(page.getByTestId('filtro-tags-abrir')).toHaveCount(0);

    await abrirFiltrosDoMes(page);
    const painel = page.getByRole('dialog', { name: 'Filtros' });
    await expect(painel.getByTestId('filtro-categoria')).toHaveCount(3); // só Saídas
    if (SHOTS) {
      await page.waitForTimeout(500); // fim das animações
      await page.screenshot({ path: `${SHOTS}/fatura2-painel-${test.info().project.name}.png` });
    }
    await painel.getByTestId('filtro-conferida-nao').click();
    await painel.locator('[data-testid="filtro-categoria"][data-categoria="Casa"]').click();
    await aplicarFiltrosDoMes(page);

    await expect(page).toHaveURL(/categorias=k-casa/);
    await expect(page).toHaveURL(/conferida=nao/);
    await expect(page.getByTestId('compra')).toHaveCount(1);
    expect(await descricoes(page)).toEqual(['Guarda-roupa']);
    await expect(page.getByTestId('total-filtrado')).toContainText('R$ 97,83');
    await expect(page.getByTestId('total')).toContainText('R$ 340,91');
    await expect(page.getByTestId('filtros-contador')).toHaveText('2');
    expect(consultas).toContain('2026-03?categoryIds=k-casa&reconciled=false');
    if (SHOTS) {
      await page.waitForTimeout(500); // fim das animações
      await page.screenshot({ path: `${SHOTS}/fatura2-filtrada-${test.info().project.name}.png` });
    }

    // a URL guarda os filtros: recarregar mantém
    await page.reload();
    await expect(page.getByTestId('compra')).toHaveCount(1);
    await expect(page.getByTestId('filtros-ativos')).toContainText('Casa');

    // tirar o chip "Não conferidas" deixa só a categoria
    await page.getByRole('button', { name: 'Remover filtro Não conferidas' }).click();
    await expect(page.getByTestId('compra')).toHaveCount(2);

    // trocar de fatura segue com o filtro
    await page.getByTestId('fatura-seguinte').click();
    await expect(page).toHaveURL(/faturas\/2026-04\?categorias=k-casa/);
    await expect(page.getByTestId('sem-compras')).toHaveText(
      'Nenhuma compra com estes filtros nesta fatura.',
    );

    await page.getByRole('button', { name: 'Remover filtro Casa' }).click();
    await expect(page).toHaveURL(/faturas\/2026-04$/);
    await expect(page.getByTestId('sem-compras')).toHaveText('Nenhuma compra nesta fatura.');
  });

  test('parceladas e tag de acerto juntas; nada vaza para o lado', async ({ page }) => {
    await simular(page);
    await page.goto('/cartoes/c-verde/faturas/2026-03?compra=parcelada&tags=t-casa');
    await expect(page.getByTestId('compra')).toHaveCount(1);
    expect(await descricoes(page)).toEqual(['TV']);
    await expect(page.getByTestId('filtros-ativos')).toContainText('Parceladas');
    await expect(page.getByTestId('filtros-ativos')).toContainText('Casa');
    const largura = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      tela: window.innerWidth,
    }));
    expect(largura.doc).toBeLessThanOrEqual(largura.tela);
    await page.getByTestId('filtros-limpar-tudo').click();
    await expect(page.getByTestId('compra')).toHaveCount(4);
  });
});
