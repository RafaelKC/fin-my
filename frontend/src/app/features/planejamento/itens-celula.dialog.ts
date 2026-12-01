import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrlPipe } from '../../core/money';
import { formatarData } from '../mes/mes-logic';
import { PlanningCellItem } from './planning.models';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { TPipe, traduzivel } from '@/core/i18n';

export interface ItensCelulaData {
  titulo: string;
  items: PlanningCellItem[];
}

/** Resultado: `null` se fechou; senão o id do lançamento a editar. */
export type ItensCelulaResultado = string | null;

const SITUACAO: Record<string, string> = {
  planned: traduzivel('Previsto'),
  settled: traduzivel('Efetivado'),
};

/** Lista de lançamentos de uma célula não editável (US1.5, FR-003): edição individual pelo formulário rápido. */
@Component({
  selector: 'app-itens-celula-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    ZardButtonComponent,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
    BrlPipe,
  ],
  styleUrl: './dialogos.scss',
  template: `
    <h2 z-dialog-title>{{ data.titulo }}</h2>
    <div class="dialogo-corpo">
      <p class="nota" data-testid="itens-aviso">
        {{
          'Este valor vem de mais de um lançamento ou de um lançamento já efetivado, por isso não dá para mudar o total aqui. Edite cada lançamento individualmente.'
            | t
        }}
      </p>
      <ul class="itens" data-testid="itens-celula">
        @for (i of data.items; track i.id) {
          <li data-testid="item-celula">
            <span class="descricao">{{ i.description }}</span>
            <span class="nota">{{ data_(i.date) }} · {{ situacao(i.status) | t }}</span>
            <strong>{{ i.amountCents | brl }}</strong>
            <button
              z-button
              zType="outline"
              type="button"
              class="botao"
              data-testid="item-editar"
              (click)="ref.close(i.id)"
            >
              {{ 'Editar' | t }}
            </button>
          </li>
        }
      </ul>
    </div>
    <footer z-dialog-footer>
      <button
        z-button
        zType="outline"
        type="button"
        class="botao"
        data-testid="fechar"
        (click)="ref.close(null)"
      >
        {{ 'Fechar' | t }}
      </button>
    </footer>
  `,
})
export class ItensCelulaDialog {
  protected readonly data = inject<ItensCelulaData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<ItensCelulaDialog, ItensCelulaResultado>>(DialogoRef);
  protected readonly data_ = formatarData;
  protected readonly situacao = (s: string): string => SITUACAO[s] ?? s;
}
