import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  forwardRef,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { formatBrl, parseTypedValue, valueExpressionMessage } from '../../core/money';
import { centavosParaTexto, formatarCentavos, separadores, traduzivel } from '../../core/i18n';
import { TPipe } from '@/core/i18n';
import { Icone } from '@/shared/ui/icone';
import {
  apagarCentavos,
  CENTAVOS_VAZIO,
  centavosDoEstado,
  EstadoCentavos,
  estadoDeCentavos,
  filtrarCampo,
  filtrarValor,
  lerModoSalvo,
  ModoValor,
  salvarModo,
  teclaCentavos,
} from './amount-logic';

/** Tecla do teclado numérico: o que aparece e o que é inserido no texto (a porta TS só aceita `*` e `-`). */
export interface AmountKey {
  readonly label: string;
  readonly insert: string;
  readonly ariaLabel: string;
  readonly wide?: boolean;
}

const key = (
  label: string,
  ariaLabel: string,
  insert: string = label,
  wide = false,
): AmountKey => ({
  label,
  insert,
  ariaLabel,
  wide,
});

/** Teclas em grade de 4 colunas: `0-9 , + − × ÷ ( )` (⌫ é tratada à parte). */
export const AMOUNT_KEYS: readonly AmountKey[] = [
  key('7', '7'),
  key('8', '8'),
  key('9', '9'),
  key('÷', traduzivel('dividir')),
  key('4', '4'),
  key('5', '5'),
  key('6', '6'),
  key('×', traduzivel('multiplicar'), '*'),
  key('1', '1'),
  key('2', '2'),
  key('3', '3'),
  key('−', traduzivel('subtrair'), '-'),
  key(',', traduzivel('vírgula')),
  key('0', '0'),
  key('⌫', traduzivel('apagar')),
  key('+', traduzivel('somar')),
  key('(', traduzivel('abrir parênteses'), '(', true),
  key(')', traduzivel('fechar parênteses'), ')', true),
];

/** Teclado do modo centavos (3 colunas): só dígitos, `00` e ⌫; `±` onde o valor pode ser negativo. */
export const CENTS_KEYS: readonly AmountKey[] = [
  key('7', '7'),
  key('8', '8'),
  key('9', '9'),
  key('4', '4'),
  key('5', '5'),
  key('6', '6'),
  key('1', '1'),
  key('2', '2'),
  key('3', '3'),
  key('00', '00'),
  key('0', '0'),
  key('⌫', traduzivel('apagar')),
];
const SIGN_KEY = key('±', traduzivel('inverter sinal'), '-', true);

const BACKSPACE = '⌫';
const MAX_LENGTH = 200;
/** Número simples (sem operadores), que o modo centavos consegue mostrar sem perder nada. */
const NUMERO_SIMPLES = /^-?[\d.,]+$/;

/**
 * Campo de valor (RT-05) com dois modos:
 * - **centavos** (padrão): os dígitos entram pela direita, como em app de banco (0,02 → 0,25 →
 *   2,50 → 25,00); ⌫ tira o último. Digitar o separador decimal (ou colar `1.234,56`) também
 *   funciona. Mostra o valor com os separadores do Perfil.
 * - **calculadora**: texto livre com expressão e pré-visualização "= R$ 102,20" (o modo de antes).
 * O botão com a calculadora alterna os modos e a escolha fica salva no aparelho. Nos dois modos o
 * valor do formulário é texto no formato escolhido (`45,90`, `29+73,2`), como sempre foi: o
 * `valorInterceptor` converte para a forma canônica da API. Caracteres inválidos são barrados.
 * Em `pointer: coarse` usa teclado numérico próprio (sem abrir o do sistema).
 */
@Component({
  imports: [TPipe, Icone],
  selector: 'app-amount-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './amount-input.html',
  styleUrl: './amount-input.scss',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => AmountInput), multi: true },
  ],
})
export class AmountInput implements ControlValueAccessor {
  readonly label = input<string>(traduzivel('Valor'));
  /** Aceita zero e negativo (ex.: saldo inicial, estorno no cartão). */
  readonly allowNonPositive = input(false);

  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  /** Modo atual: começa com a última escolha salva no aparelho. */
  readonly mode = signal<ModoValor>(lerModoSalvo());
  protected readonly calculadora = computed(() => this.mode() === 'calculadora');

  /** Teclas com o separador decimal escolhido no Perfil (vírgula ou ponto). */
  protected readonly keys = computed<readonly AmountKey[]>(() => {
    if (!this.calculadora()) {
      return this.allowNonPositive() ? [...CENTS_KEYS, SIGN_KEY] : CENTS_KEYS;
    }
    const decimal = separadores().decimal;
    return AMOUNT_KEYS.map((k) =>
      k.label === ','
        ? {
            ...k,
            label: decimal,
            insert: decimal,
            ariaLabel: decimal === ',' ? traduzivel('vírgula') : traduzivel('ponto'),
          }
        : k,
    );
  });
  protected readonly placeholder = computed(() => `0${separadores().decimal}00`);
  protected readonly maxLength = MAX_LENGTH;
  /** Valor do formulário (texto no formato escolhido). */
  protected readonly text = signal('');
  /** Estado do modo centavos. */
  private readonly cents = signal<EstadoCentavos>(CENTAVOS_VAZIO);
  protected readonly disabled = signal(false);
  protected readonly keypad = signal(
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  );

  /** O que aparece no campo: a expressão (calculadora) ou o valor formatado (centavos). */
  protected readonly display = computed(() => {
    if (this.calculadora()) return this.text();
    const estado = this.cents();
    if (estado.bruto === '') return estado.negativo ? '-' : '';
    return formatarCentavos(centavosDoEstado(estado));
  });

  protected readonly inputMode = computed(() => {
    if (this.keypad()) return 'none';
    return this.calculadora() ? 'text' : 'numeric';
  });

  protected readonly preview = computed(() => {
    const text = this.text();
    if (text.trim().length === 0) {
      return null;
    }

    const result = parseTypedValue(text, this.allowNonPositive());
    if (result.ok) {
      // No modo centavos o próprio campo já mostra o valor; a prévia só aparece para erros.
      return this.calculadora() ? { ok: true, text: `= ${formatBrl(result.cents)}` } : null;
    }
    return { ok: false, text: valueExpressionMessage(result.error) };
  });

  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  /** Foca o campo (no celular o teclado do sistema não abre: o campo é só leitura). */
  focus(): void {
    this.field()?.nativeElement.focus();
  }

  writeValue(value: string | null | undefined): void {
    const texto = value ?? '';
    if (texto === this.text()) return;
    this.text.set(texto);
    this.cents.set(this.estadoDoTexto(texto) ?? CENTAVOS_VAZIO);
    // Uma expressão (`100+2,20`) não cabe no modo centavos: abre na calculadora para não perdê-la.
    if (!this.calculadora() && texto.trim() !== '' && !NUMERO_SIMPLES.test(texto.trim())) {
      this.mode.set('calculadora');
    }
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  /** Alterna centavos ↔ calculadora, guarda a escolha e converte o que já foi digitado. */
  protected toggleMode(): void {
    const proximo: ModoValor = this.calculadora() ? 'centavos' : 'calculadora';
    salvarModo(proximo);
    if (proximo === 'centavos') {
      const estado = this.estadoDoTexto(this.text()) ?? CENTAVOS_VAZIO;
      this.cents.set(estado);
      this.mode.set(proximo);
      this.emitir(this.textoDosCentavos(estado));
    } else {
      this.mode.set(proximo);
    }
    if (!this.keypad()) this.focus();
  }

  /** Modo centavos: intercepta a edição antes do navegador e aplica a regra de app de banco. */
  protected onBeforeInput(event: InputEvent): void {
    if (this.calculadora() || !event.cancelable) return;
    event.preventDefault();
    if (this.disabled()) return;
    const el = event.target as HTMLInputElement;
    const tipo = event.inputType;
    const tudoSelecionado =
      (el.selectionStart ?? 0) === 0 && (el.selectionEnd ?? 0) === el.value.length;
    const selecao = (el.selectionStart ?? 0) !== (el.selectionEnd ?? 0);

    if (tipo.startsWith('delete')) {
      if (selecao || tipo !== 'deleteContentBackward') {
        if (selecao || tudoSelecionado) this.aplicarCentavos(CENTAVOS_VAZIO, el);
        else this.sincronizarCampo(el);
        return;
      }
      this.aplicarCentavos(apagarCentavos(this.cents()), el);
      return;
    }

    const dados = event.data ?? event.dataTransfer?.getData('text/plain') ?? '';
    if (dados.length === 1 && tipo === 'insertText') {
      const base = selecao ? CENTAVOS_VAZIO : this.cents();
      this.aplicarCentavos(this.tecla(base, dados), el);
      return;
    }
    // Colar, preenchimento automático ou texto inteiro de uma vez: lê como número (ou expressão).
    const colado = this.estadoDoTexto(dados, true);
    if (colado !== null) this.aplicarCentavos(colado, el);
    else this.sincronizarCampo(el);
  }

  protected onInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    if (this.calculadora()) {
      const apagando = event instanceof InputEvent && event.inputType.startsWith('delete');
      if (!apagando) filtrarCampo(el, separadores(), { operadores: true, negativo: true });
      this.update(el.value);
      return;
    }
    // Modo centavos sem `beforeinput` cancelável (alguns teclados do Android): compara com o que
    // estava no campo para saber se foi uma tecla, um ⌫ ou um texto inteiro.
    this.aplicarCentavos(this.inferirCentavos(this.display(), el.value), el);
  }

  protected press(k: AmountKey): void {
    if (!this.calculadora()) {
      let estado = this.cents();
      for (const c of k.insert) estado = this.tecla(estado, c);
      this.aplicarCentavos(estado);
      return;
    }
    const sep = separadores();
    const proximo = filtrarValor(this.text() + k.insert, sep, { operadores: true, negativo: true });
    if (proximo !== this.text()) this.update(proximo);
  }

  protected backspace(): void {
    if (!this.calculadora()) {
      this.aplicarCentavos(apagarCentavos(this.cents()));
      return;
    }
    this.update(this.text().slice(0, -1));
  }

  protected touch(): void {
    this.onTouched();
  }

  protected isBackspace(k: AmountKey): boolean {
    return k.label === BACKSPACE;
  }

  /** Operadores e parênteses ganham outra cor no teclado. */
  protected ehOperador(k: AmountKey): boolean {
    return !/^[0-9,.]+$/.test(k.label) && !this.isBackspace(k);
  }

  private tecla(estado: EstadoCentavos, c: string): EstadoCentavos {
    return teclaCentavos(estado, c, separadores(), this.allowNonPositive());
  }

  /**
   * Texto (do formulário ou colado) → estado do modo centavos; `null` se não for um valor. Com
   * `limpar`, tenta de novo sem os caracteres inválidos (`R$ 45,90` → `45,90`).
   */
  private estadoDoTexto(texto: string, limpar = false): EstadoCentavos | null {
    if (texto.trim() === '') return CENTAVOS_VAZIO;
    let r = parseTypedValue(texto, true);
    for (const operadores of [true, false]) {
      if (r.ok || !limpar) break;
      r = parseTypedValue(filtrarValor(texto, separadores(), { operadores, negativo: true }), true);
    }
    if (!r.ok) return null;
    const cents = this.allowNonPositive() ? r.cents : Math.abs(r.cents);
    return estadoDeCentavos(cents);
  }

  /**
   * Valor do formulário no modo centavos, na forma mais curta que a pessoa digitaria: `45,90`,
   * `1234,56`, `30` (reais inteiros sem `,00`), `-99,90`.
   */
  private textoDosCentavos(estado: EstadoCentavos): string {
    if (estado.bruto === '') return '';
    const cents = centavosDoEstado(estado);
    return cents % 100 === 0 ? String(cents / 100) : centavosParaTexto(cents);
  }

  /** Deduz a edição feita direto no campo (sem `beforeinput`) a partir do texto antes e depois. */
  private inferirCentavos(antes: string, depois: string): EstadoCentavos {
    if (depois === '') return CENTAVOS_VAZIO;
    if (depois.length === antes.length + 1) {
      for (let i = 0; i < depois.length; i++) {
        if (depois.slice(0, i) + depois.slice(i + 1) === antes) {
          return this.tecla(this.cents(), depois[i]);
        }
      }
    }
    if (depois.length === antes.length - 1 && antes.startsWith(depois)) {
      return apagarCentavos(this.cents());
    }
    return this.estadoDoTexto(depois, true) ?? this.cents();
  }

  private aplicarCentavos(estado: EstadoCentavos, el?: HTMLInputElement): void {
    if (this.disabled()) return;
    this.cents.set(estado);
    this.emitir(this.textoDosCentavos(estado));
    this.onTouched();
    this.sincronizarCampo(el ?? this.field()?.nativeElement);
  }

  /** Deixa o campo mostrando o valor formatado, com o cursor no fim. */
  private sincronizarCampo(el: HTMLInputElement | undefined): void {
    if (el === undefined) return;
    const valor = this.display();
    if (el.value !== valor) el.value = valor;
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(valor.length, valor.length);
      } catch {
        // sem seleção
      }
    }
  }

  private emitir(value: string): void {
    if (value === this.text()) return;
    this.text.set(value);
    this.onChange(value);
  }

  private update(value: string): void {
    if (this.disabled() || value.length > MAX_LENGTH) {
      return;
    }

    this.text.set(value);
    this.onChange(value);
    this.onTouched();
  }
}
