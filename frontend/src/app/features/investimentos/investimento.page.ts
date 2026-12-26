import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icone } from '@/shared/ui/icone';
import { Dialogo } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { TPipe, t } from '@/core/i18n';
import { BancoLogo } from '../../shared/bancos/banco-logo';
import { BrlPipe } from '../../core/money';
import { asProblem, problemMessage } from '../../core/errors/problem-details';
import { Wallet } from '../carteiras/wallet.models';
import { WalletsService } from '../carteiras/wallets.service';
import { ConfirmarDialog, ConfirmarData, ConfirmarResultado } from '../carteiras/confirmar.dialog';
import {
  INVESTMENT_TYPES,
  InvestmentDetail,
  InvestmentMovement,
  MovementKind,
  MovementResult,
  diaMes,
  formatarTaxa,
  progressoMeta,
} from './investment.models';
import { InvestmentsService } from './investments.service';
import { MovimentoDialog, MovimentoData } from './movimento.dialog';
import { GraficoInvestimento } from './grafico-investimento';
import { PERIODOS, Periodo, intervalo } from './periodo';

/** Tela `/investimentos/:id` (issue #287): gráfico saldo × aportado, período, extrato e ações Aportar/Sacar/Atualizar valor. */
@Component({
  selector: 'app-investimento-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    BancoLogo,
    BrlPipe,
    Icone,
    RouterLink,
    ZardButtonComponent,
    ZardNativeSelectDirective,
    GraficoInvestimento,
  ],
  templateUrl: './investimento.page.html',
  styleUrl: './investimento.page.scss',
})
export class InvestimentoPage {
  private readonly service = inject(InvestmentsService);
  private readonly wallets = inject(WalletsService);
  private readonly dialogo = inject(Dialogo);
  private readonly router = inject(Router);
  protected readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;

  protected readonly periodos = PERIODOS;
  protected readonly periodo = signal<Periodo>('12m');
  protected readonly carregando = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);
  protected readonly detalhe = signal<InvestmentDetail | null>(null);
  protected readonly carteiras = signal<Wallet[]>([]);

  protected readonly taxa = formatarTaxa;
  protected readonly dm = diaMes;
  protected readonly meta = progressoMeta;

  /** Pontos do gráfico dentro do período (com o último antes dele como começo). */
  protected readonly pontos = computed(() => {
    const d = this.detalhe();
    if (!d) return [];
    const { from, to } = d.investment.period;
    const antes = d.series.filter((p) => p.date < from);
    const dentro = d.series.filter((p) => p.date >= from && p.date <= to);
    return [...antes.slice(-1), ...dentro];
  });

  constructor() {
    this.carregar();
    this.wallets
      .list('false')
      .subscribe({ next: (lista) => this.carteiras.set(lista), error: () => undefined });
  }

  protected tipo(valor: string): string {
    return INVESTMENT_TYPES.find((op) => op.value === valor)?.label ?? valor;
  }

  protected nomeCarteira(id: string | null): string | null {
    if (!id) return null;
    return this.carteiras().find((c) => c.id === id)?.name ?? null;
  }

  protected rotulo(m: InvestmentMovement): string {
    return m.kind === 'contribution'
      ? t('Aporte')
      : m.kind === 'withdrawal'
        ? t('Saque')
        : t('Atualização de valor');
  }

  protected escolherPeriodo(valor: string): void {
    this.periodo.set(valor as Periodo);
    this.carregar();
  }

  protected abrir(kind: MovementKind, movimento?: InvestmentMovement): void {
    const d = this.detalhe();
    if (!d) return;
    this.dialogo
      .open<MovimentoDialog, MovimentoData, MovementResult>(MovimentoDialog, {
        data: { investment: d.investment, kind, carteiras: this.carteiras(), movimento },
      })
      .afterClosed()
      .subscribe((r) => {
        if (r) this.carregar();
      });
  }

  protected confirmar(m: InvestmentMovement): void {
    this.executar(this.service.setStatus(this.id, m.id, 'settled', m.version));
  }

  protected excluirMovimento(m: InvestmentMovement): void {
    this.perguntar(
      {
        titulo: t('Excluir movimento'),
        mensagem: t('Excluir este movimento? Os rendimentos seguintes são recalculados.'),
        confirmar: t('Excluir'),
      },
      () => this.executar(this.service.deleteMovement(this.id, m.id)),
    );
  }

  protected arquivar(): void {
    const d = this.detalhe();
    if (!d) return;
    this.executar(
      d.investment.archived ? this.service.unarchive(this.id) : this.service.archive(this.id),
    );
  }

  protected excluir(): void {
    this.perguntar(
      {
        titulo: t('Excluir investimento'),
        mensagem: t('Excluir este investimento definitivamente?'),
        confirmar: t('Excluir'),
      },
      () => {
        this.ocupado.set(true);
        this.service.delete(this.id).subscribe({
          next: () => void this.router.navigateByUrl('/investimentos'),
          error: (error: unknown) => {
            this.ocupado.set(false);
            this.erro.set(problemMessage(error));
          },
        });
      },
    );
  }

  private perguntar(data: ConfirmarData, depois: () => void): void {
    this.dialogo
      .open<ConfirmarDialog, ConfirmarData, ConfirmarResultado>(ConfirmarDialog, { data })
      .afterClosed()
      .subscribe((r) => {
        if (r !== null && r !== undefined) depois();
      });
  }

  private executar(chamada: {
    subscribe: (o: { next: () => void; error: (e: unknown) => void }) => unknown;
  }): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.erro.set(null);
    chamada.subscribe({
      next: () => {
        this.ocupado.set(false);
        this.carregar();
      },
      error: (error: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }

  private carregar(): void {
    const { from, to } = intervalo(this.periodo());
    this.service.get(this.id, from, to).subscribe({
      next: (d) => {
        this.detalhe.set(d);
        this.carregando.set(false);
      },
      error: (error: unknown) => {
        this.carregando.set(false);
        this.erro.set(
          asProblem(error)?.code === 'investment.not_found'
            ? t('Investimento não encontrado.')
            : problemMessage(error),
        );
      },
    });
  }
}
