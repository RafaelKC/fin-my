import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Icone } from '@/shared/ui/icone';
import { Categoria } from '../categorias/categoria.models';
import { CategoriasService } from '../categorias/categorias.service';
import { IconeCategoria } from '../categorias/icones-categoria';
import { ordenarPorUso } from '../tag-picker/tag-picker-logic';
import { Tag } from '../tag-picker/tag.models';
import { ESTILO_SECAO_FILTRO } from './estilo-secao';
import { OpcaoFiltro } from './filtros-logic';
import { TPipe, traduzivel } from '@/core/i18n';

/** Grupo de escolha única do painel de filtros ("Todas", "Previstas", "Realizadas"…). */
@Component({
  selector: 'app-filtro-opcoes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  styles: [':host { display: block; min-width: 0; }', ESTILO_SECAO_FILTRO],
  template: `
    <fieldset class="secao">
      <legend>{{ legenda() }}</legend>
      <div
        class="chips"
        role="radiogroup"
        [attr.aria-label]="legenda()"
        [attr.data-testid]="testid() || null"
      >
        @for (o of opcoes(); track o.testid) {
          <button
            type="button"
            role="radio"
            class="chip"
            [attr.data-testid]="o.testid"
            [attr.aria-checked]="valor() === o.valor"
            (click)="escolher.emit(o.valor)"
          >
            {{ o.rotulo | t }}
          </button>
        }
      </div>
    </fieldset>
  `,
})
export class FiltroOpcoes {
  readonly legenda = input.required<string>();
  readonly opcoes = input.required<readonly OpcaoFiltro[]>();
  readonly valor = input<string | null>(null);
  /** `data-testid` do grupo, quando os testes precisam dele. */
  readonly testid = input('');
  readonly escolher = output<string | null>();
}

/** Grupo "Categorias" (várias ao mesmo tempo): Saídas e/ou Entradas ativas, com o ícone de cada uma. */
@Component({
  selector: 'app-filtro-categorias',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, IconeCategoria],
  styles: [':host { display: block; min-width: 0; }', ESTILO_SECAO_FILTRO],
  template: `
    @if (grupos().length > 0) {
      <fieldset class="secao" data-testid="filtro-categorias">
        <legend>{{ 'Categorias' | t }}</legend>
        @for (grupo of grupos(); track grupo.id) {
          @if (grupos().length > 1) {
            <p class="subtitulo">{{ grupo.titulo | t }}</p>
          }
          <div class="chips">
            @for (c of grupo.itens; track c.id) {
              <button
                type="button"
                class="chip"
                data-testid="filtro-categoria"
                [attr.data-categoria]="c.name"
                [attr.aria-pressed]="selecionadas().includes(c.id)"
                (click)="alternar.emit(c)"
              >
                <span class="bolha" [style.--cor]="c.color" aria-hidden="true">
                  <app-icone-categoria [icone]="c.icon" [tamanho]="12" />
                </span>
                {{ c.name }}
              </button>
            }
          </div>
        }
      </fieldset>
    }
  `,
})
export class FiltroCategorias {
  private readonly api = inject(CategoriasService);

  readonly selecionadas = input<readonly string[]>([]);
  /** Tipos de categoria que fazem sentido na tela (compras no cartão só têm categorias de Saída). */
  readonly tipos = input<readonly ('expense' | 'income')[]>(['expense', 'income']);
  readonly alternar = output<Categoria>();

  protected readonly grupos = computed(() => {
    const ativas = this.api.ativas() ?? [];
    return [
      { id: 'expense' as const, titulo: traduzivel('Saídas') },
      { id: 'income' as const, titulo: traduzivel('Entradas') },
    ]
      .filter((g) => this.tipos().includes(g.id))
      .map((g) => ({ ...g, itens: ativas.filter((c) => c.kind === g.id) }))
      .filter((g) => g.itens.length > 0);
  });

  constructor() {
    this.api.garantir();
  }
}

/** Grupo "Tags" (várias ao mesmo tempo), por uso; as arquivadas só aparecem se já escolhidas. */
@Component({
  selector: 'app-filtro-tags',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, Icone],
  styles: [':host { display: block; min-width: 0; }', ESTILO_SECAO_FILTRO],
  template: `
    <fieldset class="secao" data-testid="filtro-tags">
      <legend>{{ 'Tags' | t }}</legend>
      @if (carregando()) {
        <p class="ajuda" role="status">{{ 'Carregando tags…' | t }}</p>
      } @else if (erro(); as mensagem) {
        <p class="erro" role="alert" data-testid="erro-filtro-tags">{{ mensagem | t }}</p>
      } @else if (doPainel().length === 0) {
        <p class="ajuda" data-testid="filtro-tags-vazio">{{ 'Você ainda não tem tags.' | t }}</p>
      } @else {
        <div class="chips">
          @for (t of doPainel(); track t.id) {
            <button
              type="button"
              class="chip"
              data-testid="filtro-tag"
              [attr.data-tag]="t.name"
              [attr.aria-pressed]="selecionadas().includes(t.id)"
              (click)="alternar.emit(t)"
            >
              <span class="cor" [style.background]="t.color" aria-hidden="true"></span>
              @if (t.isSettlement) {
                <app-icone nome="person" tamanho="1rem" />
              }
              {{ t.name }}
              @if (t.archived) {
                <small>{{ '(arquivada)' | t }}</small>
              }
            </button>
          }
        </div>
      }
    </fieldset>
  `,
})
export class FiltroTags {
  readonly tags = input<readonly Tag[]>([]);
  readonly selecionadas = input<readonly string[]>([]);
  readonly carregando = input(false);
  readonly erro = input<string | null>(null);
  readonly alternar = output<Tag>();

  protected readonly doPainel = computed(() =>
    ordenarPorUso([...this.tags()]).filter(
      (t) => !t.archived || this.selecionadas().includes(t.id),
    ),
  );
}
