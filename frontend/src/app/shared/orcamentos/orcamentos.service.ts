import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';

/** Uso do orçamento: `ok`, `warning` (a partir de 80%) ou `over` (passou). */
export type NivelOrcamento = 'ok' | 'warning' | 'over';

/** Orçamento de uma categoria de Saída no mês (`GET /budgets/{month}`). */
export interface LinhaOrcamento {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  budgetCents: number;
  /** Gasto Previsto do mês (Saídas + compras no cartão pela fatura). */
  spentCents: number;
  settledCents: number;
  percent: number;
  level: NivelOrcamento;
}

export interface Orcamentos {
  month: string;
  lines: LinhaOrcamento[];
}

@Injectable({ providedIn: 'root' })
export class OrcamentosService {
  private readonly api = inject(ApiClient);

  doMes(mes: string): Observable<Orcamentos> {
    return this.api.get<Orcamentos>(`/budgets/${mes}`);
  }

  /** `amount` como no lançamento ("800,00"); vazio tira o orçamento. */
  definir(categoryId: string, amount: string): Observable<void> {
    return this.api.put<void>(`/budgets/categories/${categoryId}`, { amount });
  }
}
