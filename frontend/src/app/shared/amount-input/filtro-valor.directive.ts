import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { separadores } from '../../core/i18n';
import { filtrarCampo } from './amount-logic';

/**
 * Impede caracteres inválidos num campo de valor de texto simples (saldo inicial, limite, partes da
 * divisão…): só dígitos, os separadores do Perfil (sem repetir) e, por padrão, `+ - * / ( )`. Roda
 * no `input` em fase de captura, antes do `ControlValueAccessor` ler o valor, então teclado, colar e
 * o teclado do Android passam pelo mesmo filtro.
 */
@Directive({
  selector: 'input[appFiltroValor]',
  host: { autocomplete: 'off', spellcheck: 'false' },
})
export class FiltroValor {
  /** Aceita expressão (`+ - * / ( )`); sem isso, só número (com `-` inicial). */
  readonly operadores = input(true, {
    alias: 'appFiltroValor',
    transform: (v: unknown) => v !== false && v !== 'numero',
  });

  constructor() {
    const el = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
    const filtrar = (ev: Event): void => {
      if (ev instanceof InputEvent && ev.inputType.startsWith('delete')) return;
      filtrarCampo(el, separadores(), { operadores: this.operadores(), negativo: true });
    };
    el.addEventListener('input', filtrar, true);
    inject(DestroyRef).onDestroy(() => el.removeEventListener('input', filtrar, true));
  }
}
