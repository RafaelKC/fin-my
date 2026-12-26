import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';

export interface ColunaResumo {
  incomeCents: number;
  expenseCents: number;
  resultCents: number;
  finalBalanceCents: number;
}

export interface GastoFechamento {
  description: string;
  amountCents: number;
  date: string;
  categoryId: string | null;
  walletId: string | null;
  creditCardId: string | null;
}

export interface CategoriaFechamento {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  cents: number;
}

export interface DividaFechamento {
  tagId: string;
  tagName: string;
  tagColor: string;
  accumulatedCents: number;
}

/** `GET /months/{month}/closing`: "Fechamento do mês". */
export interface Fechamento {
  month: string;
  today: string;
  planned: ColunaResumo;
  actual: ColunaResumo;
  previousActual: ColunaResumo;
  topExpenses: GastoFechamento[];
  topCategories: CategoriaFechamento[];
  pending: { count: number; toReceiveCents: number; toPayCents: number };
  debts: DividaFechamento[];
}

@Injectable({ providedIn: 'root' })
export class FechamentoService {
  private readonly api = inject(ApiClient);

  doMes(mes: string): Observable<Fechamento> {
    return this.api.get<Fechamento>(`/months/${mes}/closing`);
  }
}

/** Variação em % do mês anterior para o atual (arredondada); `null` sem base (anterior zero). */
export function variacao(atual: number, anterior: number): number | null {
  if (anterior === 0) return null;
  return Math.round(((atual - anterior) / Math.abs(anterior)) * 100);
}
