import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { monthShortLabel, parseTypedValue, valueExpressionMessage } from '../../core/money';
import { AmountInput } from '../../shared/amount-input/amount-input';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { TPipe } from '@/core/i18n';

export interface PreencherData {
  titulo: string;
  /** Meses `AAAA-MM` do ano mostrado. */
  meses: string[];
  /** Meses que já têm valor (só informativo: o servidor os pula). */
  mesesComValor: string[];
  /** Meses marcados de início (padrão: todos). */
  marcados?: string[];
  /** Linha de cartão: o valor é a estimativa da fatura. */
  ehCartao?: boolean;
  /** Item de crédito: o valor é um gasto previsto na fatura de cada mês. */
  ehCredito?: boolean;
}

export interface PreencherResultado {
  amount: string;
  months: string[];
}

/** Diálogo "Repetir em vários meses" (antigo "Preencher meses"; US1.8, US2.5, 011 RD-007). */
@Component({
  selector: 'app-preencher-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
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
      <p class="ajuda" data-testid="preencher-ajuda">
        {{
          (data.ehCartao
            ? 'Define a mesma estimativa de gasto nas faturas dos meses marcados. Meses que já têm valor não mudam.'
            : data.ehCredito
              ? 'Põe o mesmo gasto previsto no cartão nas faturas dos meses marcados. Meses que já têm valor não mudam.'
              : 'Cria o mesmo lançamento previsto em cada mês marcado. Meses que já têm valor não mudam.'
          ) | t
        }}
      </p>
      <app-amount-input [formControl]="valor" />
      <fieldset class="meses" data-testid="preencher-meses">
        <legend class="legenda-meses">
          {{ 'Meses' | t }}
          <span class="atalhos">
            <button type="button" class="link" data-testid="meses-todos" (click)="marcarTodos()">
              {{ 'Todos' | t }}
            </button>
            <button type="button" class="link" data-testid="meses-nenhum" (click)="limpar()">
              {{ 'Nenhum' | t }}
            </button>
          </span>
        </legend>
        @for (m of data.meses; track m) {
          <label [class.ocupado]="comValor.has(m)">
            <input
              type="checkbox"
              [attr.data-mes]="m"
              [checked]="escolhidos().has(m)"
              (change)="alternar(m)"
            />
            {{ rotulo(m) }}
            @if (comValor.has(m)) {
              <span class="so-leitor">{{ '(já tem valor)' | t }}</span>
            }
          </label>
        }
      </fieldset>
      @if (data.mesesComValor.length > 0) {
        <p class="nota">{{ 'Meses em cinza já têm valor e serão pulados.' | t }}</p>
      }
      @if (erro(); as mensagem) {
        <p class="erro" role="alert">{{ mensagem | t }}</p>
      }
    </div>
    <footer z-dialog-footer>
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
        data-testid="preencher-confirmar"
        [disabled]="escolhidos().size === 0"
        (click)="confirmar()"
      >
        {{ 'Repetir' | t }}
      </button>
    </footer>
  `,
})
export class PreencherDialog {
  protected readonly data = inject<PreencherData>(DADOS_DIALOGO);
  protected readonly ref =
    inject<DialogoRef<PreencherDialog, PreencherResultado | null>>(DialogoRef);

  protected readonly valor = new FormControl('', { nonNullable: true });
  protected readonly escolhidos = signal<ReadonlySet<string>>(
    new Set(this.data.marcados ?? this.data.meses),
  );
  protected readonly comValor = new Set(this.data.mesesComValor);
  protected readonly erro = signal<string | null>(null);
  protected readonly rotulo = (m: string): string => monthShortLabel(m).slice(0, 3);
  protected readonly todos = computed(() => this.escolhidos().size === this.data.meses.length);

  protected marcarTodos(): void {
    this.escolhidos.set(new Set(this.data.meses));
  }

  protected limpar(): void {
    this.escolhidos.set(new Set());
  }

  protected alternar(mes: string): void {
    const novo = new Set(this.escolhidos());
    if (!novo.delete(mes)) novo.add(mes);
    this.escolhidos.set(novo);
  }

  protected confirmar(): void {
    const analise = parseTypedValue(this.valor.value, false);
    if (!analise.ok) {
      this.erro.set(valueExpressionMessage(analise.error));
      return;
    }
    this.ref.close({
      amount: this.valor.value.trim(),
      months: this.data.meses.filter((m) => this.escolhidos().has(m)),
    });
  }
}
