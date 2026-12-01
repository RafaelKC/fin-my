import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Icone } from '@/shared/ui/icone';
import { ZardButtonComponent } from '@/shared/components/button';
import { ChipFiltro } from './filtros-logic';
import { TPipe, t } from '@/core/i18n';

/**
 * Casca dos filtros de uma lista (mês, fatura): um botão "Filtros" (com quantos estão ligados), os
 * filtros ligados como chips removíveis e um painel com os grupos (projetados por quem usa). No
 * celular o painel sobe de baixo; no computador fica centrado. As escolhas só valem ao tocar em
 * "Aplicar"; Esc, "Fechar" ou tocar fora descartam. Quem usa guarda o rascunho: `aoAbrir` avisa
 * para copiar os filtros atuais nele.
 */
@Component({
  selector: 'app-painel-filtros',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, Icone, ZardButtonComponent],
  templateUrl: './painel-filtros.html',
  styleUrl: './painel-filtros.scss',
  // Tocar no fundo escurecido (o próprio <dialog>, fora do conteúdo) fecha; o teclado usa Esc.
  host: { '(click)': 'cliqueNoFundo($event)' },
})
export class PainelFiltros {
  /** Prefixo dos ids e `data-testid` da faixa (ex.: `filtros-mes`, `filtros-fatura`). */
  readonly nome = input('filtros');
  readonly chips = input<readonly ChipFiltro[]>([]);
  /** Filtros ligados (cada tag ou categoria conta um). */
  readonly quantos = input(0);
  /** Filtros ligados no rascunho do painel (habilita o "Limpar" do rodapé). */
  readonly quantosNoRascunho = input(0);

  readonly aoAbrir = output<void>();
  readonly aplicar = output<void>();
  readonly limparRascunho = output<void>();
  readonly remover = output<ChipFiltro>();
  readonly limparTudo = output<void>();

  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly abridor = viewChild.required<ElementRef<HTMLButtonElement>>('abridor');

  protected readonly aberto = signal(false);

  protected abrir(): void {
    this.aoAbrir.emit();
    this.aberto.set(true);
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

  protected confirmar(): void {
    this.aplicar.emit();
    this.fechar();
  }

  protected rotuloRemover(chip: ChipFiltro): string {
    return t('Remover filtro {filtro}', { filtro: t(chip.rotulo) });
  }
}
