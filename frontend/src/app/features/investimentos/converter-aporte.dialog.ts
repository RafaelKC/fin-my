import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { TPipe, t } from '@/core/i18n';
import { problemMessage } from '../../core/errors/problem-details';
import { ConversionResult, Investment } from './investment.models';
import { InvestmentsService } from './investments.service';

export interface ConverterAporteData {
  /** Lançamento (Saída) avulso ou recorrência de Saída a converter. */
  entryId?: string;
  recurrenceId?: string;
  descricao: string;
}

/**
 * "Converter em aporte" (issue #287): a Saída (ou a recorrência inteira, com as ocorrências já geradas) vira aporte no
 * investimento escolhido, sem duplicar lançamentos: deixa de ser Saída e de contar nas categorias.
 */
@Component({
  selector: 'app-converter-aporte-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    ZardButtonComponent,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
    ZardNativeSelectDirective,
  ],
  template: `
    <h2 z-dialog-title>{{ 'Converter em aporte' | t }}</h2>
    <div class="dialogo-corpo corpo">
      <p>
        {{
          (data.recurrenceId
            ? '"{nome}" e todas as ocorrências passam a ser aporte no investimento escolhido: deixam de ser Saída e de contar nas categorias.'
            : '"{nome}" passa a ser um aporte no investimento escolhido: deixa de ser Saída e de contar nas categorias.'
          ) | t: { nome: data.descricao }
        }}
      </p>
      @if (carregando()) {
        <p role="status">{{ 'Carregando…' | t }}</p>
      } @else if (itens().length === 0) {
        <p class="ajuda">
          {{ 'Cadastre um investimento ou reserva antes (menu Investimentos).' | t }}
        </p>
      } @else {
        <label for="conv-investimento">{{ 'Investimento' | t }}</label>
        <select
          z-native-select
          id="conv-investimento"
          [value]="escolhido()"
          (change)="escolhido.set($any($event.target).value)"
          data-testid="conv-investimento"
        >
          @for (i of itens(); track i.id) {
            <option [value]="i.id">{{ i.name }}</option>
          }
        </select>
      }
      @if (erro(); as mensagem) {
        <p class="erro" role="alert">{{ mensagem | t }}</p>
      }
    </div>
    <div z-dialog-footer>
      <button z-button zType="outline" type="button" (click)="ref.close()">
        {{ 'Cancelar' | t }}
      </button>
      <button
        z-button
        type="button"
        [disabled]="ocupado() || !escolhido()"
        (click)="converter()"
        data-testid="conv-confirmar"
      >
        {{ 'Converter' | t }}
      </button>
    </div>
  `,
  styles: `
    .corpo {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ajuda {
      font-size: 0.8125rem;
      color: var(--muted-foreground);
    }
    .erro {
      color: var(--destructive);
      font-size: 0.8125rem;
    }
  `,
})
export class ConverterAporteDialog {
  protected readonly data = inject<ConverterAporteData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<ConverterAporteDialog, ConversionResult>>(DialogoRef);
  private readonly service = inject(InvestmentsService);

  protected readonly itens = signal<Investment[]>([]);
  protected readonly escolhido = signal('');
  protected readonly carregando = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);

  constructor() {
    this.service.list('false').subscribe({
      next: (l) => {
        this.itens.set(l.items);
        this.escolhido.set(l.items[0]?.id ?? '');
        this.carregando.set(false);
      },
      error: (error: unknown) => {
        this.carregando.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }

  protected converter(): void {
    const id = this.escolhido();
    if (!id || this.ocupado()) return;
    const chamada = this.data.recurrenceId
      ? this.service.convertRecurrence(id, this.data.recurrenceId)
      : this.data.entryId
        ? this.service.convertEntry(id, this.data.entryId)
        : null;
    if (!chamada) {
      this.erro.set(t('Nada para converter.'));
      return;
    }
    this.ocupado.set(true);
    chamada.subscribe({
      next: (r) => this.ref.close(r),
      error: (error: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }
}
