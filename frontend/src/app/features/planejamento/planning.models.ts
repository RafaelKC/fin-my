import type { DayRule } from '../../shared/dia-regra/dia-regra-logic';
/** Tipos da grade do ano (007 contracts/api.md). */

export type PlanningKind = 'income' | 'expense';
/** Tipos de "Novo item": Entrada, Saída ou Crédito (gasto previsto num cartão, que conta na fatura). */
export type NovoItemKind = PlanningKind | 'card';
export type PlanningCellKind = PlanningKind | 'invoice' | 'card';

export interface PlanningCell {
  month: string;
  plannedCents: number;
  itemCount: number;
  allSettled: boolean;
  editable: boolean;
  entryId?: string | null;
}

export interface PlanningRow {
  kind: PlanningKind;
  key: string;
  description: string;
  latestWalletId?: string | null;
  latestDay?: number | null;
  /** Regra do dia tirada das datas da linha (#273); ausente = dia fixo. */
  latestDayRule?: DayRule;
  latestTagIds: string[];
  cells: PlanningCell[];
}

export interface InvoiceCell {
  month: string;
  plannedCents: number;
  totalCents: number;
  estimateCents?: number | null;
  editable: boolean;
  /** Itens de crédito que ainda contam (fatura não fechou); já somados em `plannedCents`. */
  plannedItemsCents?: number;
}

export interface InvoiceRow {
  creditCardId: string;
  creditCardName: string;
  archived: boolean;
  cells: InvoiceCell[];
}

/** Célula de crédito: itens na fatura que vence no mês (`active`: a fatura não fechou, então contam). */
export interface CardCell {
  month: string;
  plannedCents: number;
  itemCount: number;
  active: boolean;
  editable: boolean;
}

/** Linha de crédito: um cartão e uma descrição; conta na fatura do cartão, não como Saída. */
export interface CardRow {
  kind: 'card';
  key: string;
  creditCardId: string;
  creditCardName: string;
  archived: boolean;
  description: string;
  cells: CardCell[];
}

export interface PlanningTotalsMonth {
  month: string;
  incomeCents: number;
  expenseCents: number;
  resultCents: number;
  finalBalanceCents: number;
}

export interface PlanningTotals {
  months: PlanningTotalsMonth[];
}

/** `GET /years/{yyyy}/planning`. */
export interface PlanningGrid {
  year: number;
  today: string;
  incomeRows: PlanningRow[];
  expenseRows: PlanningRow[];
  invoiceRows: InvoiceRow[];
  /** Itens de crédito (ausente em respostas antigas). */
  cardRows?: CardRow[];
  totals: PlanningTotals;
}

/** Corpo de `PUT /years/{yyyy}/planning/cells` (research R3). */
export interface PlanningCellInput {
  kind: PlanningCellKind;
  description?: string;
  creditCardId?: string;
  month: string;
  value: string;
  walletId?: string | null;
  day?: number | null;
  dayRule?: DayRule;
}

export interface PlanningCellResult {
  row: PlanningRow | InvoiceRow | CardRow;
  totals: PlanningTotals;
  deletionBatchId?: string | null;
  /** No crédito: a fatura do cartão, cujo previsto mudou junto. */
  invoiceRow?: InvoiceRow | null;
}

/** Corpo de `POST /years/{yyyy}/planning/fill` (research R3). */
export interface PlanningFillInput {
  kind: PlanningCellKind;
  description?: string;
  creditCardId?: string;
  amount: string;
  months: string[];
  walletId?: string | null;
  day?: number | null;
  dayRule?: DayRule;
}

export interface PlanningFillResult {
  created: number;
  skipped: number;
  row: PlanningRow | InvoiceRow | CardRow;
  totals: PlanningTotals;
  invoiceRow?: InvoiceRow | null;
}

/** Lançamento de uma célula não editável (extensão `items` do 409 `planning.cell_not_editable`). */
export interface PlanningCellItem {
  id: string;
  description: string;
  amountCents: number;
  date: string;
  status: string;
  walletId: string;
}

export const CELULA_NAO_EDITAVEL = 'planning.cell_not_editable';

/** Linha candidata à cópia (`GET .../planning/copy-candidates`, US3.1). */
export interface CopyCandidateRow {
  key: string;
  kind: PlanningKind;
  description: string;
  settlementTagName?: string | null;
  cells: { month: string; plannedCents: number; itemCount: number }[];
}

export interface CopyEstimateCard {
  creditCardId: string;
  creditCardName: string;
  months: { month: string; estimateCents: number }[];
}

export interface CopyCandidates {
  rows: CopyCandidateRow[];
  estimates: CopyEstimateCard[];
}

/** Corpo de `POST .../planning/copy`. */
export interface PlanningCopyInput {
  rowKeys: string[];
  copyEstimates: boolean;
}

export interface PlanningCopyResult {
  created: number;
  skipped: number;
}
