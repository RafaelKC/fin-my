import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NGX_ECHARTS_CONFIG } from 'ngx-echarts';
import {
  ZardChartImports,
  type ZardChartConfig,
  type ZardChartSeries,
} from '@/shared/components/chart';
import { TPipe, t } from '@/core/i18n';
import { formatBrl } from '../../core/money';
import { SeriesPoint, diaMes } from './investment.models';

/** Gráfico do item (issue #287): saldo × total aportado ao longo do período; a lista ao lado é a versão acessível. */
@Component({
  selector: 'app-grafico-investimento',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ...ZardChartImports],
  template: `
    <figure
      class="grafico"
      data-testid="grafico-investimento"
      [attr.aria-label]="'Saldo e total aportado' | t"
    >
      @if (comGrafico && dados().length > 1) {
        <z-chart
          class="desenho aspect-auto"
          zType="line"
          zXAxisKey="dia"
          [zData]="dados()"
          [zConfig]="config"
          [zSeries]="series"
          [zYAxis]="true"
          [zYAxisFormatter]="dica"
          [zAccessibility]="false"
          aria-hidden="true"
        >
          <z-chart-tooltip zIndicator="dot" [zValueFormatter]="dica" />
          <z-chart-legend />
        </z-chart>
      }
      <ul class="pontos" [class.so-leitor]="comGrafico && dados().length > 1">
        @for (p of pontos(); track p.date) {
          <li>
            <strong>{{ dm(p.date) }}</strong>:
            {{
              'saldo {saldo}, aportado {aportado}'
                | t: { saldo: brl(p.balanceCents), aportado: brl(p.investedCents) }
            }}
          </li>
        }
      </ul>
    </figure>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .grafico {
      margin: 0;
      padding: 16px 12px 8px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius-xl);
      box-shadow: var(--sombra-cartao);
    }
    .desenho {
      width: 100%;
      height: 240px;
    }
    .pontos {
      margin: 0;
      padding: 0 4px;
      list-style: none;
      font: var(--fonte-corpo-p);
      font-variant-numeric: tabular-nums;
    }
    .so-leitor {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
  `,
})
export class GraficoInvestimento {
  readonly pontos = input.required<readonly SeriesPoint[]>();

  protected readonly comGrafico = inject(NGX_ECHARTS_CONFIG, { optional: true }) !== null;

  protected readonly config: ZardChartConfig = {
    saldo: { label: t('Saldo'), color: 'var(--chart-1)' },
    aportado: { label: t('Total aportado'), color: 'var(--chart-3)' },
  };

  protected readonly series: ZardChartSeries[] = [
    { dataKey: 'saldo', type: 'line', strokeWidth: 3, symbolSize: 6, showSymbol: true },
    { dataKey: 'aportado', type: 'line', strokeWidth: 2, symbolSize: 4, showSymbol: false },
  ];

  protected readonly dados = computed(() =>
    this.pontos().map((p) => ({
      dia: diaMes(p.date),
      saldo: p.balanceCents / 100,
      aportado: p.investedCents / 100,
    })),
  );

  protected readonly brl = formatBrl;
  protected readonly dm = diaMes;
  protected readonly dica = (valor: number) => formatBrl(Math.round(valor * 100));
}
