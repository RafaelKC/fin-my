import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { parseValueExpression, valueExpressionMessages } from '../../core/money';
import { AmountInput } from '../../shared/amount-input/amount-input';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { TPipe } from '@/core/i18n';

export interface CelulaData {
  titulo: string;
  /** Valor atual no formato do campo (`1.200,00` sem o ponto de milhar → `1200,00`); vazio se não há. */
  valorInicial: string;
  /** O que acontece ao salvar (011 RD-005). */
  ajuda?: string;
}

/** Resultado: `null` se cancelou; senão o texto do valor (`''` apaga a célula). */
export type CelulaResultado = string | null;

/** Valor planejado de um item num mês (011 RD-005): campo com calculadora, explicação e "Limpar". */
@Component({
  selector: 'app-celula-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, 
    ZardButtonComponent,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
    ReactiveFormsModule,
    AmountInput,
  ],
  styleUrl: './dialogos.scss',
  template: `
    <h2 z-dialog-title>{{ data.titulo }}</h2>
    <div class="dialogo-corpo">
      @if (data.ajuda) {
        <p class="ajuda" data-testid="celula-ajuda">{{ data.ajuda }}</p>
      }
      <app-amount-input [formControl]="valor" />
      @if (erro(); as mensagem) {
        <p class="erro" role="alert">{{ mensagem }}</p>
      }
    </div>
    <footer z-dialog-footer>
      @if (data.valorInicial !== '') {
        <button
          z-button
          zType="outline"
          type="button"
          class="botao"
          data-testid="celula-limpar"
          (click)="ref.close('')"
        >
          {{ 'Limpar' | t }}
        </button>
      }
      <button
        z-button
        zType="outline"
        type="button"
        class="botao"
        data-testid="cancelar"
        (click)="ref.close(null)"
      >
        {{ 'Cancelar' | t }}
      </button>
      <button
        z-button
        type="button"
        class="botao principal"
        data-testid="celula-salvar"
        (click)="salvar()"
      >
        {{ 'Salvar' | t }}
      </button>
    </footer>
  `,
})
export class CelulaDialog {
  protected readonly data = inject<CelulaData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<CelulaDialog, CelulaResultado>>(DialogoRef);
  protected readonly valor = new FormControl(this.data.valorInicial, { nonNullable: true });
  protected readonly erro = signal<string | null>(null);

  protected salvar(): void {
    const texto = this.valor.value.trim();
    if (texto === '') {
      this.ref.close('');
      return;
    }
    const analise = parseValueExpression(texto, false);
    if (!analise.ok) {
      this.erro.set(valueExpressionMessages[analise.error]);
      return;
    }
    this.ref.close(texto);
  }
}
