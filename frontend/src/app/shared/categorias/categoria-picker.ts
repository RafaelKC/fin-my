import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { IconeCategoria } from './icones-categoria';
import { TipoCategoria } from './categoria.models';
import { CategoriasService } from './categorias.service';
import { TPipe } from '@/core/i18n';

/**
 * Escolha da categoria do lançamento: chips com ícone e cor, só do tipo do lançamento.
 * `id` nulo = a padrão do tipo ("Entrada" ou "Saída").
 */
@Component({
  selector: 'app-categoria-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, IconeCategoria],
  template: `
    <div class="chips" role="radiogroup" [attr.aria-label]="'Categoria' | t">
      @for (c of opcoes(); track c.id) {
        <button
          type="button"
          role="radio"
          class="chip"
          [class.escolhida]="escolhida()?.id === c.id"
          [attr.aria-checked]="escolhida()?.id === c.id"
          [style.--cor]="c.color"
          (click)="id.set(c.isDefault ? null : c.id)"
        >
          <app-icone-categoria [icone]="c.icon" [tamanho]="16" />
          <span>{{ c.name }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.3rem 0.65rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: transparent;
      color: var(--foreground);
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .chip app-icone-categoria {
      color: var(--cor);
    }
    .chip.escolhida {
      border-color: var(--cor);
      background: color-mix(in srgb, var(--cor) 16%, transparent);
    }
  `,
})
export class CategoriaPicker {
  private readonly categorias = inject(CategoriasService);

  readonly tipo = input.required<TipoCategoria>();
  readonly id = model<string | null>(null);

  protected readonly opcoes = computed(() =>
    (this.categorias.ativas() ?? []).filter((c) => c.kind === this.tipo()),
  );

  protected readonly escolhida = computed(
    () =>
      this.opcoes().find((c) => c.id === this.id()) ??
      this.opcoes().find((c) => c.isDefault) ??
      null,
  );

  constructor() {
    this.categorias.garantir();
  }
}
