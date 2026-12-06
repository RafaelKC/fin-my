import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { RouterTestingHarness } from '@angular/router/testing';
import { carteira } from '../carteiras/testing';
import { cartao } from '../cartoes/testing';
import { bruna, ifood } from '../../shared/tag-picker/testing';
import { CardPurchase } from '../lancamento/card-purchase.models';
import { CardPurchasesService } from '../lancamento/card-purchases.service';
import { Entry } from '../lancamento/entry.models';
import { LancamentoLauncher } from '../lancamento/lancamento.launcher';
import { TransfersService } from '../lancamento/transfers.service';
import {
  MonthInvoiceLine,
  MonthTimelineItem,
  MonthView,
  SummaryColumn,
  Transfer,
} from './month.models';
import { MesPage } from './mes.page';
import { analiseExemplo } from '../../shared/analise/testing';
import { Avisos } from '@/shared/ui/avisos';

const col = (p: Partial<SummaryColumn>): SummaryColumn => ({
  openingBalanceCents: 50000,
  walletsInitialBalanceCents: 50000,
  incomeCents: 0,
  expenseCents: 0,
  resultCents: 0,
  transfersInCents: 0,
  transfersOutCents: 0,
  finalBalanceCents: 0,
  ...p,
});
const entry = (p: Partial<Entry>): Entry => ({
  id: 'e',
  kind: 'income',
  description: 'Salário',
  amountCents: 150000,
  date: '2026-03-05',
  referenceMonth: '2026-03',
  status: 'settled',
  walletId: 'w-azul',
  createdAt: '',
  version: 1,
  ...p,
});
const transferencia = (p: Partial<Transfer> = {}): Transfer => ({
  id: 't1',
  fromWalletId: 'w-azul',
  toWalletId: 'w-verde',
  amountCents: 2000,
  date: '2026-03-12',
  description: 'Transferência',
  createdAt: '',
  version: 1,
  ...p,
});
/** Exemplo da US5: fatura Azul de março com Total 200,00, Fechada, hoje 20/03/2026. */
const faturaDoMes = (p: Partial<MonthInvoiceLine> = {}): MonthInvoiceLine => ({
  creditCardId: 'c-azul',
  creditCardName: 'Azul',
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
  ...p,
});
const visao = (p: Partial<MonthView> = {}): MonthView => ({
  month: '2026-03',
  today: '2026-03-10',
  walletIds: null,
  planned: col({
    incomeCents: 151827,
    expenseCents: 81502,
    resultCents: 70325,
    finalBalanceCents: 120325,
  }),
  actual: col({
    incomeCents: 150000,
    expenseCents: 4499,
    resultCents: 145501,
    finalBalanceCents: 195501,
  }),
  entries: [
    entry({ id: '1' }),
    entry({
      id: '2',
      description: 'Duda',
      amountCents: 1827,
      status: 'planned',
      date: '2026-03-02',
    }),
    entry({
      id: '3',
      kind: 'expense',
      description: 'Léo Casa',
      amountCents: 77003,
      date: '2026-03-20',
      status: 'planned',
    }),
  ],
  transfers: [],
  pending: { count: 0, toReceiveCents: 0, toPayCents: 0 },
  ...p,
});

describe('MesPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  async function abrir(url = '/mes/2026-03', dados: MonthView = visao()) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'mes/:mes', component: MesPage },
          { path: 'cartoes/:id/faturas/:mes', children: [] },
        ]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    const nav = harness.navigateByUrl(url);
    await nav;
    http
      .expectOne('/api/v1/wallets?archived=all')
      .flush([carteira(), carteira({ id: 'w-verde', name: 'Verde' })]);
    http.expectOne('/api/v1/credit-cards?archived=all').flush([cartao()]);
    http.expectOne((r) => r.url.startsWith('/api/v1/months/')).flush(dados);
    harness.detectChanges();
    el = harness.routeNativeElement as HTMLElement;
  }
  const abrirFiltros = () => {
    el.querySelector<HTMLButtonElement>('[data-testid="filtros-abrir"]')!.click();
    harness.detectChanges();
  };
  const txt = (id: string) =>
    el.querySelector(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim();
  // Estes testes são das listas por tipo; o extrato (padrão) tem o seu bloco no fim.
  beforeEach(() => localStorage.setItem('finmy.prefs.v1', JSON.stringify({ monthLayout: 'tipo' })));
  afterEach(() => {
    localStorage.removeItem('finmy.prefs.v1');
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.match((r) => r.url.startsWith('/api/v1/tags'));
    http.verify();
  });

  it('mostra o resumo e o saldo inicial de carteiras (US3.1)', async () => {
    await abrir();
    expect(el.querySelector('h1')?.textContent).toContain('Março de 2026');
    expect(txt('resumo-saldo-inicial')).toContain('inclui saldo inicial de carteiras');
    expect(
      el.querySelector('[data-testid="resumo-entradas"] [data-testid="previsto"]')?.textContent,
    ).toContain('R$ 1.518,27');
    expect(
      el.querySelector('[data-testid="resumo-saldo-final"] [data-testid="realizado"]')?.textContent,
    ).toContain('R$ 1.955,01');
  });

  it('005: ocorrência de recorrência mostra o ícone e "alterada" só quando editada à mão', async () => {
    await abrir(
      '/mes/2026-03',
      visao({
        entries: [
          entry({ id: '1', description: 'Tim', recurrenceId: 'r-tim', recurrenceModified: false }),
          entry({ id: '2', description: 'Aluguel', recurrenceId: 'r-a', recurrenceModified: true }),
          entry({ id: '3', description: 'Padaria da Carla' }),
        ],
      }),
    );
    // Mais recente em cima: a tela mostra a lista do servidor invertida.
    const linhas = [...el.querySelectorAll('[data-testid="lancamento"]')].reverse();
    expect(linhas[0].querySelector('[data-testid="selo-recorrencia"]')).not.toBeNull();
    expect(linhas[0].querySelector('[data-testid="selo-alterada"]')).toBeNull();
    expect(linhas[1].querySelector('[data-testid="selo-alterada"]')).not.toBeNull();
    expect(linhas[2].querySelector('[data-testid="selo-recorrencia"]')).toBeNull();
  });

  it('008 FR-008: mostra o selo "via Claude" só nos lançamentos e transferências criados pelo Claude', async () => {
    await abrir(
      '/mes/2026-03',
      visao({
        entries: [
          entry({ id: '1', description: 'Padaria da Carla', createdVia: 'claude' }),
          entry({ id: '2', description: 'Aluguel', createdVia: 'app' }),
        ],
        transfers: [transferencia({ createdVia: 'claude' }), transferencia({ id: 't2' })],
      }),
    );
    const linhas = [...el.querySelectorAll('[data-testid="lancamento"]')].reverse();
    expect(linhas[0].querySelector('[data-testid="selo-via-claude"]')?.textContent).toContain(
      'via Claude',
    );
    expect(linhas[1].querySelector('[data-testid="selo-via-claude"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid="transferencias-alternar"]')!.click();
    harness.detectChanges();
    const transf = [...el.querySelectorAll('[data-testid="transferencia"]')].reverse();
    expect(transf[0].querySelector('[data-testid="selo-via-claude"]')).not.toBeNull();
    expect(transf[1].querySelector('[data-testid="selo-via-claude"]')).toBeNull();
  });

  it('lista por tipo: ícone de categoria primeiro, caixinha por último', async () => {
    await abrir();
    const linha = el.querySelector('[data-testid="lancamento"]')!;
    expect(linha.querySelector('.linha')?.firstElementChild?.tagName).toBe('APP-CATEGORIA-BADGE');
    const caixinha = linha.lastElementChild?.querySelector<HTMLInputElement>(
      '[data-testid="situacao"]',
    );
    expect(caixinha?.getAttribute('aria-label')).toBe('Duda: Recebida');
  });

  it('destaca negativos em vermelho (US3.4)', async () => {
    await abrir(
      '/mes/2026-03',
      visao({ planned: col({ resultCents: -500, finalBalanceCents: 100 }) }),
    );
    expect(
      el.querySelector('[data-testid="resumo-resultado"] [data-testid="previsto"]')?.classList,
    ).toContain('negativo');
    expect(
      el.querySelector('[data-testid="resumo-saldo-final"] [data-testid="previsto"]')?.classList,
    ).not.toContain('negativo');
  });

  it('marca "Atrasada" só na prevista com data anterior a hoje', async () => {
    await abrir();
    const linhas = [...el.querySelectorAll('[data-testid="lancamento"]')];
    expect(linhas).toHaveLength(3);
    expect(el.querySelectorAll('[data-testid="atrasada"]')).toHaveLength(1);
    expect(linhas[0].textContent).toContain('Atrasada');
  });

  it('a caixinha faz PATCH e recarrega o resumo (US3.2)', async () => {
    await abrir();
    const caixa = el.querySelectorAll<HTMLInputElement>('[data-testid="situacao"]')[0];
    caixa.click();
    const patch = http.expectOne('/api/v1/entries/2/status');
    expect(patch.request.body).toEqual({ status: 'settled' });
    patch.flush(entry({ id: '2', status: 'settled' }));
    http.expectOne('/api/v1/months/2026-03').flush(visao());
  });

  it('filtro de situação lista só as previstas e vai à query string', async () => {
    await abrir('/mes/2026-03?situacao=planned');
    expect(el.querySelectorAll('[data-testid="lancamento"]')).toHaveLength(2);
  });

  it('mês vazio mostra o convite para lançar', async () => {
    await abrir('/mes/2026-04', visao({ month: '2026-04', entries: [] }));
    expect(txt('mes-vazio')).toBe('Nada lançado neste mês. Toque em + para lançar.');
  });

  it('setas mantêm os filtros e o deslizar navega', async () => {
    await abrir('/mes/2026-03?carteiras=w-azul&situacao=planned');
    const router = TestBed.inject(Router);
    el.querySelector<HTMLButtonElement>('[data-testid="mes-seguinte"]')!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/mes/2026-04?carteiras=w-azul&situacao=planned');
    http.expectOne('/api/v1/months/2026-04?walletIds=w-azul').flush(visao({ month: '2026-04' }));
  });

  it('tocar no item abre o formulário em edição', async () => {
    await abrir();
    const abrirForm = vi
      .spyOn(TestBed.inject(LancamentoLauncher), 'abrir')
      .mockReturnValue(undefined as never);
    el.querySelector<HTMLButtonElement>('[data-testid="lancamento"] .linha')!.click();
    expect(abrirForm).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
  });

  it('mostra o aviso de pendências só no mês de hoje (US4.1)', async () => {
    const pending = { count: 1, toReceiveCents: 30000, toPayCents: 0 };
    await abrir('/mes/2026-03', visao({ pending }));
    expect(txt('pendencias-aviso')).toContain('1 pendência de meses anteriores');
    expect(txt('pendencias-receber')).toBe('R$ 300,00');
  });

  it('não mostra o aviso em outro mês nem sem pendências', async () => {
    await abrir(
      '/mes/2026-04',
      visao({ month: '2026-04', pending: { count: 1, toReceiveCents: 30000, toPayCents: 0 } }),
    );
    expect(el.querySelector('[data-testid="pendencias"]')).toBeNull();
  });

  it('não mostra o aviso quando não há pendências', async () => {
    await abrir();
    expect(el.querySelector('[data-testid="pendencias"]')).toBeNull();
  });

  describe('transferências (US5)', () => {
    const abrirLista = () => {
      el.querySelector<HTMLButtonElement>('[data-testid="transferencias-alternar"]')!.click();
      harness.detectChanges();
    };

    it('lista recolhida por padrão; sem filtro mostra "Transferência" e De → Para', async () => {
      await abrir('/mes/2026-03', visao({ transfers: [transferencia()] }));
      expect(el.querySelector('[data-testid="lista-transferencias"]')).toBeNull();
      expect(txt('transferencias-alternar')).toContain('Transferências (1)');
      abrirLista();
      expect(txt('transferencia')).toContain('Azul → Verde');
      expect(txt('transferencia-rotulo')).toBe('Transferência');
      // todas as carteiras: as transferências se anulam e o resumo não ganha linhas
      expect(el.querySelector('[data-testid="resumo-transferencias-enviadas"]')).toBeNull();
    });

    it('filtro de uma carteira: "Transferência enviada" e linhas no resumo (US5.2)', async () => {
      await abrir(
        '/mes/2026-03?carteiras=w-azul',
        visao({
          walletIds: ['w-azul'],
          actual: col({ transfersOutCents: 2000, finalBalanceCents: 48000 }),
          transfers: [transferencia()],
        }),
      );
      abrirLista();
      expect(txt('transferencia-rotulo')).toBe('Transferência enviada');
      expect(
        el.querySelector('[data-testid="resumo-transferencias-enviadas"] [data-testid="realizado"]')
          ?.textContent,
      ).toContain('R$ 20,00');
      expect(txt('resumo-transferencias-recebidas')).toContain('Transferências recebidas');
    });

    it('filtro pela carteira de destino: "Transferência recebida"', async () => {
      await abrir(
        '/mes/2026-03?carteiras=w-verde',
        visao({ walletIds: ['w-verde'], transfers: [transferencia()] }),
      );
      abrirLista();
      expect(txt('transferencia-rotulo')).toBe('Transferência recebida');
    });

    it('recarrega a visão quando uma transferência é criada (FR-016)', async () => {
      await abrir();
      TestBed.inject(TransfersService)
        .create(
          { fromWalletId: 'w-azul', toWalletId: 'w-verde', amount: '20', date: '2026-03-12' },
          'k',
        )
        .subscribe();
      http.expectOne('/api/v1/transfers').flush(transferencia());
      http.expectOne('/api/v1/months/2026-03').flush(visao({ transfers: [transferencia()] }));
      http.expectOne('/api/v1/wallets?archived=all').flush([]);
      harness.detectChanges();
      expect(txt('transferencias-alternar')).toContain('Transferências (1)');
    });
  });

  it('exclui uma transferência e recarrega o mês, oferecendo Desfazer (RT-09)', async () => {
    await abrir(
      '/mes/2026-03',
      visao({
        transfers: [
          {
            id: 't1',
            fromWalletId: 'w-azul',
            toWalletId: 'w-verde',
            amountCents: 10000,
            date: '2026-03-08',
            description: 'Transferência',
            createdAt: '',
            version: 1,
          },
        ],
      }),
    );
    const snack = vi
      .spyOn(TestBed.inject(Avisos), 'open')
      .mockReturnValue({ onAction: () => new Subject<void>() } as never);
    el.querySelector<HTMLButtonElement>('[data-testid="transferencias-alternar"]')!.click();
    harness.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="excluir-transferencia"]')!.click();
    const del = http.expectOne('/api/v1/transfers/t1');
    expect(del.request.method).toBe('DELETE');
    del.flush({ deletionBatchId: 'lote-7' });
    http.expectOne((r) => r.url.startsWith('/api/v1/months/')).flush(visao());
    expect(snack).toHaveBeenCalledWith(
      'Excluído',
      'Desfazer',
      expect.objectContaining({ duration: 8000 }),
    );
  });

  describe('faturas (US5.1, US5.6; FR-019, FR-021)', () => {
    const caixa = () => el.querySelector<HTMLInputElement>('[data-testid="fatura-caixinha"]')!;

    it('lista "Fatura <Cartão>" nas Saídas com situação, Total, Pago e Restante', async () => {
      await abrir(
        '/mes/2026-03',
        visao({
          invoices: [faturaDoMes({ paidCents: 15000, remainingCents: 5000, actualCents: 15000 })],
        }),
      );
      const linha = txt('fatura-mes')!;
      expect(linha).toContain('Fatura Azul');
      expect(txt('fatura-situacao')).toBe('Fechada');
      expect(txt('fatura-total')).toBe('R$ 200,00');
      expect(txt('fatura-pago')).toBe('R$ 150,00');
      expect(txt('fatura-restante')).toBe('R$ 50,00');
      expect(caixa().checked).toBe(false);
    });

    it('US2.1: com estimativa válida mostra "Previsto … — lançado …"', async () => {
      await abrir(
        '/mes/2026-05',
        visao({
          month: '2026-05',
          invoices: [
            faturaDoMes({
              status: 'open',
              totalCents: 20553,
              remainingCents: 20553,
              plannedCents: 80000,
              estimateCents: 80000,
              estimateActive: true,
            }),
          ],
        }),
      );
      expect(txt('fatura-estimativa')).toBe('Previsto R$ 800,00 — lançado R$ 205,53');
    });

    it('US2.3: depois do fechamento mostra só "Estimado R$ …" como referência', async () => {
      await abrir(
        '/mes/2026-03',
        visao({
          invoices: [
            faturaDoMes({
              totalCents: 64000,
              remainingCents: 64000,
              plannedCents: 64000,
              estimateCents: 80000,
              estimateActive: false,
            }),
          ],
        }),
      );
      expect(txt('fatura-estimativa')).toBe('Estimado R$ 800,00');
    });

    it('sem estimativa não mostra a linha de estimativa', async () => {
      await abrir('/mes/2026-03', visao({ invoices: [faturaDoMes()] }));
      expect(el.querySelector('[data-testid="fatura-estimativa"]')).toBeNull();
    });

    it('mês só com fatura não é "vazio"', async () => {
      await abrir('/mes/2026-03', visao({ entries: [], invoices: [faturaDoMes()] }));
      expect(el.querySelector('[data-testid="mes-vazio"]')).toBeNull();
      expect(el.querySelector('[data-testid="fatura-mes"]')).not.toBeNull();
    });

    it('marcar a caixinha paga com os padrões (corpo vazio) e recarrega', async () => {
      await abrir('/mes/2026-03', visao({ invoices: [faturaDoMes()] }));
      caixa().click();
      const post = http.expectOne('/api/v1/credit-cards/c-azul/invoices/2026-03/payments');
      expect(post.request.method).toBe('POST');
      expect(post.request.body).toEqual({});
      expect(post.request.headers.get('Idempotency-Key')).toBeTruthy();
      post.flush({});
      http.expectOne('/api/v1/months/2026-03').flush(
        visao({
          invoices: [
            faturaDoMes({
              status: 'paid',
              paidCents: 20000,
              remainingCents: 0,
              actualCents: 20000,
            }),
          ],
        }),
      );
      harness.detectChanges();
      expect(txt('fatura-situacao')).toBe('Paga');
      expect(caixa().checked).toBe(true);
    });

    it('desmarcar exclui os pagamentos e oferece Desfazer (US5.6)', async () => {
      await abrir(
        '/mes/2026-03',
        visao({
          invoices: [
            faturaDoMes({
              status: 'paid',
              paidCents: 20000,
              remainingCents: 0,
              actualCents: 20000,
            }),
          ],
        }),
      );
      const snack = vi
        .spyOn(TestBed.inject(Avisos), 'open')
        .mockReturnValue({ onAction: () => new Subject<void>() } as never);
      expect(caixa().checked).toBe(true);
      caixa().click();
      const del = http.expectOne('/api/v1/credit-cards/c-azul/invoices/2026-03/payments');
      expect(del.request.method).toBe('DELETE');
      del.flush({ deletionBatchId: 'lote-3' });
      http.expectOne('/api/v1/months/2026-03').flush(visao({ invoices: [faturaDoMes()] }));
      expect(snack).toHaveBeenCalledWith(
        'Excluído',
        'Desfazer',
        expect.objectContaining({ duration: 8000 }),
      );
    });

    it('erro ao pagar mostra o aviso e recarrega a marcação', async () => {
      await abrir('/mes/2026-03', visao({ invoices: [faturaDoMes()] }));
      caixa().click();
      http
        .expectOne('/api/v1/credit-cards/c-azul/invoices/2026-03/payments')
        .flush(
          { code: 'invoice.nothing_to_pay', title: 'x', detail: 'Não há valor a pagar.' },
          { status: 422, statusText: 'Unprocessable Entity' },
        );
      http.expectOne('/api/v1/months/2026-03').flush(visao({ invoices: [faturaDoMes()] }));
      harness.detectChanges();
      expect(el.textContent).toContain('Não há valor a pagar.');
    });

    it('fatura zerada e sem pagamento não pode ser marcada', async () => {
      await abrir(
        '/mes/2026-03',
        visao({
          invoices: [
            faturaDoMes({
              status: 'no_amount_due',
              totalCents: 0,
              remainingCents: 0,
              plannedCents: 0,
            }),
          ],
        }),
      );
      expect(caixa().disabled).toBe(true);
    });

    it('tocar na linha abre a fatura', async () => {
      await abrir('/mes/2026-03', visao({ invoices: [faturaDoMes()] }));
      el.querySelector<HTMLButtonElement>('[data-testid="fatura-abrir"]')!.click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/cartoes/c-azul/faturas/2026-03');
    });

    it('filtro Previstas esconde a fatura paga; Realizadas esconde a aberta', async () => {
      const paga = faturaDoMes({ status: 'paid', paidCents: 20000, remainingCents: 0 });
      await abrir('/mes/2026-03?situacao=planned', visao({ invoices: [paga] }));
      expect(el.querySelector('[data-testid="fatura-mes"]')).toBeNull();
    });

    it('filtro Realizadas mostra só a fatura paga', async () => {
      const paga = faturaDoMes({ status: 'paid', paidCents: 20000, remainingCents: 0 });
      await abrir(
        '/mes/2026-03?situacao=settled',
        visao({
          invoices: [
            paga,
            faturaDoMes({ dueMonth: '2026-03', creditCardId: 'c-verde', creditCardName: 'Verde' }),
          ],
        }),
      );
      expect(el.querySelectorAll('[data-testid="fatura-mes"]')).toHaveLength(1);
      expect(txt('fatura-mes')).toContain('Fatura Azul');
    });

    it('recarrega a visão quando uma compra no cartão é editada', async () => {
      await abrir('/mes/2026-03', visao({ invoices: [faturaDoMes()] }));
      TestBed.inject(CardPurchasesService).delete('p1').subscribe();
      http.expectOne('/api/v1/card-purchases/p1?scope=this').flush({ deletionBatchId: 'l' });
      http.expectOne('/api/v1/months/2026-03').flush(visao());
    });
  });
  describe('filtro por tag (004 US1.5, FR-004)', () => {
    const compraDoFiltro = (p: Partial<CardPurchase> = {}): CardPurchase => ({
      id: 'p1',
      creditCardId: 'c-azul',
      dueMonth: '2026-03',
      description: 'Ifood',
      displayDescription: 'Ifood',
      amountCents: 15681,
      nature: 'debit',
      date: '2026-03-04',
      origin: 'manual',
      reconciled: false,
      manuallyMoved: false,
      createdAt: '',
      version: 1,
      tagIds: ['t-bruna'],
      settlementTagId: 't-bruna',
      ...p,
    });
    const filtrada = (): MonthView =>
      visao({
        entries: [
          entry({ id: 'x1', kind: 'expense', description: 'Presente Bruna', amountCents: 4000 }),
        ],
        purchases: [compraDoFiltro()],
        filterTotals: { incomeCents: 0, expenseCents: 4000, purchasesNetCents: 15681 },
      });

    it('manda tagIds da query à API e mostra lançamentos, compras e os totais do filtro', async () => {
      await abrir('/mes/2026-03?tags=t-bruna', filtrada());
      expect(el.querySelectorAll('[data-testid="lancamento"]')).toHaveLength(1);
      expect(txt('lista-compras-filtro')).toContain('Ifood');
      expect(txt('lista-compras-filtro')).toContain('R$ 156,81');
      expect(txt('lista-compras-filtro')).toContain('Azul');
      expect(txt('filtro-saidas')).toBe('R$ 40,00');
      expect(txt('filtro-compras')).toBe('R$ 156,81');
      // o resumo continua o do mês inteiro (research R6)
      expect(
        el.querySelector('[data-testid="resumo-entradas"] [data-testid="previsto"]')?.textContent,
      ).toContain('R$ 1.518,27');
      expect(txt('filtros-contador')).toBe('1');
      http.expectOne('/api/v1/tags?archived=all').flush([bruna, ifood]);
      harness.detectChanges();
      expect(txt('filtros-ativos')).toContain('Bruna');
    });

    it('escolher uma tag no filtro refaz a consulta com tagIds e guarda na URL', async () => {
      await abrir();
      abrirFiltros();
      http.expectOne('/api/v1/tags?archived=all').flush([bruna, ifood]);
      harness.detectChanges();

      el.querySelector<HTMLElement>('[data-testid="filtro-tag"][data-tag="Bruna"]')!.click();
      harness.detectChanges();
      el.querySelector<HTMLElement>('[data-testid="filtros-aplicar"]')!.click();
      await harness.fixture.whenStable();
      http.expectOne('/api/v1/months/2026-03?tagIds=t-bruna').flush(filtrada());
      harness.detectChanges();
      expect(TestBed.inject(Router).url).toContain('tags=t-bruna');
      expect(el.querySelector('[data-testid="totais-filtro"]')).not.toBeNull();
    });

    it('sem resultado mostra a mensagem do filtro e nada de "Nada lançado"', async () => {
      await abrir(
        '/mes/2026-03?tags=t-bruna',
        visao({
          entries: [],
          purchases: [],
          filterTotals: { incomeCents: 0, expenseCents: 0, purchasesNetCents: 0 },
        }),
      );
      expect(txt('filtro-sem-resultado')).toBe('Nenhum lançamento com estes filtros neste mês.');
      expect(el.querySelector('[data-testid="mes-vazio"]')).toBeNull();
    });

    it('sem filtro de tags não mostra totais nem compras', async () => {
      await abrir();
      expect(el.querySelector('[data-testid="totais-filtro"]')).toBeNull();
      expect(el.querySelector('[data-testid="lista-compras-filtro"]')).toBeNull();
    });

    it('tocar numa compra do filtro abre o formulário em edição', async () => {
      await abrir('/mes/2026-03?tags=t-bruna', filtrada());
      const abrirCompra = vi
        .spyOn(TestBed.inject(LancamentoLauncher), 'abrirCompra')
        .mockReturnValue(undefined as never);
      el.querySelector<HTMLElement>('[data-testid="compra-filtro"] button')!.click();
      expect(abrirCompra).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));
    });
  });
  describe('painel de filtros e categorias', () => {
    const mercado = {
      id: 'c-mercado',
      name: 'Mercado',
      kind: 'expense' as const,
      icon: 'shopping-cart',
      color: '#43A047',
      isDefault: false,
      archived: false,
      version: 1,
    };
    const saida = { ...mercado, id: 'c-saida', name: 'Saída', icon: 'tag', isDefault: true };
    const salario = { ...mercado, id: 'c-salario', name: 'Salário', kind: 'income' as const };
    const responderCategorias = () => {
      for (const r of http.match((r) => r.url.startsWith('/api/v1/categories'))) {
        r.flush([saida, mercado, salario]);
      }
      harness.detectChanges();
    };

    it('fica recolhido num botão; o painel abre com carteiras, situação, categorias e tags', async () => {
      await abrir();
      responderCategorias();
      const botao = el.querySelector<HTMLButtonElement>('[data-testid="filtros-abrir"]')!;
      expect(botao.textContent?.trim()).toBe('Filtros');
      expect(botao.getAttribute('aria-expanded')).toBe('false');
      expect(el.querySelector('[data-testid="filtros-ativos"]')).toBeNull();
      abrirFiltros();
      http.expectOne('/api/v1/tags?archived=all').flush([bruna]);
      harness.detectChanges();
      expect(botao.getAttribute('aria-expanded')).toBe('true');
      expect(el.querySelectorAll('[data-testid="filtro-carteira"]')).toHaveLength(2);
      expect(txt('filtro-categorias')).toContain('Mercado');
      expect(txt('filtro-categorias')).toContain('Salário');
      expect(
        el.querySelector('[data-testid="filtro-categoria"][data-categoria="Mercado"] svg'),
      ).not.toBeNull();
      expect(el.querySelectorAll('[data-testid="filtro-tag"]')).toHaveLength(1);
    });

    it('escolher categoria só vale ao aplicar; vai à URL e à API como categoryIds', async () => {
      await abrir();
      responderCategorias();
      abrirFiltros();
      http.expectOne('/api/v1/tags?archived=all').flush([]);
      harness.detectChanges();
      el.querySelector<HTMLElement>(
        '[data-testid="filtro-categoria"][data-categoria="Mercado"]',
      )!.click();
      el.querySelector<HTMLElement>('[data-testid="filtro-situacao-planned"]')!.click();
      harness.detectChanges();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03');
      el.querySelector<HTMLElement>('[data-testid="filtros-aplicar"]')!.click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03?situacao=planned&categorias=c-mercado');
      http.expectOne('/api/v1/months/2026-03?categoryIds=c-mercado').flush(
        visao({
          entries: [entry({ id: 'x', kind: 'expense', description: 'Feira', status: 'planned' })],
          filterTotals: { incomeCents: 0, expenseCents: 150000, purchasesNetCents: 0 },
        }),
      );
      harness.detectChanges();
      expect(txt('filtros-contador')).toBe('2');
      expect(txt('filtros-ativos')).toContain('Previstas');
      expect(txt('filtros-ativos')).toContain('Mercado');
      expect(el.querySelector('[data-testid="totais-filtro"]')).not.toBeNull();
    });

    it('chip removível tira só aquele filtro; "Limpar" tira todos', async () => {
      await abrir('/mes/2026-03?carteiras=w-azul&situacao=settled&categorias=c-mercado');
      responderCategorias();
      const chips = () => [...el.querySelectorAll<HTMLElement>('[data-testid="filtro-ativo"]')];
      expect(chips().map((c) => c.getAttribute('aria-label'))).toEqual([
        'Remover filtro Azul',
        'Remover filtro Realizadas',
        'Remover filtro Mercado',
      ]);
      chips()[1].click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03?carteiras=w-azul&categorias=c-mercado');
      el.querySelector<HTMLElement>('[data-testid="filtros-limpar-tudo"]')!.click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03');
      http.expectOne('/api/v1/months/2026-03').flush(visao());
    });

    it('"Limpar" no painel zera o rascunho; fechar sem aplicar não muda nada', async () => {
      await abrir('/mes/2026-03?situacao=planned');
      abrirFiltros();
      http.expectOne('/api/v1/tags?archived=all').flush([]);
      el.querySelector<HTMLElement>('[data-testid="filtros-limpar"]')!.click();
      harness.detectChanges();
      expect(
        el.querySelector('[data-testid="filtro-situacao-todas"]')?.getAttribute('aria-checked'),
      ).toBe('true');
      el.querySelector<HTMLElement>('[data-testid="filtros-fechar"]')!.click();
      harness.detectChanges();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03?situacao=planned');
      expect(document.activeElement).toBe(el.querySelector('[data-testid="filtros-abrir"]'));
    });
  });

  describe('destaque e detalhes do mês', () => {
    it('mês de hoje: saldo atual em destaque e os previstos menores', async () => {
      await abrir();
      expect(txt('destaque-rotulo')).toBe('Saldo atual');
      expect(txt('destaque-valor')).toBe('R$ 1.955,01');
      expect(txt('destaque-apoio')).toBe('Resultado até agora R$ 1.455,01');
      expect(txt('destaque-entradas')).toBe('R$ 1.518,27');
      expect(txt('destaque-saidas')).toBe('R$ 815,02');
      expect(txt('destaque')).toContain('Saldo final previsto R$ 1.203,25');
    });

    it('mês passado: o realizado é o saldo final', async () => {
      await abrir('/mes/2026-02', visao({ month: '2026-02' }));
      expect(txt('destaque-rotulo')).toBe('Saldo final');
      expect(txt('destaque-apoio')).toContain('Resultado do mês');
    });

    it('mês futuro: sem realizado, o destaque é o saldo final previsto', async () => {
      await abrir('/mes/2026-05', visao({ month: '2026-05' }));
      expect(txt('destaque-rotulo')).toBe('Saldo final previsto');
      expect(txt('destaque-valor')).toBe('R$ 1.203,25');
      expect(el.querySelector('[data-testid="destaque-apoio"]')).toBeNull();
      expect(txt('destaque')).toContain('Resultado previsto R$ 703,25');
    });

    it('tabela Previsto | Realizado recolhida por padrão; aberta fica lembrada', async () => {
      await abrir();
      const alternar = el.querySelector<HTMLButtonElement>('[data-testid="detalhes-alternar"]')!;
      const tabela = el.querySelector<HTMLTableElement>('[data-testid="resumo"]')!;
      expect(alternar.getAttribute('aria-expanded')).toBe('false');
      expect(tabela.hidden).toBe(true);
      alternar.click();
      harness.detectChanges();
      expect(alternar.getAttribute('aria-expanded')).toBe('true');
      expect(tabela.hidden).toBe(false);
      expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!)).toEqual({
        monthLayout: 'tipo',
        monthDetailsOpen: true,
      });
    });
  });

  describe('extrato (issue #247)', () => {
    beforeEach(() => localStorage.removeItem('finmy.prefs.v1'));

    const item = (
      kind: MonthTimelineItem['kind'],
      refId: string,
      date: string,
      plannedCents: number,
      actualCents: number,
      plannedBalanceCents: number | null,
      actualBalanceCents: number | null,
    ): MonthTimelineItem => ({
      kind,
      refId,
      date,
      plannedCents,
      actualCents,
      plannedBalanceCents,
      actualBalanceCents,
    });
    /** Saldo inicial 500,00; Duda (prevista) em 02/03, Salário em 05/03, Léo Casa e Tim em 20/03, fatura em 25/03. */
    const comExtrato = (): MonthView =>
      visao({
        entries: [
          entry({
            id: '2',
            description: 'Duda',
            amountCents: 1827,
            status: 'planned',
            date: '2026-03-02',
          }),
          entry({ id: '1', categoryId: null }),
          entry({
            id: '3',
            kind: 'expense',
            description: 'Léo Casa',
            amountCents: 77003,
            date: '2026-03-20',
            status: 'planned',
          }),
          entry({
            id: '4',
            kind: 'expense',
            description: 'Tim',
            amountCents: 4499,
            date: '2026-03-20',
          }),
        ],
        transfers: [transferencia({ date: '2026-03-20' })],
        invoices: [faturaDoMes()],
        timeline: [
          item('entry', '2', '2026-03-02', 1827, 0, 51827, 50000),
          item('entry', '1', '2026-03-05', 150000, 150000, 201827, 200000),
          item('entry', '3', '2026-03-20', -77003, 0, 124824, 200000),
          item('entry', '4', '2026-03-20', -4499, -4499, 120325, 195501),
          item('transfer', 't1', '2026-03-20', 0, 0, 120325, 195501),
          item('invoice', 'c-azul', '2026-03-25', -20000, 0, 100325, 195501),
        ],
      });
    const dias = () => [...el.querySelectorAll('[data-testid="extrato-dia"]')];
    const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim();

    it('é o padrão: agrupa por dia com subtotal e saldo acumulado Previsto', async () => {
      await abrir('/mes/2026-03', comExtrato());
      expect(el.querySelector('[data-testid="extrato"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="lancamento"]')).toBeNull();
      expect(el.querySelector('[data-testid="layout-extrato"]')?.getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(txt('extrato-saldo-inicial')).toContain('R$ 500,00');
      // Como no extrato do banco: mais recente em cima, saldo final no topo e inicial no pé.
      expect(dias().map((d) => texto(d.querySelector('h3')))).toEqual([
        'Qua, 25/03',
        'Sex, 20/03',
        'Qui, 05/03',
        'Seg, 02/03',
      ]);
      const blocos = [
        ...el.querySelectorAll(
          '[data-testid="extrato-saldo-final"], [data-testid="extrato-dia"], [data-testid="extrato-saldo-inicial"]',
        ),
      ].map((b) => b.getAttribute('data-testid'));
      expect(blocos[0]).toBe('extrato-saldo-final');
      expect(blocos.at(-1)).toBe('extrato-saldo-inicial');
      expect(txt('extrato-saldo-final')).toContain('R$ 1.203,25');
      const dia20 = dias()[1];
      expect(dia20.querySelectorAll('[data-testid="extrato-linha"]')).toHaveLength(3);
      expect(texto(dia20.querySelector('[data-testid="extrato-dia-subtotal"]'))).toBe('-R$ 815,02');
      expect(texto(dia20.querySelector('[data-testid="extrato-dia-saldo"]'))).toContain(
        'R$ 1.203,25',
      );
      const tipos = [...el.querySelectorAll('[data-testid="extrato-linha"]')].map((l) =>
        l.getAttribute('data-tipo'),
      );
      expect(tipos).toEqual(['invoice', 'transfer', 'expense', 'expense', 'income', 'income']);
      const valores = [...el.querySelectorAll('[data-testid="extrato-valor"]')].map(texto);
      expect(valores).toEqual([
        '-R$ 200,00',
        'R$ 20,00',
        '-R$ 44,99',
        '-R$ 770,03',
        'R$ 1.500,00',
        'R$ 18,27',
      ]);
      // badge de categoria nos lançamentos
      expect(
        el.querySelector('[data-testid="extrato-lancamento"] app-categoria-badge'),
      ).not.toBeNull();
    });

    it('linha: ícone de categoria primeiro, caixinha de situação por último', async () => {
      await abrir('/mes/2026-03', comExtrato());
      const linha = el.querySelector('[data-testid="extrato-linha"][data-tipo="income"]')!;
      const botao = linha.querySelector('[data-testid="extrato-lancamento"]')!;
      expect(botao.firstElementChild?.tagName).toBe('APP-CATEGORIA-BADGE');
      expect(
        linha.lastElementChild?.querySelector('[data-testid="extrato-situacao"]'),
      ).not.toBeNull();
      const fatura = el.querySelector('[data-testid="extrato-linha"][data-tipo="invoice"]')!;
      expect(
        fatura.lastElementChild?.querySelector('[data-testid="extrato-fatura-caixinha"]'),
      ).not.toBeNull();
    });

    it('Realizado troca o saldo, apaga as previstas e fica lembrado no aparelho', async () => {
      await abrir('/mes/2026-03', comExtrato());
      el.querySelector<HTMLButtonElement>('[data-testid="extrato-leitura-actual"]')!.click();
      harness.detectChanges();
      expect(txt('extrato-saldo-inicial')).toContain('R$ 500,00');
      expect(texto(dias()[1].querySelector('[data-testid="extrato-dia-subtotal"]'))).toBe(
        '-R$ 44,99',
      );
      expect(texto(dias()[1].querySelector('[data-testid="extrato-dia-saldo"]'))).toContain(
        'R$ 1.955,01',
      );
      expect(dias()[3].querySelector('[data-testid="extrato-linha"]')?.classList).toContain('fora');
      expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!)).toEqual({
        monthReading: 'actual',
      });
    });

    it('filtro de tipo vai para a query e mantém o saldo do dia', async () => {
      await abrir('/mes/2026-03?tipo=invoice', comExtrato());
      abrirFiltros();
      expect(
        el.querySelector('[data-testid="filtro-tipo-invoice"]')?.getAttribute('aria-checked'),
      ).toBe('true');
      expect(dias()).toHaveLength(1);
      expect(txt('extrato-dia-saldo')).toContain('R$ 1.003,25');
      el.querySelector<HTMLButtonElement>('[data-testid="filtro-tipo-income"]')!.click();
      harness.detectChanges();
      el.querySelector<HTMLButtonElement>('[data-testid="filtros-aplicar"]')!.click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/mes/2026-03?tipo=income');
    });

    it('filtro Realizadas: transferência fica, previstas e fatura não paga saem', async () => {
      await abrir('/mes/2026-03?situacao=settled', comExtrato());
      const tipos = [...el.querySelectorAll('[data-testid="extrato-linha"]')].map((l) =>
        l.getAttribute('data-tipo'),
      );
      expect(tipos).toEqual(['transfer', 'expense', 'income']);
    });

    it('abre a fatura ali mesmo com as compras e a categoria', async () => {
      await abrir('/mes/2026-03', comExtrato());
      const expandir = el.querySelector<HTMLButtonElement>(
        '[data-testid="extrato-fatura-expandir"]',
      )!;
      expandir.click();
      harness.detectChanges();
      expect(expandir.getAttribute('aria-expanded')).toBe('true');
      expect(txt('extrato-fatura-compras')).toContain('Carregando');
      http.expectOne('/api/v1/credit-cards/c-azul/invoices/2026-03').flush({
        ...faturaDoMes(),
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
            description: 'Uber',
            displayDescription: 'Uber',
            amountCents: 1295,
            nature: 'debit',
            date: '2026-03-10',
            origin: 'manual',
            reconciled: false,
            manuallyMoved: false,
            createdAt: '',
            version: 1,
          },
        ],
      });
      harness.detectChanges();
      const compra = el.querySelector('[data-testid="extrato-fatura-compra"]');
      expect(texto(compra)).toContain('Uber');
      expect(texto(compra)).toContain('-R$ 12,95');
      expect(compra?.querySelector('app-categoria-badge')).not.toBeNull();
      const abrirCompra = vi
        .spyOn(TestBed.inject(LancamentoLauncher), 'abrirCompra')
        .mockReturnValue(undefined as never);
      (compra as HTMLButtonElement).click();
      expect(abrirCompra).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }));
      el.querySelector<HTMLButtonElement>('[data-testid="extrato-ver-fatura"]')!.click();
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/cartoes/c-azul/faturas/2026-03');
    });

    it('a caixinha do lançamento muda a situação', async () => {
      await abrir('/mes/2026-03', comExtrato());
      // Duda (02/03) é a mais antiga: fica no pé do extrato.
      [...el.querySelectorAll<HTMLInputElement>('[data-testid="extrato-situacao"]')]
        .at(-1)!
        .click();
      const req = http.expectOne('/api/v1/entries/2/status');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ status: 'settled' });
      req.flush(entry({ id: '2', status: 'settled' }));
      http.expectOne((r) => r.url.startsWith('/api/v1/months/')).flush(comExtrato());
    });

    it('"Por tipo" volta às listas e fica lembrado no aparelho', async () => {
      await abrir('/mes/2026-03', comExtrato());
      el.querySelector<HTMLButtonElement>('[data-testid="layout-tipo"]')!.click();
      harness.detectChanges();
      expect(el.querySelector('[data-testid="extrato"]')).toBeNull();
      expect(el.querySelectorAll('[data-testid="lancamento"]').length).toBeGreaterThan(0);
      expect(el.querySelector('[data-testid="filtro-tipo"]')).toBeNull();
      expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!)).toEqual({ monthLayout: 'tipo' });
    });

    it('#274: "Análise" mostra previsto × realizado, saldo dia a dia, categorias e as maiores saídas', async () => {
      await abrir('/mes/2026-03', comExtrato());
      el.querySelector<HTMLButtonElement>('[data-testid="layout-analise"]')!.click();
      harness.detectChanges();
      expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!)).toEqual({
        monthLayout: 'analise',
      });
      // Busca o mês e os 3 anteriores, para comparar com a média.
      http.expectOne('/api/v1/analysis/categories?from=2025-12&to=2026-03').flush(analiseExemplo());
      harness.detectChanges();
      expect(el.querySelector('[data-testid="extrato"]')).toBeNull();
      expect(el.querySelector('[data-testid="mes-analise"]')).not.toBeNull();
      expect(txt('realizacao-saidas')).toContain('Realizado R$ 44,99 de R$ 815,02');
      expect(el.querySelector('[data-testid="analise-saldo"]')).not.toBeNull();
      expect(el.querySelectorAll('[data-testid="analise-categoria"]').length).toBeGreaterThan(0);
      const maiores = [...el.querySelectorAll('[data-testid="analise-maior"]')].map((m) =>
        m.textContent?.replace(/\s+/g, ' ').trim(),
      );
      expect(maiores[0]).toContain('Léo Casa');
    });

    it('com filtro de tags mostra as compras e não mostra saldo', async () => {
      await abrir(
        '/mes/2026-03?tags=t-bruna',
        visao({
          entries: [
            entry({ id: 'x1', kind: 'expense', description: 'Presente Bruna', amountCents: 4000 }),
          ],
          purchases: [
            {
              id: 'p1',
              creditCardId: 'c-azul',
              dueMonth: '2026-03',
              description: 'Ifood',
              displayDescription: 'Ifood',
              amountCents: 15681,
              nature: 'debit',
              date: '2026-03-04',
              origin: 'manual',
              reconciled: false,
              manuallyMoved: false,
              createdAt: '',
              version: 1,
            },
          ],
          filterTotals: { incomeCents: 0, expenseCents: 4000, purchasesNetCents: 15681 },
          timeline: [
            item('purchase', 'p1', '2026-03-04', -15681, -15681, null, null),
            item('entry', 'x1', '2026-03-05', -4000, -4000, null, null),
          ],
        }),
      );
      http.match((r) => r.url.startsWith('/api/v1/tags'));
      expect(texto(el.querySelector('[data-testid="extrato-compra"]'))).toContain('Ifood');
      expect(el.querySelector('[data-testid="extrato-dia-saldo"]')).toBeNull();
      expect(el.querySelector('[data-testid="extrato-saldo-inicial"]')).toBeNull();
      expect(el.querySelector('[data-testid="extrato-leitura-planned"]')).toBeNull();
    });
  });
});
