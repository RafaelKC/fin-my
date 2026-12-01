import type { CardPurchase } from '../../lancamento/card-purchase.models';
import type { InvoiceSummary } from '../card.models';

/** `InvoicePayment` do contrato. */
export interface InvoicePayment {
  id: string;
  creditCardId: string;
  dueMonth: string;
  walletId: string;
  amountCents: number;
  date: string;
  version: number;
}

/** Subtotal por Tag de acerto da fatura (FR-011); `tagId` nulo = "Sem tag de acerto". */
export interface SettlementSubtotal {
  tagId: string | null;
  cents: number;
}

/** Compra na fatura: com a data da compra original (a da parcela 1), que ordena a lista. */
export interface InvoicePurchase extends CardPurchase {
  /** Data da compra original; nas compras à vista e parcelamentos comuns, igual a `date`. */
  originalDate?: string | null;
}

/** Filtro de `GET .../invoices/{mes}`; ausente/vazio = sem aquele filtro. */
export interface InvoiceFilter {
  tagIds?: readonly string[];
  categoryIds?: readonly string[];
  /** `true` = só conferidas; `false` = só não conferidas. */
  reconciled?: boolean | null;
  /** `true` = só parcelas; `false` = só à vista. */
  installment?: boolean | null;
}

/** `Invoice` do contrato: resumo + conferido, compras, pagamentos e meses vizinhos. */
export interface Invoice extends InvoiceSummary {
  reconciledCents: number;
  canCarryOver: boolean;
  purchases: InvoicePurchase[];
  payments: InvoicePayment[];
  previousMonth: string;
  nextMonth: string;
  /** Só com filtro: Débitos − Créditos das compras listadas (004 research R6). */
  filteredTotalCents?: number | null;
  /** Bloco "Por pessoa": sempre soma o Total da fatura, com ou sem filtro (SC-004). */
  settlementSubtotals?: SettlementSubtotal[];
}

/** Corpo de `POST .../payments`; vazio = padrões (FR-017). */
export interface InvoicePaymentCreate {
  amount?: string;
  date?: string;
  walletId?: string;
}

/** Corpo de `PUT /invoice-payments/{id}`. */
export interface InvoicePaymentUpdate {
  amount: string;
  date: string;
  walletId: string;
  version: number;
}
