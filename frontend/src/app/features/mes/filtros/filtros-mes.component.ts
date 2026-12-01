import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Icone } from '@/shared/ui/icone';
import { ZardButtonComponent } from '@/shared/components/button';
import { problemMessage } from '../../../core/errors/problem-details';
import { Categoria } from '../../../shared/categorias/categoria.models';
import { CategoriasService } from '../../../shared/categorias/categorias.service';
import { IconeCategoria } from '../../../shared/categorias/icones-categoria';
import { ordenarPorUso } from '../../../shared/tag-picker/tag-picker-logic';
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

/**
 * Filtros da visão do mês: um botão "Filtros" (com quantos estão ligados) abre um painel com
 * carteiras, situação, tipo (só no extrato), categorias e tags. No celular o painel sobe de baixo;
 * no computador fica centrado. As escolhas só valem ao tocar em "Aplicar"; Esc ou tocar fora
 * descarta. Os filtros ligados aparecem como chips removíveis ao lado do botão.
 */
@Component({
  selector: 'app-filtros-mes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icone, IconeCategoria, ZardButtonComponent],
  templateUrl: './filtros-mes.component.html',
  styleUrl: './filtros-mes.component.scss',
  // Tocar no fundo escurecido (o próprio <dialog>, fora do conteúdo) fecha; o teclado usa Esc.
  host: { '(click)': 'cliqueNoFundo($event)' },
})
export class FiltrosMesComponent {
  private readonly tagsApi = inject(TagsService);
  private readonly categoriasApi = inject(CategoriasService);

  readonly filtros = input.required<FiltrosMes>();
  readonly carteiras = input<Wallet[]>([]);
  /** Tipos do extrato que fazem sentido no mês; vazio = sem o grupo "Tipo" (listas por tipo). */
  readonly tipos = input<readonly { id: TipoExtrato; rotulo: string }[]>([]);
  /** O filtro de tipo vale aqui (extrato); nas listas por tipo ele não aparece nem conta. */
  readonly comTipo = input(true);

  readonly filtrosChange = output<FiltrosMes>();

  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly abridor = viewChild.required<ElementRef<HTMLButtonElement>>('abridor');

  protected readonly aberto = signal(false);
  protected readonly rascunho = signal<FiltrosMes>(SEM_FILTROS);
  protected readonly tags = signal<Tag[]>([]);
  protected readonly carregandoTags = signal(false);
  protected readonly erroTags = signal<string | null>(null);
  private tagsPedidas = false;

  protected readonly quantos = computed(() => contarFiltros(this.filtros(), this.comTipo()));
  protected readonly quantosNoRascunho = computed(() =>
    contarFiltros(this.rascunho(), this.comTipo()),
  );

  private readonly categorias = computed(() => this.categoriasApi.ativas() ?? []);
  protected readonly categoriasDeSaida = computed(() =>
    this.categorias().filter((c) => c.kind === 'expense'),
  );
  protected readonly categoriasDeEntrada = computed(() =>
    this.categorias().filter((c) => c.kind === 'income'),
  );
  /** Tags por uso; as arquivadas só aparecem se já estiverem escolhidas. */
  protected readonly tagsDoPainel = computed(() =>
    ordenarPorUso(this.tags()).filter((t) => !t.archived || this.rascunho().tags.includes(t.id)),
  );

  protected readonly chips = computed<ChipFiltro[]>(() => {
    const carteiras = new Map(this.carteiras().map((w) => [w.id, w]));
    const tags = new Map(this.tags().map((t) => [t.id, t]));
    const categorias = new Map(this.categorias().map((c) => [c.id, c]));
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
      if (this.filtros().tags.length > 0) untracked(() => this.carregarTags());
    });
  }

  protected abrir(): void {
    this.rascunho.set(this.filtros());
    this.aberto.set(true);
    this.carregarTags();
    const dialogo = this.dialogo().nativeElement;
    if (typeof dialogo.showModal === 'function') {
      if (!dialogo.open) dialogo.showModal();
    } else {
      dialogo.setAttribute('open', '');
    }
  }

  /** Fecha sem aplicar (Esc, tocar fora, "Fechar"). */
  protected fechar(): void {
    const dialogo = this.dialogo().nativeElement;
    if (typeof dialogo.close === 'function' && dialogo.open) {
      dialogo.close();
    } else {
      dialogo.removeAttribute('open');
      this.aoFechar();
    }
  }

  /** Evento `close` do `<dialog>`: volta o foco ao botão que abriu. */
  protected aoFechar(): void {
    if (!this.aberto()) return;
    this.aberto.set(false);
    this.abridor().nativeElement.focus();
  }

  /** Clique no fundo (fora do conteúdo) fecha, como no Esc. */
  protected cliqueNoFundo(evento: MouseEvent): void {
    if (evento.target === this.dialogo().nativeElement) this.fechar();
  }

  protected aplicar(): void {
    this.filtrosChange.emit(this.rascunho());
    this.fechar();
  }

  protected limparRascunho(): void {
    this.rascunho.set(SEM_FILTROS);
  }

  protected remover(chip: ChipFiltro): void {
    this.filtrosChange.emit(semChip(this.filtros(), chip));
  }

  protected limparTudo(): void {
    this.filtrosChange.emit(SEM_FILTROS);
  }

  protected rotuloRemover(chip: ChipFiltro): string {
    return `Remover filtro ${chip.rotulo}`;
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

  private carregarTags(): void {
    if (this.tagsPedidas) return;
    this.tagsPedidas = true;
    this.carregandoTags.set(true);
    this.erroTags.set(null);
    this.tagsApi.list('all').subscribe({
      next: (lista) => {
        this.tags.set(lista);
        this.carregandoTags.set(false);
      },
      error: (error: unknown) => {
        this.tagsPedidas = false;
        this.carregandoTags.set(false);
        this.erroTags.set(problemMessage(error));
      },
    });
  }
}
