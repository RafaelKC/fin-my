import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Categoria } from '../../../shared/categorias/categoria.models';
import { CategoriasService } from '../../../shared/categorias/categorias.service';
import { ChipFiltro, OpcaoFiltro, alternarId } from '../../../shared/filtros/filtros-logic';
import { PainelFiltros } from '../../../shared/filtros/painel-filtros';
import { FiltroCategorias, FiltroOpcoes, FiltroTags } from '../../../shared/filtros/secoes-filtro';
import { TagsDoFiltro } from '../../../shared/filtros/tags-do-filtro';
import { Tag } from '../../../shared/tag-picker/tag.models';
import { TagsService } from '../../../shared/tag-picker/tags.service';
import {
  FiltroCompra,
  FiltroConferida,
  FiltrosFatura,
  ROTULO_COMPRA,
  ROTULO_CONFERIDA,
  SEM_FILTROS_FATURA,
  chipsFatura,
  contarFiltrosFatura,
  semChipFatura,
} from './filtros-fatura-logic';
import { traduzivel } from '@/core/i18n';

const OPCOES_CONFERIDA: readonly OpcaoFiltro[] = [
  { valor: null, rotulo: traduzivel('Todas'), testid: 'filtro-conferida-todas' },
  { valor: 'sim', rotulo: ROTULO_CONFERIDA.sim, testid: 'filtro-conferida-sim' },
  { valor: 'nao', rotulo: ROTULO_CONFERIDA.nao, testid: 'filtro-conferida-nao' },
];

const OPCOES_COMPRA: readonly OpcaoFiltro[] = [
  { valor: null, rotulo: traduzivel('Todas'), testid: 'filtro-compra-todas' },
  { valor: 'avista', rotulo: ROTULO_COMPRA.avista, testid: 'filtro-compra-avista' },
  { valor: 'parcelada', rotulo: ROTULO_COMPRA.parcelada, testid: 'filtro-compra-parcelada' },
];

/**
 * Filtros da fatura, no mesmo painel da visão do mês: conferida, parcelada ou à vista, categorias
 * (de Saída) e tags (a pessoa da Tag de acerto também é tag). Os ligados viram chips removíveis.
 */
@Component({
  selector: 'app-filtros-fatura',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PainelFiltros, FiltroOpcoes, FiltroCategorias, FiltroTags],
  styles: [':host { display: block; min-width: 0; }'],
  template: `
    <app-painel-filtros
      nome="filtros-fatura"
      [chips]="chips()"
      [quantos]="quantos()"
      [quantosNoRascunho]="quantosNoRascunho()"
      (aoAbrir)="abrir()"
      (aplicar)="filtrosChange.emit(rascunho())"
      (limparRascunho)="rascunho.set(semFiltros)"
      (remover)="remover($event)"
      (limparTudo)="filtrosChange.emit(semFiltros)"
    >
      <app-filtro-opcoes
        legenda="Conferência"
        [opcoes]="opcoesConferida"
        [valor]="rascunho().conferida"
        (escolher)="escolherConferida($any($event))"
      />
      <app-filtro-opcoes
        legenda="Compra"
        [opcoes]="opcoesCompra"
        [valor]="rascunho().compra"
        (escolher)="escolherCompra($any($event))"
      />
      <app-filtro-categorias
        [tipos]="['expense']"
        [selecionadas]="rascunho().categorias"
        (alternar)="alternarCategoria($event)"
      />
      <app-filtro-tags
        [tags]="tagsFiltro.tags()"
        [carregando]="tagsFiltro.carregando()"
        [erro]="tagsFiltro.erro()"
        [selecionadas]="rascunho().tags"
        (alternar)="alternarTag($event)"
      />
    </app-painel-filtros>
  `,
})
export class FiltrosFaturaComponent {
  private readonly categoriasApi = inject(CategoriasService);
  protected readonly tagsFiltro = new TagsDoFiltro(inject(TagsService));

  readonly filtros = input.required<FiltrosFatura>();
  readonly filtrosChange = output<FiltrosFatura>();

  protected readonly semFiltros = SEM_FILTROS_FATURA;
  protected readonly opcoesConferida = OPCOES_CONFERIDA;
  protected readonly opcoesCompra = OPCOES_COMPRA;
  protected readonly rascunho = signal<FiltrosFatura>(SEM_FILTROS_FATURA);

  protected readonly quantos = computed(() => contarFiltrosFatura(this.filtros()));
  protected readonly quantosNoRascunho = computed(() => contarFiltrosFatura(this.rascunho()));

  protected readonly chips = computed(() => {
    const tags = new Map(this.tagsFiltro.tags().map((t) => [t.id, t]));
    const categorias = new Map((this.categoriasApi.ativas() ?? []).map((c) => [c.id, c]));
    const comNome = (x: { name: string; color: string } | undefined) =>
      x === undefined ? undefined : { nome: x.name, cor: x.color };
    return chipsFatura(this.filtros(), {
      tag: (id) => comNome(tags.get(id)),
      categoria: (id) => comNome(categorias.get(id)),
    });
  });

  constructor() {
    this.categoriasApi.garantir();
    // Com tags na URL, o nome delas aparece nos chips: a lista é pedida uma vez.
    effect(() => {
      if (this.filtros().tags.length > 0) untracked(() => this.tagsFiltro.carregar());
    });
  }

  protected abrir(): void {
    this.rascunho.set(this.filtros());
    this.tagsFiltro.carregar();
  }

  protected remover(chip: ChipFiltro): void {
    this.filtrosChange.emit(semChipFatura(this.filtros(), chip));
  }

  protected escolherConferida(conferida: FiltroConferida): void {
    this.rascunho.update((f) => ({ ...f, conferida }));
  }

  protected escolherCompra(compra: FiltroCompra): void {
    this.rascunho.update((f) => ({ ...f, compra }));
  }

  protected alternarCategoria(c: Categoria): void {
    this.rascunho.update((f) => ({ ...f, categorias: alternarId(f.categorias, c.id) }));
  }

  protected alternarTag(t: Tag): void {
    this.rascunho.update((f) => ({ ...f, tags: alternarId(f.tags, t.id) }));
  }
}
