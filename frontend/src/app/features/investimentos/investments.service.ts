import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import {
  ConversionResult,
  FlowInput,
  Investment,
  InvestmentDetail,
  InvestmentInput,
  InvestmentList,
  MovementResult,
  MovementStatus,
  ValuationPreview,
} from './investment.models';

function periodo(from?: string | null, to?: string | null): string {
  const partes: string[] = [];
  if (from) partes.push(`from=${from}`);
  if (to) partes.push(`to=${to}`);
  return partes.join('&');
}

/** Acesso à API de investimentos e reservas (`/api/v1/investments`, issue #287). */
@Injectable({ providedIn: 'root' })
export class InvestmentsService {
  private readonly api = inject(ApiClient);

  list(
    archived: 'false' | 'true' | 'all' = 'false',
    from?: string,
    to?: string,
  ): Observable<InvestmentList> {
    const q = [`archived=${archived}`, periodo(from, to)].filter(Boolean).join('&');
    return this.api.get<InvestmentList>(`/investments?${q}`);
  }

  get(id: string, from?: string, to?: string): Observable<InvestmentDetail> {
    const q = periodo(from, to);
    return this.api.get<InvestmentDetail>(`/investments/${id}${q ? `?${q}` : ''}`);
  }

  create(input: InvestmentInput): Observable<Investment> {
    return this.api.post<Investment>('/investments', input);
  }

  update(id: string, input: InvestmentInput, version: number): Observable<Investment> {
    return this.api.put<Investment>(`/investments/${id}`, { ...input, version });
  }

  archive(id: string): Observable<Investment> {
    return this.api.post<Investment>(`/investments/${id}/archive`);
  }

  unarchive(id: string): Observable<Investment> {
    return this.api.post<Investment>(`/investments/${id}/unarchive`);
  }

  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/investments/${id}`);
  }

  contribute(id: string, input: FlowInput): Observable<MovementResult> {
    return this.api.post<MovementResult>(`/investments/${id}/contributions`, input);
  }

  withdraw(id: string, input: FlowInput): Observable<MovementResult> {
    return this.api.post<MovementResult>(`/investments/${id}/withdrawals`, input);
  }

  valuate(
    id: string,
    balance: string,
    date: string,
    notes?: string | null,
  ): Observable<MovementResult> {
    return this.api.post<MovementResult>(`/investments/${id}/valuations`, { balance, date, notes });
  }

  preview(
    id: string,
    balance: string,
    date: string,
    excludeMovementId?: string,
  ): Observable<ValuationPreview> {
    const q = [
      `balance=${encodeURIComponent(balance)}`,
      `date=${date}`,
      excludeMovementId ? `excludeMovementId=${excludeMovementId}` : '',
    ]
      .filter(Boolean)
      .join('&');
    return this.api.get<ValuationPreview>(`/investments/${id}/valuation-preview?${q}`);
  }

  updateMovement(
    id: string,
    movementId: string,
    body: {
      amount: string;
      date: string;
      walletId?: string | null;
      description?: string | null;
      notes?: string | null;
      version: number;
    },
  ): Observable<MovementResult> {
    return this.api.put<MovementResult>(`/investments/${id}/movements/${movementId}`, body);
  }

  setStatus(
    id: string,
    movementId: string,
    status: MovementStatus,
    version?: number,
  ): Observable<MovementResult> {
    return this.api.patch<MovementResult>(`/investments/${id}/movements/${movementId}/status`, {
      status,
      version,
    });
  }

  deleteMovement(id: string, movementId: string): Observable<unknown> {
    return this.api.delete<unknown>(`/investments/${id}/movements/${movementId}`);
  }

  convertEntry(id: string, entryId: string): Observable<ConversionResult> {
    return this.api.post<ConversionResult>(`/investments/${id}/convert-entry`, { entryId });
  }

  convertRecurrence(id: string, recurrenceId: string): Observable<ConversionResult> {
    return this.api.post<ConversionResult>(`/investments/${id}/convert-recurrence`, {
      recurrenceId,
    });
  }
}
