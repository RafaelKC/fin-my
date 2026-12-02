import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { carteira } from '../../carteiras/testing';
import { bruna, ifood } from '../../../shared/tag-picker/testing';
import type { Categoria } from '../../../shared/categorias/categoria.models';
import { LancamentoLauncher } from '../../lancamento/lancamento.launcher';
import { cartao } from '../testing';
import { FaturaPage } from './fatura.page';
import { compra, faturaDetalhada, pagamento } from './testing';
import { Dialogo } from '@/shared/ui/dialogo';
import { Avisos } from '@/shared/ui/avisos';
import { provideZard } from '@/shared/core/provider/providezard';

const BASE = '/api/v1/credit-cards/c-azul/invoices/2026-03';

const categoria = (p: Partial<Categoria>): Categoria => ({
  id: 'c-x',
  name: 'X',
  kind: 'expense',
  icon: 'tag',
  color: '#43A047',
  isDefault: false,
  archived: false,
  version: 1,
  ...p,
});

describe('FaturaPage (US5.2–US5.5, US6.2, US7)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<FaturaPage>;
  let el: HTMLElement;
  let dialog: ReturnType<typeof vi.spyOn>;
  let launcher: { abrirCompra: ReturnType<typeof vi.fn> };
  let aviso: ReturnType<typeof vi.spyOn>;

  async function atualizar() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  let query$: BehaviorSubject<ParamMap>;
  /** Rota simulada: `router.navigate` com `queryParams` vira nova query (como a navegação real). */
  const rota = (mes: string, query: Record<string, string> = {}) => {
    query$ = new BehaviorSubject(convertToParamMap(query));
    return {
      paramMap: of(convertToParamMap({ id: 'c-azul', mes })),
      queryParamMap: query$,
      snapshot: { queryParamMap: convertToParamMap(query) },
    };
  };
  const simularNavegacao = () =>
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(async (_cmds, extras) => {
      const params = Object.entries(extras?.queryParams ?? {}).filter(
        ([, v]) => v !== null && v !== undefined,
      );
      query$.next(convertToParamMap(Object.fromEntries(params)));
      return true;
    });

  async function abrir(
    fatura = faturaDetalhada(),
    mes = '2026-03',
    query: Record<string, string> = {},
    url = BASE,
  ) {
    launcher = { abrirCompra: vi.fn().mockReturnValue({ afterClosed: () => of(undefined) }) };
    TestBed.configureTestingModule({
      imports: [FaturaPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: rota(mes, query),
        },
        { provide: LancamentoLauncher, useValue: launcher },
        provideZard(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    dialog = vi.spyOn(TestBed.inject(Dialogo), 'open');
    aviso = vi.spyOn(TestBed.inject(Avisos), 'open').mockReturnValue({
      onAction: () => of(),
    } as never);
    fixture = TestBed.createComponent(FaturaPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http
      .expectOne('/api/v1/wallets?archived=all')
      .flush([carteira(), carteira({ id: 'w-verde', name: 'Verde' })]);
    if (mes === '2026-03') {
      http.expectOne('/api/v1/credit-cards/c-azul').flush(cartao());
      http.expectOne(url).flush(fatura);
    }
    await atualizar();
  }

  const texto = (id: string) => el.querySelector(`[data-testid="${id}"]`)?.textContent?.trim();
  const clicar = async (id: string, indice = 0) => {
    el.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)[indice].click();
    await atualizar();
  };
  /** Abre o menu ⋮ da compra e escolhe a ação (o menu vai para o overlay, fora de `el`). */
  const noMenu = async (id: string, indice = 0) => {
    el.querySelectorAll<HTMLElement>('[data-testid="compra-menu"]')[indice].click();
    await atualizar();
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click();
    await new Promise((r) => setTimeout(r));
    await atualizar();
  };
  const respondeDialogo = (valor: unknown) =>
    dialog.mockReturnValue({ afterClosed: () => of(valor) } as never);

  afterEach(() => {
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });

  it('FR-011: bloco "Por pessoa" com subtotais por Tag de acerto e "Sem tag de acerto" somando o Total', async () => {
    launcher = { abrirCompra: vi.fn() };
    TestBed.configureTestingModule({
      imports: [FaturaPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: rota('2026-03'),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FaturaPage);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/v1/wallets?archived=all').flush([carteira()]);
    http.expectOne('/api/v1/credit-cards/c-azul').flush(cartao());
    http.expectOne(BASE).flush(
      faturaDetalhada({
        settlementSubtotals: [
          { tagId: 't-bruna', cents: 15000 },
          { tagId: null, cents: 5000 },
        ],
      }),
    );
    http.match('/api/v1/tags?archived=all').forEach((r) => r.flush([bruna, ifood]));
    await atualizar();
    // Começa recolhido; o cabeçalho abre e a escolha fica lembrada no aparelho.
    const alternar = el.querySelector<HTMLButtonElement>('[data-testid="por-pessoa-alternar"]')!;
    const lista = el.querySelector<HTMLElement>('#lista-por-pessoa')!;
    expect(alternar.getAttribute('aria-expanded')).toBe('false');
    expect(alternar.getAttribute('aria-controls')).toBe('lista-por-pessoa');
    expect(lista.hidden).toBe(true);
    alternar.click();
    await atualizar();
    expect(alternar.getAttribute('aria-expanded')).toBe('true');
    expect(lista.hidden).toBe(false);
    expect(localStorage.getItem('finmy.fatura.porPessoa.v1')).toBe('1');
    localStorage.removeItem('finmy.fatura.porPessoa.v1');
    const linhas = Array.from(el.querySelectorAll('[data-testid="subtotal-pessoa"]')).map((l) =>
      l.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(linhas).toEqual(['Bruna R$ 150,00', 'Sem tag de acerto R$ 50,00']);
  });

  it('008 FR-008: compra criada pelo Claude mostra o selo "via Claude"; as do app não', async () => {
    const f = faturaDetalhada();
    await abrir({
      ...f,
      purchases: [
        compra({ id: 'p1', displayDescription: 'Cinema do Léo', createdVia: 'claude' }),
        compra({ id: 'p2', displayDescription: 'Mercado', createdVia: 'app' }),
      ],
    });
    expect(el.querySelectorAll('[data-testid="selo-via-claude"]')).toHaveLength(1);
    expect(
      el.querySelector('[data-testid="selo-via-claude"]')?.closest('li')?.textContent,
    ).toContain('Cinema do Léo');
  });

  it('005: compra de recorrência mostra o ícone, e "alterada" quando editada à mão', async () => {
    const f = faturaDetalhada();
    await abrir({
      ...f,
      purchases: [
        compra({ id: 'p1', displayDescription: 'Prime Video', recurrenceId: 'r-prime' }),
        compra({
          id: 'p2',
          displayDescription: 'Academia',
          recurrenceId: 'r-academia',
          recurrenceModified: true,
        }),
        compra({ id: 'p3', displayDescription: 'Mercado' }),
      ],
    });
    // Mais recente em cima: a tela mostra a lista do servidor invertida.
    const linhas = [...el.querySelectorAll('[data-testid="compra"]')].reverse();
    expect(linhas[0].querySelector('[data-testid="selo-recorrencia"]')).not.toBeNull();
    expect(linhas[0].querySelector('[data-testid="selo-alterada"]')).toBeNull();
    expect(linhas[1].querySelector('[data-testid="selo-alterada"]')).not.toBeNull();
    expect(linhas[2].querySelector('[data-testid="selo-recorrencia"]')).toBeNull();
  });

  it('linha da compra: ícone, descrição e detalhes, valor, menu ⋮ e a caixinha por último', async () => {
    const f = faturaDetalhada();
    await abrir({
      ...f,
      purchases: [
        compra({
          id: 'p1',
          description: 'Casa China',
          displayDescription: 'Casa China 3/10',
          date: '2026-03-05',
          installmentPlanId: 'plano',
          installmentNumber: 3,
          installmentTotal: 10,
          settlementTagId: 't-bruna',
        }),
      ],
    });
    http.match('/api/v1/tags?archived=all').forEach((r) => r.flush([bruna, ifood]));
    await atualizar();
    const linha = el.querySelector('[data-testid="compra"]')!;
    const filhos = [...linha.children].map((c) => c.getAttribute('data-testid') ?? c.className);
    expect(filhos[0]).toBe('editar-compra');
    expect(filhos).toContain('compra-menu');
    expect(filhos.at(-1)).toContain('caixinha');
    const botao = linha.querySelector('[data-testid="editar-compra"]')!;
    expect(botao.firstElementChild!.tagName).toBe('APP-CATEGORIA-BADGE');
    expect(botao.lastElementChild!.getAttribute('data-testid')).toBe('valor');
    expect(linha.querySelector('[data-testid="descricao"]')!.textContent!.trim()).toBe(
      'Casa China',
    );
    expect(linha.querySelector('.meta')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      '05/03 · 3/10 · Bruna',
    );
  });

  it('sem subtotais o bloco "Por pessoa" não aparece', async () => {
    await abrir();
    expect(el.querySelector('[data-testid="por-pessoa"]')).toBeNull();
  });

  it('mostra datas, situação, totais e "Conferido" da fatura do exemplo (US5.2, US6.2, FR-027)', async () => {
    await abrir(
      faturaDetalhada({
        reconciledCents: 6000,
        purchases: [
          compra({ id: 'p1', description: 'Uber', displayDescription: 'Uber', reconciled: true }),
          compra({
            id: 'p2',
            displayDescription: 'Estorno Óculos',
            amountCents: 9990,
            nature: 'credit',
          }),
        ],
      }),
    );
    expect(texto('titulo-fatura')).toBe('Fatura de março');
    expect(texto('datas-fatura')).toBe('Fecha em 18/03 · vence em 25/03');
    expect(texto('situacao')).toBe('Fechada');
    expect(texto('total')).toContain('R$ 200,00');
    expect(texto('pago')).toContain('R$ 0,00');
    expect(texto('restante')).toContain('R$ 200,00');
    expect(texto('conferido')).toBe('Conferido R$ 60,00 de R$ 200,00');
    const valores = Array.from(el.querySelectorAll('[data-testid="valor"]')).map((v) =>
      v.textContent?.trim().replace(/\s/g, ' '),
    );
    expect(valores).toEqual(['-R$ 99,90', 'R$ 12,95']);
    // A compra conferida (Uber) é a mais antiga: fica embaixo.
    expect(
      [...el.querySelectorAll<HTMLInputElement>('[data-testid="conferida"]')].map((c) => c.checked),
    ).toEqual([false, true]);
  });

  it('navega para a fatura anterior e a seguinte pelos meses vizinhos', async () => {
    await abrir();
    expect(el.querySelector('[data-testid="fatura-anterior"]')!.getAttribute('href')).toBe(
      '/cartoes/c-azul/faturas/2026-02',
    );
    expect(el.querySelector('[data-testid="fatura-seguinte"]')!.getAttribute('href')).toBe(
      '/cartoes/c-azul/faturas/2026-04',
    );
  });

  it('mês inválido na URL mostra erro sem chamar a fatura', async () => {
    await abrir(faturaDetalhada(), 'abc');
    expect(texto('erro-fatura')).toContain('Fatura não encontrada');
  });

  it('situações: Vencida, e crédito quando o total é negativo', async () => {
    await abrir(faturaDetalhada({ status: 'overdue', remainingCents: 5000 }));
    expect(texto('situacao')).toBe('Vencida');
    TestBed.resetTestingModule();
    await abrir(
      faturaDetalhada({ status: 'no_amount_due', totalCents: -3000, remainingCents: -3000 }),
    );
    expect(texto('situacao')).toBe('Sem valor a pagar — crédito de R$ 30,00');
  });

  it('marcar a caixinha confere a compra e recarrega (US7.1)', async () => {
    await abrir(faturaDetalhada({ purchases: [compra()] }));
    await clicar('conferida');
    const req = http.expectOne('/api/v1/card-purchases/p1/reconciled');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ reconciled: true });
    req.flush(compra({ reconciled: true }));
    http
      .expectOne(BASE)
      .flush(faturaDetalhada({ reconciledCents: 1295, purchases: [compra({ reconciled: true })] }));
    await atualizar();
    expect(texto('conferido')).toBe('Conferido R$ 12,95 de R$ 200,00');
  });

  it('"Editar" abre o formulário com a compra e recarrega ao fechar', async () => {
    const p = compra();
    await abrir(faturaDetalhada({ purchases: [p] }));
    await clicar('editar-compra');
    expect(launcher.abrirCompra).toHaveBeenCalledWith(p);
    http.expectOne(BASE).flush(faturaDetalhada({ purchases: [p] }));
  });

  it('compra de saldo levado não tem "Editar"', async () => {
    await abrir(faturaDetalhada({ purchases: [compra({ origin: 'carry_over' })] }));
    expect(el.querySelector('[data-testid="editar-compra"]')).toBeNull();
  });

  it('move compra à vista direto; a parcela pergunta "só esta / esta e as seguintes" (US7.2, US7.3)', async () => {
    await abrir(
      faturaDetalhada({
        purchases: [
          compra({ id: 'a' }),
          compra({
            id: 'b',
            displayDescription: 'Casa China 2/4',
            installmentPlanId: 'plano',
            installmentNumber: 2,
            installmentTotal: 4,
          }),
        ],
      }),
    );
    await noMenu('mover-seguinte', 1); // a compra à vista ('a') fica embaixo: é a mais antiga
    const req = http.expectOne('/api/v1/card-purchases/a/move');
    expect(req.request.body).toEqual({ direction: 'next', scope: 'this' });
    req.flush([]);
    http.expectOne(BASE).flush(faturaDetalhada());
    await atualizar();
    expect(dialog).not.toHaveBeenCalled();
  });

  it('parcela: escolhe "esta e as seguintes" ao mover', async () => {
    await abrir(
      faturaDetalhada({
        purchases: [
          compra({
            id: 'b',
            installmentPlanId: 'plano',
            installmentNumber: 2,
            installmentTotal: 4,
          }),
        ],
      }),
    );
    respondeDialogo('this_and_following');
    await noMenu('mover-seguinte');
    const req = http.expectOne('/api/v1/card-purchases/b/move');
    expect(req.request.body).toEqual({ direction: 'next', scope: 'this_and_following' });
    req.flush([]);
    http.expectOne(BASE).flush(faturaDetalhada());
  });

  it('cancelar o escopo não chama a API', async () => {
    await abrir(
      faturaDetalhada({
        purchases: [
          compra({
            id: 'b',
            installmentPlanId: 'plano',
            installmentNumber: 2,
            installmentTotal: 4,
          }),
        ],
      }),
    );
    respondeDialogo(null);
    await noMenu('excluir-compra');
    expect(dialog).toHaveBeenCalled();
  });

  it('exclui compra à vista com Desfazer (RT-09)', async () => {
    await abrir(faturaDetalhada({ purchases: [compra()] }));
    await noMenu('excluir-compra');
    const req = http.expectOne('/api/v1/card-purchases/p1?scope=this');
    req.flush({ deletionBatchId: 'lote-1' });
    http.expectOne(BASE).flush(faturaDetalhada());
    await atualizar();
    expect(aviso).toHaveBeenCalledWith(
      'Excluído',
      'Desfazer',
      expect.objectContaining({ duration: 8000 }),
    );
  });

  it('exclui parcela com o escopo escolhido', async () => {
    await abrir(
      faturaDetalhada({
        purchases: [
          compra({
            id: 'b',
            installmentPlanId: 'plano',
            installmentNumber: 2,
            installmentTotal: 4,
          }),
        ],
      }),
    );
    respondeDialogo('all');
    await noMenu('excluir-compra');
    http.expectOne('/api/v1/card-purchases/b?scope=all').flush({ deletionBatchId: 'lote-2' });
    http.expectOne(BASE).flush(faturaDetalhada());
  });

  it('pagamentos: lista, edita (diálogo) e exclui com Desfazer', async () => {
    const pg = pagamento();
    await abrir(
      faturaDetalhada({ status: 'closed', paidCents: 15000, remainingCents: 5000, payments: [pg] }),
    );
    expect(el.querySelector('[data-testid="pagamento"]')!.textContent).toContain('20/03');
    expect(el.querySelector('[data-testid="pagamento"]')!.textContent).toContain('Azul');
    expect(texto('valor-pagamento')).toContain('R$ 150,00');

    respondeDialogo(true);
    await clicar('editar-pagamento');
    expect(dialog.mock.calls[0][1].data.pagamento).toEqual(pg);
    http.expectOne(BASE).flush(faturaDetalhada({ payments: [pg] }));
    await atualizar();

    await clicar('excluir-pagamento');
    http.expectOne('/api/v1/invoice-payments/pg1').flush({ deletionBatchId: 'lote-3' });
    http.expectOne(BASE).flush(faturaDetalhada());
  });

  it('pagamentos: o mais recente em cima', async () => {
    await abrir(
      faturaDetalhada({
        payments: [
          pagamento({ id: 'pg1', date: '2026-03-10' }),
          pagamento({ id: 'pg2', date: '2026-03-20' }),
        ],
      }),
    );
    const linhas = el.querySelectorAll('[data-testid="pagamento"]');
    expect(linhas[0].textContent).toContain('20/03');
    expect(linhas[1].textContent).toContain('10/03');
  });

  it('"Pagar" abre o diálogo com o restante e a carteira de pagamento do cartão (US5.1)', async () => {
    await abrir();
    respondeDialogo(true);
    await clicar('pagar');
    const data = dialog.mock.calls[0][1].data;
    expect(data).toMatchObject({
      cardId: 'c-azul',
      month: '2026-03',
      remainingCents: 20000,
      carteiraPadraoId: 'w-azul',
    });
    http.expectOne(BASE).flush(faturaDetalhada({ status: 'paid', remainingCents: 0 }));
    await atualizar();
    expect(el.querySelector('[data-testid="pagar"]')).toBeNull();
  });

  it('"Levar restante" só aparece quando permitido e cria o par (US5.4)', async () => {
    await abrir(faturaDetalhada({ status: 'overdue', remainingCents: 5000 }));
    await clicar('levar-restante');
    http
      .expectOne(`${BASE}/carry-over`)
      .flush(faturaDetalhada({ status: 'paid', remainingCents: 0, canCarryOver: false }));
    http
      .expectOne(BASE)
      .flush(faturaDetalhada({ status: 'paid', remainingCents: 0, canCarryOver: false }));
    await atualizar();
    expect(el.querySelector('[data-testid="levar-restante"]')).toBeNull();
  });

  describe('estimativa (007 US2.1, US2.3, FR-009)', () => {
    it('sem estimativa: "Definir estimativa" abre o diálogo e envia o valor (RT-05)', async () => {
      await abrir(faturaDetalhada());
      expect(texto('estimativa-editar')).toBe('Definir estimativa');
      expect(el.querySelector('[data-testid="estimativa-remover"]')).toBeNull();
      respondeDialogo('800');
      await clicar('estimativa-editar');
      expect(dialog.mock.calls.at(-1)?.[1]).toMatchObject({
        data: { valorInicial: '' },
      });
      const req = http.expectOne(`${BASE}/estimate`);
      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toEqual({ amount: '800' });
      req.flush(faturaDetalhada({ estimateCents: 80000, estimateActive: true }));
      http.expectOne(BASE).flush(faturaDetalhada({ estimateCents: 80000, estimateActive: true }));
      await atualizar();
      expect(texto('estimativa-texto')).toContain('Estimado R$ 800,00');
    });

    it('estimativa válida mostra "Previsto … — lançado …" e é pré-preenchida ao alterar', async () => {
      await abrir(
        faturaDetalhada({
          totalCents: 20553,
          estimateCents: 80000,
          estimateActive: true,
          status: 'open',
        }),
      );
      expect(texto('estimativa-previsto')).toBe('Previsto R$ 800,00 — lançado R$ 205,53');
      respondeDialogo(null);
      await clicar('estimativa-editar');
      expect(dialog.mock.calls.at(-1)?.[1]).toMatchObject({ data: { valorInicial: '800,00' } });
    });

    it('compras acima da estimativa: o Previsto é o Total lançado', async () => {
      await abrir(
        faturaDetalhada({ totalCents: 91240, estimateCents: 80000, estimateActive: true }),
      );
      expect(texto('estimativa-previsto')).toBe('Previsto R$ 912,40 — lançado R$ 912,40');
    });

    it('depois do fechamento a estimativa fica só como referência', async () => {
      await abrir(
        faturaDetalhada({ totalCents: 64000, estimateCents: 80000, estimateActive: false }),
      );
      expect(texto('estimativa-texto')).toContain('Estimado R$ 800,00');
      expect(el.querySelector('[data-testid="estimativa-previsto"]')).toBeNull();
    });

    it('"Remover estimativa" envia amount nulo', async () => {
      await abrir(faturaDetalhada({ estimateCents: 80000, estimateActive: true }));
      await clicar('estimativa-remover');
      const req = http.expectOne(`${BASE}/estimate`);
      expect(req.request.body).toEqual({ amount: null });
      req.flush(faturaDetalhada());
      http.expectOne(BASE).flush(faturaDetalhada());
      await atualizar();
      expect(el.querySelector('[data-testid="estimativa-remover"]')).toBeNull();
    });
  });

  it('erro da API na ação aparece no aviso da tela', async () => {
    await abrir(faturaDetalhada({ purchases: [compra()] }));
    await noMenu('mover-anterior');
    http
      .expectOne('/api/v1/card-purchases/p1/move')
      .flush({ code: 'x', detail: 'Não foi possível mover.' }, { status: 422, statusText: 'x' });
    await atualizar();
    expect(texto('aviso-fatura')).toBe('Não foi possível mover.');
  });

  it('mostra a data da compra original na linha da parcela, a mais recente em cima', async () => {
    await abrir(
      faturaDetalhada({
        purchases: [
          compra({
            id: 'p1',
            description: 'TV',
            displayDescription: 'TV 3/10',
            date: '2026-03-12',
            originalDate: '2026-01-12',
            installmentPlanId: 'pl1',
            installmentNumber: 3,
            installmentTotal: 10,
          } as never),
          compra({ id: 'p2', date: '2026-03-10' }),
        ],
      }),
    );
    const datas = [...el.querySelectorAll('[data-testid="data-compra"]')].map((d) =>
      d.textContent?.trim(),
    );
    expect(datas).toEqual(['10/03', '12/01']);
    expect(texto('parcela')).toBe('3/10');
  });

  describe('filtros (painel como no mês)', () => {
    const abrirPainel = async (tags = [bruna, ifood]) => {
      await clicar('filtros-abrir');
      http.expectOne('/api/v1/tags?archived=all').flush(tags);
      await atualizar();
    };

    it('aplica tag e conferência: vai para a URL, refaz a consulta e mostra o total filtrado', async () => {
      await abrir(faturaDetalhada({ purchases: [compra({ id: 'p1' }), compra({ id: 'p2' })] }));
      const navegar = simularNavegacao();
      expect(el.querySelector('[data-testid="total-filtrado"]')).toBeNull();
      expect(el.querySelector('app-tag-filter')).toBeNull();

      await abrirPainel();
      await clicar('filtro-tag', 0); // "Bruna" (mais usada)
      await clicar('filtro-conferida-nao');
      await clicar('filtros-aplicar');

      expect(navegar).toHaveBeenCalledWith([], {
        relativeTo: expect.anything(),
        queryParams: { tags: 't-bruna', categorias: null, conferida: 'nao', compra: null },
      });
      http.expectOne(`${BASE}?tagIds=t-bruna&reconciled=false`).flush(
        faturaDetalhada({
          purchases: [compra({ id: 'p1', tagIds: ['t-bruna'] })],
          filteredTotalCents: 1295,
        }),
      );
      await atualizar();
      expect(el.querySelectorAll('[data-testid="compra"]')).toHaveLength(1);
      expect(texto('total-filtrado')).toContain('R$ 12,95');
      // Total da fatura segue sendo o da fatura inteira
      expect(texto('total')).toContain('R$ 200,00');
      expect(texto('filtros-contador')).toBe('2');
      const chips = [...el.querySelectorAll('[data-testid="filtro-ativo"]')].map((c) =>
        c.textContent?.trim(),
      );
      expect(chips).toEqual(['Não conferidas', 'Bruna']);
    });

    it('filtros da URL vão à API; remover o chip tira o filtro', async () => {
      await abrir(
        faturaDetalhada({ purchases: [], filteredTotalCents: 0 }),
        '2026-03',
        { categorias: 'c-mercado', compra: 'parcelada' },
        `${BASE}?categoryIds=c-mercado&installment=true`,
      );
      http
        .match((r) => r.url.startsWith('/api/v1/categories'))
        .forEach((r) => r.flush([categoria({ id: 'c-mercado', name: 'Mercado' })]));
      await atualizar();
      simularNavegacao();
      expect(texto('sem-compras')).toBe('Nenhuma compra com estes filtros nesta fatura.');
      expect(el.querySelector('[data-testid="filtros-ativos"]')?.textContent).toContain('Mercado');

      el.querySelector<HTMLElement>('[aria-label="Remover filtro Parceladas"]')!.click();
      await atualizar();
      http
        .expectOne(`${BASE}?categoryIds=c-mercado`)
        .flush(faturaDetalhada({ purchases: [compra()], filteredTotalCents: 1295 }));
      await atualizar();
      expect(el.querySelectorAll('[data-testid="compra"]')).toHaveLength(1);
    });

    it('o painel tem conferência, compra, categorias de Saída e tags', async () => {
      await abrir();
      http
        .match((r) => r.url.startsWith('/api/v1/categories'))
        .forEach((r) =>
          r.flush([
            categoria({ id: 'c-mercado', name: 'Mercado', kind: 'expense' }),
            categoria({ id: 'c-salario', name: 'Salário', kind: 'income' }),
          ]),
        );
      await abrirPainel([bruna]);
      expect(el.querySelector('[data-testid="filtro-conferida-sim"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="filtro-compra-avista"]')).not.toBeNull();
      expect(texto('filtro-categorias')).toContain('Mercado');
      expect(texto('filtro-categorias')).not.toContain('Salário');
      expect(el.querySelectorAll('[data-testid="filtro-tag"]')).toHaveLength(1);
    });
  });
});
