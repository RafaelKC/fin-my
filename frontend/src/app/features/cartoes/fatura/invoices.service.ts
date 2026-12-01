import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { DeletionResult } from '../../lancamento/entry.models';
import {
  Invoice,
  InvoicePayment,
  InvoicePaymentCreate,
  InvoiceFilter,
  InvoicePaymentUpdate,
} from './invoice.models';

/** Acesso à API de faturas e pagamentos (contracts/openapi.yaml). */
@Injectable({ providedIn: 'root' })
export class InvoicesService {
  private readonly api = inject(ApiClient);

  /**
   * Fatura do cartão no mês. Uma lista é o filtro de tags (004 FR-004); o objeto junta tags,
   * categorias, conferida e parcelada. Vazio = sem filtro.
   */
  get(
    cardId: string,
    month: string,
    filtro: readonly string[] | InvoiceFilter = {},
  ): Observable<Invoice> {
    const f: InvoiceFilter = Array.isArray(filtro) ? { tagIds: filtro } : (filtro as InvoiceFilter);
    const lista = (ids: readonly string[] | undefined) =>
      ids && ids.length > 0 ? ids.map(encodeURIComponent).join(',') : null;
    const partes = [
      ['tagIds', lista(f.tagIds)],
      ['categoryIds', lista(f.categoryIds)],
      [
        'reconciled',
        f.reconciled === undefined || f.reconciled === null ? null : `${f.reconciled}`,
      ],
      [
        'installment',
        f.installment === undefined || f.installment === null ? null : `${f.installment}`,
      ],
    ]
      .filter(([, valor]) => valor !== null)
      .map(([nome, valor]) => `${nome}=${valor}`);
    const query = partes.length > 0 ? `?${partes.join('&')}` : '';
    return this.api.get<Invoice>(`/credit-cards/${cardId}/invoices/${month}${query}`);
  }

  /** `idempotencyKey`: uma por tentativa de pagamento (corpo vazio = padrões). */
  pay(
    cardId: string,
    month: string,
    corpo: InvoicePaymentCreate,
    idempotencyKey: string,
  ): Observable<Invoice> {
    return this.api.post<Invoice>(`/credit-cards/${cardId}/invoices/${month}/payments`, corpo, {
      'Idempotency-Key': idempotencyKey,
    });
  }

  /** Desmarcar a caixinha: exclui todos os pagamentos da fatura (FR-019). */
  deletePayments(cardId: string, month: string): Observable<DeletionResult> {
    return this.api.delete<DeletionResult>(`/credit-cards/${cardId}/invoices/${month}/payments`);
  }

  /** 007 FR-009: define a estimativa da fatura; `null` remove. */
  setEstimate(cardId: string, month: string, amount: string | null): Observable<Invoice> {
    return this.api.put<Invoice>(`/credit-cards/${cardId}/invoices/${month}/estimate`, {
      amount,
    });
  }

  /** FR-020: leva o restante para a próxima fatura. */
  carryOver(cardId: string, month: string): Observable<Invoice> {
    return this.api.post<Invoice>(`/credit-cards/${cardId}/invoices/${month}/carry-over`);
  }

  updatePayment(id: string, corpo: InvoicePaymentUpdate): Observable<InvoicePayment> {
    return this.api.put<InvoicePayment>(`/invoice-payments/${id}`, corpo);
  }

  deletePayment(id: string): Observable<DeletionResult> {
    return this.api.delete<DeletionResult>(`/invoice-payments/${id}`);
  }
}
