import { Pipe, PipeTransform } from '@angular/core';
import { formatarCentavos } from '../i18n/formatos';

/**
 * Formata centavos em reais com o separador escolhido no Perfil: `123456` → `R$ 1.234,56` (vírgula)
 * ou `R$ 1,234.56` (ponto); negativo → `-R$ 1.234,56`.
 */
export function formatBrl(cents: number): string {
  const negative = cents < 0;
  return `${negative ? '-' : ''}R$ ${formatarCentavos(Math.abs(cents))}`;
}

/**
 * `{{ valorEmCentavos | brl }}`; vazio quando não há valor. Impuro para acompanhar a troca do
 * separador decimal sem recarregar (a formatação é barata).
 */
@Pipe({ name: 'brl', pure: false })
export class BrlPipe implements PipeTransform {
  transform(cents: number | null | undefined): string {
    return cents === null || cents === undefined || !Number.isSafeInteger(cents)
      ? ''
      : formatBrl(cents);
  }
}
