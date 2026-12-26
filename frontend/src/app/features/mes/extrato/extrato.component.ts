import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icone } from '@/shared/ui/icone';
import { BrlPipe, formatBrl } from '../../../core/money';
import { problemMessage } from '../../../core/errors/problem-details';
import type { MonthReading } from '../../../core/prefs/device-prefs.service';
import { CategoriaBadge } from '../../../shared/categorias/categoria-badge';
import { SeloRecorrencia } from '../../../shared/selo-recorrencia/selo-recorrencia';
import { SeloViaClaude } from '../../../shared/selo-via-claude/selo-via-claude';
import type { CreditCardOverview, InvoiceStatus } from '../../cartoes/card.models';
import { InvoicesService } from '../../cartoes/fatura/invoices.service';
import type { Wallet } from '../../carteiras/wallet.models';
import type { CardPurchase } from '../../lancamento/card-purchase.models';
import type { Entry } from '../../lancamento/entry.models';
import { FiltroSituacao, estaAtrasada, formatarData, maisRecentesPrimeiro } from '../mes-logic';
import type { MonthInvoiceLine, MonthView, Transfer } from '../month.models';
import {
  DiaExtrato,
  FiltroTipo,
  LinhaExtrato,
  agruparPorDia,
  foraDaLeitura,
  linhasDoExtrato,
  rotuloDia,
  valorDaLinha,
} from './extrato-logic';
import { TPipe, t, traduzivel } from '@/core/i18n';

const ROTULO_SITUACAO_FATURA: Record<InvoiceStatus, string> = {
  no_amount_due: traduzivel('Sem valor a pagar'),
  paid: traduzivel('Paga'),
  open: traduzivel('Aberta'),
  closed: traduzivel('Fechada'),
  overdue: traduzivel('Vencida'),
};

/** Compras de uma fatura aberta no extrato: carregando, carregadas ou com erro. */
type ComprasDaFatura =
  | { estado: 'carregando' }
  | { estado: 'pronto'; compras: CardPurchase[] }
  | { estado: 'erro'; mensagem: string };

/**
 * Extrato do mês (issue #247): o `timeline` da visão do mês agrupado por dia, com subtotal do dia e
 * saldo acumulado (Previsto ou Realizado, calculados no servidor). Entrada em verde, saída em
 * vermelho, transferência neutra e fatura com o ícone do cartão, que abre as compras ali mesmo.
 * As ações (situação, pagar fatura, editar) ficam com a página, que recarrega a visão.
 */
@Component({
  selector: 'app-mes-extrato',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, Icone, CategoriaBadge, SeloViaClaude, SeloRecorrencia],
  templateUrl: './extrato.component.html',
  styleUrl: './extrato.component.scss',
})
export class ExtratoComponent {
  private readonly invoicesApi = inject(InvoicesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly visao = input.required<MonthView>();
  readonly tipo = input<FiltroTipo>(null);
  readonly situacao = input<FiltroSituacao>(null);
  readonly leitura = input<MonthReading>('planned');
  readonly carteiras = input<Wallet[]>([]);
  readonly cartoes = input<CreditCardOverview[]>([]);
  readonly carteirasSelecionadas = input<string[]>([]);
  readonly alterandoId = input<string | null>(null);

  readonly leituraChange = output<MonthReading>();
  readonly alternarSituacao = output<Entry>();
  readonly editar = output<Entry>();
  readonly alternarFatura = output<MonthInvoiceLine>();
  readonly abrirFatura = output<MonthInvoiceLine>();
  readonly editarCompra = output<CardPurchase>();

  /** Faturas abertas no extrato (chave `cartão|mês`) e as compras já buscadas. */
  protected readonly abertas = signal<ReadonlySet<string>>(new Set());
  protected readonly compras = signal<ReadonlyMap<string, ComprasDaFatura>>(new Map());

  private readonly linhas = computed(() => linhasDoExtrato(this.visao()));
  protected readonly dias = computed<DiaExtrato[]>(() =>
    agruparPorDia(this.linhas(), this.tipo(), this.situacao(), this.leitura()),
  );
  /** Com filtro de tags o servidor não manda saldo (a lista não é o mês inteiro). */
  protected readonly comSaldo = computed(() =>
    this.linhas().some((l) => l.item.plannedBalanceCents !== null),
  );
  protected readonly saldoInicial = computed(() => {
    const v = this.visao();
    return this.leitura() === 'planned'
      ? v.planned.openingBalanceCents
      : v.actual.openingBalanceCents;
  });
  protected readonly saldoFinal = computed(() => {
    const v = this.visao();
    return this.leitura() === 'planned' ? v.planned.finalBalanceCents : v.actual.finalBalanceCents;
  });

  private readonly porCarteira = computed(() => new Map(this.carteiras().map((w) => [w.id, w])));
  private readonly porCartao = computed(() => new Map(this.cartoes().map((c) => [c.id, c])));

  constructor() {
    // Visão recarregada (ex.: compra editada): as compras das faturas abertas são buscadas de novo.
    effect(() => {
      this.visao();
      untracked(() => {
        this.compras.set(new Map());
        for (const chave of this.abertas()) {
          const fatura = this.linhas().find(
            (l) => l.tipo === 'invoice' && this.chaveFatura(l.fatura) === chave,
          );
          if (fatura?.tipo === 'invoice') this.buscarCompras(fatura.fatura);
        }
      });
    });
  }

  protected rotuloDia(data: string): string {
    return rotuloDia(data);
  }

  protected data(data: string): string {
    return formatarData(data);
  }

  protected valor(linha: LinhaExtrato): number {
    return valorDaLinha(linha, this.leitura());
  }

  protected fora(linha: LinhaExtrato): boolean {
    return foraDaLeitura(linha, this.leitura());
  }

  protected nomeCarteira(id: string): string {
    return this.porCarteira().get(id)?.name ?? '';
  }

  /** Lado da transferência: a carteira, ou o investimento do aporte/saque (que não está entre as carteiras). */
  protected ladoTransferencia(t: Transfer, id: string): string {
    return id === t.investmentId ? (t.investmentName ?? '') : this.nomeCarteira(id);
  }

  protected corCarteira(id: string): string {
    return this.porCarteira().get(id)?.color ?? 'transparent';
  }

  protected nomeCartao(id: string): string {
    return this.porCartao().get(id)?.name ?? '';
  }

  protected corCartao(id: string): string {
    return this.porCartao().get(id)?.color ?? 'transparent';
  }

  protected carteiraDaFatura(f: MonthInvoiceLine): string {
    const id = this.porCartao().get(f.creditCardId)?.paymentWalletId;
    return id === undefined ? '' : this.nomeCarteira(id);
  }

  protected rotuloFatura(f: MonthInvoiceLine): string {
    return t(ROTULO_SITUACAO_FATURA[f.status]);
  }

  protected faturaPaga(f: MonthInvoiceLine): boolean {
    return f.status === 'paid';
  }

  protected faturaSemAcao(f: MonthInvoiceLine): boolean {
    return !this.faturaPaga(f) && f.remainingCents <= 0;
  }

  protected textoEstimativa(f: MonthInvoiceLine): string {
    return f.estimateActive
      ? t('Previsto {previsto} — lançado {lancado}', {
          previsto: formatBrl(f.plannedCents),
          lancado: formatBrl(f.totalCents),
        })
      : t('Estimado {valor}', { valor: formatBrl(f.estimateCents ?? 0) });
  }

  protected atrasada(entry: Entry): boolean {
    return estaAtrasada(entry, this.visao().today);
  }

  protected rotuloSituacao(entry: Entry): string {
    if (entry.status === 'planned') return t('Prevista');
    return entry.kind === 'income' ? t('Recebida') : traduzivel('Paga');
  }

  protected rotuloRealizada(entry: Entry): string {
    return entry.kind === 'income' ? t('Recebida') : traduzivel('Paga');
  }

  /** Com uma carteira filtrada a transferência é "enviada" ou "recebida"; senão, só "Transferência". */
  protected rotuloTransferencia(transf: Transfer): string {
    if (transf.investmentId)
      return transf.toWalletId === transf.investmentId ? t('Aporte') : t('Saque');
    const selecionadas = this.carteirasSelecionadas();
    if (selecionadas.length !== 1) return t('Transferência');
    return transf.fromWalletId === selecionadas[0]
      ? t('Transferência enviada')
      : t('Transferência recebida');
  }

  protected chaveFatura(f: MonthInvoiceLine): string {
    return `${f.creditCardId}|${f.dueMonth}`;
  }

  protected idFatura(f: MonthInvoiceLine): string {
    return `fatura-${f.creditCardId}-${f.dueMonth}`;
  }

  protected aberta(f: MonthInvoiceLine): boolean {
    return this.abertas().has(this.chaveFatura(f));
  }

  protected comprasProntas(f: MonthInvoiceLine): CardPurchase[] | null {
    const atual = this.compras().get(this.chaveFatura(f));
    return atual?.estado === 'pronto' ? atual.compras : null;
  }

  protected erroCompras(f: MonthInvoiceLine): string | null {
    const atual = this.compras().get(this.chaveFatura(f));
    return atual?.estado === 'erro' ? atual.mensagem : null;
  }

  protected valorCompra(c: CardPurchase): number {
    return c.nature === 'credit' ? Math.abs(c.amountCents) : -Math.abs(c.amountCents);
  }

  protected alternarCompras(f: MonthInvoiceLine): void {
    const chave = this.chaveFatura(f);
    const abertas = new Set(this.abertas());
    if (abertas.delete(chave)) {
      this.abertas.set(abertas);
      return;
    }
    abertas.add(chave);
    this.abertas.set(abertas);
    const atual = this.compras().get(chave);
    if (atual === undefined || atual.estado === 'erro') this.buscarCompras(f);
  }

  private buscarCompras(f: MonthInvoiceLine): void {
    const chave = this.chaveFatura(f);
    this.definirCompras(chave, { estado: 'carregando' });
    this.invoicesApi
      .get(f.creditCardId, f.dueMonth)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (fatura) =>
          this.definirCompras(chave, {
            estado: 'pronto',
            compras: maisRecentesPrimeiro(fatura.purchases),
          }),
        error: (error: unknown) =>
          this.definirCompras(chave, { estado: 'erro', mensagem: problemMessage(error) }),
      });
  }

  private definirCompras(chave: string, valor: ComprasDaFatura): void {
    const mapa = new Map(this.compras());
    mapa.set(chave, valor);
    this.compras.set(mapa);
  }
}
