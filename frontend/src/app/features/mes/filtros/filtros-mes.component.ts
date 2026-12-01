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
import { ESTILO_SECAO_FILTRO } from '../../../shared/filtros/estilo-secao';
import { ChipFiltro as ChipBase, OpcaoFiltro } from '../../../shared/filtros/filtros-logic';
import { PainelFiltros } from '../../../shared/filtros/painel-filtros';
import { FiltroCategorias, FiltroOpcoes, FiltroTags } from '../../../shared/filtros/secoes-filtro';
import { TagsDoFiltro } from '../../../shared/filtros/tags-do-filtro';
import { Tag } from '../../../shared/tag-picker/tag.models';
import { TagsService } from '../../../shared/tag-picker/tags.service';
import type { Wallet } from '../../carteiras/wallet.models';
import type { FiltroSituacao } from '../mes-logic';
import { FiltroTipo, TIPOS_EXTRATO, TipoExtrato } from '../extrato/extrato-logic';
import {
  ChipFiltro,
  FiltrosMes,
  SEM_FILTROS,
  alternarId,
  chipsAtivos,
  contarFiltros,
  semChip,
} from './filtros-mes-logic';
import { TPipe, traduzivel } from '@/core/i18n';

const OPCOES_SITUACAO: readonly OpcaoFiltro[] = [
  { valor: null, rotulo: traduzivel('Todas'), testid: 'filtro-situacao-todas' },
  { valor: 'planned', rotulo: traduzivel('Previstas'), testid: 'filtro-situacao-planned' },
  { valor: 'settled', rotulo: traduzivel('Realizadas'), testid: 'filtro-situacao-settled' },
];

/**
 * Filtros da visão do mês (no painel compartilhado `app-painel-filtros`): carteiras, situação,
 * tipo (só no extrato), categorias e tags. Os filtros ligados aparecem como chips removíveis.
 */
@Component({
  selector: 'app-filtros-mes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, PainelFiltros, FiltroOpcoes, FiltroCategorias, FiltroTags],
  templateUrl: './filtros-mes.component.html',
  styleUrl: './filtros-mes.component.scss',
  styles: [ESTILO_SECAO_FILTRO],
})
export class FiltrosMesComponent {
  private readonly categoriasApi = inject(CategoriasService);
  protected readonly tagsFiltro = new TagsDoFiltro(inject(TagsService));

  readonly filtros = input.required<FiltrosMes>();
  readonly carteiras = input<Wallet[]>([]);
  /** Tipos do extrato que fazem sentido no mês; vazio = sem o grupo "Tipo" (listas por tipo). */
  readonly tipos = input<readonly { id: TipoExtrato; rotulo: string }[]>([]);
  /** O filtro de tipo vale aqui (extrato); nas listas por tipo ele não aparece nem conta. */
  readonly comTipo = input(true);

  readonly filtrosChange = output<FiltrosMes>();

  protected readonly rascunho = signal<FiltrosMes>(SEM_FILTROS);
  protected readonly opcoesSituacao = OPCOES_SITUACAO;
  protected readonly opcoesTipo = computed<OpcaoFiltro[]>(() => [
    { valor: null, rotulo: traduzivel('Todos'), testid: 'filtro-tipo-todos' },
    ...this.tipos().map((t) => ({ valor: t.id, rotulo: t.rotulo, testid: `filtro-tipo-${t.id}` })),
  ]);

  protected readonly quantos = computed(() => contarFiltros(this.filtros(), this.comTipo()));
  protected readonly quantosNoRascunho = computed(() =>
    contarFiltros(this.rascunho(), this.comTipo()),
  );

  protected readonly chips = computed<ChipFiltro[]>(() => {
    const carteiras = new Map(this.carteiras().map((w) => [w.id, w]));
    const tags = new Map(this.tagsFiltro.tags().map((t) => [t.id, t]));
    const categorias = new Map((this.categoriasApi.ativas() ?? []).map((c) => [c.id, c]));
    const comNome = (x: { name: string; color: string } | undefined) =>
      x === undefined ? undefined : { nome: x.name, cor: x.color };
    return chipsAtivos(
      this.filtros(),
      {
        carteira: (id) => comNome(carteiras.get(id)),
        tag: (id) => comNome(tags.get(id)),
        categoria: (id) => comNome(categorias.get(id)),
        tipo: (id) => TIPOS_EXTRATO.find((t) => t.id === id)?.rotulo,
      },
      this.comTipo(),
    );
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

  protected aplicar(): void {
    this.filtrosChange.emit(this.rascunho());
  }

  protected limparRascunho(): void {
    this.rascunho.set(SEM_FILTROS);
  }

  /** Os chips do painel vêm de `chips()`, então o grupo é sempre um dos do mês. */
  protected remover(chip: ChipBase): void {
    this.filtrosChange.emit(semChip(this.filtros(), chip as ChipFiltro));
  }

  protected limparTudo(): void {
    this.filtrosChange.emit(SEM_FILTROS);
  }

  protected todasCarteiras(): void {
    this.rascunho.update((f) => ({ ...f, carteiras: [] }));
  }

  protected alternarCarteira(id: string): void {
    this.rascunho.update((f) => ({ ...f, carteiras: alternarId(f.carteiras, id) }));
  }

  protected escolherSituacao(situacao: FiltroSituacao): void {
    this.rascunho.update((f) => ({ ...f, situacao }));
  }

  protected escolherTipo(tipo: FiltroTipo): void {
    this.rascunho.update((f) => ({ ...f, tipo }));
  }

  protected alternarCategoria(c: Categoria): void {
    this.rascunho.update((f) => ({ ...f, categorias: alternarId(f.categorias, c.id) }));
  }

  protected alternarTag(t: Tag): void {
    this.rascunho.update((f) => ({ ...f, tags: alternarId(f.tags, t.id) }));
  }
}
