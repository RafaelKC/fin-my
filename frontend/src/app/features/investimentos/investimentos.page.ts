import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icone } from '@/shared/ui/icone';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { TPipe } from '@/core/i18n';
import { BancoLogo } from '../../shared/bancos/banco-logo';
import { BrlPipe } from '../../core/money';
import { problemMessage } from '../../core/errors/problem-details';
import {
  INVESTMENT_TYPES,
  InvestmentList,
  diaMes,
  formatarTaxa,
  progressoMeta,
} from './investment.models';
import { InvestmentsService } from './investments.service';
import { PERIODOS, Periodo, intervalo } from './periodo';

/** Tela `/investimentos` (issue #287): total guardado, rendido no período e cada item com saldo, R$, % e última atualização. */
@Component({
  selector: 'app-investimentos-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    BancoLogo,
    RouterLink,
    BrlPipe,
    Icone,
    ZardButtonComponent,
    ZardNativeSelectDirective,
  ],
  templateUrl: './investimentos.page.html',
  styleUrl: './investimentos.page.scss',
})
export class InvestimentosPage {
  private readonly service = inject(InvestmentsService);

  protected readonly periodos = PERIODOS;
  protected readonly periodo = signal<Periodo>('mes');
  protected readonly arquivados = signal(false);
  protected readonly carregando = signal(true);
  protected readonly erro = signal<string | null>(null);
  protected readonly dados = signal<InvestmentList | null>(null);

  protected readonly taxa = formatarTaxa;
  protected readonly diaMes = diaMes;
  protected readonly meta = progressoMeta;

  constructor() {
    this.carregar();
  }

  protected tipo(valor: string): string {
    return INVESTMENT_TYPES.find((t) => t.value === valor)?.label ?? valor;
  }

  protected escolherPeriodo(valor: string): void {
    this.periodo.set(valor as Periodo);
    this.carregar();
  }

  protected alternarArquivados(): void {
    this.arquivados.update((v) => !v);
    this.carregar();
  }

  private carregar(): void {
    this.carregando.set(true);
    this.erro.set(null);
    const { from, to } = intervalo(this.periodo());
    this.service.list(this.arquivados() ? 'true' : 'false', from, to).subscribe({
      next: (lista) => {
        this.dados.set(lista);
        this.carregando.set(false);
      },
      error: (error: unknown) => {
        this.carregando.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }
}
