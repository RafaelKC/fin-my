import { CategoriaBadge } from '../../shared/categorias/categoria-badge';
import { SeloRecorrencia } from '../../shared/selo-recorrencia/selo-recorrencia';
import { SeloViaClaude } from '../../shared/selo-via-claude/selo-via-claude';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icone } from '@/shared/ui/icone';
import { ZardSkeletonComponent } from '@/shared/components/skeleton';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, combineLatest, merge, of, switchMap, tap } from 'rxjs';
import { problemMessage } from '../../core/errors/problem-details';
import {
  BrlPipe,
  formatBrl,
  isYearMonth,
  monthLabel,
  nextMonth,
  previousMonth,
  today,
} from '../../core/money';
import { CreditCardOverview, InvoiceStatus } from '../cartoes/card.models';
import { CardsService } from '../cartoes/cards.service';
import { InvoicesService } from '../cartoes/fatura/invoices.service';
import { Wallet } from '../carteiras/wallet.models';
import { WalletsService } from '../carteiras/wallets.service';
import { CardPurchase } from '../lancamento/card-purchase.models';
import { CardPurchasesService } from '../lancamento/card-purchases.service';
import { EntriesService } from '../lancamento/entries.service';
import { Entry } from '../lancamento/entry.models';
import { ExclusaoService } from '../lancamento/exclusao.service';
import { novaChaveIdempotencia } from '../lancamento/lancamento-logic';
import { LancamentoLauncher } from '../lancamento/lancamento.launcher';
import { TransfersService } from '../lancamento/transfers.service';
import {
  ColunaOrdem,
  FiltroSituacao,
  MES_MAXIMO,
  MES_MINIMO,
  Ordem,
  alternarOrdem,
  direcaoDoDeslize,
  estaAtrasada,
  filtrarPorSituacao,
  formatarData,
  lerCarteiras,
  lerCategorias,
  lerSituacao,
  lerTags,
  maisRecentesPrimeiro,
  montarQuery,
  ordenar,
} from './mes-logic';
import { MonthInvoiceLine, MonthView, SummaryColumn, Transfer } from './month.models';
import { MonthsService } from './months.service';
import { PendenciasComponent } from './pendencias/pendencias.component';
import { PendenciasService } from './pendencias/pendencias.service';
import { ExtratoComponent } from './extrato/extrato.component';
import { MesAnaliseComponent } from './analise/mes-analise.component';
import { FiltrosMesComponent } from './filtros/filtros-mes.component';
import { FiltrosMes } from './filtros/filtros-mes-logic';
import {
  FiltroTipo,
  TIPOS_EXTRATO,
  TipoExtrato,
  lerTipo,
  linhasDoExtrato,
  tiposPresentes,
} from './extrato/extrato-logic';
import {
  DevicePrefsService,
  MonthLayout,
  MonthReading,
} from '../../core/prefs/device-prefs.service';
import { ZardButtonComponent } from '@/shared/components/button';
import { TPipe, t, traduzivel } from '@/core/i18n';

const DESKTOP = '(min-width: 1024px)';

const ROTULO_SITUACAO_FATURA: Record<InvoiceStatus, string> = {
  no_amount_due: traduzivel('Sem valor a pagar'),
  paid: traduzivel('Paga'),
  open: traduzivel('Aberta'),
  closed: traduzivel('Fechada'),
  overdue: traduzivel('Vencida'),
};

interface LinhaResumo {
  id: string;
  rotulo: string;
  nota?: string;
  previsto: number;
  realizado: number;
  /** FR-017: Resultado e Saldo final negativos em vermelho. */
  destacaNegativo: boolean;
}

/**
 * Visão do mês (US3; FR-014..FR-018, FR-026; contracts/ui-rotas.md): resumo Previsto | Realizado,
 * listas de Entradas, Saídas e Transferências, caixinha de situação de um toque, navegação por
 * setas e deslizar (filtros ficam na query string `carteiras` e `situacao`). A lista vira tabela
 * ordenável a partir de 1024 px. O aviso de pendências (T014) é do componente `app-pendencias`; o recorte por carteira das transferências
 * (T016) ficam para as próximas tarefas. Por padrão o mês abre no extrato (`app-mes-extrato`, issue #247): tudo numa lista por
 * dia com o saldo acumulado do servidor; "Por tipo" mostra as listas acima. A escolha fica no aparelho.
 */
@Component({
  selector: 'app-mes-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    CategoriaBadge,
    ZardSkeletonComponent,
    ZardButtonComponent,
    BrlPipe,
    Icone,
    PendenciasComponent,
    ExtratoComponent,
    MesAnaliseComponent,
    FiltrosMesComponent,
    SeloViaClaude,
    SeloRecorrencia,
    RouterLink,
  ],
  templateUrl: './mes.page.html',
  styleUrl: './mes.page.scss',
})
export class MesPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly months = inject(MonthsService);
  private readonly entries = inject(EntriesService);
  private readonly transfersApi = inject(TransfersService);
  private readonly wallets = inject(WalletsService);
  private readonly launcher = inject(LancamentoLauncher);
  private readonly pendencias = inject(PendenciasService);
  private readonly exclusao = inject(ExclusaoService);
  private readonly cardsApi = inject(CardsService);
  private readonly invoicesApi = inject(InvoicesService);
  private readonly compras = inject(CardPurchasesService);
  private readonly prefs = inject(DevicePrefsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly recarregar$ = new Subject<void>();

  protected readonly mes = signal('');
  protected readonly carteirasSelecionadas = signal<string[]>([]);
  protected readonly situacao = signal<FiltroSituacao>(null);
  /** Filtro de tags (query `tags`, FR-004): lançamentos com qualquer uma delas. */
  protected readonly tagsSelecionadas = signal<string[]>([]);
  /** Filtro de categorias (query `categorias`): lançamentos e compras numa delas. */
  protected readonly categoriasSelecionadas = signal<string[]>([]);
  protected readonly visao = signal<MonthView | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal<string | null>(null);
  protected readonly erroAcao = signal<string | null>(null);
  protected readonly carteiras = signal<Wallet[]>([]);
  protected readonly cartoes = signal<CreditCardOverview[]>([]);
  protected readonly ordem = signal<Ordem | null>(null);
  protected readonly transferenciasAbertas = signal(false);
  protected readonly alterandoId = signal<string | null>(null);
  protected readonly desktop = signal(false);
  /** Extrato (padrão) ou listas por tipo; lembrado por aparelho (issue #247). */
  protected readonly layout = signal<MonthLayout>(this.prefs.monthLayout());
  /** Leitura do saldo acumulado do extrato; lembrada por aparelho. */
  protected readonly leitura = signal<MonthReading>(this.prefs.monthReading());
  /** Filtro de tipo do extrato (query `tipo`). */
  protected readonly tipo = signal<FiltroTipo>(null);
  /** Tabela Previsto | Realizado ("Detalhes do mês"), recolhida por padrão; lembrada por aparelho. */
  protected readonly detalhesAbertos = signal(this.prefs.monthDetailsOpen());
  /** Todos os filtros da URL, para o painel de filtros. */
  protected readonly filtros = computed<FiltrosMes>(() => ({
    carteiras: this.carteirasSelecionadas(),
    situacao: this.situacao(),
    tipo: this.tipo(),
    tags: this.tagsSelecionadas(),
    categorias: this.categoriasSelecionadas(),
  }));
  /** Só os tipos que aparecem no extrato do mês (e o escolhido, para poder desmarcar). */
  protected readonly tiposDoExtrato = computed(() => {
    const v = this.visao();
    const presentes = v === null ? new Set<TipoExtrato>() : tiposPresentes(linhasDoExtrato(v));
    const escolhido = this.tipo();
    return TIPOS_EXTRATO.filter((t) => presentes.has(t.id) || t.id === escolhido);
  });

  protected readonly rotuloMes = computed(() => (this.mes() ? monthLabel(this.mes()) : ''));
  /** FR-019: o aviso só aparece no mês de hoje e quando há pendências. */
  protected readonly mostraPendencias = computed(() => {
    const v = this.visao();
    return v !== null && v.month === v.today.slice(0, 7) && v.pending.count > 0;
  });
  protected readonly noMinimo = computed(() => this.mes() <= MES_MINIMO);
  protected readonly noMaximo = computed(() => this.mes() >= MES_MAXIMO);

  private readonly porId = computed(() => new Map(this.carteiras().map((w) => [w.id, w])));

  protected readonly entradas = computed(() => this.lista('income'));
  protected readonly saidas = computed(() => this.lista('expense'));
  /** Transferências são sempre efetivadas: somem no filtro "Previstas". */
  protected readonly transferencias = computed(() =>
    this.situacao() === 'planned' ? [] : maisRecentesPrimeiro(this.visao()?.transfers ?? []),
  );
  /**
   * Faturas com vencimento no mês, na lista de Saídas (FR-021). Sem sentido de "prevista" para uma
   * fatura paga e vice-versa: Previstas = ainda com valor em aberto; Realizadas = Pagas.
   */
  protected readonly faturas = computed<MonthInvoiceLine[]>(() => {
    const todas = this.visao()?.invoices ?? [];
    const situacao = this.situacao();
    if (situacao === null) return todas;
    return todas.filter((f) => (f.status === 'paid') === (situacao === 'settled'));
  });
  /** Filtro de tags ou de categorias: o servidor recorta as listas (sem faturas nem transferências). */
  protected readonly comFiltroLista = computed(
    () => this.tagsSelecionadas().length > 0 || this.categoriasSelecionadas().length > 0,
  );
  /** Com filtro de tags ou categorias: compras das faturas do mês que passam nele (research R6). */
  protected readonly comprasFiltradas = computed<CardPurchase[]>(() =>
    maisRecentesPrimeiro(this.visao()?.purchases ?? []),
  );
  protected readonly totaisFiltro = computed(() => this.visao()?.filterTotals ?? null);
  protected readonly mesVazio = computed(() => {
    const v = this.visao();
    return (
      v !== null &&
      v.entries.length === 0 &&
      v.transfers.length === 0 &&
      (v.invoices ?? []).length === 0 &&
      this.comprasFiltradas().length === 0
    );
  });
  protected readonly semResultadoNoFiltro = computed(
    () =>
      this.visao() !== null &&
      !this.mesVazio() &&
      this.entradas().length === 0 &&
      this.saidas().length === 0 &&
      this.faturas().length === 0 &&
      this.comprasFiltradas().length === 0 &&
      this.transferencias().length === 0,
  );

  protected readonly linhasResumo = computed<LinhaResumo[]>(() => {
    const v = this.visao();
    if (v === null) return [];
    const par = (
      id: string,
      rotulo: string,
      campo: keyof SummaryColumn,
      extra: Partial<LinhaResumo> = {},
    ): LinhaResumo => ({
      id,
      rotulo,
      previsto: v.planned[campo],
      realizado: v.actual[campo],
      destacaNegativo: false,
      ...extra,
    });
    const comSaldoDeCarteira =
      v.planned.walletsInitialBalanceCents !== 0 || v.actual.walletsInitialBalanceCents !== 0;
    // Com uma única carteira filtrada, as transferências entram no resumo (contracts/ui-rotas.md);
    // com várias, só quando alguma cruza o filtro (senão o saldo final não fecha com as linhas).
    const comTransferencias =
      this.carteirasSelecionadas().length === 1 ||
      [v.planned, v.actual].some((c) => c.transfersInCents !== 0 || c.transfersOutCents !== 0);
    return [
      par('saldo-inicial', t('Saldo inicial'), 'openingBalanceCents', {
        nota: comSaldoDeCarteira ? t('inclui saldo inicial de carteiras') : undefined,
      }),
      par('entradas', t('Entradas'), 'incomeCents'),
      par('saidas', t('Saídas'), 'expenseCents'),
      par('resultado', t('Resultado'), 'resultCents', { destacaNegativo: true }),
      ...(comTransferencias
        ? [
            par('transferencias-recebidas', t('Transferências recebidas'), 'transfersInCents'),
            par('transferencias-enviadas', t('Transferências enviadas'), 'transfersOutCents'),
          ]
        : []),
      par('saldo-final', t('Saldo final'), 'finalBalanceCents', { destacaNegativo: true }),
    ];
  });

  /**
   * Destaque do topo: em evidência o que já aconteceu (saldo e resultado realizados) e, menores,
   * Entradas e Saídas previstas do mês e o saldo final previsto. Mês passado: o realizado é o final;
   * mês futuro: nada realizado ainda, o destaque é o saldo final previsto.
   */
  protected readonly destaque = computed(() => {
    const v = this.visao();
    if (v === null) return null;
    const mesDeHoje = v.today.slice(0, 7);
    const futuro = v.month > mesDeHoje;
    const passado = v.month < mesDeHoje;
    const principal = futuro
      ? { rotulo: t('Saldo final previsto'), valor: v.planned.finalBalanceCents, apoio: null }
      : {
          rotulo: passado ? t('Saldo final') : t('Saldo atual'),
          valor: v.actual.finalBalanceCents,
          apoio: {
            rotulo: passado ? t('Resultado do mês') : t('Resultado até agora'),
            valor: v.actual.resultCents,
          },
        };
    return {
      principal,
      entradas: v.planned.incomeCents,
      saidas: v.planned.expenseCents,
      // No mês futuro o saldo final previsto já é o destaque: aqui vai o resultado previsto.
      fecho: futuro
        ? { rotulo: t('Resultado previsto'), valor: v.planned.resultCents }
        : { rotulo: t('Saldo final previsto'), valor: v.planned.finalBalanceCents },
    };
  });

  private chave = '';
  private inicioDoDeslize: { x: number; y: number } | null = null;

  constructor() {
    const consulta = typeof matchMedia === 'function' ? matchMedia(DESKTOP) : null;
    if (consulta) {
      this.desktop.set(consulta.matches);
      const aoMudar = (e: { matches: boolean }) => this.desktop.set(e.matches);
      consulta.addEventListener?.('change', aoMudar);
      this.destroyRef.onDestroy(() => consulta.removeEventListener?.('change', aoMudar));
    }

    this.recarregar$
      .pipe(
        switchMap(() =>
          this.months
            .get(
              this.mes(),
              this.carteirasSelecionadas(),
              this.tagsSelecionadas(),
              this.categoriasSelecionadas(),
            )
            .pipe(
              tap(() => this.erro.set(null)),
              catchError((error: unknown) => {
                this.erro.set(problemMessage(error));
                return of(null);
              }),
            ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((visao) => {
        this.carregando.set(false);
        if (visao !== null) this.visao.set(visao);
      });

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed())
      .subscribe(([params, query]) => {
        const mes = params.get('mes') ?? '';
        if (!isYearMonth(mes) || mes < MES_MINIMO || mes > MES_MAXIMO) {
          void this.router.navigate(['/mes', today().slice(0, 7)], { replaceUrl: true });
          return;
        }
        const carteiras = lerCarteiras(query.get('carteiras'));
        this.mes.set(mes);
        this.carteirasSelecionadas.set(carteiras);
        this.situacao.set(lerSituacao(query.get('situacao')));
        this.tipo.set(lerTipo(query.get('tipo')));
        const tags = lerTags(query.get('tags'));
        this.tagsSelecionadas.set(tags);
        const categorias = lerCategorias(query.get('categorias'));
        this.categoriasSelecionadas.set(categorias);

        // Mês, carteiras, tags e categorias vão à API; situação e tipo filtram as listas aqui mesmo.
        const chave = `${mes}|${carteiras.join(',')}|${tags.join(',')}|${categorias.join(',')}`;
        if (chave === this.chave) return;
        this.chave = chave;
        this.visao.set(null);
        this.carregando.set(true);
        this.erro.set(null);
        this.recarregar$.next();
      });

    // FR-016: o que mudar um lançamento (aqui, no formulário rápido) recarrega a visão.
    merge(
      this.entries.criados$,
      this.entries.alterados$,
      this.pendencias.alteradas$,
      this.transfersApi.criadas$,
      this.exclusao.mudou$,
      this.compras.criadas$,
      this.compras.alteradas$,
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.recarregar$.next());
    merge(this.entries.criados$, this.transfersApi.criadas$)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.carregarCarteiras());

    this.carregarCarteiras();
    this.carregarCartoes();
  }

  protected nomeCarteira(id: string): string {
    return this.porId().get(id)?.name ?? '';
  }

  /** Lado da transferência: a carteira, ou o investimento do aporte/saque (que não está entre as carteiras). */
  protected ladoTransferencia(t: Transfer, id: string): string {
    return id === t.investmentId ? (t.investmentName ?? '') : this.nomeCarteira(id);
  }

  protected corCarteira(id: string): string {
    return this.porId().get(id)?.color ?? 'transparent';
  }

  protected corCartao(id: string): string {
    return this.cartoes().find((c) => c.id === id)?.color ?? 'transparent';
  }

  /** Carteira que paga o cartão (a lista de cartões inclui arquivados). */
  protected carteiraDaFatura(f: MonthInvoiceLine): string {
    const id = this.cartoes().find((c) => c.id === f.creditCardId)?.paymentWalletId;
    return id === undefined ? '' : this.nomeCarteira(id);
  }

  protected rotuloFatura(f: MonthInvoiceLine): string {
    return t(ROTULO_SITUACAO_FATURA[f.status]);
  }

  /** A caixinha da fatura fica marcada só com a fatura Paga (FR-019). */
  protected faturaPaga(f: MonthInvoiceLine): boolean {
    return f.status === 'paid';
  }

  /** Sem pagamentos e sem restante não há o que marcar. */
  protected faturaSemAcao(f: MonthInvoiceLine): boolean {
    return !this.faturaPaga(f) && f.remainingCents <= 0;
  }

  /** 007 US2.1/US2.3: "Previsto R$ 800,00 — lançado R$ 205,53" enquanto vale; depois "Estimado R$ 800,00". */
  protected textoEstimativa(f: MonthInvoiceLine): string {
    return f.estimateActive
      ? t('Previsto {previsto} — lançado {lancado}', {
          previsto: formatBrl(f.plannedCents),
          lancado: formatBrl(f.totalCents),
        })
      : t('Estimado {valor}', { valor: formatBrl(f.estimateCents ?? 0) });
  }

  protected abrirFatura(f: MonthInvoiceLine): void {
    void this.router.navigate(['/cartoes', f.creditCardId, 'faturas', f.dueMonth]);
  }

  /**
   * US5.1/US5.6: marcar paga o Restante com os padrões da FR-017 (corpo vazio); desmarcar exclui
   * os pagamentos e oferece "Desfazer".
   */
  protected alternarFatura(f: MonthInvoiceLine): void {
    if (this.alterandoId() !== null) return;
    const chave = `fatura-${f.creditCardId}-${f.dueMonth}`;
    this.alterandoId.set(chave);
    this.erroAcao.set(null);
    const falhou = (error: unknown) => {
      this.alterandoId.set(null);
      this.erroAcao.set(problemMessage(error));
      this.recarregar$.next(); // desfaz a marcação visual da caixinha
    };
    if (this.faturaPaga(f)) {
      this.invoicesApi.deletePayments(f.creditCardId, f.dueMonth).subscribe({
        next: (resultado) => {
          this.alterandoId.set(null);
          this.exclusao.oferecerDesfazer(resultado.deletionBatchId);
          this.recarregar$.next();
        },
        error: falhou,
      });
      return;
    }
    this.invoicesApi.pay(f.creditCardId, f.dueMonth, {}, novaChaveIdempotencia()).subscribe({
      next: () => {
        this.alterandoId.set(null);
        this.recarregar$.next();
      },
      error: falhou,
    });
  }

  protected idFatura(f: MonthInvoiceLine): string {
    return `fatura-${f.creditCardId}-${f.dueMonth}`;
  }

  protected data(data: string): string {
    return formatarData(data);
  }

  /**
   * Com uma única carteira filtrada a transferência é "enviada" ou "recebida" (US5.2); sem filtro
   * (ou com várias) é só "Transferência": o De → Para já aparece na linha.
   */
  protected rotuloTransferencia(transf: Transfer): string {
    if (transf.investmentId)
      return transf.toWalletId === transf.investmentId ? t('Aporte') : t('Saque');
    const selecionadas = this.carteirasSelecionadas();
    if (selecionadas.length !== 1) return t('Transferência');
    return transf.fromWalletId === selecionadas[0]
      ? t('Transferência enviada')
      : t('Transferência recebida');
  }

  protected atrasada(entry: Entry): boolean {
    const hoje = this.visao()?.today ?? today();
    return estaAtrasada(entry, hoje);
  }

  protected rotuloRealizada(entry: Entry): string {
    return entry.kind === 'income' ? t('Recebida') : traduzivel('Paga');
  }

  protected rotuloSituacao(entry: Entry): string {
    return entry.status === 'planned' ? t('Prevista') : this.rotuloRealizada(entry);
  }

  protected tentarDeNovo(): void {
    this.carregando.set(true);
    this.erro.set(null);
    this.recarregar$.next();
  }

  protected ir(passo: -1 | 1): void {
    const destino = passo < 0 ? previousMonth(this.mes()) : nextMonth(this.mes());
    if (destino < MES_MINIMO || destino > MES_MAXIMO) return;
    void this.router.navigate(['/mes', destino], { queryParamsHandling: 'preserve' });
  }

  protected escolherLayout(layout: MonthLayout): void {
    this.layout.set(layout);
    this.prefs.setMonthLayout(layout);
  }

  protected escolherLeitura(leitura: MonthReading): void {
    this.leitura.set(leitura);
    this.prefs.setMonthReading(leitura);
  }

  protected escolherDetalhes(abertos: boolean): void {
    this.detalhesAbertos.set(abertos);
    this.prefs.setMonthDetailsOpen(abertos);
  }

  /** Filtros aplicados no painel (ou um chip removido): tudo vai para a query string. */
  protected aoMudarFiltros(filtros: FiltrosMes): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: montarQuery(filtros),
    });
  }

  /** Tocar numa compra do filtro abre o formulário em modo edição; salvar recarrega a visão. */
  protected editarCompra(compra: CardPurchase): void {
    this.launcher.abrirCompra(compra);
  }

  protected valorCompra(c: CardPurchase): number {
    return c.nature === 'credit' ? -Math.abs(c.amountCents) : Math.abs(c.amountCents);
  }

  protected nomeCartao(id: string): string {
    return this.cartoes().find((c) => c.id === id)?.name ?? '';
  }

  protected ordenarPor(coluna: ColunaOrdem): void {
    this.ordem.update((atual) => alternarOrdem(atual, coluna));
  }

  protected ariaSort(coluna: ColunaOrdem): 'ascending' | 'descending' | 'none' {
    const ordem = this.ordem();
    if (ordem?.coluna !== coluna) return 'none';
    return ordem.direcao === 'asc' ? 'ascending' : 'descending';
  }

  /** Caixinha de um toque (FR-006): PATCH da situação; o resumo recarrega sozinho (FR-016). */
  protected alternarSituacao(entry: Entry): void {
    if (this.alterandoId() !== null) return;
    this.alterandoId.set(entry.id);
    this.erroAcao.set(null);
    this.entries.setStatus(entry.id, entry.status === 'planned' ? 'settled' : 'planned').subscribe({
      next: () => this.alterandoId.set(null),
      error: (error: unknown) => {
        this.alterandoId.set(null);
        this.erroAcao.set(problemMessage(error));
        this.recarregar$.next(); // desfaz a marcação visual da caixinha
      },
    });
  }

  /** Tocar no item abre o formulário rápido em modo edição (a edição completa é da T018). */
  protected editar(entry: Entry): void {
    this.launcher.abrir(entry);
  }

  /** RT-09: exclui a transferência e oferece "Desfazer" por 8 s. */
  protected excluirTransferencia(transfer: Transfer): void {
    if (this.alterandoId() !== null) return;
    this.alterandoId.set(transfer.id);
    this.erroAcao.set(null);
    this.exclusao.excluir('transfer', transfer.id).subscribe({
      next: (resultado) => {
        this.alterandoId.set(null);
        this.exclusao.oferecerDesfazer(resultado.deletionBatchId);
      },
      error: (error: unknown) => {
        this.alterandoId.set(null);
        this.erroAcao.set(problemMessage(error));
      },
    });
  }

  protected iniciarDeslize(evento: PointerEvent): void {
    if (evento.pointerType === 'mouse') return;
    this.inicioDoDeslize = { x: evento.clientX, y: evento.clientY };
  }

  protected terminarDeslize(evento: PointerEvent): void {
    const inicio = this.inicioDoDeslize;
    this.inicioDoDeslize = null;
    if (inicio === null) return;
    const direcao = direcaoDoDeslize(evento.clientX - inicio.x, evento.clientY - inicio.y);
    if (direcao !== 0) this.ir(direcao);
  }

  protected cancelarDeslize(): void {
    this.inicioDoDeslize = null;
  }

  private lista(kind: Entry['kind']): Entry[] {
    const todas = this.visao()?.entries ?? [];
    // Mais recente primeiro; a ordenação por coluna (estável) mantém isso nos empates.
    const filtradas = filtrarPorSituacao(
      maisRecentesPrimeiro(todas.filter((e) => e.kind === kind)),
      this.situacao(),
    );
    return this.desktop()
      ? ordenar(filtradas, this.ordem(), (id) => this.nomeCarteira(id))
      : filtradas;
  }

  private carregarCartoes(): void {
    this.cardsApi
      .list('all')
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((lista) => this.cartoes.set(lista));
  }

  private carregarCarteiras(): void {
    this.wallets
      .list('all')
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((lista) => this.carteiras.set(lista));
  }
}
