import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icone } from '@/shared/ui/icone';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, concatMap, of, switchMap, tap } from 'rxjs';
import { asProblem, problemMessage } from '../../core/errors/problem-details';
import { parseTypedValue, today, valueExpressionMessage } from '../../core/money';
import { centavosParaCampo } from '../carteiras/carteira-form.page';
import { Wallet } from '../carteiras/wallet.models';
import { WalletsService } from '../carteiras/wallets.service';
import { EntriesService } from '../lancamento/entries.service';
import { ExclusaoService } from '../lancamento/exclusao.service';
import { LancamentoLauncher } from '../lancamento/lancamento.launcher';
import { ANO_MAXIMO, ANO_MINIMO, lerAno } from '../painel/painel-logic';
import { YearPanel } from '../painel/panel.models';
import { PanelService } from '../painel/panel.service';
import { CopiarData, CopiarDialog, CopiarResultado } from './copiar.dialog';
import { CelulaData, CelulaDialog, CelulaResultado } from './celula.dialog';
import { ItensCelulaData, ItensCelulaDialog, ItensCelulaResultado } from './itens-celula.dialog';
import { NovaLinhaData, NovaLinhaDialog, NovaLinhaResultado } from './nova-linha.dialog';
import { EdicaoCelula, GradeAnual } from './grade-anual';
import { MesPlanejamento } from './mes-planejamento';
import { ResumoMeses } from './resumo-meses';
import {
  LinhaTabela,
  anoVazio,
  aplicarCredito,
  aplicarFatura,
  aplicarLinha,
  blocoDeCartoes,
  chaveDoCredito,
  ehLinhaDeCredito,
  linhaVaziaDeCredito,
  celulaPlanejada,
  linhaVazia,
  mesclar,
  mesesDoAno,
  primeiroMesComValor,
  resumoDosMeses,
  textoInicial,
  valorMaisFrequente,
  chaveDaLinha,
} from './planejamento-logic';
import {
  CELULA_NAO_EDITAVEL,
  CardRow,
  InvoiceRow,
  PlanningCell,
  PlanningCellInput,
  PlanningCellItem,
  PlanningFillInput,
  PlanningGrid,
  PlanningRow,
  PlanningTotals,
} from './planning.models';
import { PlanningService } from './planning.service';
import { PreencherData, PreencherDialog, PreencherResultado } from './preencher.dialog';
import { Dialogo } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { TPipe, nomeDoMesNaFrase, t } from '@/core/i18n';

/** Largura a partir da qual a visão "Planilha" fica disponível (011 RD-010). */
const DESKTOP = '(min-width: 1024px)';

export type Visao = 'meses' | 'planilha';

/**
 * Tela `/planejamento/:ano` (007; redesenho 011). Visão padrão "Por mês": 12 cartões com planejado x
 * realizado; tocar num mês (`?mes=AAAA-MM`) abre os itens dele para editar o valor planejado por
 * diálogo. No computador, a visão "Planilha" (`?visao=planilha`) mostra a grade anual da 007. Todas
 * as gravações passam por aqui, numa fila (FR-008). Não calcula valores: exibe o que a API devolve.
 */
@Component({
  selector: 'app-planejamento-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    ZardButtonComponent,
    Icone,
    RouterLink,
    GradeAnual,
    MesPlanejamento,
    ResumoMeses,
  ],
  templateUrl: './planejamento.page.html',
  styleUrl: './planejamento.page.scss',
})
export class PlanejamentoPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(PlanningService);
  private readonly panel = inject(PanelService);
  private readonly wallets = inject(WalletsService);
  private readonly entries = inject(EntriesService);
  private readonly exclusao = inject(ExclusaoService);
  private readonly launcher = inject(LancamentoLauncher);
  private readonly dialog = inject(Dialogo);

  private readonly fila = new Subject<{ linha: LinhaTabela; mes: string; texto: string }>();
  private readonly consulta = typeof matchMedia === 'function' ? matchMedia(DESKTOP) : null;

  protected readonly desktop = signal(this.consulta?.matches ?? true);
  protected readonly ano = signal(0);
  protected readonly grade = signal<PlanningGrid | null>(null);
  protected readonly totais = signal<PlanningTotals | null>(null);
  /** Painel do ano, só para o Realizado de cada mês; `null` enquanto carrega ou se falhar. */
  protected readonly painel = signal<YearPanel | null>(null);
  protected readonly novas = signal<PlanningRow[]>([]);
  /** Itens de crédito criados por "Novo item" ainda sem valor: só existem na tela. */
  protected readonly novosCreditos = signal<CardRow[]>([]);
  protected readonly carteiras = signal<Wallet[]>([]);
  protected readonly erro = signal<string | null>(null);
  protected readonly aviso = signal<string | null>(null);
  protected readonly ocupado = signal(0);
  /** `?mes=AAAA-MM`: mês aberto (só vale se for do ano mostrado). */
  private readonly mesPedido = signal<string | null>(null);
  /**
   * `?visao=planilha`: grade anual (só no computador). `?visao=ano`: os 12 cartões mesmo no
   * celular, que sem isso abre no mês de hoje (RD-012).
   */
  private readonly visaoPedida = signal<Visao | 'ano'>('meses');

  protected readonly noMinimo = computed(() => this.ano() <= ANO_MINIMO);
  protected readonly noMaximo = computed(() => this.ano() >= ANO_MAXIMO);
  protected readonly meses = computed(() => mesesDoAno(this.ano()));
  protected readonly visao = computed<Visao>(() =>
    this.desktop() && this.visaoPedida() === 'planilha' ? 'planilha' : 'meses',
  );
  /**
   * Mês aberto: o de `?mes` (se for do ano mostrado). Sem `?mes`, o celular abre no mês de hoje
   * quando o ano mostrado é o atual (RD-012); outros anos e o computador abrem nos 12 cartões.
   */
  protected readonly mesAberto = computed(() => {
    const m = this.mesPedido();
    if (m !== null) return this.meses().includes(m) ? m : null;
    return !this.desktop() && this.visaoPedida() !== 'ano' ? this.mesDeHoje() : null;
  });
  protected readonly hoje = computed(() => this.grade()?.today ?? today());
  protected readonly mesDeHoje = computed(() => {
    const hoje = this.hoje();
    return hoje.startsWith(`${this.ano()}-`) ? hoje.slice(0, 7) : null;
  });
  protected readonly vazio = computed(() => {
    const g = this.grade();
    return (
      g !== null && anoVazio(g) && this.novas().length === 0 && this.novosCreditos().length === 0
    );
  });

  protected readonly resumo = computed(() => {
    const t = this.totais();
    return t === null ? [] : resumoDosMeses(t, this.painel()?.months ?? null, this.hoje());
  });
  protected readonly resumoDoMesAberto = computed(() =>
    this.resumo().find((r) => r.mes === this.mesAberto()),
  );

  protected readonly entradas = computed(() =>
    this.tabela('income', mesclar(this.grade()?.incomeRows ?? [], this.novasDe('income'))),
  );
  protected readonly saidas = computed(() =>
    this.tabela('expense', mesclar(this.grade()?.expenseRows ?? [], this.novasDe('expense'))),
  );
  /** Bloco "Cartões": cada fatura seguida dos itens de crédito do cartão. */
  protected readonly faturas = computed<LinhaTabela[]>(() =>
    blocoDeCartoes(
      (this.grade()?.invoiceRows ?? []).map((f) => ({
        id: `invoice:${f.creditCardId}`,
        tipo: 'invoice',
        rotulo: t('Fatura {cartao}', { cartao: f.creditCardName }),
        arquivada: f.archived,
        nova: false,
        cells: f.cells,
        fatura: f,
      })),
      this.creditos(),
    ),
  );
  /** Itens de crédito do servidor mais os novos ainda vazios. */
  private readonly creditos = computed<LinhaTabela[]>(() => {
    const servidor = this.grade()?.cardRows ?? [];
    const chaves = new Set(servidor.map((c) => c.key));
    const novos = this.novosCreditos().filter((n) => !chaves.has(n.key));
    return [...servidor, ...novos].map((c) => ({
      id: c.key,
      tipo: 'card',
      rotulo: c.description,
      arquivada: c.archived,
      nova: !chaves.has(c.key),
      cells: c.cells,
      cartao: c,
    }));
  });

  constructor() {
    this.consulta?.addEventListener?.('change', (e) => this.desktop.set(e.matches));

    this.wallets
      .list()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (lista) => this.carteiras.set(lista), error: () => undefined });

    this.route.queryParamMap?.pipe(takeUntilDestroyed()).subscribe((q) => {
      this.mesPedido.set(q.get('mes'));
      const visao = q.get('visao');
      this.visaoPedida.set(visao === 'planilha' || visao === 'ano' ? visao : 'meses');
    });

    this.route.paramMap
      .pipe(
        switchMap((params) => {
          const ano = lerAno(params.get('ano'));
          if (ano === null) {
            void this.router.navigate(['/planejamento', today().slice(0, 4)], {
              replaceUrl: true,
            });
            return of(null);
          }
          this.ano.set(ano);
          this.grade.set(null);
          this.totais.set(null);
          this.painel.set(null);
          this.novas.set([]);
          this.novosCreditos.set([]);
          this.erro.set(null);
          this.aviso.set(null);
          this.carregarRealizado(ano);
          return this.service.grid(ano).pipe(
            catchError((error: unknown) => {
              this.erro.set(problemMessage(error));
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((grade) => {
        if (grade !== null) this.receber(grade);
      });

    // Edições em fila: uma por vez, para os totais nunca chegarem fora de ordem (FR-008).
    this.fila
      .pipe(
        concatMap((e) => this.salvar(e.linha, e.mes, e.texto)),
        takeUntilDestroyed(),
      )
      .subscribe();

    // Desfazer uma exclusão (RT-09) muda a grade por fora.
    this.exclusao.mudou$.pipe(takeUntilDestroyed()).subscribe(() => this.recarregar());
  }

  // ---- Navegação: ano, mês aberto e visão ----

  protected ir(delta: -1 | 1): void {
    this.mesPedido.set(null);
    const visao = this.visaoPedida();
    void this.router.navigate(['/planejamento', this.ano() + delta], {
      queryParams: visao === 'planilha' || visao === 'ano' ? { visao } : {},
    });
  }

  /** `null`: "Ver o ano" (no celular, `?visao=ano` para não reabrir o mês de hoje). */
  protected abrirMes(mes: string | null): void {
    this.mesPedido.set(mes);
    if (mes === null && !this.desktop()) this.visaoPedida.set('ano');
    void this.router.navigate(['/planejamento', this.ano()], {
      queryParams: mes !== null ? { mes } : this.desktop() ? {} : { visao: 'ano' },
    });
  }

  protected trocarMes(delta: -1 | 1): void {
    const meses = this.meses();
    const i = meses.indexOf(this.mesAberto() ?? '');
    const destino = meses[i + delta];
    if (destino) this.abrirMes(destino);
  }

  protected trocarVisao(visao: Visao): void {
    this.visaoPedida.set(visao);
    void this.router.navigate(['/planejamento', this.ano()], {
      queryParams: visao === 'planilha' ? { visao } : {},
    });
  }

  // ---- Editar um item num mês (RD-005) ----

  /** Mês aberto: tocar num item edita o valor daquele mês por diálogo. */
  protected editarItem(linha: LinhaTabela): void {
    const mes = this.mesAberto();
    const cell = mes === null ? undefined : linha.cells.find((c) => c.month === mes);
    if (cell === undefined) return;
    if (!cell.editable) {
      this.abrirItens(linha, cell as PlanningCell);
      return;
    }
    const data: CelulaData = {
      titulo: `${linha.rotulo} — ${nomeDoMesNaFrase(cell.month)}`,
      valorInicial: textoInicial(cell),
      ajuda: ajudaDaCelula(linha, cell.month, celulaPlanejada(cell)),
    };
    this.dialog
      .open<CelulaDialog, CelulaData, CelulaResultado>(CelulaDialog, { data })
      .afterClosed()
      .subscribe((texto) => {
        if (texto !== null && texto !== undefined) this.enfileirar(linha, cell.month, texto);
      });
  }

  /** Planilha: a grade já validou que o texto mudou. */
  protected salvarDaGrade(e: EdicaoCelula): void {
    this.enfileirar(e.linha, e.mes, e.texto);
  }

  private rotuloDaCelula(linha: LinhaTabela, mes: string): string {
    return `${linha.rotulo}, ${nomeDoMesNaFrase(mes)}`;
  }

  private enfileirar(linha: LinhaTabela, mes: string, texto: string): void {
    this.erro.set(null);
    this.aviso.set(null);
    const cell = linha.cells.find((c) => c.month === mes);
    const vazio = texto.trim() === '';
    if (vazio && cell !== undefined && textoInicial(cell) === '') return;
    if (!vazio) {
      const analise = parseTypedValue(texto, false);
      if (!analise.ok) {
        this.erro.set(
          `${this.rotuloDaCelula(linha, mes)}: ${valueExpressionMessage(analise.error)}`,
        );
        return;
      }
    }
    this.fila.next({ linha, mes, texto });
  }

  private entradaDaCelula(linha: LinhaTabela, mes: string, texto: string): PlanningCellInput {
    if (linha.cartao) {
      return {
        kind: 'card',
        creditCardId: linha.cartao.creditCardId,
        description: linha.cartao.description,
        month: mes,
        value: texto.trim(),
      };
    }
    if (linha.fatura) {
      return {
        kind: 'invoice',
        creditCardId: linha.fatura.creditCardId,
        month: mes,
        value: texto.trim(),
      };
    }
    const row = linha.entrada!;
    const input: PlanningCellInput = {
      kind: row.kind,
      description: row.description,
      month: mes,
      value: texto.trim(),
    };
    if (linha.nova) {
      input.walletId = row.latestWalletId;
      input.day = row.latestDay;
      input.dayRule = row.latestDayRule ?? 'fixed';
    }
    return input;
  }

  private salvar(linha: LinhaTabela, mes: string, texto: string) {
    this.ocupado.update((n) => n + 1);
    return this.service.setCell(this.ano(), this.entradaDaCelula(linha, mes, texto)).pipe(
      tap((resultado) => {
        this.aplicar(resultado.row, resultado.totals, resultado.invoiceRow);
        if (resultado.deletionBatchId) this.exclusao.oferecerDesfazer(resultado.deletionBatchId);
      }),
      catchError((error: unknown) => {
        this.tratarErroDeCelula(error, linha, mes);
        return EMPTY;
      }),
      tap({ finalize: () => this.ocupado.update((n) => n - 1) }),
    );
  }

  private tratarErroDeCelula(error: unknown, linha: LinhaTabela, mes: string): void {
    const problema = asProblem(error);
    if (problema?.code === CELULA_NAO_EDITAVEL) {
      const items = (problema as { items?: PlanningCellItem[] }).items ?? [];
      this.mostrarItens(this.rotuloDaCelula(linha, mes), items);
      return;
    }
    this.erro.set(`${this.rotuloDaCelula(linha, mes)}: ${problemMessage(error)}`);
  }

  // ---- Lista de lançamentos da célula (US1.5) ----

  /**
   * Célula não editável: a API devolve os lançamentos no 409 de uma edição. O valor reenviado é o
   * que já está na célula, então nada muda (a célula continua não editável).
   */
  protected abrirItens(linha: LinhaTabela, cell: PlanningCell): void {
    if (linha.fatura || linha.cartao) return;
    this.service
      .setCell(this.ano(), {
        ...this.entradaDaCelula(linha, cell.month, centavosParaCampo(cell.plannedCents)),
      })
      .subscribe({
        next: (resultado) => this.aplicar(resultado.row, resultado.totals, resultado.invoiceRow),
        error: (error: unknown) => this.tratarErroDeCelula(error, linha, cell.month),
      });
  }

  private mostrarItens(titulo: string, items: PlanningCellItem[]): void {
    this.dialog
      .open<ItensCelulaDialog, ItensCelulaData, ItensCelulaResultado>(ItensCelulaDialog, {
        data: { titulo, items },
      })
      .afterClosed()
      .subscribe((id) => {
        if (id) this.editarLancamento(id);
      });
  }

  private editarLancamento(id: string): void {
    this.entries.get(id).subscribe({
      next: (entry) =>
        this.launcher
          .abrir(entry)
          .afterClosed()
          .subscribe(() => this.recarregar()),
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
  }

  // ---- Novo item (RD-006) ----

  protected novoItem(): void {
    const ativas = this.carteiras().filter((w) => !w.archived);
    const mes = this.mesAberto();
    const data: NovaLinhaData = {
      carteiras: ativas.map((w) => ({ id: w.id, name: w.name })),
      cartoes: (this.grade()?.invoiceRows ?? [])
        .filter((f) => !f.archived)
        .map((f) => ({ id: f.creditCardId, name: f.creditCardName })),
      carteiraPadrao: (ativas.find((w) => w.isPrimary) ?? ativas[0])?.id ?? '',
      meses: this.meses(),
      mesesMarcados: mes === null ? [] : [mes],
    };
    const chave = crypto.randomUUID();
    this.dialog
      .open<NovaLinhaDialog, NovaLinhaData, NovaLinhaResultado | null>(NovaLinhaDialog, { data })
      .afterClosed()
      .subscribe((r) => {
        if (r) this.criarItem(r, chave);
      });
  }

  private criarItem(r: NovaLinhaResultado, chave: string): void {
    const kind = r.kind;
    if (kind === 'card') {
      this.criarCredito(r, chave);
      return;
    }
    const key = chaveDaLinha(kind, r.description);
    const existente = [...(this.grade()?.incomeRows ?? []), ...(this.grade()?.expenseRows ?? [])]
      .concat(this.novas())
      .find((l) => l.key === key);
    const temValor = r.amount !== '' && r.months.length > 0;
    if (existente && !temValor) {
      this.erro.set(t('Já existe um item "{nome}" deste tipo.', { nome: existente.description }));
      return;
    }
    this.erro.set(null);
    if (!temValor) {
      this.novas.update((l) => [
        ...l,
        linhaVazia(this.ano(), kind, r.description, r.walletId, r.day, r.dayRule),
      ]);
      return;
    }
    // Com valor e meses: cria tudo de uma vez; num item que já existe, só nos meses vazios.
    this.executarPreenchimento(
      r.description,
      {
        kind: r.kind,
        description: existente?.description ?? r.description,
        amount: r.amount,
        months: r.months,
        ...(existente ? {} : { walletId: r.walletId, day: r.day, dayRule: r.dayRule }),
      },
      chave,
    );
  }

  /** Item de crédito: sem valor, só na tela; com valor, cria os itens nas faturas dos meses. */
  private criarCredito(r: NovaLinhaResultado, chave: string): void {
    const cartao = this.grade()?.invoiceRows.find((f) => f.creditCardId === r.creditCardId);
    if (!cartao) return;
    const key = chaveDoCredito(cartao.creditCardId, r.description);
    const existente = [...(this.grade()?.cardRows ?? []), ...this.novosCreditos()].find(
      (l) => l.key === key,
    );
    const temValor = r.amount !== '' && r.months.length > 0;
    if (existente && !temValor) {
      this.erro.set(
        t('Já existe um item "{nome}" no cartão {cartao}.', {
          nome: existente.description,
          cartao: cartao.creditCardName,
        }),
      );
      return;
    }
    this.erro.set(null);
    if (!temValor) {
      this.novosCreditos.update((l) => [
        ...l,
        linhaVaziaDeCredito(
          this.ano(),
          { id: cartao.creditCardId, name: cartao.creditCardName },
          r.description,
        ),
      ]);
      return;
    }
    this.executarPreenchimento(
      r.description,
      {
        kind: 'card',
        creditCardId: cartao.creditCardId,
        description: existente?.description ?? r.description,
        amount: r.amount,
        months: r.months,
      },
      chave,
    );
  }

  // ---- Repetir em vários meses (RD-007) e recorrência ----

  protected preencher(linha: LinhaTabela): void {
    const mes = this.mesAberto();
    const meses = this.meses();
    const data: PreencherData = {
      titulo: t('Repetir em vários meses — {item}', { item: linha.rotulo }),
      ehCartao: !!linha.fatura,
      ehCredito: !!linha.cartao,
      meses,
      mesesComValor: linha.cells.filter((c) => celulaPlanejada(c)).map((c) => c.month),
      marcados: mes === null ? meses : meses.filter((m) => m >= mes),
    };
    const chave = crypto.randomUUID();
    this.dialog
      .open<PreencherDialog, PreencherData, PreencherResultado | null>(PreencherDialog, { data })
      .afterClosed()
      .subscribe((r) => {
        if (r)
          this.executarPreenchimento(linha.rotulo, this.entradaDoPreenchimento(linha, r), chave);
      });
  }

  private entradaDoPreenchimento(linha: LinhaTabela, r: PreencherResultado): PlanningFillInput {
    if (linha.cartao) {
      return {
        kind: 'card',
        creditCardId: linha.cartao.creditCardId,
        description: linha.cartao.description,
        amount: r.amount,
        months: r.months,
      };
    }
    if (linha.fatura) {
      return {
        kind: 'invoice',
        creditCardId: linha.fatura.creditCardId,
        amount: r.amount,
        months: r.months,
      };
    }
    const row = linha.entrada!;
    return {
      kind: row.kind,
      description: row.description,
      amount: r.amount,
      months: r.months,
      ...(linha.nova
        ? {
            walletId: row.latestWalletId,
            day: row.latestDay,
            dayRule: row.latestDayRule ?? 'fixed',
          }
        : {}),
    };
  }

  private executarPreenchimento(rotulo: string, input: PlanningFillInput, chave: string): void {
    this.erro.set(null);
    this.aviso.set(null);
    this.ocupado.update((n) => n + 1);
    this.service
      .fill(this.ano(), input, chave)
      .pipe(tap({ finalize: () => this.ocupado.update((n) => n - 1) }))
      .subscribe({
        next: (resultado) => {
          this.aplicar(resultado.row, resultado.totals, resultado.invoiceRow);
          this.aviso.set(textoDoPreenchimento(resultado.created, resultado.skipped));
        },
        error: (error: unknown) => this.erro.set(`${rotulo}: ${problemMessage(error)}`),
      });
  }

  /** US3: diálogo "Copiar do ano anterior"; nada é criado sem confirmação (FR-013). */
  protected copiarDoAnoAnterior(): void {
    this.dialog
      .open<CopiarDialog, CopiarData, CopiarResultado>(CopiarDialog, {
        data: { ano: this.ano() },
      })
      .afterClosed()
      .subscribe((r) => {
        if (!r) return;
        this.aviso.set(textoDaCopia(r.created, r.skipped));
        this.recarregar();
      });
  }

  /** US1.9: abre o cadastro de recorrência (005) com os dados da linha. */
  protected transformarEmRecorrencia(linha: LinhaTabela): void {
    const row = linha.entrada;
    if (!row) return;
    const valor = valorMaisFrequente(row.cells);
    const queryParams: Record<string, string> = {
      kind: row.kind,
      description: row.description,
      dayOfMonth: String(row.latestDay ?? 1),
      dayRule: row.latestDayRule ?? 'fixed',
      startMonth: primeiroMesComValor(row.cells) ?? this.meses()[0],
    };
    if (valor > 0) queryParams['amount'] = centavosParaCampo(valor);
    if (row.latestWalletId) queryParams['walletId'] = row.latestWalletId;
    void this.router.navigate(['/recorrencias/nova'], { queryParams });
  }

  // ---- Estado ----

  private carregarRealizado(ano: number): void {
    this.panel.year(ano).subscribe({
      next: (p) => {
        if (p.year === this.ano()) this.painel.set(p);
      },
      error: () => undefined,
    });
  }

  private recarregar(): void {
    const ano = this.ano();
    this.service.grid(ano).subscribe({
      next: (grade) => {
        if (grade.year === this.ano()) this.receber(grade);
      },
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
  }

  private receber(grade: PlanningGrid): void {
    this.grade.set(grade);
    this.totais.set(grade.totals);
  }

  /**
   * Aplica a linha devolvida pela API e os totais dos 12 meses (FR-008). No crédito, também a
   * fatura do cartão (`fatura`), cujo previsto mudou junto.
   */
  private aplicar(
    row: PlanningRow | InvoiceRow | CardRow,
    totals: PlanningTotals,
    fatura?: InvoiceRow | null,
  ): void {
    this.grade.update((g) => {
      if (g === null) return g;
      if (ehLinhaDeCredito(row)) {
        return {
          ...g,
          cardRows: aplicarCredito(g.cardRows ?? [], row),
          invoiceRows: fatura ? aplicarFatura(g.invoiceRows, fatura) : g.invoiceRows,
        };
      }
      if ('creditCardId' in row) return { ...g, invoiceRows: aplicarFatura(g.invoiceRows, row) };
      return row.kind === 'income'
        ? { ...g, incomeRows: aplicarLinha(g.incomeRows, row) }
        : { ...g, expenseRows: aplicarLinha(g.expenseRows, row) };
    });
    this.totais.set(totals);
  }

  private novasDe(tipo: 'income' | 'expense'): PlanningRow[] {
    return this.novas().filter((n) => n.kind === tipo);
  }

  private tabela(tipo: 'income' | 'expense', linhas: PlanningRow[]): LinhaTabela[] {
    const novas = new Set(this.novas().map((n) => n.key));
    const doServidor = new Set(
      (tipo === 'income' ? this.grade()?.incomeRows : this.grade()?.expenseRows)?.map((l) => l.key),
    );
    return linhas.map((l) => ({
      id: l.key,
      tipo,
      rotulo: l.description,
      arquivada: false,
      nova: novas.has(l.key) && !doServidor.has(l.key),
      cells: l.cells,
      entrada: l,
    }));
  }
}

/** Texto do diálogo de valor: o que acontece ao salvar (011 RD-005). */
function ajudaDaCelula(linha: LinhaTabela, mes: string, temValor: boolean): string {
  const nome = nomeDoMesNaFrase(mes);
  if (linha.cartao) {
    return t(
      'Gasto previsto no cartão {cartao} na fatura que vence em {mes}. Não cria compra nem saída da carteira: até a fatura fechar, soma ao que já foi lançado nela. Deixe vazio para excluí-lo.',
      { cartao: linha.cartao.creditCardName, mes: nome },
    );
  }
  if (linha.fatura) {
    return t(
      'Quanto você espera gastar no cartão {cartao} na fatura de {mes}. Não cria compra: até a fatura fechar, o previsto usa o maior valor entre a estimativa e o que já foi lançado. Deixe vazio para remover a estimativa.',
      { cartao: linha.fatura.creditCardName, mes: nome },
    );
  }
  if (temValor) {
    return t('Altera o lançamento previsto de {mes}. Use "Limpar" para excluí-lo.', { mes: nome });
  }
  return t(
    'Cria um lançamento previsto "{item}" em {mes}. Ele aparece na tela do mês e no Painel; quando acontecer, é só efetivá-lo.',
    { item: linha.rotulo, mes: nome },
  );
}

function textoDoPreenchimento(criados: number, pulados: number): string {
  const criou = criados === 1 ? t('1 mês preenchido') : t('{n} meses preenchidos', { n: criados });
  if (pulados === 0) return `${criou}.`;
  const pulou =
    pulados === 1
      ? t('1 mês já tinha valor e foi pulado.')
      : t('{n} meses já tinham valor e foi pulado.', { n: pulados });
  return `${criou}; ${pulou}`;
}

function textoDaCopia(criados: number, pulados: number): string {
  const criou = criados === 1 ? t('1 item copiado') : t('{n} itens copiados', { n: criados });
  if (pulados === 0) return `${criou}.`;
  const pulou =
    pulados === 1
      ? t('1 já tinha valor e foi pulado.')
      : t('{n} já tinham valor e foi pulado.', { n: pulados });
  return `${criou}; ${pulou}`;
}
