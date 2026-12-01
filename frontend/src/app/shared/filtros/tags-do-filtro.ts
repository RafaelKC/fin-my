import { signal } from '@angular/core';
import { problemMessage } from '../../core/errors/problem-details';
import { Tag } from '../tag-picker/tag.models';
import { TagsService } from '../tag-picker/tags.service';

/**
 * Lista de tags (arquivadas incluídas) de um painel de filtros: pedida uma vez, ao abrir o painel
 * ou quando há tags na URL (para o nome nos chips); se falhar, pede de novo na próxima vez.
 */
export class TagsDoFiltro {
  readonly tags = signal<Tag[]>([]);
  readonly carregando = signal(false);
  readonly erro = signal<string | null>(null);
  private pedidas = false;

  constructor(private readonly api: TagsService) {}

  carregar(): void {
    if (this.pedidas) return;
    this.pedidas = true;
    this.carregando.set(true);
    this.erro.set(null);
    this.api.list('all').subscribe({
      next: (lista) => {
        this.tags.set(lista);
        this.carregando.set(false);
      },
      error: (error: unknown) => {
        this.pedidas = false;
        this.carregando.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }
}
