import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NGX_ECHARTS_CONFIG } from 'ngx-echarts';
import {
  ZardChartImports,
  type ZardChartConfig,
  type ZardChartSeries,
} from '@/shared/components/chart';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icone } from '@/shared/ui/icone';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, catchError, merge, of, switchMap, tap } from 'rxjs';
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
import { EntriesService } from '../lancamento/entries.service';
import { ExclusaoService } from '../lancamento/exclusao.service';
import { LancamentoLauncher } from '../lancamento/lancamento.launcher';
import { MES_MAXIMO, MES_MINIMO, formatarData } from '../mes/mes-logic';
import {
  NumeroDetalhavel,
  ehCredito,
  itensDoNumero,
  montarCobranca,
  podeGerarCobranca,
} from './acertos-logic';
import { SettlementItem, SettlementRow } from './settlement.models';
import { SettlementsService } from './settlements.service';
import { CobrancaData, CobrancaDialog, CobrancaResultado } from './cobranca/cobranca.dialog';
import { LinkExtratoData, LinkExtratoDialog } from './cobranca/link-extrato.dialog';
import { montarCobrancaDosItens } from './cobranca/cobranca-logic';
import { Dialogo } from '@/shared/ui/dialogo';
import { PendenciasService } from '../mes/pendencias/pendencias.service';
import { ZardButtonComponent } from '@/shared/components/button';
import { TPipe, t, traduzivel } from '@/core/i18n';

const ROTULO_NUMERO: Record<NumeroDetalhavel, string> = {
  spent: traduzivel('Gasto'),
  charged: traduzivel('Cobrado'),
  received: traduzivel('Recebido'),
};

/** Número aberto (lista de lançamentos) de um cartão de acerto. */
interface Aberto {
  tagId: string;
  numero: NumeroDetalhavel;
}

/**
 * Tela `/acertos/:mes` (US2, US3; FR-009, FR-010; contracts/ui-rotas.md): um cartão por Tag de
 * acerto com Gasto, Cobrado, Recebido, A cobrar, A receber e Saldo acumulado; tocar em Gasto,
 * Cobrado ou Recebido abre a lista de lançamentos que o compõem; "Gerar cobrança" escolhe os gastos (com o extrato
 * para compartilhar) e abre o formulário rápido de Entrada pré-preenchido (nada é salvo sem "Salvar").
 */
@Component({
  selector: 'app-acertos-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ZardButtonComponent, BrlPipe, Icone, RouterLink, ...ZardChartImports],
  templateUrl: './acertos.page.html',
  styleUrl: './acertos.page.scss',
})
export class AcertosPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly settlements = inject(SettlementsService);
  private readonly launcher = inject(LancamentoLauncher);
  private readonly entries = inject(EntriesService);
  private readonly exclusao = inject(ExclusaoService);
  private readonly dialogo = inject(Dialogo);
  private readonly pendencias = inject(PendenciasService);
  private readonly recarregar$ = new Subject<void>();

  protected readonly mes = signal('');
  protected readonly linhas = signal<SettlementRow[] | null>(null);

  /** Gráfico "quanto cada pessoa deve" (Zard chart); os números exatos estão nos cartões. */
  protected readonly comGrafico = inject(NGX_ECHARTS_CONFIG, { optional: true }) !== null;
  protected readonly configGrafico: ZardChartConfig = {
    saldo: { label: t('Saldo acumulado'), color: 'var(--chart-3)' },
  };
  protected readonly seriesGrafico: ZardChartSeries[] = [
    { dataKey: 'saldo', type: 'bar', radius: [0, 6, 6, 0] },
  ];
  protected readonly dadosGrafico = computed(() =>
    (this.linhas() ?? []).map((r) => ({
      pessoa: r.tagName,
      saldo: r.accumulatedCents / 100,
      fill: r.tagColor,
    })),
  );
  protected readonly dica = (valor: number) => formatBrl(Math.round(valor * 100));
  protected readonly erro = signal<string | null>(null);
  protected readonly aberto = signal<Aberto | null>(null);
  protected readonly itens = signal<SettlementItem[] | null>(null);
  protected readonly erroItens = signal<string | null>(null);

  protected readonly rotuloMes = computed(() => (this.mes() ? monthLabel(this.mes()) : ''));
  protected readonly noMinimo = computed(() => this.mes() <= MES_MINIMO);
  protected readonly noMaximo = computed(() => this.mes() >= MES_MAXIMO);
  protected readonly itensAbertos = computed(() => {
    const a = this.aberto();
    const todos = this.itens();
    return a === null || todos === null ? [] : itensDoNumero(todos, a.numero);
  });

  protected readonly formatarData = formatarData;
  protected readonly podeGerarCobranca = podeGerarCobranca;
  protected readonly ehCredito = ehCredito;
  protected readonly abs = Math.abs;

  constructor() {
    this.recarregar$
      .pipe(
        switchMap(() =>
          this.settlements.list(this.mes()).pipe(
            tap(() => this.erro.set(null)),
            catchError((error: unknown) => {
              this.erro.set(problemMessage(error));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((linhas) => {
        if (linhas === null) return;
        this.linhas.set(linhas);
        this.recarregarAberto();
      });

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const mes = params.get('mes') ?? '';
      if (!isYearMonth(mes) || mes < MES_MINIMO || mes > MES_MAXIMO) {
        void this.router.navigate(['/acertos', today().slice(0, 7)], { replaceUrl: true });
        return;
      }
      this.mes.set(mes);
      this.linhas.set(null);
      this.fecharLista();
      this.recarregar$.next();
    });

    // O que muda um lançamento (inclusive a cobrança gerada aqui) refaz os números.
    // ... e as previstas marcadas como recebidas no "Gerar cobrança" (lote de pendências).
    merge(
      this.entries.criados$,
      this.entries.alterados$,
      this.exclusao.mudou$,
      this.pendencias.alteradas$,
      this.settlements.acertadosMudou$,
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.recarregar$.next());
  }

  protected rotulo(numero: NumeroDetalhavel): string {
    return t(ROTULO_NUMERO[numero]);
  }

  protected ir(delta: -1 | 1): void {
    const destino = delta < 0 ? previousMonth(this.mes()) : nextMonth(this.mes());
    void this.router.navigate(['/acertos', destino]);
  }

  protected estaAberto(row: SettlementRow, numero: NumeroDetalhavel): boolean {
    const a = this.aberto();
    return a !== null && a.tagId === row.tagId && a.numero === numero;
  }

  /** Tocar de novo no mesmo número fecha a lista; em outro, troca. */
  protected alternar(row: SettlementRow, numero: NumeroDetalhavel): void {
    if (this.estaAberto(row, numero)) {
      this.fecharLista();
      return;
    }
    const mudouDeTag = this.aberto()?.tagId !== row.tagId;
    this.aberto.set({ tagId: row.tagId, numero });
    if (mudouDeTag || this.itens() === null) this.carregarItens(row.tagId);
  }

  /**
   * Escolher os gastos (e compartilhar o extrato) antes de lançar. Sem gastos pendentes para escolher, lança o A cobrar
   * como antes. A tela recarrega pelo `criados$` quando a pessoa salva (US3.1).
   */
  protected gerarCobranca(row: SettlementRow): void {
    const mes = this.mes();
    this.dialogo
      .open<CobrancaDialog, CobrancaData, CobrancaResultado>(CobrancaDialog, {
        data: { row, month: mes },
        width: '32rem',
      })
      .afterClosed()
      .subscribe((r) => {
        if (!r) return;
        this.launcher.abrirPreenchida(
          r.itens.length > 0
            ? montarCobrancaDosItens(row, mes, today(), r.itens)
            : montarCobranca(row, mes, today()),
        );
      });
  }

  protected linkExtrato(row: SettlementRow): void {
    this.dialogo.open<LinkExtratoDialog, LinkExtratoData, null>(LinkExtratoDialog, {
      data: { row },
      width: '28rem',
    });
  }

  protected linhaAberta(row: SettlementRow): boolean {
    return this.aberto()?.tagId === row.tagId;
  }

  private fecharLista(): void {
    this.aberto.set(null);
    this.itens.set(null);
    this.erroItens.set(null);
  }

  private recarregarAberto(): void {
    const a = this.aberto();
    if (a !== null) this.carregarItens(a.tagId);
  }

  private carregarItens(tagId: string): void {
    this.itens.set(null);
    this.erroItens.set(null);
    this.settlements.items(this.mes(), tagId).subscribe({
      next: (lista) => {
        if (this.aberto()?.tagId === tagId) this.itens.set(lista);
      },
      error: (error: unknown) => this.erroItens.set(problemMessage(error)),
    });
  }
}
