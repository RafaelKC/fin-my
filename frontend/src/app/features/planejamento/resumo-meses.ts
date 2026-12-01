import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BrlPipe } from '../../core/money';
import { ResumoMes } from './planejamento-logic';
import { TPipe } from '@/core/i18n';

/**
 * Visão do ano por mês (011 RD-003): um cartão por mês com Entradas e Saídas planejadas x
 * realizadas, a sobra prevista e o saldo final previsto. Tocar no cartão abre o mês.
 */
@Component({
  selector: 'app-planejamento-meses',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe],
  styleUrl: './resumo-meses.scss',
  template: `
    <ol class="meses" data-testid="resumo-meses">
      @for (m of meses(); track m.mes) {
        <li>
          <button
            type="button"
            class="mes"
            data-testid="resumo-mes"
            [attr.data-mes]="m.mes"
            [class.atual]="m.fase === 'atual'"
            [class.passado]="m.fase === 'passado'"
            [attr.aria-current]="m.fase === 'atual' ? 'date' : null"
            (click)="abrir.emit(m.mes)"
          >
            <span class="topo">
              <span class="nome">{{ m.nome }}</span>
              @if (m.fase === 'atual') {
                <span class="selo">{{ 'Este mês' | t }}</span>
              }
            </span>
            <dl class="numeros">
              <div>
                <dt>{{ 'Entradas' | t }}</dt>
                <dd data-testid="resumo-entradas">
                  <span class="planejado">{{ m.entradasPrevistas | brl }}</span>
                  @if (m.entradasRealizadas !== null) {
                    <span class="realizado">{{
                      'realizado {valor}' | t: { valor: (m.entradasRealizadas | brl) }
                    }}</span>
                  }
                </dd>
              </div>
              <div>
                <dt>{{ 'Saídas' | t }}</dt>
                <dd data-testid="resumo-saidas">
                  <span class="planejado">{{ m.saidasPrevistas | brl }}</span>
                  @if (m.saidasRealizadas !== null) {
                    <span class="realizado">{{
                      'realizado {valor}' | t: { valor: (m.saidasRealizadas | brl) }
                    }}</span>
                  }
                </dd>
              </div>
              <div class="sobra">
                <dt>
                  {{ m.resultadoPrevisto < 0 ? ('Falta prevista' | t) : ('Sobra prevista' | t) }}
                </dt>
                <dd
                  data-testid="resumo-resultado"
                  [class.negativo]="m.resultadoPrevisto < 0"
                  [class.positivo]="m.resultadoPrevisto > 0"
                >
                  {{ m.resultadoPrevisto | brl }}
                </dd>
              </div>
            </dl>
            <span class="rodape">
              <span>{{ 'Saldo no fim do mês' | t }}</span>
              <strong data-testid="resumo-saldo" [class.negativo]="m.saldoFinalPrevisto < 0">{{
                m.saldoFinalPrevisto | brl
              }}</strong>
            </span>
          </button>
        </li>
      }
    </ol>
  `,
})
export class ResumoMeses {
  readonly meses = input.required<ResumoMes[]>();
  readonly abrir = output<string>();
}
