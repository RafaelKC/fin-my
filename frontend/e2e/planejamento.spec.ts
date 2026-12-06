import { expect, test, type Page } from '@playwright/test';
import { irPara } from './navegacao';
import { carteiraAzul, sessao } from './tags-api';

// 007 T005 / 011 — Tela /planejamento/:ano. API simulada em memória: a grade é calculada a partir dos
// lançamentos como o servidor faz (linha por descrição, célula = soma, totais = Entradas − Saídas).
// Visão "Por mês" (padrão, celular e computador): cartões do ano, mês aberto, edição por diálogo,
// Novo item com valor e meses. Visão "Planilha" (?visao=planilha, só computador): edição inline.

const HOJE = '2027-03-10T12:00:00-03:00';
const MESES = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);

interface Item {
  id: string;
  kind: 'income' | 'expense';
  description: string;
  month: string;
  cents: number;
  status: 'planned' | 'settled';
}

const normalizar = (texto: string) =>
  texto
    .trim()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase();

const centavos = (texto: string) =>
  Math.round(Number(texto.replace(/^=/, '').replace(/\./g, '').replace(',', '.')) * 100);

async function simular(page: Page, itens: Item[]) {
  let seq = 100;
  const estimativas = new Map<string, number>();
  /** Itens de crédito no cartão Azul (contam na fatura que vence no mês, não como Saída). */
  const creditos: { description: string; month: string; cents: number }[] = [];
  const creditosDoMes = (month: string) =>
    creditos.filter((c) => c.month === month).reduce((s, c) => s + c.cents, 0);
  const previstoDaFatura = (month: string) =>
    Math.max(estimativas.get(month) ?? 0, creditosDoMes(month));
  const linhaDeCredito = (descricao: string) => {
    const doGrupo = creditos.filter((c) => normalizar(c.description) === normalizar(descricao));
    return {
      kind: 'card',
      key: `card:c-azul:${normalizar(descricao)}`,
      creditCardId: 'c-azul',
      creditCardName: 'Azul',
      archived: false,
      description: doGrupo[0]?.description ?? descricao,
      cells: MESES.map((month) => {
        const da = doGrupo.filter((c) => c.month === month);
        return {
          month,
          plannedCents: da.reduce((s, c) => s + c.cents, 0),
          itemCount: da.length,
          active: true,
          editable: true,
        };
      }),
    };
  };
  const linhasDeCredito = () =>
    [...new Set(creditos.map((c) => normalizar(c.description)))].sort().map(linhaDeCredito);

  const linhas = (kind: 'income' | 'expense') => {
    const chaves = [
      ...new Set(itens.filter((i) => i.kind === kind).map((i) => normalizar(i.description))),
    ].sort();
    return chaves.map((chave) => {
      const doGrupo = itens.filter((i) => i.kind === kind && normalizar(i.description) === chave);
      return {
        kind,
        key: `${kind}:${chave}`,
        description: doGrupo[doGrupo.length - 1].description,
        latestWalletId: 'w-azul',
        latestDay: 10,
        latestTagIds: [],
        cells: MESES.map((month) => {
          const da = doGrupo.filter((i) => i.month === month);
          const unico = da.length === 1 && da[0].status === 'planned';
          return {
            month,
            plannedCents: da.reduce((s, i) => s + i.cents, 0),
            itemCount: da.length,
            allSettled: da.length > 0 && da.every((i) => i.status === 'settled'),
            editable: da.length === 0 || unico,
            entryId: da.length === 1 ? da[0].id : null,
          };
        }),
      };
    });
  };
  const fatura = () => ({
    creditCardId: 'c-azul',
    creditCardName: 'Azul',
    archived: false,
    cells: MESES.map((month) => ({
      month,
      plannedCents: previstoDaFatura(month),
      totalCents: 0,
      estimateCents: estimativas.get(month) ?? null,
      editable: true,
      plannedItemsCents: creditosDoMes(month),
    })),
  });
  const totais = () => {
    let saldo = 0;
    return {
      months: MESES.map((month) => {
        const soma = (kind: string) =>
          itens
            .filter((i) => i.kind === kind && i.month === month)
            .reduce((s, i) => s + i.cents, 0);
        const income = soma('income');
        const expense = soma('expense') + previstoDaFatura(month);
        saldo += income - expense;
        return {
          month,
          incomeCents: income,
          expenseCents: expense,
          resultCents: income - expense,
          finalBalanceCents: saldo,
        };
      }),
    };
  };
  const linhaDe = (kind: 'income' | 'expense', descricao: string) =>
    linhas(kind).find((l) => l.key === `${kind}:${normalizar(descricao)}`) ?? {
      kind,
      key: `${kind}:${normalizar(descricao)}`,
      description: descricao,
      latestWalletId: 'w-azul',
      latestDay: 10,
      latestTagIds: [],
      cells: MESES.map((month) => ({
        month,
        plannedCents: 0,
        itemCount: 0,
        allSettled: false,
        editable: true,
      })),
    };

  await page.clock.setFixedTime(HOJE);
  await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ json: sessao }));
  await page.route('**/api/v1/wallets**', (route) => route.fulfill({ json: [carteiraAzul] }));
  await page.route('**/api/v1/years/2027/planning', (route) =>
    route.fulfill({
      json: {
        year: 2027,
        today: '2027-03-10',
        incomeRows: linhas('income'),
        expenseRows: linhas('expense'),
        invoiceRows: [fatura()],
        cardRows: linhasDeCredito(),
        totals: totais(),
      },
    }),
  );
  await page.route('**/api/v1/years/2027/panel', (route) => {
    const coluna = (income: number, expense: number) => ({
      openingBalanceCents: 0,
      walletsInitialBalanceCents: 0,
      incomeCents: income,
      expenseCents: expense,
      resultCents: income - expense,
      transfersInCents: 0,
      transfersOutCents: 0,
      finalBalanceCents: 0,
    });
    const zero = { incomeCents: 0, expenseCents: 0, resultCents: 0, finalBalanceCents: 0 };
    return route.fulfill({
      json: {
        year: 2027,
        today: '2027-03-10',
        months: MESES.map((month) => ({
          month,
          planned: coluna(0, 0),
          actual: coluna(month <= '2027-03' ? 100000 : 0, month <= '2027-03' ? 25000 : 0),
        })),
        totals: { planned: zero, actual: zero },
      },
    });
  });
  await page.route('**/api/v1/years/2027/planning/cells', async (route) => {
    const c = route.request().postDataJSON();
    if (c.kind === 'card') {
      const da = creditos.filter(
        (i) => normalizar(i.description) === normalizar(c.description) && i.month === c.month,
      );
      if (c.value.trim() === '') da.forEach((i) => creditos.splice(creditos.indexOf(i), 1));
      else if (da[0]) da[0].cents = centavos(c.value);
      else creditos.push({ description: c.description, month: c.month, cents: centavos(c.value) });
      return route.fulfill({
        json: { row: linhaDeCredito(c.description), invoiceRow: fatura(), totals: totais() },
      });
    }
    if (c.kind === 'invoice') {
      if (c.value.trim() === '') estimativas.delete(c.month);
      else estimativas.set(c.month, centavos(c.value));
      return route.fulfill({ json: { row: fatura(), totals: totais() } });
    }
    const da = itens.filter(
      (i) =>
        i.kind === c.kind &&
        normalizar(i.description) === normalizar(c.description) &&
        i.month === c.month,
    );
    if (da.length > 1 || da.some((i) => i.status === 'settled')) {
      return route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        json: {
          code: 'planning.cell_not_editable',
          detail: 'Esta célula tem mais de um lançamento ou algum já efetivado.',
          items: da.map((i) => ({
            id: i.id,
            description: i.description,
            amountCents: i.cents,
            date: `${i.month}-10`,
            status: i.status,
            walletId: 'w-azul',
          })),
        },
      });
    }
    if (c.value.trim() === '') {
      if (da[0]) itens.splice(itens.indexOf(da[0]), 1);
    } else if (da[0]) {
      da[0].cents = centavos(c.value);
    } else {
      itens.push({
        id: `e-${seq++}`,
        kind: c.kind,
        description: c.description,
        month: c.month,
        cents: centavos(c.value),
        status: 'planned',
      });
    }
    return route.fulfill({
      json: { row: linhaDe(c.kind, c.description), totals: totais() },
    });
  });
  await page.route('**/api/v1/years/2027/planning/fill', async (route) => {
    const f = route.request().postDataJSON();
    let created = 0;
    let skipped = 0;
    if (f.kind === 'card') {
      for (const month of f.months as string[]) {
        const ocupado = creditos.some(
          (i) => normalizar(i.description) === normalizar(f.description) && i.month === month,
        );
        if (ocupado) skipped++;
        else {
          created++;
          creditos.push({ description: f.description, month, cents: centavos(f.amount) });
        }
      }
      return route.fulfill({
        json: {
          created,
          skipped,
          row: linhaDeCredito(f.description),
          invoiceRow: fatura(),
          totals: totais(),
        },
      });
    }
    for (const month of f.months as string[]) {
      const ocupado = itens.some(
        (i) =>
          i.kind === f.kind &&
          normalizar(i.description) === normalizar(f.description) &&
          i.month === month,
      );
      if (ocupado) skipped++;
      else {
        created++;
        itens.push({
          id: `e-${seq++}`,
          kind: f.kind,
          description: f.description,
          month,
          cents: centavos(f.amount),
          status: 'planned',
        });
      }
    }
    return route.fulfill({
      json: { created, skipped, row: linhaDe(f.kind, f.description), totals: totais() },
    });
  });
}

const item = (
  id: string,
  kind: Item['kind'],
  description: string,
  month: number,
  cents: number,
  status: Item['status'] = 'planned',
): Item => ({
  id,
  kind,
  description,
  month: MESES[month - 1],
  cents,
  status,
});

const celula = (page: Page, linha: string, mes: string) =>
  page.locator(`[data-linha="${linha}"] [data-testid="celula"][data-mes="${mes}"]`);
const total = (page: Page, qual: string, mes: string) =>
  page.locator(`[data-testid="total-${qual}"] [data-mes="${mes}"]`);
const cartaoMes = (page: Page, mes: string) =>
  page.locator(`[data-testid="resumo-mes"][data-mes="${mes}"]`);
const itemDoMes = (page: Page, linha: string) =>
  page.locator(`[data-testid="item"][data-linha="${linha}"]`);
const PLANILHA = '/planejamento/2027?visao=planilha';

test.describe('planejamento do ano (US1) — API simulada', () => {
  test('Planilha (US1.1): blocos, 12 meses e as linhas de total', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, [
      item('e1', 'income', 'Salário', 1, 500000),
      item('e2', 'expense', 'Tim', 1, 4499),
    ]);
    await page.goto(PLANILHA);
    await expect(page.getByTestId('planejamento-titulo')).toHaveText('Planejamento');
    await expect(page.getByTestId('planejamento-ano')).toHaveText('2027');
    await expect(page.getByTestId('mes-coluna')).toHaveCount(12);
    await expect(page.getByTestId('bloco-entradas').getByTestId('linha-nome')).toHaveText([
      'Salário',
    ]);
    await expect(page.getByTestId('bloco-saidas').getByTestId('linha-nome')).toHaveText(['Tim']);
    await expect(page.getByTestId('bloco-faturas').getByTestId('linha-nome')).toHaveText([
      'Fatura Azul',
    ]);
    await expect(celula(page, 'income:salario', '2027-01')).toContainText('5.000,00');
    await expect(total(page, 'resultado', '2027-01')).toContainText('4.955,01');
    await expect(page.locator('th.hoje')).toHaveText('MAR');
  });

  test('"Planejamento" está no menu', async ({ page }) => {
    await simular(page, []);
    await page.goto('/mes');
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
    await irPara(page, 'Planejamento');
    await expect(page).toHaveURL(/\/planejamento\/\d{4}$/);
  });

  test('Planilha: Natal 1.200 e 13º salário 1.500 em dezembro somam +300 no resultado', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, []);
    await page.goto(PLANILHA);
    await expect(total(page, 'resultado', '2027-12')).toContainText('0,00');

    const novaLinha = async (tipo: 'saida' | 'entrada', descricao: string) => {
      await page.getByTestId('nova-linha').click();
      await page.getByTestId(`nova-linha-${tipo}`).click();
      await page.getByTestId('nova-linha-descricao').fill(descricao);
      await page.getByTestId('nova-linha-criar').click();
    };

    await novaLinha('saida', 'Natal');
    await expect(page.getByTestId('bloco-saidas').getByTestId('linha-nome')).toHaveText(['Natal']);
    await celula(page, 'expense:natal', '2027-12').getByTestId('celula-valor').click();
    await page.getByTestId('celula-campo').fill('1200');
    await page.getByTestId('celula-campo').press('Enter');
    await expect(celula(page, 'expense:natal', '2027-12')).toContainText('1.200,00');
    await expect(total(page, 'resultado', '2027-12')).toContainText('-R$ 1.200,00');

    await novaLinha('entrada', '13º salário');
    await celula(page, 'income:13º salario', '2027-12').getByTestId('celula-valor').click();
    await page.getByTestId('celula-campo').fill('1500');
    await page.getByTestId('celula-campo').press('Enter');
    await expect(celula(page, 'income:13º salario', '2027-12')).toContainText('1.500,00');
    await expect(total(page, 'resultado', '2027-12')).toHaveText('R$ 300,00');
    await expect(total(page, 'entradas', '2027-12')).toContainText('1.500,00');
    await expect(total(page, 'saidas', '2027-12')).toContainText('1.200,00');
  });

  test('US3: Copiar do ano anterior lista as linhas, copia as marcadas e informa os pulados', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'confere na planilha, que é do computador');
    const itens: Item[] = [item('e9', 'expense', 'Natal', 12, 100000)];
    await simular(page, itens);
    const origem = [
      { key: 'expense:natal', kind: 'expense', description: 'Natal', cents: 120000 },
      { key: 'income:13o salario', kind: 'income', description: '13º salário', cents: 150000 },
      { key: 'expense:ipva', kind: 'expense', description: 'IPVA', cents: 90000 },
    ];
    let corpo: { rowKeys: string[]; copyEstimates: boolean } | null = null;
    await page.route('**/api/v1/years/2027/planning/copy-candidates', (route) =>
      route.fulfill({
        json: {
          rows: origem.map((o) => ({
            key: o.key,
            kind: o.kind,
            description: o.description,
            cells: [{ month: '2026-12', plannedCents: o.cents, itemCount: 1 }],
          })),
          estimates: [],
        },
      }),
    );
    await page.route('**/api/v1/years/2027/planning/copy', (route) => {
      corpo = route.request().postDataJSON();
      let created = 0;
      let skipped = 0;
      for (const o of origem.filter((x) => corpo!.rowKeys.includes(x.key))) {
        const ocupado = itens.some(
          (i) => i.kind === o.kind && normalizar(i.description) === normalizar(o.description),
        );
        if (ocupado) skipped++;
        else {
          created++;
          itens.push({
            id: `c-${created}`,
            kind: o.kind as Item['kind'],
            description: o.description,
            month: '2027-12',
            cents: o.cents,
            status: 'planned',
          });
        }
      }
      return route.fulfill({ json: { created, skipped } });
    });

    await page.goto(PLANILHA);
    await page.getByTestId('copiar-ano-anterior').click();
    await expect(page.getByTestId('copiar-linha')).toHaveCount(3);
    await expect(page.getByTestId('copiar-confirmar')).toBeDisabled();
    await page
      .locator('[data-testid="copiar-linha"][data-chave="expense:natal"]')
      .getByTestId('copiar-marcar')
      .check();
    await page
      .locator('[data-testid="copiar-linha"][data-chave="income:13o salario"]')
      .getByTestId('copiar-marcar')
      .check();
    await page.getByTestId('copiar-confirmar').click();

    await expect(page.getByTestId('aviso-planejamento')).toHaveText(
      '1 item copiado; 1 já tinha valor e foi pulado.',
    );
    expect(corpo).toEqual({
      rowKeys: ['expense:natal', 'income:13o salario'],
      copyEstimates: false,
    });
    await expect(celula(page, 'income:13º salario', '2027-12')).toContainText('1.500,00');
    // o Natal de 2027 já existia e não foi alterado; o IPVA não foi marcado
    await expect(celula(page, 'expense:natal', '2027-12')).toContainText('1.000,00');
    await expect(page.locator('[data-linha="expense:ipva"]')).toHaveCount(0);
  });

  test('US1.3, US1.4 e US1.6: alterar com expressão, apagar e desfazer', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, [item('e2', 'expense', 'Tim', 3, 4499)]);
    await page.goto(PLANILHA);

    await celula(page, 'expense:tim', '2027-03').getByTestId('celula-valor').click();
    const campo = page.getByTestId('celula-campo');
    await expect(campo).toHaveValue('44,99');
    await campo.fill('=50,99');
    await campo.press('Enter');
    await expect(celula(page, 'expense:tim', '2027-03')).toContainText('50,99');
    await expect(total(page, 'saidas', '2027-03')).toContainText('50,99');

    await celula(page, 'expense:tim', '2027-03').getByTestId('celula-valor').click();
    await expect(page.getByTestId('celula-campo')).toHaveValue('50,99');
    await page.getByTestId('celula-campo').fill('');
    await expect(page.getByTestId('celula-campo')).toHaveValue('');
    await page.getByTestId('celula-campo').press('Enter');
    await expect(total(page, 'saidas', '2027-03')).toHaveText('R$ 0,00');
  });

  test('Tab salva e vai para o mês seguinte; Esc cancela', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, [item('e2', 'expense', 'Tim', 3, 4499)]);
    await page.goto(PLANILHA);
    await celula(page, 'expense:tim', '2027-05').getByTestId('celula-valor').click();
    await page.getByTestId('celula-campo').fill('10');
    await page.getByTestId('celula-campo').press('Tab');
    await expect(celula(page, 'expense:tim', '2027-05')).toContainText('10,00');
    await expect(celula(page, 'expense:tim', '2027-06').getByTestId('celula-campo')).toBeFocused();
    await page.getByTestId('celula-campo').fill('77');
    await page.getByTestId('celula-campo').press('Escape');
    await expect(celula(page, 'expense:tim', '2027-06')).not.toContainText('77');
  });

  test('US1.5 (mês aberto): item com 2 lançamentos abre a lista, sem alterar nada', async ({
    page,
  }) => {
    await simular(page, [
      item('e1', 'expense', 'Mercado', 3, 10000),
      item('e2', 'expense', 'Mercado', 3, 5000),
    ]);
    await page.goto('/planejamento/2027?mes=2027-03');
    await expect(itemDoMes(page, 'expense:mercado')).toContainText('2 lançamentos');
    await expect(itemDoMes(page, 'expense:mercado').getByTestId('item-valor')).toHaveText(
      'R$ 150,00',
    );
    await itemDoMes(page, 'expense:mercado').getByTestId('item-editar').click();
    await expect(page.getByTestId('item-celula')).toHaveCount(2);
    await expect(page.getByTestId('itens-aviso')).toContainText('individualmente');
    await page.getByTestId('fechar').click();
    await expect(itemDoMes(page, 'expense:mercado').getByTestId('item-valor')).toHaveText(
      'R$ 150,00',
    );
  });

  test('item efetivado fica marcado e abre a lista', async ({ page }) => {
    await simular(page, [item('e1', 'expense', 'Luz', 2, 12000, 'settled')]);
    await page.goto('/planejamento/2027?mes=2027-02');
    await expect(itemDoMes(page, 'expense:luz').getByTestId('item-efetivado')).toBeVisible();
    await itemDoMes(page, 'expense:luz').getByTestId('item-editar').click();
    await expect(page.getByTestId('item-celula')).toHaveCount(1);
    await expect(page.getByTestId('item-celula')).toContainText('Efetivado');
  });

  test('Planilha: célula com lançamento efetivado fica marcada', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, [item('e1', 'expense', 'Luz', 2, 12000, 'settled')]);
    await page.goto(PLANILHA);
    await expect(celula(page, 'expense:luz', '2027-02')).toHaveClass(/efetivado/);
  });

  test('US2.4: valor na linha do cartão define a estimativa', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, []);
    await page.goto(PLANILHA);
    await celula(page, 'invoice:c-azul', '2027-05').getByTestId('celula-valor').click();
    await page.getByTestId('celula-campo').fill('800');
    await page.getByTestId('celula-campo').press('Enter');
    await expect(celula(page, 'invoice:c-azul', '2027-05')).toContainText('800,00');
    await expect(
      celula(page, 'invoice:c-azul', '2027-05').getByTestId('celula-estimativa'),
    ).toBeVisible();
    await expect(total(page, 'saidas', '2027-05')).toContainText('800,00');
  });

  test('Planilha (US1.8): Repetir em vários meses cria nos meses vazios e informa os pulados', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, [item('e1', 'expense', 'Internet', 2, 9990)]);
    await page.goto(PLANILHA);
    await page.locator('[data-linha="expense:internet"]').getByTestId('linha-menu').click();
    await page.getByTestId('menu-preencher').click();
    await page.locator('app-amount-input input').fill('300');
    await page.getByTestId('preencher-confirmar').click();
    await expect(page.getByTestId('aviso-planejamento')).toHaveText(
      '11 meses preenchidos; 1 mês já tinha valor e foi pulado.',
    );
    await expect(celula(page, 'expense:internet', '2027-01')).toContainText('300,00');
    await expect(celula(page, 'expense:internet', '2027-02')).toContainText('99,90');
    await expect(total(page, 'saidas', '2027-12')).toContainText('300,00');
  });

  test('US1.9: Transformar em recorrência abre o cadastro preenchido', async ({ page }) => {
    await simular(page, [
      item('e1', 'expense', 'Tim', 1, 4499),
      item('e2', 'expense', 'Tim', 2, 4499),
      item('e3', 'expense', 'Tim', 3, 5099),
    ]);
    await page.route('**/api/v1/credit-cards**', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/v1/tags**', (route) => route.fulfill({ json: [] }));
    await page.goto('/planejamento/2027?mes=2027-01');
    await itemDoMes(page, 'expense:tim').getByTestId('linha-menu').click();
    await page.getByTestId('menu-recorrencia').click();
    await expect(page).toHaveURL(/\/recorrencias\/nova\?/);
    await expect(page.locator('#descricao')).toHaveValue('Tim');
    await expect(page.locator('#amount-field')).toHaveValue('44,99');
    await expect(page.locator('#dia-numero')).toHaveValue('10');
    await expect(page.locator('#mes-inicial')).toHaveValue('2027-01');
  });

  test('Por mês: cartões do ano com planejado x realizado; tocar abre o mês', async ({ page }) => {
    await simular(page, [
      item('e1', 'income', 'Salário', 1, 500000),
      item('e2', 'expense', 'Tim', 1, 4499),
    ]);
    await page.goto('/planejamento/2027?visao=ano');
    await expect(page.getByTestId('planejamento-proposito')).toContainText(
      'vira lançamento previsto',
    );
    await expect(page.getByTestId('resumo-mes')).toHaveCount(12);
    await expect(page.getByTestId('planejamento-tabela')).toHaveCount(0);
    await expect(cartaoMes(page, '2027-01').getByTestId('resumo-entradas')).toContainText(
      'R$ 5.000,00',
    );
    await expect(cartaoMes(page, '2027-01').getByTestId('resumo-entradas')).toContainText(
      'realizado R$ 1.000,00',
    );
    await expect(cartaoMes(page, '2027-01').getByTestId('resumo-resultado')).toHaveText(
      'R$ 4.955,01',
    );
    await expect(cartaoMes(page, '2027-03')).toContainText('Este mês');
    await expect(cartaoMes(page, '2027-04')).not.toContainText('realizado');

    await cartaoMes(page, '2027-01').click();
    await expect(page).toHaveURL(/\/planejamento\/2027\?mes=2027-01$/);
    await expect(page.getByTestId('mes-plano-titulo')).toHaveText('Janeiro de 2027');
    await expect(page.getByTestId('secao-entradas').getByTestId('item-nome')).toHaveText([
      'Salário',
    ]);
    await page.getByTestId('mes-plano-seguinte').click();
    await expect(page.getByTestId('mes-plano-titulo')).toHaveText('Fevereiro de 2027');
    await expect(page.getByTestId('secao-saidas')).toContainText('Nada planejado em fevereiro');
    await page.getByTestId('mostrar-vazios').click();
    await expect(page.getByTestId('secao-saidas').getByTestId('item-nome')).toHaveText(['Tim']);
    await page.getByTestId('voltar-ano').click();
    await expect(page.getByTestId('resumo-mes')).toHaveCount(12);
  });

  test('Teste independente da US1 (por mês): Natal 1.200 e 13º 1.500 em dezembro somam +300', async ({
    page,
  }) => {
    await simular(page, []);
    await page.goto('/planejamento/2027?visao=ano');
    await expect(page.getByTestId('planejamento-vazio')).toContainText(
      'Nada planejado para 2027 ainda',
    );
    await cartaoMes(page, '2027-12').click();

    const novoItem = async (tipo: 'saida' | 'entrada', descricao: string, valor: string) => {
      await page.getByTestId('novo-item-mes').click();
      await page.getByTestId(`nova-linha-${tipo}`).click();
      await page.getByTestId('nova-linha-descricao').fill(descricao);
      await page.locator('app-nova-linha-dialog app-amount-input input').fill(valor);
      await expect(
        page.locator('[data-testid="nova-linha-meses"] input[data-mes="2027-12"]'),
      ).toBeChecked();
      await page.getByTestId('nova-linha-criar').click();
    };
    await novoItem('saida', 'Natal', '1200');
    await expect(itemDoMes(page, 'expense:natal').getByTestId('item-valor')).toHaveText(
      'R$ 1.200,00',
    );
    await expect(page.getByTestId('mes-plano-resultado')).toContainText('1.200,00');
    await novoItem('entrada', '13º salário', '1500');
    await expect(page.getByTestId('aviso-planejamento')).toHaveText('1 mês preenchido.');
    await expect(page.getByTestId('mes-plano-resultado')).toHaveText('R$ 300,00');
    await page.getByTestId('voltar-ano').click();
    await expect(cartaoMes(page, '2027-12').getByTestId('resumo-resultado')).toHaveText(
      'R$ 300,00',
    );
  });

  test('Por mês: editar o valor por diálogo, limpar e estimativa do cartão', async ({ page }) => {
    await simular(page, [item('e2', 'expense', 'Tim', 5, 4499)]);
    await page.goto('/planejamento/2027?mes=2027-05');
    await itemDoMes(page, 'expense:tim').getByTestId('item-editar').click();
    await expect(page.getByTestId('celula-ajuda')).toContainText('Altera o lançamento previsto');
    await page.locator('app-celula-dialog input').fill('70');
    await page.getByTestId('celula-salvar').click();
    await expect(itemDoMes(page, 'expense:tim').getByTestId('item-valor')).toHaveText('R$ 70,00');
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 70,00');

    await itemDoMes(page, 'expense:tim').getByTestId('item-editar').click();
    await page.getByTestId('celula-limpar').click();
    await expect(page.getByTestId('secao-saidas')).toContainText('Nada planejado em maio');
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 0,00');

    await page.getByTestId('mostrar-vazios').click();
    await itemDoMes(page, 'invoice:c-azul').getByTestId('item-editar').click();
    await expect(page.getByTestId('celula-ajuda')).toContainText('Não cria compra');
    await page.locator('app-celula-dialog input').fill('800');
    await page.getByTestId('celula-salvar').click();
    await expect(itemDoMes(page, 'invoice:c-azul').getByTestId('item-valor')).toHaveText(
      'R$ 800,00',
    );
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 800,00');
  });

  test('Por mês: Novo item do tipo Crédito entra na fatura do cartão, sem contar duas vezes', async ({
    page,
  }) => {
    await simular(page, [item('e2', 'expense', 'Tim', 5, 4499)]);
    await page.goto('/planejamento/2027?mes=2027-05');
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 44,99');
    await page.getByTestId('novo-item-mes').click();
    await page.getByTestId('nova-linha-credito').click();
    await expect(page.getByTestId('nova-linha-cartao')).toHaveValue('c-azul');
    await expect(page.getByTestId('nova-linha-mais')).toHaveCount(0);
    await page.getByTestId('nova-linha-descricao').fill('Streaming');
    await page.locator('app-nova-linha-dialog app-amount-input input').fill('49,90');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.getByTestId('nova-linha-criar').click();

    const credito = itemDoMes(page, 'card:c-azul:streaming');
    await expect(credito.getByTestId('item-valor')).toHaveText('R$ 49,90');
    await expect(credito.getByTestId('item-cartao')).toContainText('Azul');
    await expect(page.getByTestId('secao-faturas').getByTestId('item-nome')).toHaveText([
      'Fatura Azul',
      'Streaming',
    ]);
    await expect(
      itemDoMes(page, 'invoice:c-azul').getByTestId('item-credito-planejado'),
    ).toHaveText('crédito planejado R$ 49,90');
    await expect(page.getByTestId('secao-saidas').getByTestId('item-nome')).toHaveText(['Tim']);
    // Saídas = Tim + fatura (que já inclui o crédito): 44,99 + 49,90.
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 94,89');

    await credito.getByTestId('item-editar').click();
    await expect(page.getByTestId('celula-ajuda')).toContainText('Não cria compra nem saída');
    await page.getByTestId('celula-limpar').click();
    await expect(itemDoMes(page, 'card:c-azul:streaming')).toHaveCount(0);
    await expect(page.getByTestId('mes-plano-saidas')).toHaveText('R$ 44,99');
  });

  test('Novo item Crédito em tela baixa: o diálogo cabe na tela e rola até o botão', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile', 'tela de celular');
    await page.setViewportSize({ width: 360, height: 640 });
    await simular(page, []);
    await page.goto('/planejamento/2027?mes=2027-05');
    await page.getByTestId('novo-item-mes').click();
    await page.getByTestId('nova-linha-credito').click();
    const painel = page.locator('.dialogo-rolavel');
    const caixa = (await painel.boundingBox())!;
    expect(caixa.y).toBeGreaterThanOrEqual(0);
    expect(caixa.y + caixa.height).toBeLessThanOrEqual(640);
    await page.getByTestId('nova-linha-descricao').fill('Streaming');
    await page.locator('app-nova-linha-dialog app-amount-input input').fill('49,90');
    await page.getByTestId('nova-linha-criar').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('nova-linha-criar')).toBeInViewport();
    await page.getByTestId('nova-linha-criar').click();
    await expect(itemDoMes(page, 'card:c-azul:streaming').getByTestId('item-valor')).toHaveText(
      'R$ 49,90',
    );
  });

  test('Planilha: item de crédito fica sob a fatura e soma uma vez no total', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'a planilha é do computador');
    await simular(page, []);
    await page.goto(PLANILHA);
    await page.getByTestId('nova-linha').click();
    await page.getByTestId('nova-linha-credito').click();
    await page.getByTestId('nova-linha-descricao').fill('Streaming');
    await page.getByTestId('nova-linha-criar').click();
    await expect(page.getByTestId('bloco-faturas').getByTestId('linha-nome')).toHaveText([
      'Fatura Azul',
      /Streaming\s+Azul/,
    ]);
    await celula(page, 'card:c-azul:streaming', '2027-04').getByTestId('celula-valor').click();
    await page.getByTestId('celula-campo').fill('49,90');
    await page.getByTestId('celula-campo').press('Enter');
    await expect(celula(page, 'card:c-azul:streaming', '2027-04')).toContainText('49,90');
    await expect(celula(page, 'invoice:c-azul', '2027-04')).toContainText('49,90');
    await expect(total(page, 'saidas', '2027-04')).toHaveText('R$ 49,90');
  });

  test('Por mês: Repetir em vários meses a partir do mês aberto', async ({ page }) => {
    await simular(page, [item('e1', 'expense', 'Internet', 10, 9990)]);
    await page.goto('/planejamento/2027?mes=2027-10');
    await itemDoMes(page, 'expense:internet').getByTestId('linha-menu').click();
    await page.getByTestId('menu-preencher').click();
    await expect(page.getByTestId('preencher-ajuda')).toContainText('não mudam');
    await page.locator('app-preencher-dialog app-amount-input input').fill('100');
    await page.getByTestId('preencher-confirmar').click();
    await expect(page.getByTestId('aviso-planejamento')).toHaveText(
      '2 meses preenchidos; 1 mês já tinha valor e foi pulado.',
    );
    await page.getByTestId('mes-plano-seguinte').click();
    await expect(itemDoMes(page, 'expense:internet').getByTestId('item-valor')).toHaveText(
      'R$ 100,00',
    );
  });

  test('celular: abre no mês de hoje, "Ver o ano" mostra os 12 meses, sem rolagem horizontal', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile', 'versão celular');
    await simular(page, [item('e2', 'expense', 'Tim', 3, 4499)]);
    const semRolagem = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    await page.goto('/planejamento/2027');
    await expect(page.getByTestId('mes-plano-titulo')).toHaveText('Março de 2027');
    await expect(itemDoMes(page, 'expense:tim')).toBeVisible();
    await expect(page.getByTestId('planejamento-tabela')).toHaveCount(0);
    expect(await semRolagem()).toBe(true);

    await page.getByTestId('voltar-ano').click();
    await expect(page).toHaveURL(/\/planejamento\/2027\?visao=ano$/);
    await expect(page.getByTestId('resumo-mes')).toHaveCount(12);
    await expect(page.getByTestId('visao-planilha')).toHaveCount(0);
    await expect(page.getByTestId('copiar-ano-anterior')).toBeVisible();
    await expect(page.getByTestId('nova-linha')).toBeVisible();
    expect(await semRolagem()).toBe(true);
    // o voltar do navegador reabre o mês
    await page.goBack();
    await expect(page.getByTestId('mes-plano-titulo')).toHaveText('Março de 2027');
  });

  test('computador: abre nos 12 meses', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'versão computador');
    await simular(page, []);
    await page.goto('/planejamento/2027');
    await expect(page.getByTestId('resumo-mes')).toHaveCount(12);
    await expect(page.getByTestId('mes-planejamento')).toHaveCount(0);
  });
});
