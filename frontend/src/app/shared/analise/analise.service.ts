import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { AnaliseCategorias } from './analise.models';

/** Gastos e recebidos por categoria (painel e visão avançada do mês). */
@Injectable({ providedIn: 'root' })
export class AnaliseService {
  private readonly api = inject(ApiClient);

  categorias(de: string, ate: string): Observable<AnaliseCategorias> {
    return this.api.get<AnaliseCategorias>(`/analysis/categories?from=${de}&to=${ate}`);
  }
}
