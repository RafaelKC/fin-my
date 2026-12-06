import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { formatarDiaMes, TPipe, traduzivel } from '@/core/i18n';
import { monthLabel } from '../../core/money';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import {
  DayRule,
  MAX_DIA_UTIL,
  REGRAS_DE_DIA,
  erroDoDia,
  lerRegra,
  resolverDia,
  usaNumero,
} from './dia-regra-logic';

/**
 * Campo "Dia do mês" com regra (#273): dia fixo, último dia, último dia útil ou Nº dia útil (ex.:
 * 5º dia útil, típico de salário). Mostra a data que a regra dá no mês de exemplo. Dia útil = segunda
 * a sexta, fora os feriados nacionais.
 */
@Component({
  selector: 'app-dia-regra',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, CampoDirective, ZardNativeSelectDirective],
  template: `
    <div class="dia-regra">
      <label [attr.for]="id() + '-regra'">{{ rotulo() | t }}</label>
      <div class="linha">
        <select
          z-native-select
          [id]="id() + '-regra'"
          data-testid="dia-regra"
          (change)="escolher($any($event.target).value)"
        >
          @for (r of regras; track r.value) {
            <option [value]="r.value" [selected]="r.value === regra()">{{ r.label | t }}</option>
          }
        </select>
        @if (comNumero()) {
          <input
            appCampo
            class="numero"
            [id]="id() + '-numero'"
            type="number"
            inputmode="numeric"
            min="1"
            [attr.max]="regra() === 'fixed' ? 31 : maxUtil"
            data-testid="dia-numero"
            [attr.aria-label]="(regra() === 'fixed' ? 'Dia do mês' : 'Qual dia útil') | t"
            [attr.aria-invalid]="erro() ? 'true' : null"
            [value]="dia()"
            (input)="dia.set($any($event.target).value)"
          />
        }
      </div>
      @if (erro(); as mensagem) {
        <span class="erro" data-testid="dia-erro">{{ mensagem }}</span>
      } @else if (exemplo(); as data) {
        <span class="ajuda" data-testid="dia-exemplo">{{
          'Em {mes}: {data}' | t: { mes: rotuloMes(), data }
        }}</span>
      }
      <span class="ajuda">{{ ajuda() | t }}</span>
    </div>
  `,
  styles: `
    .dia-regra {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .linha {
      display: flex;
      gap: 8px;
    }
    .linha select {
      flex: 1;
    }
    .numero {
      width: 5.5rem;
    }
    .ajuda {
      color: var(--muted-foreground);
      font: var(--fonte-rotulo);
    }
    .erro {
      color: var(--destructive);
      font: var(--fonte-rotulo);
    }
  `,
})
export class DiaRegra {
  readonly regra = model<DayRule>('fixed');
  /** O número como digitado (dia ou N). */
  readonly dia = model<string>('1');
  /** Mês `AAAA-MM` usado no exemplo. */
  readonly mesExemplo = input.required<string>();
  readonly id = input('dia');
  readonly rotulo = input('Dia do mês');

  protected readonly regras = REGRAS_DE_DIA;
  protected readonly maxUtil = MAX_DIA_UTIL;
  protected readonly rotuloMes = computed(() => monthLabel(this.mesExemplo()));
  protected readonly comNumero = computed(() => usaNumero(this.regra()));
  protected readonly erro = computed(() => erroDoDia(this.regra(), String(this.dia())));
  protected readonly exemplo = computed(() => {
    const data = resolverDia(this.regra(), Number(this.dia()), this.mesExemplo());
    return data === null ? null : formatarDiaMes(data);
  });
  protected readonly ajuda = computed(() =>
    this.regra() === 'fixed'
      ? traduzivel('Em meses mais curtos vale o último dia do mês.')
      : this.regra() === 'last_day'
        ? traduzivel('Muda conforme o mês (28, 30 ou 31).')
        : traduzivel('Dia útil: segunda a sexta, fora os feriados nacionais.'),
  );

  protected escolher(valor: string): void {
    const regra = lerRegra(valor);
    if (regra === 'business_day' && Number(this.dia()) > MAX_DIA_UTIL) this.dia.set('5');
    this.regra.set(regra);
  }
}
