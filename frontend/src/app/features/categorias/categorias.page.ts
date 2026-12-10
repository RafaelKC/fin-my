import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable, of, switchMap } from 'rxjs';
import { centavosParaTexto } from '@/core/i18n/formatos';
import { BrlPipe } from '../../core/money';
import { OrcamentosService } from '../../shared/orcamentos/orcamentos.service';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { problemMessage } from '../../core/errors/problem-details';
import {
  CATEGORIA_NOME_MAX,
  Categoria,
  TipoCategoria,
} from '../../shared/categorias/categoria.models';
import { CategoriasService } from '../../shared/categorias/categorias.service';
import { ICONES_CATEGORIA, IconeCategoria } from '../../shared/categorias/icones-categoria';
import { TPipe, t } from '@/core/i18n';

const CORES = [
  '#2E7D32',
  '#C62828',
  '#1E88E5',
  '#8E24AA',
  '#F4511E',
  '#00897B',
  '#FDD835',
  '#6D4C41',
  '#D81B60',
  '#3949AB',
  '#7CB342',
  '#546E7A',
];

interface Formulario {
  categoria: Categoria | null;
  nome: string;
  tipo: TipoCategoria;
  icone: string;
  cor: string;
  /** Orçamento mensal digitado ("800,00"); vazio = sem orçamento. Só Saídas. */
  orcamento: string;
  excluindo: boolean;
}

/** Tela `/categorias`: criar, editar (nome, ícone, cor), arquivar e excluir categorias de entrada e de saída. */
@Component({
  selector: 'app-categorias-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, FormsModule, ZardButtonComponent, CampoDirective, IconeCategoria],
  templateUrl: './categorias.page.html',
  styleUrl: './categorias.page.scss',
})
export class CategoriasPage {
  private readonly service = inject(CategoriasService);
  private readonly orcamentos = inject(OrcamentosService);

  protected readonly nomeMax = CATEGORIA_NOME_MAX;
  protected readonly icones = ICONES_CATEGORIA;
  protected readonly cores = CORES;
  protected readonly lista = signal<Categoria[] | null>(null);
  protected readonly arquivadas = signal(false);
  protected readonly erroLista = signal<string | null>(null);
  protected readonly form = signal<Formulario | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);

  protected readonly saidas = computed(() =>
    (this.lista() ?? []).filter((c) => c.kind === 'expense'),
  );
  protected readonly entradas = computed(() =>
    (this.lista() ?? []).filter((c) => c.kind === 'income'),
  );

  constructor() {
    this.carregar();
  }

  protected carregar(): void {
    this.erroLista.set(null);
    this.service.list(this.arquivadas() ? 'true' : 'false').subscribe({
      next: (l) => this.lista.set(l),
      error: (e: unknown) => {
        this.lista.set([]);
        this.erroLista.set(problemMessage(e));
      },
    });
  }

  protected alternarArquivadas(valor: boolean): void {
    this.arquivadas.set(valor);
    this.form.set(null);
    this.carregar();
  }

  protected nova(tipo: TipoCategoria): void {
    this.erro.set(null);
    this.form.set({
      categoria: null,
      nome: '',
      tipo,
      icone: 'tag',
      cor: tipo === 'income' ? '#2E7D32' : '#1E88E5',
      orcamento: '',
      excluindo: false,
    });
  }

  protected editar(c: Categoria): void {
    this.erro.set(null);
    this.form.set({
      categoria: c,
      nome: c.name,
      tipo: c.kind,
      icone: c.icon,
      cor: c.color,
      orcamento: c.monthlyBudgetCents ? centavosParaTexto(c.monthlyBudgetCents) : '',
      excluindo: false,
    });
  }

  protected atualizar(parcial: Partial<Formulario>): void {
    const f = this.form();
    if (f) this.form.set({ ...f, ...parcial });
  }

  protected fechar(): void {
    this.form.set(null);
    this.erro.set(null);
  }

  protected salvar(): void {
    const f = this.form();
    if (!f) return;
    const nome = f.nome.trim();
    if (nome === '' || nome.length > CATEGORIA_NOME_MAX) {
      this.erro.set(t('Informe um nome de até {n} caracteres.', { n: CATEGORIA_NOME_MAX }));
      return;
    }
    const input = { name: nome, kind: f.tipo, icon: f.icone, color: f.cor };
    const salva = f.categoria
      ? this.service.update(f.categoria.id, { ...input, version: f.categoria.version })
      : this.service.create(input);
    const orcamento = f.orcamento.trim();
    const antes = f.categoria?.monthlyBudgetCents
      ? centavosParaTexto(f.categoria.monthlyBudgetCents)
      : '';
    const mudouOrcamento = f.tipo === 'expense' && orcamento !== antes;
    this.executar(
      salva.pipe(
        switchMap((c) => (mudouOrcamento ? this.orcamentos.definir(c.id, orcamento) : of(c))),
      ),
    );
  }

  protected arquivar(c: Categoria): void {
    this.executar(this.service.archive(c.id, !c.archived));
  }

  protected excluir(): void {
    const f = this.form();
    if (!f?.categoria) return;
    if (!f.excluindo) {
      this.atualizar({ excluindo: true });
      return;
    }
    this.executar(this.service.remove(f.categoria.id));
  }

  private executar(chamada: Observable<unknown>): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.erro.set(null);
    chamada.subscribe({
      next: () => {
        this.ocupado.set(false);
        this.form.set(null);
        this.carregar();
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(e));
      },
    });
  }
}
