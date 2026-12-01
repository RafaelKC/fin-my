import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icone } from '@/shared/ui/icone';
import { TPipe } from '@/core/i18n';

/**
 * Marca de ocorrência de recorrência nas listas (005): ícone quando o lançamento veio de uma
 * recorrência e "alterada" quando foi editado à mão (`recurrenceModified`, FR-005).
 */
@Component({
  selector: 'app-selo-recorrencia',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, Icone],
  template: `@if (recorrenciaId()) {
    <span class="selo-recorrencia" data-testid="selo-recorrencia">
      <app-icone nome="repeat" [rotulo]="'Recorrência' | t" />
      @if (alterada()) {
        <span class="alterada" data-testid="selo-alterada">{{ 'alterada' | t }}</span>
      }
    </span>
  }`,
  styles: `
    .selo-recorrencia {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 8px;
      vertical-align: middle;
      color: var(--muted-foreground);
      font: var(--fonte-rotulo-p);
    }
    app-icone {
      width: 16px;
      height: 16px;
      font-size: 16px;
      line-height: 16px;
    }
    .alterada {
      padding: 0 6px;
      border-radius: 4px;
      background: var(--accent);
      color: var(--accent-foreground);
    }
    /* Listas enxutas no celular (class="compacta"): fica só o ícone; o rótulo some. */
    @media (max-width: 639.98px) {
      :host(.compacta) .selo-recorrencia {
        margin-left: 0;
      }
      :host(.compacta) .alterada {
        display: none;
      }
    }
  `,
})
export class SeloRecorrencia {
  readonly recorrenciaId = input<string | null | undefined>();
  readonly alterada = input<boolean | null | undefined>();
}
