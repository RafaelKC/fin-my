import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { categoriaDe, TipoCategoria } from './categoria.models';
import { CategoriasService } from './categorias.service';
import { IconeCategoria } from './icones-categoria';

/** Bolinha com o ícone e a cor da categoria do lançamento (nula = a padrão do tipo). */
@Component({
  selector: 'app-categoria-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconeCategoria],
  template: `
    @if (categoria(); as c) {
      <span
        class="bolha"
        [style.--cor]="c.color"
        [attr.title]="c.name"
        [attr.aria-label]="c.name"
        role="img"
      >
        <app-icone-categoria [icone]="c.icon" [tamanho]="tamanho()" />
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .bolha {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: calc(var(--t) * 1px + 12px);
      height: calc(var(--t) * 1px + 12px);
      border-radius: 50%;
      color: var(--cor);
      background: color-mix(in srgb, var(--cor) 18%, transparent);
    }
  `,
  host: { '[style.--t]': 'tamanho()' },
})
export class CategoriaBadge {
  private readonly categorias = inject(CategoriasService);

  readonly categoryId = input<string | null | undefined>(null);
  readonly tipo = input<TipoCategoria>('expense');
  readonly tamanho = input(14);

  protected readonly categoria = computed(() =>
    categoriaDe(this.categorias.ativas() ?? [], this.categoryId(), this.tipo()),
  );

  constructor() {
    this.categorias.garantir();
  }
}
