import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { carteira } from '../carteiras/testing';
import { PlanejamentoPage } from './planejamento.page';
import { YearPanel } from '../painel/panel.models';
import { PlanningGrid } from './planning.models';
import { creditoAzul, faturaAzul, grade2027, linha, totais } from './testing';
import { Dialogo } from '@/shared/ui/dialogo';
import { Avisos } from '@/shared/ui/avisos';
import { provideZard } from '@/shared/core/provider/providezard';

const MESES_CELULA = (el: Element, mes: string) =>
  el.querySelector(`[data-testid="celula"][data-mes="${mes}"]`)!;

/** Painel de 2027 com Realizado de R$ 4.000,00 de entradas e R$ 1.250,00 de saídas por mês. */
function painel2027(): YearPanel {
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
  return {
    year: 2027,
    today: '2027-03-20',
    months: Array.from({ length: 12 }, (_, i) => ({
      month: `2027-${String(i + 1).padStart(2, '0')}`,
      planned: coluna(0, 0),
      actual: coluna(400000, 125000),
    })),
    totals: {
      planned: { incomeCents: 0, expenseCents: 0, resultCents: 0, finalBalanceCents: 0 },
      actual: { incomeCents: 0, expenseCents: 0, resultCents: 0, finalBalanceCents: 0 },
    },
  };
}

interface Opcoes {
  /** Celular (< 1024 px). */
  coarse?: boolean;
  /** Query string da rota (`mes`, `visao`). */
  query?: Record<string, string>;
  /** `false`: o Painel falha. */
  painel?: boolean;
}

describe('PlanejamentoPage', () => {
  let http: HttpTestingController;
  const params = new BehaviorSubject(convertToParamMap({ ano: '2027' }));
  const query = new BehaviorSubject(convertToParamMap({}));
  const original = window.matchMedia;

  async function abrir(grade: PlanningGrid = grade2027(), opcoes: Opcoes = {}) {
    const coarse = opcoes.coarse ?? false;
    query.next(convertToParamMap(opcoes.query ?? {}));
    window.matchMedia = ((q: string) =>
      ({
        matches: q.includes('min-width') ? !coarse : false,
        media: q,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
      }) as unknown as MediaQueryList) as typeof matchMedia;
    const fixture = TestBed.createComponent(PlanejamentoPage);
    fixture.detectChanges();
    http
      .expectOne('/api/v1/wallets?archived=false')
      .flush([carteira(), carteira({ id: 'w-verde', name: 'Verde', isPrimary: false })]);
    const reqPainel = http.expectOne('/api/v1/years/2027/panel');
    if (opcoes.painel === false) {
      reqPainel.flush({ title: 'Erro' }, { status: 500, statusText: 'Erro' });
    } else {
      reqPainel.flush(painel2027());
    }
    http.expectOne('/api/v1/years/2027/planning').flush(grade);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const limpo = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim();
    const linhaDe = (id: string) => el.querySelector(`[data-testid="linha"][data-linha="${id}"]`)!;
    const celulaDe = (id: string, mes: string) => MESES_CELULA(linhaDe(id), mes);
    const abrirCelula = async (id: string, mes: string) => {
      (celulaDe(id, mes).querySelector('button.valor') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return celulaDe(id, mes).querySelector('input') as HTMLInputElement;
    };
    const digitar = (input: HTMLInputElement, texto: string, tecla = 'Enter') => {
      input.value = texto;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: tecla, bubbles: true }));
      fixture.detectChanges();
    };
    const atualizar = async () => {
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
      await fixture.whenStable();
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
    };
    /** O Dialogo só entrega `afterClosed` depois da animação de saída. */
    const aguardarFechar = async () => {
      await new Promise((r) => setTimeout(r, 300));
      await atualizar();
    };
    const doc = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
    const clicar = async (alvo: Element | null) => {
      (alvo as HTMLElement).click();
      await atualizar();
    };
    return {
      doc,
      clicar,
      fixture,
      el,
      limpo,
      linhaDe,
      celulaDe,
      abrirCelula,
      digitar,
      atualizar,
      aguardarFechar,
    };
  }

  beforeEach(() => {
    params.next(convertToParamMap({ ano: '2027' }));
    TestBed.configureTestingModule({
      imports: [PlanejamentoPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        { provide: ActivatedRoute, useValue: { paramMap: params, queryParamMap: query } },
        provideZard(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    window.matchMedia = original;
    TestBed.inject(Dialogo).closeAll();
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });

  describe('visão Planilha (computador, RD-010)', () => {
    const planilha = (grade = grade2027()) => abrir(grade, { query: { visao: 'planilha' } });

    it('US1.1: blocos Entradas, Saídas e Faturas, 12 colunas e as linhas de total', async () => {
      const { el, limpo, linhaDe } = await planilha();
      expect(limpo(el.querySelector('[data-testid="planejamento-titulo"]'))).toBe('Planejamento');
      expect(limpo(el.querySelector('[data-testid="planejamento-ano"]'))).toBe('2027');
      expect(el.querySelectorAll('[data-testid="mes-coluna"]')).toHaveLength(12);
      const nomes = (bloco: string) =>
        Array.from(
          el.querySelectorAll(`[data-testid="bloco-${bloco}"] [data-testid="linha-nome"]`),
        ).map((n) => limpo(n));
      expect(nomes('entradas')).toEqual(['Salário']);
      expect(nomes('saidas')).toEqual(['Natal', 'Tim']);
      expect(nomes('faturas')).toEqual(['Fatura Azul']);
      expect(limpo(linhaDe('income:salario').querySelector('[data-mes="2027-01"]'))).toContain(
        '5.000,00',
      );
      for (const t of ['entradas', 'saidas', 'resultado', 'saldo']) {
        expect(el.querySelectorAll(`[data-testid="total-${t}"] td`)).toHaveLength(12);
      }
      expect(
        limpo(el.querySelector('[data-testid="total-resultado"] [data-mes="2027-01"]')),
      ).toContain('3.000,00');
      expect(el.querySelector('th.hoje')?.textContent?.trim()).toBe('MAR');
    });

    it('US1.2 + FR-008: digitar numa célula vazia salva com Enter e atualiza o total na hora', async () => {
      const { el, limpo, abrirCelula, digitar, celulaDe, atualizar } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-12');
      digitar(campo, '1200');

      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({
        kind: 'expense',
        description: 'Natal',
        month: '2027-12',
        value: '1200',
      });
      req.flush({
        row: linha('expense', 'Natal', { 11: 80000, 12: 120000 }),
        totals: totais(30000),
      });
      await atualizar();
      expect(limpo(celulaDe('expense:natal', '2027-12'))).toContain('1.200,00');
      expect(
        limpo(el.querySelector('[data-testid="total-resultado"] [data-mes="2027-12"]')),
      ).toContain('300,00');
    });

    it('Enter salva e abre a célula de baixo; Esc cancela sem chamar a API', async () => {
      const { abrirCelula, digitar, celulaDe, atualizar } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-12');
      digitar(campo, '1200');
      // Natal → Tim (mesma coluna): dezembro de Tim está vazio e editável
      expect(celulaDe('expense:tim', '2027-12').querySelector('input')).not.toBeNull();
      http.expectOne('/api/v1/years/2027/planning/cells').flush({
        row: linha('expense', 'Natal', { 11: 80000, 12: 120000 }),
        totals: totais(),
      });
      await atualizar();

      const outro = celulaDe('expense:tim', '2027-12').querySelector('input') as HTMLInputElement;
      digitar(outro, '99', 'Escape');
      expect(celulaDe('expense:tim', '2027-12').querySelector('input')).toBeNull();
      http.expectNone('/api/v1/years/2027/planning/cells');
    });

    it('Tab salva e vai para o mês seguinte', async () => {
      const { abrirCelula, digitar, celulaDe, atualizar } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-05');
      digitar(campo, '10', 'Tab');
      expect(celulaDe('expense:natal', '2027-06').querySelector('input')).not.toBeNull();
      http
        .expectOne('/api/v1/years/2027/planning/cells')
        .flush({ row: linha('expense', 'Natal', { 5: 1000, 11: 80000 }), totals: totais() });
      await atualizar();
    });

    it('US1.3: alterar o valor de uma célula com um lançamento envia o novo valor', async () => {
      const { abrirCelula, digitar, atualizar } = await planilha();
      const campo = await abrirCelula('expense:tim', '2027-01');
      expect(campo.value).toBe('44,99');
      digitar(campo, '50,99');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({
        description: 'Tim',
        month: '2027-01',
        value: '50,99',
      });
      req.flush({ row: linha('expense', 'Tim', { 1: 5099 }), totals: totais() });
      await atualizar();
    });

    it('US1.4: apagar a célula exclui e oferece "Desfazer"', async () => {
      const { abrirCelula, digitar, el, atualizar } = await planilha();
      const aviso = vi
        .spyOn(TestBed.inject(Avisos), 'open')
        .mockReturnValue({ onAction: () => new Subject<void>(), dismiss: () => undefined });
      const campo = await abrirCelula('expense:tim', '2027-01');
      digitar(campo, '');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({ description: 'Tim', month: '2027-01', value: '' });
      req.flush({
        row: linha('expense', 'Tim', { 2: 4499 }),
        totals: totais(),
        deletionBatchId: 'lote-1',
      });
      await atualizar();
      expect(aviso).toHaveBeenCalledWith('Excluído', 'Desfazer', expect.anything());
      expect(el.querySelector('[data-testid="erro-planejamento"]')).toBeNull();
    });

    it('US1.6: aceita "=1100-500" (o servidor interpreta; a tela só valida)', async () => {
      const { abrirCelula, digitar, atualizar } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-03');
      digitar(campo, '=1100-500');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body.value).toBe('=1100-500');
      req.flush({ row: linha('expense', 'Natal', { 3: 60000, 11: 80000 }), totals: totais() });
      await atualizar();
    });

    it('valor inválido não chama a API e mostra o motivo', async () => {
      const { abrirCelula, digitar, el, limpo } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-03');
      digitar(campo, '10/0');
      http.expectNone('/api/v1/years/2027/planning/cells');
      expect(limpo(el.querySelector('[data-testid="erro-planejamento"]'))).toContain(
        'Divisão por zero',
      );
    });

    it('célula vazia que continua vazia não chama a API', async () => {
      const { abrirCelula, digitar } = await planilha();
      const campo = await abrirCelula('expense:natal', '2027-03');
      digitar(campo, '');
      http.expectNone('/api/v1/years/2027/planning/cells');
    });

    it('US1.5: célula com 2+ lançamentos abre a lista e não altera nada', async () => {
      const { fixture, celulaDe, atualizar } = await planilha();
      (
        celulaDe('expense:tim', '2027-03').querySelector('button.valor') as HTMLButtonElement
      ).click();
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({
        description: 'Tim',
        month: '2027-03',
        value: '99,98',
      });
      req.flush(
        {
          code: 'planning.cell_not_editable',
          detail: 'Esta célula tem mais de um lançamento ou algum já efetivado.',
          items: [
            {
              id: 'e-1',
              description: 'Tim',
              amountCents: 4499,
              date: '2027-03-10',
              status: 'planned',
              walletId: 'w-azul',
            },
            {
              id: 'e-2',
              description: 'Tim extra',
              amountCents: 5499,
              date: '2027-03-12',
              status: 'settled',
              walletId: 'w-azul',
            },
          ],
        },
        { status: 409, statusText: 'Conflict' },
      );
      await atualizar();
      fixture.detectChanges();
      const itens = document.querySelectorAll('[data-testid="item-celula"]');
      expect(itens).toHaveLength(2);
      expect(itens[0].textContent).toContain('44,99');
      expect(itens[1].textContent).toContain('Efetivado');
    });

    it('célula editável de um item efetivado aparece marcada e abre a lista (não o campo)', async () => {
      const { celulaDe } = await planilha();
      const abril = celulaDe('expense:tim', '2027-04');
      expect(abril.classList.contains('efetivado')).toBe(true);
      expect(abril.classList.contains('lista')).toBe(true);
      (abril.querySelector('button.valor') as HTMLButtonElement).click();
      http
        .expectOne('/api/v1/years/2027/planning/cells')
        .flush(
          { code: 'planning.cell_not_editable', items: [] },
          { status: 409, statusText: 'Conflict' },
        );
    });

    it('US2.4: digitar na linha do cartão define a estimativa e mostra "est."', async () => {
      const { abrirCelula, digitar, celulaDe, limpo, atualizar } = await planilha();
      const campo = await abrirCelula('invoice:c-azul', '2027-05');
      expect(campo.value).toBe('');
      digitar(campo, '800');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toEqual({
        kind: 'invoice',
        creditCardId: 'c-azul',
        month: '2027-05',
        value: '800',
      });
      req.flush({ row: faturaAzul({ 5: 80000 }), totals: totais() });
      await atualizar();
      const texto = limpo(celulaDe('invoice:c-azul', '2027-05'));
      expect(texto).toContain('800,00');
      expect(texto).toContain('est.');
    });

    it('crédito: a linha aparece sob a fatura do cartão e a edição envia kind card', async () => {
      const grade = { ...grade2027(), cardRows: [creditoAzul('Streaming', { 3: 4990 }, [1])] };
      const fixture = await abrir(grade, { query: { visao: 'planilha' } });
      const { el, abrirCelula, digitar, celulaDe, limpo, atualizar, linhaDe } = fixture;
      const linhas = Array.from(
        el.querySelectorAll('[data-testid="bloco-faturas"] [data-testid="linha"]'),
      ).map((l) => l.getAttribute('data-linha'));
      expect(linhas).toEqual(['invoice:c-azul', 'card:c-azul:streaming']);
      expect(
        limpo(linhaDe('card:c-azul:streaming').querySelector('[data-testid="linha-cartao"]')),
      ).toBe('Azul');
      expect(celulaDe('card:c-azul:streaming', '2027-01').classList).not.toContain('inativa');
      const campo = await abrirCelula('card:c-azul:streaming', '2027-03');
      expect(campo.value).toBe('49,90');
      digitar(campo, '55');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toEqual({
        kind: 'card',
        creditCardId: 'c-azul',
        description: 'Streaming',
        month: '2027-03',
        value: '55',
      });
      const fatura = faturaAzul();
      fatura.cells[2] = { ...fatura.cells[2], plannedCents: 26053, plannedItemsCents: 5500 };
      req.flush({
        row: creditoAzul('Streaming', { 3: 5500 }),
        invoiceRow: fatura,
        totals: totais(),
      });
      await atualizar();
      expect(limpo(celulaDe('card:c-azul:streaming', '2027-03'))).toContain('55,00');
      expect(limpo(celulaDe('invoice:c-azul', '2027-03'))).toContain('260,53');
    });

    it('#273: "Novo item" no 5º dia útil manda a regra e mostra a data do exemplo', async () => {
      const { el, abrirCelula, digitar, atualizar, aguardarFechar } = await planilha();
      (el.querySelector('[data-testid="nova-linha"]') as HTMLButtonElement).click();
      await atualizar();
      const noDialogo = (sel: string) => document.querySelector(sel) as HTMLElement;
      const descricao = noDialogo('[data-testid="nova-linha-descricao"]') as HTMLInputElement;
      descricao.value = 'Salário PJ';
      descricao.dispatchEvent(new Event('input'));
      noDialogo('[data-testid="nova-linha-entrada"]').click();
      const regra = noDialogo('[data-testid="dia-regra"]') as HTMLSelectElement;
      regra.value = 'business_day';
      regra.dispatchEvent(new Event('change'));
      await atualizar();
      const dia = noDialogo('[data-testid="dia-numero"]') as HTMLInputElement;
      dia.value = '5';
      dia.dispatchEvent(new Event('input'));
      await atualizar();
      // Janeiro de 2027: o 1º é feriado; 4, 5, 6, 7 e 8 são os 5 primeiros dias úteis.
      expect(noDialogo('[data-testid="dia-exemplo"]').textContent).toContain('08/01');
      noDialogo('[data-testid="nova-linha-criar"]').click();
      await aguardarFechar();

      const campo = await abrirCelula('income:salario pj', '2027-02');
      digitar(campo, '7000');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({ day: 5, dayRule: 'business_day' });
      req.flush({ row: linha('income', 'Salário PJ', { 2: 700000 }), totals: totais(700000) });
      await atualizar();
    });

    it('US1.7: "Novo item" sem valor cria a linha vazia com carteira e dia, que vão na primeira edição', async () => {
      const { el, limpo, abrirCelula, digitar, celulaDe, atualizar, aguardarFechar } =
        await planilha();
      (el.querySelector('[data-testid="nova-linha"]') as HTMLButtonElement).click();
      await atualizar();
      const noDialogo = (id: string) =>
        document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
      const descricao = noDialogo('nova-linha-descricao') as HTMLInputElement;
      descricao.value = '13º salário';
      descricao.dispatchEvent(new Event('input'));
      noDialogo('nova-linha-entrada').click();
      const carteiraSel = noDialogo('nova-linha-carteira') as HTMLSelectElement;
      carteiraSel.value = 'w-verde';
      carteiraSel.dispatchEvent(new Event('change'));
      const dia = document.querySelector(
        '[data-testid="nova-linha-dia"] [data-testid="dia-numero"]',
      ) as HTMLInputElement;
      dia.value = '20';
      dia.dispatchEvent(new Event('input'));
      await atualizar();
      noDialogo('nova-linha-criar').click();
      await aguardarFechar();

      const nomes = Array.from(
        el.querySelectorAll('[data-testid="bloco-entradas"] [data-testid="linha-nome"]'),
      ).map((n) => limpo(n));
      expect(nomes).toEqual(['13º salário', 'Salário']);

      const campo = await abrirCelula('income:13º salario', '2027-12');
      digitar(campo, '1500');
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toEqual({
        kind: 'income',
        description: '13º salário',
        month: '2027-12',
        value: '1500',
        walletId: 'w-verde',
        day: 20,
        dayRule: 'fixed',
      });
      req.flush({ row: linha('income', '13º salário', { 12: 150000 }), totals: totais(150000) });
      await atualizar();
      expect(limpo(celulaDe('income:13º salario', '2027-12'))).toContain('1.500,00');
    });

    it('"Novo item" de Saída não aparece no bloco de Entradas', async () => {
      const { fixture, el, atualizar, aguardarFechar } = await planilha();
      (el.querySelector('[data-testid="nova-linha"]') as HTMLButtonElement).click();
      await atualizar();
      const descricao = document.querySelector(
        '[data-testid="nova-linha-descricao"]',
      ) as HTMLInputElement;
      descricao.value = 'Mercado';
      descricao.dispatchEvent(new Event('input'));
      await atualizar();
      (document.querySelector('[data-testid="nova-linha-criar"]') as HTMLElement).click();
      await aguardarFechar();
      fixture.detectChanges();
      expect(
        el.querySelectorAll('[data-testid="bloco-entradas"] [data-testid="linha"]'),
      ).toHaveLength(1);
      expect(
        el.querySelectorAll('[data-testid="bloco-saidas"] [data-testid="linha"]'),
      ).toHaveLength(3);
    });

    it('item novo ainda vazio permanece depois de recarregar a grade', async () => {
      const { fixture, el, atualizar, aguardarFechar } = await planilha();
      (el.querySelector('[data-testid="nova-linha"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      const descricao = document.querySelector(
        '[data-testid="nova-linha-descricao"]',
      ) as HTMLInputElement;
      descricao.value = 'IPVA';
      descricao.dispatchEvent(new Event('input'));
      await atualizar();
      (document.querySelector('[data-testid="nova-linha-criar"]') as HTMLElement).click();
      await aguardarFechar();
      expect(
        el.querySelectorAll('[data-testid="bloco-saidas"] [data-testid="linha"]'),
      ).toHaveLength(3);
    });

    it('US1.8: "Repetir em vários meses" envia o valor e os meses e avisa quantos foram pulados', async () => {
      const { el, limpo, atualizar, aguardarFechar } = await planilha();
      const menu = el.querySelector(
        '[data-linha="expense:natal"] [data-testid="linha-menu"]',
      ) as HTMLButtonElement;
      menu.click();
      await atualizar();
      (document.querySelector('[data-testid="menu-preencher"]') as HTMLElement).click();
      await atualizar();

      const valor = document.querySelector('app-amount-input input') as HTMLInputElement;
      valor.value = '300';
      valor.dispatchEvent(new Event('input'));
      await atualizar();
      // desmarca setembro
      (
        document.querySelector('input[type="checkbox"][data-mes="2027-09"]') as HTMLInputElement
      ).click();
      await atualizar();
      (document.querySelector('[data-testid="preencher-confirmar"]') as HTMLElement).click();
      await aguardarFechar();

      const req = http.expectOne('/api/v1/years/2027/planning/fill');
      expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
      expect(req.request.body.kind).toBe('expense');
      expect(req.request.body.description).toBe('Natal');
      expect(req.request.body.amount).toBe('300');
      expect(req.request.body.months).toHaveLength(11);
      expect(req.request.body.months).not.toContain('2027-09');
      req.flush({
        created: 10,
        skipped: 1,
        row: linha('expense', 'Natal', { 1: 30000, 11: 80000 }),
        totals: totais(),
      });
      await atualizar();
      expect(limpo(el.querySelector('[data-testid="aviso-planejamento"]'))).toBe(
        '10 meses preenchidos; 1 mês já tinha valor e foi pulado.',
      );
    });

    it('US1.9: "Transformar em recorrência" abre o cadastro com o valor mais frequente', async () => {
      const { fixture, el } = await planilha();
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      (
        el.querySelector('[data-linha="expense:tim"] [data-testid="linha-menu"]') as HTMLElement
      ).click();
      fixture.detectChanges();
      (document.querySelector('[data-testid="menu-recorrencia"]') as HTMLElement).click();
      expect(navegar).toHaveBeenCalledWith(['/recorrencias/nova'], {
        queryParams: {
          kind: 'expense',
          description: 'Tim',
          dayOfMonth: '10',
          dayRule: 'fixed',
          startMonth: '2027-01',
          amount: '44,99',
          walletId: 'w-azul',
        },
      });
    });
  });

  describe('visão Por mês (011)', () => {
    const cartao = (el: HTMLElement, mes: string) =>
      el.querySelector(`[data-testid="resumo-mes"][data-mes="${mes}"]`)!;
    const item = (el: HTMLElement, id: string) =>
      el.querySelector(`[data-testid="item"][data-linha="${id}"]`);
    const nomesDa = (el: HTMLElement, secao: string) =>
      Array.from(
        el.querySelectorAll(`[data-testid="secao-${secao}"] [data-testid="item-nome"]`),
      ).map((n) => n.textContent?.trim());

    it('RD-001: título, propósito e "Como funciona?"', async () => {
      const { el, limpo } = await abrir();
      expect(limpo(el.querySelector('[data-testid="planejamento-titulo"]'))).toBe('Planejamento');
      expect(limpo(el.querySelector('[data-testid="planejamento-proposito"]'))).toContain(
        'vira lançamento previsto',
      );
      const ajuda = limpo(el.querySelector('[data-testid="como-funciona"]'));
      expect(ajuda).toContain('estimativa');
      expect(ajuda).toContain('Copiar de 2026');
      expect(ajuda).toContain('Repetir em vários meses');
    });

    it('RD-003: 12 cartões com planejado, realizado até hoje e sobra prevista; abre por padrão', async () => {
      const { el, limpo } = await abrir();
      expect(el.querySelector('[data-testid="planejamento-tabela"]')).toBeNull();
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
      const jan = cartao(el, '2027-01');
      const entradasJan = limpo(jan.querySelector('[data-testid="resumo-entradas"]'));
      expect(entradasJan).toContain('R$ 5.000,00');
      expect(entradasJan).toContain('realizado R$ 4.000,00');
      expect(limpo(jan.querySelector('[data-testid="resumo-saidas"]'))).toContain('R$ 2.000,00');
      expect(limpo(jan.querySelector('[data-testid="resumo-resultado"]'))).toBe('R$ 3.000,00');
      expect(limpo(jan)).toContain('Sobra prevista');
      const mar = cartao(el, '2027-03');
      expect(mar.getAttribute('aria-current')).toBe('date');
      expect(limpo(mar)).toContain('Este mês');
      // abril ainda não começou: sem realizado
      expect(limpo(cartao(el, '2027-04'))).not.toContain('realizado');
      expect(el.querySelector('[data-testid="planejamento-vazio"]')).toBeNull();
    });

    it('sem o Painel, os cartões mostram só o planejado', async () => {
      const { el, limpo } = await abrir(grade2027(), { painel: false });
      expect(limpo(cartao(el, '2027-01'))).not.toContain('realizado');
      expect(limpo(cartao(el, '2027-01').querySelector('[data-testid="resumo-entradas"]'))).toBe(
        'R$ 5.000,00',
      );
    });

    it('RD-009: ano vazio explica por onde começar', async () => {
      const vazia = { ...grade2027(), incomeRows: [], expenseRows: [] };
      const { el, limpo } = await abrir(vazia);
      const vazio = el.querySelector('[data-testid="planejamento-vazio"]');
      expect(limpo(vazio)).toContain('Nada planejado para 2027 ainda');
      expect(vazio?.querySelector('[data-testid="vazio-copiar"]')?.textContent).toContain(
        'Copiar de 2026',
      );
      expect(vazio?.querySelector('[data-testid="vazio-novo-item"]')).not.toBeNull();
      expect(vazio?.querySelector('[data-testid="vazio-recorrencias"]')).not.toBeNull();
    });

    it('RD-004: tocar no cartão abre o mês, só com os itens com valor; o resto atrás de "Mostrar"', async () => {
      const { el, limpo, clicar } = await abrir();
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await clicar(cartao(el, '2027-03'));
      expect(navegar).toHaveBeenCalledWith(['/planejamento', 2027], {
        queryParams: { mes: '2027-03' },
      });
      expect(el.querySelector('[data-testid="resumo-meses"]')).toBeNull();
      expect(limpo(el.querySelector('[data-testid="mes-plano-titulo"]'))).toBe('Março de 2027');
      expect(limpo(el.querySelector('[data-testid="mes-plano-entradas"]'))).toBe('R$ 5.000,00');
      expect(limpo(el.querySelector('[data-testid="mes-plano-resumo"]'))).toContain(
        'realizado R$ 1.250,00',
      );
      expect(nomesDa(el, 'entradas')).toEqual(['Salário']);
      expect(nomesDa(el, 'saidas')).toEqual(['Tim']);
      expect(limpo(item(el, 'expense:tim'))).toContain('2 lançamentos');
      expect(nomesDa(el, 'faturas')).toEqual([]);
      expect(limpo(el.querySelector('[data-testid="secao-faturas"]'))).toContain(
        'Nada planejado em março',
      );

      const mostrar = el.querySelector('[data-testid="mostrar-vazios"]');
      expect(limpo(mostrar)).toBe('Mostrar 2 itens sem valor em março');
      await clicar(mostrar);
      expect(nomesDa(el, 'saidas')).toEqual(['Tim', 'Natal']);
      expect(nomesDa(el, 'faturas')).toEqual(['Fatura Azul']);
      expect(limpo(item(el, 'invoice:c-azul'))).toContain('sem estimativa');
      expect(limpo(item(el, 'invoice:c-azul'))).toContain('já lançado R$ 205,53');
    });

    it('?mes abre o mês direto; ‹ › trocam de mês e "Ver o ano" volta', async () => {
      const { el, clicar, limpo } = await abrir(grade2027(), { query: { mes: '2027-12' } });
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      expect(limpo(el.querySelector('[data-testid="mes-plano-titulo"]'))).toBe('Dezembro de 2027');
      expect(el.querySelector('[data-testid="mes-plano-seguinte"]')?.hasAttribute('disabled')).toBe(
        true,
      );
      await clicar(el.querySelector('[data-testid="mes-plano-anterior"]'));
      expect(navegar).toHaveBeenLastCalledWith(['/planejamento', 2027], {
        queryParams: { mes: '2027-11' },
      });
      expect(nomesDa(el, 'saidas')).toEqual(['Natal']);
      await clicar(el.querySelector('[data-testid="voltar-ano"]'));
      expect(navegar).toHaveBeenLastCalledWith(['/planejamento', 2027], { queryParams: {} });
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
    });

    it('?mes de outro ano é ignorado', async () => {
      const { el } = await abrir(grade2027(), { query: { mes: '2026-05' } });
      expect(el.querySelector('[data-testid="mes-planejamento"]')).toBeNull();
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
    });

    it('RD-005: tocar num item vazio explica o efeito, salva o valor e atualiza o resumo', async () => {
      const { el, limpo, clicar, atualizar, aguardarFechar, doc } = await abrir(grade2027(), {
        query: { mes: '2027-12' },
      });
      await clicar(el.querySelector('[data-testid="mostrar-vazios"]'));
      await clicar(item(el, 'expense:tim')!.querySelector('[data-testid="item-editar"]'));
      expect(doc('celula-ajuda').textContent).toContain(
        'Cria um lançamento previsto "Tim" em dezembro',
      );
      expect(doc('celula-limpar')).toBeNull();
      const campo = document.querySelector('app-celula-dialog input') as HTMLInputElement;
      campo.value = '50';
      campo.dispatchEvent(new Event('input'));
      await atualizar();
      doc('celula-salvar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toEqual({
        kind: 'expense',
        description: 'Tim',
        month: '2027-12',
        value: '50',
      });
      req.flush({ row: linha('expense', 'Tim', { 1: 4499, 12: 5000 }), totals: totais(-5000) });
      await atualizar();
      expect(limpo(el.querySelector('[data-testid="mes-plano-saidas"]'))).toBe('R$ 1.550,00');
      expect(limpo(item(el, 'expense:tim')!.querySelector('[data-testid="item-valor"]'))).toBe(
        'R$ 50,00',
      );
    });

    it('RD-005: item com valor oferece "Limpar", que exclui o previsto', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar } = await abrir(grade2027(), {
        query: { mes: '2027-11' },
      });
      await clicar(item(el, 'expense:natal')!.querySelector('[data-testid="item-editar"]'));
      expect(doc('celula-ajuda').textContent).toContain('Altera o lançamento previsto de novembro');
      expect((document.querySelector('app-celula-dialog input') as HTMLInputElement).value).toBe(
        '800,00',
      );
      doc('celula-limpar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({ description: 'Natal', value: '' });
      req.flush({ row: linha('expense', 'Natal'), totals: totais() });
      await atualizar();
      expect(nomesDa(el, 'saidas')).toEqual([]);
    });

    it('RD-005: item com vários lançamentos abre a lista explicando por quê', async () => {
      const { el, clicar, atualizar } = await abrir(grade2027(), { query: { mes: '2027-03' } });
      await clicar(item(el, 'expense:tim')!.querySelector('[data-testid="item-editar"]'));
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toMatchObject({ description: 'Tim', value: '99,98' });
      req.flush(
        { code: 'planning.cell_not_editable', items: [] },
        { status: 409, statusText: 'Conflict' },
      );
      await atualizar();
      expect(document.querySelector('[data-testid="itens-aviso"]')?.textContent).toContain(
        'não dá para mudar o total',
      );
    });

    it('cartão: o valor é a estimativa da fatura e o diálogo diz que não cria compra', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar, limpo } = await abrir(grade2027(), {
        query: { mes: '2027-05' },
      });
      await clicar(el.querySelector('[data-testid="mostrar-vazios"]'));
      await clicar(item(el, 'invoice:c-azul')!.querySelector('[data-testid="item-editar"]'));
      expect(doc('celula-ajuda').textContent).toContain('Não cria compra');
      const campo = document.querySelector('app-celula-dialog input') as HTMLInputElement;
      campo.value = '800';
      campo.dispatchEvent(new Event('input'));
      await atualizar();
      doc('celula-salvar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/cells');
      expect(req.request.body).toEqual({
        kind: 'invoice',
        creditCardId: 'c-azul',
        month: '2027-05',
        value: '800',
      });
      req.flush({ row: faturaAzul({ 5: 80000 }), totals: totais() });
      await atualizar();
      expect(nomesDa(el, 'faturas')).toEqual(['Fatura Azul']);
      expect(limpo(item(el, 'invoice:c-azul')!.querySelector('[data-testid="item-valor"]'))).toBe(
        'R$ 800,00',
      );
    });

    it('crédito: "Novo item" do tipo Crédito pede o cartão e cria os itens na fatura', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar, limpo } = await abrir(grade2027(), {
        coarse: true,
        query: { mes: '2027-03' },
      });
      await clicar(el.querySelector('[data-testid="novo-item-mes"]'));
      expect(document.querySelector('[data-testid="nova-linha-cartao"]')).toBeNull();
      await clicar(doc('nova-linha-credito'));
      expect(doc('nova-linha-credito').getAttribute('aria-pressed')).toBe('true');
      expect((doc('nova-linha-cartao') as HTMLSelectElement).value).toBe('c-azul');
      expect(doc('nova-linha-ajuda-credito').textContent).toContain('sem criar compra');
      expect(document.querySelector('[data-testid="nova-linha-mais"]')).toBeNull();
      const descricao = doc('nova-linha-descricao') as HTMLInputElement;
      descricao.value = 'Streaming';
      descricao.dispatchEvent(new Event('input'));
      const valor = document.querySelector(
        'app-nova-linha-dialog app-amount-input input',
      ) as HTMLInputElement;
      valor.value = '49,90';
      valor.dispatchEvent(new Event('input'));
      await atualizar();
      doc('nova-linha-criar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/fill');
      expect(req.request.body).toEqual({
        kind: 'card',
        creditCardId: 'c-azul',
        description: 'Streaming',
        amount: '49,90',
        months: ['2027-03'],
      });
      const fatura = faturaAzul();
      fatura.cells[2] = { ...fatura.cells[2], plannedCents: 25543, plannedItemsCents: 4990 };
      req.flush({
        created: 1,
        skipped: 0,
        row: creditoAzul('Streaming', { 3: 4990 }),
        invoiceRow: fatura,
        totals: totais(),
      });
      await atualizar();
      expect(nomesDa(el, 'faturas')).toEqual(['Fatura Azul', 'Streaming']);
      const credito = item(el, 'card:c-azul:streaming')!;
      expect(limpo(credito.querySelector('[data-testid="item-cartao"]'))).toContain('Azul');
      expect(limpo(credito.querySelector('[data-testid="item-valor"]'))).toBe('R$ 49,90');
      expect(
        limpo(item(el, 'invoice:c-azul')!.querySelector('[data-testid="item-credito-planejado"]')),
      ).toBe('crédito planejado R$ 49,90');
      expect(nomesDa(el, 'saidas')).not.toContain('Streaming');
    });

    it('crédito: item de fatura fechada aparece marcado como fora do previsto', async () => {
      const grade = { ...grade2027(), cardRows: [creditoAzul('Streaming', { 3: 4990 }, [3])] };
      const { el, limpo } = await abrir(grade, { query: { mes: '2027-03' } });
      const credito = item(el, 'card:c-azul:streaming')!;
      expect(limpo(credito.querySelector('[data-testid="item-fora"]'))).toBe(
        'fatura fechada: não conta',
      );
    });

    it('RD-007: "Repetir em vários meses" no celular, marcando do mês aberto até dezembro', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar, limpo } = await abrir(grade2027(), {
        coarse: true,
        query: { mes: '2027-10' },
      });
      await clicar(el.querySelector('[data-testid="mostrar-vazios"]'));
      await clicar(item(el, 'expense:tim')!.querySelector('[data-testid="linha-menu"]'));
      await clicar(doc('menu-preencher'));
      expect(doc('preencher-ajuda').textContent).toContain('Meses que já têm valor não mudam');
      const marcados = Array.from(
        document.querySelectorAll<HTMLInputElement>('[data-testid="preencher-meses"] input'),
      )
        .filter((c) => c.checked)
        .map((c) => c.dataset['mes']);
      expect(marcados).toEqual(['2027-10', '2027-11', '2027-12']);
      const valor = document.querySelector('app-preencher-dialog input') as HTMLInputElement;
      valor.value = '44,99';
      valor.dispatchEvent(new Event('input'));
      await atualizar();
      doc('preencher-confirmar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/fill');
      expect(req.request.body).toEqual({
        kind: 'expense',
        description: 'Tim',
        amount: '44,99',
        months: ['2027-10', '2027-11', '2027-12'],
      });
      req.flush({ created: 3, skipped: 0, row: linha('expense', 'Tim'), totals: totais() });
      await atualizar();
      expect(limpo(el.querySelector('[data-testid="aviso-planejamento"]'))).toBe(
        '3 meses preenchidos.',
      );
    });

    it('RD-006: "Novo item" com valor e meses cria tudo de uma vez', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar, limpo } = await abrir(grade2027(), {
        query: { mes: '2027-03' },
      });
      await clicar(el.querySelector('[data-testid="novo-item-mes"]'));
      const marcados = () =>
        Array.from(
          document.querySelectorAll<HTMLInputElement>('[data-testid="nova-linha-meses"] input'),
        )
          .filter((c) => c.checked)
          .map((c) => c.dataset['mes']);
      expect(marcados()).toEqual(['2027-03']);
      const descricao = doc('nova-linha-descricao') as HTMLInputElement;
      descricao.value = 'Academia';
      descricao.dispatchEvent(new Event('input'));
      const valor = document.querySelector(
        'app-nova-linha-dialog app-amount-input input',
      ) as HTMLInputElement;
      valor.value = '300';
      valor.dispatchEvent(new Event('input'));
      await clicar(doc('meses-nenhum'));
      expect(doc('nova-linha-erro').textContent).toContain('Marque ao menos um mês');
      expect(doc('nova-linha-criar').hasAttribute('disabled')).toBe(true);
      await clicar(doc('meses-todos'));
      expect(marcados()).toHaveLength(12);
      doc('nova-linha-criar').click();
      await aguardarFechar();
      const req = http.expectOne('/api/v1/years/2027/planning/fill');
      expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
      expect(req.request.body).toEqual({
        kind: 'expense',
        description: 'Academia',
        amount: '300',
        months: Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`),
        walletId: 'w-azul',
        day: 1,
        dayRule: 'fixed',
      });
      const academia: Record<number, number> = {};
      for (let m = 1; m <= 12; m++) academia[m] = 30000;
      req.flush({
        created: 12,
        skipped: 0,
        row: linha('expense', 'Academia', academia),
        totals: totais(),
      });
      await atualizar();
      expect(limpo(el.querySelector('[data-testid="aviso-planejamento"]'))).toBe(
        '12 meses preenchidos.',
      );
      expect(nomesDa(el, 'saidas')).toEqual(['Academia', 'Tim']);
    });

    it('RD-006: "Novo item" sem valor aparece vazio no mês aberto, pronto para receber valor', async () => {
      const { el, clicar, aguardarFechar, doc, atualizar } = await abrir(grade2027(), {
        query: { mes: '2027-03' },
      });
      await clicar(el.querySelector('[data-testid="novo-item-mes"]'));
      const descricao = doc('nova-linha-descricao') as HTMLInputElement;
      descricao.value = 'IPVA';
      descricao.dispatchEvent(new Event('input'));
      await atualizar();
      doc('nova-linha-criar').click();
      await aguardarFechar();
      http.expectNone('/api/v1/years/2027/planning/fill');
      expect(nomesDa(el, 'saidas')).toEqual(['IPVA', 'Tim']);
    });

    it('RD-010: a alternância Planilha só aparece no computador', async () => {
      const desktop = await abrir();
      expect(desktop.el.querySelector('[data-testid="visao-planilha"]')).not.toBeNull();
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      await desktop.clicar(desktop.el.querySelector('[data-testid="visao-planilha"]'));
      expect(navegar).toHaveBeenCalledWith(['/planejamento', 2027], {
        queryParams: { visao: 'planilha' },
      });
      expect(desktop.el.querySelector('[data-testid="planejamento-tabela"]')).not.toBeNull();
    });

    it('RD-010: no celular, ?visao=planilha não mostra a Planilha', async () => {
      const { el } = await abrir(grade2027(), { coarse: true, query: { visao: 'planilha' } });
      expect(el.querySelector('[data-testid="visao-planilha"]')).toBeNull();
      expect(el.querySelector('[data-testid="planejamento-tabela"]')).toBeNull();
      expect(el.querySelector('[data-testid="mes-planejamento"]')).not.toBeNull();
    });

    it('RD-012: no celular, o ano atual abre direto no mês de hoje; "Ver o ano" mostra os 12 meses', async () => {
      const { el, limpo, clicar } = await abrir(grade2027(), { coarse: true });
      expect(limpo(el.querySelector('[data-testid="mes-plano-titulo"]'))).toBe('Março de 2027');
      expect(el.querySelector('[data-testid="resumo-meses"]')).toBeNull();
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const verAno = el.querySelector('[data-testid="voltar-ano"]');
      expect(limpo(verAno)).toBe('Ver o ano de 2027');
      await clicar(verAno);
      expect(navegar).toHaveBeenCalledWith(['/planejamento', 2027], {
        queryParams: { visao: 'ano' },
      });
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
      // trocar de ano continua na visão do ano
      await clicar(el.querySelector('[data-testid="planejamento-seguinte"]'));
      expect(navegar).toHaveBeenLastCalledWith(['/planejamento', 2028], {
        queryParams: { visao: 'ano' },
      });
    });

    it('RD-012: no celular, ?visao=ano abre nos 12 meses', async () => {
      const { el } = await abrir(grade2027(), { coarse: true, query: { visao: 'ano' } });
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
    });

    it('RD-012: no celular, um ano que não é o atual abre nos 12 meses', async () => {
      const { el } = await abrir({ ...grade2027(), today: '2026-05-10' }, { coarse: true });
      expect(el.querySelector('[data-testid="mes-planejamento"]')).toBeNull();
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
    });

    it('RD-012: no computador, o ano atual abre nos 12 meses', async () => {
      const { el } = await abrir();
      expect(el.querySelector('[data-testid="mes-planejamento"]')).toBeNull();
      expect(el.querySelectorAll('[data-testid="resumo-mes"]')).toHaveLength(12);
    });
  });

  describe('Copiar do ano anterior (US3, FR-013)', () => {
    const candidatos = {
      rows: [
        {
          key: 'expense:natal',
          kind: 'expense',
          description: 'Natal',
          cells: [{ month: '2026-12', plannedCents: 120000, itemCount: 1 }],
        },
        {
          key: 'income:13o salario',
          kind: 'income',
          description: '13º salário',
          cells: [{ month: '2026-12', plannedCents: 150000, itemCount: 1 }],
        },
        {
          key: 'expense:mercado:t-lia',
          kind: 'expense',
          description: 'Mercado',
          settlementTagName: 'Lia',
          cells: [{ month: '2026-03', plannedCents: 30000, itemCount: 1 }],
        },
      ],
      estimates: [
        {
          creditCardId: 'c-azul',
          creditCardName: 'Azul',
          months: [{ month: '2026-05', estimateCents: 80000 }],
        },
      ],
    };

    async function abrirDialogo() {
      const ctx = await abrir();
      (ctx.el.querySelector('[data-testid="copiar-ano-anterior"]') as HTMLElement).click();
      await ctx.atualizar();
      http.expectOne('/api/v1/years/2027/planning/copy-candidates').flush(candidatos);
      await ctx.atualizar();
      return ctx;
    }
    const doc = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

    it('US3.1: lista as linhas do ano anterior com valores por mês e a tag de acerto', async () => {
      await abrirDialogo();
      const txt = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim();
      const nomes = Array.from(document.querySelectorAll('[data-testid="copiar-linha"] label')).map(
        txt,
      );
      expect(nomes).toEqual(['Saída · Natal', 'Entrada · 13º salário', 'Saída · Mercado (Lia)']);
      const valores = Array.from(document.querySelectorAll('[data-testid="copiar-valores"]')).map(
        txt,
      );
      expect(valores).toEqual(['DEZ R$ 1.200,00', 'DEZ R$ 1.500,00', 'MAR R$ 300,00']);
      expect(document.body.textContent).toContain('Copiar de 2026 para 2027');
      expect(doc('copiar-confirmar').hasAttribute('disabled')).toBe(true);
    });

    it('US3.2/US3.4: nada é criado sem confirmar; confirma só as marcadas e as estimativas', async () => {
      const { el, limpo, atualizar, aguardarFechar } = await abrirDialogo();
      const marcar = document.querySelectorAll<HTMLInputElement>('[data-testid="copiar-marcar"]');
      marcar[0].click();
      marcar[1].click();
      (doc('copiar-estimativas') as HTMLInputElement).click();
      await atualizar();
      doc('copiar-confirmar').click();
      await atualizar();

      const req = http.expectOne('/api/v1/years/2027/planning/copy');
      expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
      expect(req.request.body).toEqual({
        rowKeys: ['expense:natal', 'income:13o salario'],
        copyEstimates: true,
      });
      req.flush({ created: 3, skipped: 1 });
      await aguardarFechar();
      // recarrega a grade e informa o que foi pulado
      http.expectOne('/api/v1/years/2027/planning').flush(grade2027());
      await atualizar();
      expect(limpo(el.querySelector('[data-testid="aviso-planejamento"]'))).toBe(
        '3 itens copiados; 1 já tinha valor e foi pulado.',
      );
    });

    it('cancelar não chama a API de cópia', async () => {
      const { aguardarFechar } = await abrirDialogo();
      doc('cancelar').click();
      await aguardarFechar();
      http.expectNone('/api/v1/years/2027/planning/copy');
    });

    it('o diálogo explica o que entra e o que não entra', async () => {
      await abrirDialogo();
      expect(doc('copiar-ajuda').textContent).toContain('Recorrências não');
    });

    it('celular: o botão também aparece (RD-008)', async () => {
      const { el } = await abrir(grade2027(), { coarse: true, query: { visao: 'ano' } });
      expect(el.querySelector('[data-testid="copiar-ano-anterior"]')?.textContent).toContain(
        'Copiar de 2026',
      );
    });
  });

  it('trocar o ano navega para /planejamento/:ano', async () => {
    const { el } = await abrir();
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (el.querySelector('[data-testid="planejamento-seguinte"]') as HTMLElement).click();
    expect(navegar).toHaveBeenCalledWith(['/planejamento', 2028], { queryParams: {} });
  });
});
