import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { Categoria, CategoriaInput } from './categoria.models';

/** API de categorias (`/api/v1/categories`), com a lista ativa em cache para o seletor e as listas. */
@Injectable({ providedIn: 'root' })
export class CategoriasService {
  private readonly api = inject(ApiClient);
  private carregando = false;

  /** Categorias ativas (inclui as padrão). `null` até a primeira carga. */
  readonly ativas = signal<Categoria[] | null>(null);

  /** Carrega uma vez (ou de novo com `forcar`). */
  garantir(forcar = false): void {
    if ((this.ativas() !== null && !forcar) || this.carregando) return;
    this.carregando = true;
    this.api.get<Categoria[]>('/categories').subscribe({
      next: (lista) => {
        this.carregando = false;
        this.ativas.set(lista);
      },
      error: () => {
        this.carregando = false;
      },
    });
  }

  list(archived: 'false' | 'true' | 'all' = 'false'): Observable<Categoria[]> {
    return this.api.get<Categoria[]>(`/categories?archived=${archived}`);
  }

  create(input: CategoriaInput): Observable<Categoria> {
    return this.api.post<Categoria>('/categories', input).pipe(tap(() => this.garantir(true)));
  }

  update(id: string, input: CategoriaInput): Observable<Categoria> {
    return this.api.put<Categoria>(`/categories/${id}`, input).pipe(tap(() => this.garantir(true)));
  }

  remove(id: string): Observable<void> {
    return this.api.delete<void>(`/categories/${id}`).pipe(tap(() => this.garantir(true)));
  }

  archive(id: string, arquivar: boolean): Observable<Categoria> {
    return this.api
      .post<Categoria>(`/categories/${id}/${arquivar ? 'archive' : 'unarchive'}`)
      .pipe(tap(() => this.garantir(true)));
  }
}
