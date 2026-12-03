import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Icone } from '@/shared/ui/icone';
import { ZardDropdownImports } from '@/shared/components/dropdown';
import { BrlPipe, monthShortLabel } from '../../core/money';
import {
  CelulaRef,
  CelulaTabela,
  LinhaTabela,
  textoInicial,
  valorDaCelula,
  vizinha,
} from './planejamento-logic';
import { InvoiceCell, PlanningCell, PlanningTotals } from './planning.models';
import { TPipe } from '@/core/i18n';
import { FiltroValor } from '@/shared/amount-input/filtro-valor.directive';

interface Edicao {
  linha: string;
  mes: string;
  texto: string;
}

/** Pedido de gravação de uma célula: o texto digitado (vazio apaga). */
export interface EdicaoCelula {
  linha: LinhaTabela;
  mes: string;
  texto: string;
}

/**
 * Visão "Planilha" do planejamento (011 RD-010; 007 research R5), só no computador: a grade do ano
 * com 1ª coluna fixa, edição inline (Enter/Tab salvam e andam, Esc cancela) e os totais no rodapé.
 * Não chama a API: emite as edições e a página grava.
 */
@Component({
  selector: 'app-planejamento-grade',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FiltroValor, TPipe, BrlPipe, Icone, ...ZardDropdownImports],
  templateUrl: './grade-anual.html',
  styleUrl: './grade-anual.scss',
})
export class GradeAnual {
  readonly ano = input.required<number>();
  readonly meses = input.required<string[]>();
  readonly mesDeHoje = input<string | null>(null);
  readonly entradas = input.required<LinhaTabela[]>();
  readonly saidas = input.required<LinhaTabela[]>();
  readonly faturas = input.required<LinhaTabela[]>();
  readonly totais = input<PlanningTotals | null>(null);

  /** Valor digitado numa célula editável. */
  readonly salvar = output<EdicaoCelula>();
  /** Célula não editável (vários lançamentos ou efetivado): a página abre a lista. */
  readonly abrirItens = output<{ linha: LinhaTabela; cell: PlanningCell }>();
  readonly preencher = output<LinhaTabela>();
  readonly recorrencia = output<LinhaTabela>();

  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campoCelula');
  protected readonly editando = signal<Edicao | null>(null);
  protected readonly valorDaCelula = valorDaCelula;

  protected readonly rotulosMeses = computed(() =>
    this.meses().map((m) => ({ mes: m, rotulo: monthShortLabel(m).slice(0, 3) })),
  );
  private readonly todasAsLinhas = computed(() => [
    ...this.entradas(),
    ...this.saidas(),
    ...this.faturas(),
  ]);
  private readonly idsDasLinhas = computed(() => this.todasAsLinhas().map((l) => l.id));

  constructor() {
    // Foco no campo da célula que acabou de abrir.
    effect(() => {
      const el = this.campo()?.nativeElement;
      if (el) {
        el.focus();
        el.select();
      }
    });
  }

  protected temEstimativa(c: CelulaTabela): c is InvoiceCell {
    return 'estimateCents' in c && c.estimateCents !== null && c.estimateCents !== undefined;
  }

  protected todosEfetivados(c: CelulaTabela): boolean {
    return 'allSettled' in c && c.itemCount > 0 && c.allSettled;
  }

  /** Crédito numa fatura já fechada: o item continua visível, mas não conta no previsto. */
  protected inativa(c: CelulaTabela): boolean {
    return 'active' in c && c.itemCount > 0 && !c.active;
  }

  protected naoEditavel(c: CelulaTabela): boolean {
    return !c.editable;
  }

  protected emEdicao(linha: LinhaTabela, mes: string): boolean {
    const e = this.editando();
    return e !== null && e.linha === linha.id && e.mes === mes;
  }

  protected rotuloDaCelula(linha: LinhaTabela, mes: string): string {
    return `${linha.rotulo}, ${monthShortLabel(mes).slice(0, 3)}`;
  }

  protected clicarCelula(linha: LinhaTabela, cell: CelulaTabela): void {
    if (!cell.editable) {
      this.abrirItens.emit({ linha, cell: cell as PlanningCell });
      return;
    }
    this.editando.set({ linha: linha.id, mes: cell.month, texto: textoInicial(cell) });
  }

  protected digitar(evento: Event): void {
    const e = this.editando();
    if (e !== null) this.editando.set({ ...e, texto: (evento.target as HTMLInputElement).value });
  }

  protected teclar(evento: KeyboardEvent, linha: LinhaTabela, mes: string): void {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      this.editando.set(null);
      return;
    }
    let direcao: 'baixo' | 'direita' | 'esquerda' | null = null;
    if (evento.key === 'Enter') direcao = 'baixo';
    else if (evento.key === 'Tab') direcao = evento.shiftKey ? 'esquerda' : 'direita';
    if (direcao === null) return;
    evento.preventDefault();
    this.confirmar(linha, mes, direcao);
  }

  protected sairDoCampo(linha: LinhaTabela, mes: string): void {
    this.confirmar(linha, mes, null);
  }

  /** Emite o texto da célula em edição (se mudou) e, se pedido, abre a vizinha. */
  private confirmar(
    linha: LinhaTabela,
    mes: string,
    direcao: 'baixo' | 'direita' | 'esquerda' | null,
  ): void {
    const atual = this.editando();
    if (atual === null || atual.linha !== linha.id || atual.mes !== mes) return;

    const destino =
      direcao === null
        ? null
        : vizinha(this.idsDasLinhas(), this.meses(), { linha: linha.id, mes }, direcao);
    const alvo = destino === null ? null : this.celulaDe(destino);
    this.editando.set(
      destino !== null && alvo !== null && alvo.cell.editable
        ? { linha: destino.linha, mes: destino.mes, texto: textoInicial(alvo.cell) }
        : null,
    );

    const original = this.celulaDe({ linha: linha.id, mes })?.cell;
    if (original !== undefined && atual.texto.trim() === textoInicial(original).trim()) return;
    this.salvar.emit({ linha, mes, texto: atual.texto });
  }

  private celulaDe(ref: CelulaRef): { linha: LinhaTabela; cell: CelulaTabela } | null {
    const linha = this.todasAsLinhas().find((l) => l.id === ref.linha);
    const cell = linha?.cells.find((c) => c.month === ref.mes);
    return linha && cell ? { linha, cell } : null;
  }
}
