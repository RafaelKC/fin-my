import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { NGX_ECHARTS_CONFIG } from 'ngx-echarts';
import { BrlPipe, formatBrl, monthShortLabel } from '../../core/money';
import { IconeCategoria } from '../categorias/icones-categoria';
import { TPipe, t } from '@/core/i18n';
import {
  ZardChartImports,
  type ZardChartConfig,
  type ZardChartSeries,
} from '@/shared/components/chart';
import {
  COR_OUTRAS,
  LeituraAnalise,
  OrigemAnalise,
  TipoAnalise,
  cartaoEDebito,
  compararComMedia,
  porCategoria,
  seriesPorMes,
  somar,
  itensFiltrados,
} from './analise-logic';
import { AnaliseCategorias } from './analise.models';

/**
 * Gastos e recebidos por categoria (#275, #274): rosca e ranking das categorias, gasto no cartão ×
 * débito (sem o pagamento da fatura), e, com vários meses, barras empilhadas por mês; com um mês e
 * `comparar`, a comparação com a média dos 3 meses anteriores. Não chama a API: recebe a resposta.
 */
@Component({
  selector: 'app-analise-categorias',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, IconeCategoria, ...ZardChartImports],
  templateUrl: './analise-categorias.html',
  styleUrl: './analise-categorias.scss',
})
export class AnaliseCategoriasComponent {
  /** Resposta de `GET /analysis/categories`; `null` enquanto carrega. */
  readonly dados = input<AnaliseCategorias | null>(null);
  /** Meses mostrados (`AAAA-MM`): os 12 do ano no painel, um só na visão do mês. */
  readonly meses = input.required<readonly string[]>();
  readonly leitura = input<LeituraAnalise>('planned');
  /** Só com um mês: compara cada categoria com a média dos 3 meses anteriores (precisam vir em `dados`). */
  readonly comparar = input(false);

  protected readonly tipo = signal<TipoAnalise>('expense');
  protected readonly origem = signal<OrigemAnalise>('todas');

  /** Gráficos só com o ECharts configurado (nos testes de unidade ele não está). */
  protected readonly comGrafico = inject(NGX_ECHARTS_CONFIG, { optional: true }) !== null;

  private readonly filtro = computed(() => ({
    tipo: this.tipo(),
    origem: this.tipo() === 'income' ? ('todas' as const) : this.origem(),
    leitura: this.leitura(),
    meses: this.meses(),
  }));

  protected readonly fatias = computed(() => {
    const d = this.dados();
    return d === null ? [] : porCategoria(d, this.filtro());
  });
  protected readonly total = computed(() => {
    const d = this.dados();
    return d === null ? 0 : somar(itensFiltrados(d, this.filtro()), this.leitura());
  });
  protected readonly maiorFatia = computed(() => Math.max(1, ...this.fatias().map((f) => f.cents)));
  protected readonly origens = computed(() => {
    const d = this.dados();
    return d === null
      ? { cartaoCents: 0, debitoCents: 0 }
      : cartaoEDebito(d, { leitura: this.leitura(), meses: this.meses() });
  });

  protected readonly dadosRosca = computed(() =>
    this.fatias()
      .filter((f) => f.cents > 0)
      .map((f) => ({
        categoria: f.categoria.name,
        valor: f.cents / 100,
        fill: f.categoria.color || COR_OUTRAS,
      })),
  );
  protected readonly seriesRosca: ZardChartSeries[] = [{ dataKey: 'valor', type: 'pie' }];
  protected readonly configRosca: ZardChartConfig = { valor: { label: t('Valor') } };

  /** Barras empilhadas por mês (5 maiores categorias + Outras), só com mais de um mês. */
  private readonly series = computed(() => {
    const d = this.dados();
    return d === null || this.meses().length < 2
      ? []
      : seriesPorMes(d, this.filtro(), this.meses(), 5, t('Outras'));
  });
  protected readonly configMeses = computed<ZardChartConfig>(() =>
    Object.fromEntries(this.series().map((s) => [s.chave, { label: s.nome, color: s.cor }])),
  );
  protected readonly seriesMeses = computed<ZardChartSeries[]>(() =>
    this.series().map((s) => ({ dataKey: s.chave, type: 'bar', stack: 'total' })),
  );
  protected readonly dadosMeses = computed(() =>
    this.meses().map((mes, i) => ({
      mes: monthShortLabel(mes).slice(0, 3),
      ...Object.fromEntries(this.series().map((s) => [s.chave, s.valores[i] / 100])),
    })),
  );

  /** Cartão × débito por mês (gasto), só com mais de um mês. */
  protected readonly configOrigem: ZardChartConfig = {
    cartao: { label: t('Cartão de crédito'), color: 'var(--chart-1)' },
    debito: { label: t('Débito (carteiras)'), color: 'var(--chart-2)' },
  };
  protected readonly seriesOrigem: ZardChartSeries[] = [
    { dataKey: 'cartao', type: 'bar', stack: 'origem' },
    { dataKey: 'debito', type: 'bar', stack: 'origem' },
  ];
  protected readonly dadosOrigem = computed(() => {
    const d = this.dados();
    if (d === null || this.meses().length < 2) return [];
    return this.meses().map((mes) => {
      const o = cartaoEDebito(d, { leitura: this.leitura(), meses: [mes] });
      return {
        mes: monthShortLabel(mes).slice(0, 3),
        cartao: o.cartaoCents / 100,
        debito: o.debitoCents / 100,
      };
    });
  });

  protected readonly comparacao = computed(() => {
    const d = this.dados();
    const meses = this.meses();
    if (d === null || !this.comparar() || meses.length !== 1) return [];
    const { tipo, origem, leitura } = this.filtro();
    return compararComMedia(d, { tipo, origem, leitura }, meses[0], 3).slice(0, 8);
  });

  protected readonly dica = (valor: number) => formatBrl(Math.round(valor * 100));
  protected readonly abs = Math.abs;

  protected escolherTipo(tipo: TipoAnalise): void {
    this.tipo.set(tipo);
  }

  protected escolherOrigem(origem: OrigemAnalise): void {
    this.origem.set(origem);
  }
}
