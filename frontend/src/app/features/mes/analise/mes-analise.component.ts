import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { NGX_ECHARTS_CONFIG } from 'ngx-echarts';
import { BrlPipe, addMonths, formatBrl } from '../../../core/money';
import { problemMessage } from '../../../core/errors/problem-details';
import type { MonthReading } from '../../../core/prefs/device-prefs.service';
import { AnaliseCategoriasComponent } from '../../../shared/analise/analise-categorias';
import { AnaliseCategorias } from '../../../shared/analise/analise.models';
import { AnaliseService } from '../../../shared/analise/analise.service';
import type { MonthView } from '../month.models';
import { maioresGastos, percentualRealizado, saldoDiaADia } from './mes-analise-logic';
import { TPipe, t } from '@/core/i18n';
import {
  ZardChartImports,
  type ZardChartConfig,
  type ZardChartSeries,
} from '@/shared/components/chart';

/**
 * Visão avançada do mês (#274): previsto × realizado, saldo dia a dia, gastos e recebidos por
 * categoria (cartão e débito, sem o pagamento da fatura) comparados à média dos 3 meses anteriores,
 * e as maiores saídas.
 */
@Component({
  selector: 'app-mes-analise',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, AnaliseCategoriasComponent, ...ZardChartImports],
  templateUrl: './mes-analise.component.html',
  styleUrl: './mes-analise.component.scss',
})
export class MesAnaliseComponent {
  private readonly analise = inject(AnaliseService);

  readonly visao = input.required<MonthView>();
  readonly leitura = input<MonthReading>('planned');

  protected readonly categorias = signal<AnaliseCategorias | null>(null);
  protected readonly erro = signal<string | null>(null);
  protected readonly comGrafico = inject(NGX_ECHARTS_CONFIG, { optional: true }) !== null;

  protected readonly mes = computed(() => this.visao().month);
  protected readonly meses = computed(() => [this.mes()]);

  protected readonly realizacao = computed(() => {
    const v = this.visao();
    return [
      {
        id: 'entradas',
        rotulo: t('Entradas'),
        previsto: v.planned.incomeCents,
        realizado: v.actual.incomeCents,
        pct: percentualRealizado(v.planned.incomeCents, v.actual.incomeCents),
      },
      {
        id: 'saidas',
        rotulo: t('Saídas'),
        previsto: v.planned.expenseCents,
        realizado: v.actual.expenseCents,
        pct: percentualRealizado(v.planned.expenseCents, v.actual.expenseCents),
      },
    ];
  });

  protected readonly saldo = computed(() => saldoDiaADia(this.visao()));
  protected readonly menorSaldo = computed(() => {
    const pontos = this.saldo();
    if (pontos.length === 0) return null;
    const chave = this.leitura() === 'planned' ? 'previstoCents' : 'realizadoCents';
    return pontos.reduce((menor, p) => (p[chave] < menor[chave] ? p : menor), pontos[0]);
  });
  protected readonly configSaldo: ZardChartConfig = {
    previsto: { label: t('Previsto'), color: 'var(--chart-1)' },
    realizado: { label: t('Realizado'), color: 'var(--chart-2)' },
  };
  protected readonly seriesSaldo: ZardChartSeries[] = [
    { dataKey: 'previsto', type: 'line', showSymbol: false },
    { dataKey: 'realizado', type: 'line', showSymbol: false },
  ];
  protected readonly dadosSaldo = computed(() =>
    this.saldo().map((p) => ({
      dia: String(p.dia),
      previsto: p.previstoCents / 100,
      realizado: p.realizadoCents / 100,
    })),
  );

  protected readonly maiores = computed(() => maioresGastos(this.visao(), this.leitura()));
  protected readonly dica = (valor: number) => formatBrl(Math.round(valor * 100));

  constructor() {
    // Busca o mês e os 3 anteriores (a comparação usa a média deles).
    effect((onCleanup) => {
      const mes = this.mes();
      this.categorias.set(null);
      this.erro.set(null);
      const sub = this.analise.categorias(addMonths(mes, -3), mes).subscribe({
        next: (dados) => this.categorias.set(dados),
        error: (error: unknown) => this.erro.set(problemMessage(error)),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
}
