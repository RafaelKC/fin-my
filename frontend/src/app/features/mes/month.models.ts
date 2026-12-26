import type { CriadoVia } from '../../shared/selo-via-claude/selo-via-claude';
import type { InvoiceSummary } from '../cartoes/card.models';
import type { CardPurchase } from '../lancamento/card-purchase.models';
import { Entry } from '../lancamento/entry.models';

/** Coluna do resumo (`SummaryColumn` do contrato): Previsto ou Realizado. */
export interface SummaryColumn {
  /** Saldo final(M−1) + saldos iniciais de carteiras com data em M (research R4). */
  openingBalanceCents: number;
  walletsInitialBalanceCents: number;
  incomeCents: number;
  expenseCents: number;
  resultCents: number;
  transfersInCents: number;
  transfersOutCents: number;
  finalBalanceCents: number;
}

/** `Transfer` do contrato (contracts/openapi.yaml). */
export interface Transfer {
  id: string;
  fromWalletId: string;
  toWalletId: string;
  amountCents: number;
  date: string;
  description: string;
  notes?: string | null;
  createdAt: string;
  /** Canal que criou o lançamento (008 FR-008); ausente = app. */
  createdVia?: CriadoVia;
  version: number;
  /** Aporte/saque previsto (issue #287): só sai da carteira ao confirmar. Ausente = realizado. */
  status?: 'planned' | 'settled';
  recurrenceId?: string | null;
  /** Investimento de um dos lados (aporte ou saque com carteira). */
  investmentId?: string | null;
  investmentName?: string | null;
}

/**
 * `MonthInvoiceLine` do contrato (003 FR-021): fatura com vencimento no mês; Total, Pago e Restante
 * são da fatura inteira, `plannedCents`/`actualCents` já vêm no recorte do filtro de carteiras.
 */
export interface MonthInvoiceLine extends InvoiceSummary {
  creditCardName: string;
  /** Dia do último pagamento quando a fatura está Paga: é nesse dia que ela aparece no extrato. */
  paidOn?: string | null;
  plannedCents: number;
  actualCents: number;
}

/** Totais dos itens listados com filtro de tags (004 research R6). */
export interface FilterTotals {
  incomeCents: number;
  expenseCents: number;
  purchasesNetCents: number;
}

/** Tipo da linha do extrato: lançamento, transferência, fatura (no vencimento) ou compra (só com filtro de tags). */
export type TimelineKind = 'entry' | 'transfer' | 'invoice' | 'purchase';

/**
 * Linha do extrato do mês (`timeline`, issue #247), já em ordem. `refId` aponta para o item em
 * `entries`, `transfers`, `invoices` (id do cartão) ou `purchases`. Valores com sinal (positivo
 * entra); os saldos são o acumulado depois do item, `null` com filtro de tags.
 */
export interface MonthTimelineItem {
  kind: TimelineKind;
  refId: string;
  date: string;
  plannedCents: number;
  actualCents: number;
  plannedBalanceCents: number | null;
  actualBalanceCents: number | null;
}

/** `MonthView` do contrato: resposta de `GET /months/{month}`. */
export interface MonthView {
  month: string;
  /** Hoje em America/Sao_Paulo, segundo o servidor. */
  today: string;
  walletIds: string[] | null;
  planned: SummaryColumn;
  actual: SummaryColumn;
  entries: Entry[];
  transfers: Transfer[];
  /** Faturas com vencimento no mês (003 FR-021). */
  invoices?: MonthInvoiceLine[];
  pending: { count: number; toReceiveCents: number; toPayCents: number };
  /** Só com filtro de tags: compras das faturas do mês com essas tags (research R6). */
  purchases?: CardPurchase[];
  /** Só com filtro de tags; o resumo continua o do mês inteiro. */
  filterTotals?: FilterTotals | null;
  /** Extrato do mês: todos os itens acima numa lista só, com o saldo acumulado (issue #247). */
  timeline?: MonthTimelineItem[];
}
