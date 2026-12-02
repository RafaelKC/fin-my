import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { redefinirPreferenciasParaTeste } from '../../core/i18n/preferencias';
import { AmountInput } from './amount-input';
import { CHAVE_MODO_VALOR } from './amount-logic';

@Component({
  imports: [ReactiveFormsModule, AmountInput],
  template: `<app-amount-input [formControl]="control" [allowNonPositive]="nonPositive()" />`,
})
class HostComponent {
  control = new FormControl<string>('', { nonNullable: true });
  nonPositive = signal(false);
}

function setup(coarse: boolean): {
  fixture: ComponentFixture<HostComponent>;
  host: HostComponent;
  el: HTMLElement;
} {
  window.matchMedia = ((q: string) =>
    ({ matches: coarse && q.includes('coarse'), media: q }) as MediaQueryList) as typeof matchMedia;
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  return { fixture, host: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

const press = (el: HTMLElement, name: string): void =>
  (el.querySelector(`button[aria-label="${name}"]`) as HTMLButtonElement).click();
const preview = (el: HTMLElement): string =>
  (el.querySelector('.amount__preview') as HTMLElement).textContent!.trim();

const field = (el: HTMLElement): HTMLInputElement => el.querySelector('input') as HTMLInputElement;

/** Simula uma edição do navegador: `beforeinput` cancelável e, se não cancelado, aplica e `input`. */
function editar(el: HTMLElement, inputType: string, data: string | null = null): void {
  const input = field(el);
  const ev = new InputEvent('beforeinput', { inputType, data, cancelable: true, bubbles: true });
  if (!input.dispatchEvent(ev)) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  if (inputType.startsWith('insert')) {
    input.value = input.value.slice(0, start) + (data ?? '') + input.value.slice(end);
  } else if (inputType === 'deleteContentBackward') {
    input.value = input.value.slice(0, Math.max(0, start - 1)) + input.value.slice(end);
  }
  input.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true }));
}

const digitar = (el: HTMLElement, texto: string): void => {
  for (const c of texto) editar(el, 'insertText', c);
};

describe('AmountInput', () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
    redefinirPreferenciasParaTeste();
    localStorage.removeItem(CHAVE_MODO_VALOR);
  });

  describe('modo centavos (padrão)', () => {
    it('os dígitos entram pela direita e ⌫ tira o último (0,02 → 0,25 → 2,50 → 25,00)', () => {
      const { fixture, host, el } = setup(false);
      expect(field(el).getAttribute('data-modo')).toBe('centavos');
      expect(field(el).getAttribute('inputmode')).toBe('numeric');
      expect(field(el).placeholder).toBe('0,00');
      const vistos: string[] = [];
      for (const c of '0250') {
        digitar(el, c);
        fixture.detectChanges();
        vistos.push(field(el).value);
      }
      // O primeiro 0 (zero à esquerda) não muda nada.
      expect(vistos).toEqual(['', '0,02', '0,25', '2,50']);
      digitar(el, '0');
      fixture.detectChanges();
      expect(field(el).value).toBe('25,00');
      expect(host.control.value).toBe('25');
      expect(preview(el)).toBe('');

      editar(el, 'deleteContentBackward');
      fixture.detectChanges();
      expect(field(el).value).toBe('2,50');
      expect(host.control.value).toBe('2,50');
    });

    it('mostra o milhar e manda o valor sem milhar, como antes', () => {
      const { fixture, host, el } = setup(false);
      digitar(el, '123456');
      fixture.detectChanges();
      expect(field(el).value).toBe('1.234,56');
      expect(host.control.value).toBe('1234,56');
    });

    it('digitar o valor formatado (45,90 · 1.234,56 · 45,9 · 45,) dá esse valor', () => {
      const { fixture, host, el } = setup(false);
      const casos: [string, string][] = [
        ['45,90', '45,90'],
        ['1.234,56', '1.234,56'],
        ['45,9', '45,90'],
        ['45,', '45,00'],
        ['7,123', '7,12'],
      ];
      for (const [texto, esperado] of casos) {
        editar(el, 'deleteContentBackward');
        host.control.setValue('');
        fixture.detectChanges();
        digitar(el, texto);
        fixture.detectChanges();
        expect(field(el).value).toBe(esperado);
      }
      expect(host.control.value).toBe('7,12');
    });

    it('barra letras, operadores e separadores repetidos (22.00..m)', () => {
      const { fixture, host, el } = setup(false);
      digitar(el, '22.00..m+x');
      fixture.detectChanges();
      expect(field(el).value).toBe('22,00');
      expect(host.control.value).toBe('22');
      digitar(el, 'abc-');
      fixture.detectChanges();
      expect(field(el).value).toBe('22,00');
    });

    it('colar lê o número inteiro (ou a expressão) e ignora lixo', () => {
      const { fixture, host, el } = setup(false);
      editar(el, 'insertFromPaste', 'R$ 1.234,56');
      fixture.detectChanges();
      expect(field(el).value).toBe('1.234,56');
      expect(host.control.value).toBe('1234,56');

      editar(el, 'insertFromPaste', '10+5');
      fixture.detectChanges();
      expect(host.control.value).toBe('15');

      editar(el, 'insertFromPaste', 'abc');
      fixture.detectChanges();
      expect(host.control.value).toBe('15');
      expect(field(el).value).toBe('15,00');
    });

    it('sem beforeinput (teclado do Android): deduz a tecla pelo texto do campo', () => {
      const { fixture, host, el } = setup(false);
      const input = field(el);
      for (const c of '4590') {
        input.value = input.value + c;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      }
      expect(input.value).toBe('45,90');
      input.value = input.value.slice(0, -1);
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(input.value).toBe('4,59');
      input.value = '1234,5x';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(input.value).toBe('1.234,50');
      expect(host.control.value).toBe('1234,50');
    });

    it('separador ponto: 1,234.56 na tela e 1234.56 no formulário', () => {
      redefinirPreferenciasParaTeste({ decimalSeparator: 'dot', language: 'en' });
      const { fixture, host, el } = setup(false);
      expect(field(el).placeholder).toBe('0.00');
      digitar(el, '1,234.5');
      fixture.detectChanges();
      expect(field(el).value).toBe('1,234.50');
      expect(host.control.value).toBe('1234.50');
    });

    it('edição: mostra o valor salvo e continua dele; expressão abre na calculadora', () => {
      const { fixture, host, el } = setup(false);
      host.control.setValue('44,99');
      fixture.detectChanges();
      expect(field(el).value).toBe('44,99');
      editar(el, 'deleteContentBackward');
      fixture.detectChanges();
      expect(host.control.value).toBe('4,49');

      host.control.setValue('100+2,20');
      fixture.detectChanges();
      expect(field(el).getAttribute('data-modo')).toBe('calculadora');
      expect(field(el).value).toBe('100+2,20');
      expect(preview(el)).toBe('= R$ 102,20');
      // Abrir uma expressão não muda a escolha salva.
      expect(localStorage.getItem(CHAVE_MODO_VALOR)).toBeNull();
    });

    it('negativo só com allowNonPositive (− ou ±)', () => {
      const { fixture, host, el } = setup(false);
      digitar(el, '-5');
      fixture.detectChanges();
      expect(host.control.value).toBe('0,05');
      host.nonPositive.set(true);
      fixture.detectChanges();
      digitar(el, '-');
      fixture.detectChanges();
      expect(field(el).value).toBe('-0,05');
      expect(host.control.value).toBe('-0,05');
    });

    it('teclado próprio no celular: dígitos, 00, ⌫ e ± só quando aceita negativo', () => {
      const { fixture, host, el } = setup(true);
      const labels = () =>
        Array.from(el.querySelectorAll('.keypad button')).map((b) => b.textContent!.trim());
      expect(labels()).toEqual(['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0', '⌫']);
      expect(field(el).getAttribute('inputmode')).toBe('none');
      press(el, '2');
      press(el, '5');
      press(el, '00');
      fixture.detectChanges();
      expect(field(el).value).toBe('25,00');
      expect(host.control.value).toBe('25');
      press(el, 'apagar');
      fixture.detectChanges();
      expect(field(el).value).toBe('2,50');

      host.nonPositive.set(true);
      fixture.detectChanges();
      expect(labels()).toContain('±');
      press(el, 'inverter sinal');
      fixture.detectChanges();
      expect(host.control.value).toBe('-2,50');
    });

    it('o botão da calculadora alterna o modo, converte o valor e guarda a escolha', () => {
      const { fixture, host, el } = setup(false);
      const botao = el.querySelector('[data-testid="modo-calculadora"]') as HTMLButtonElement;
      expect(botao.getAttribute('aria-pressed')).toBe('false');
      expect(botao.getAttribute('aria-label')).toBe('Modo calculadora');
      digitar(el, '4590');
      botao.click();
      fixture.detectChanges();
      expect(botao.getAttribute('aria-pressed')).toBe('true');
      expect(localStorage.getItem(CHAVE_MODO_VALOR)).toBe('calculadora');
      expect(field(el).value).toBe('45,90');
      expect(field(el).getAttribute('inputmode')).toBe('text');

      digitar(el, '+10');
      fixture.detectChanges();
      expect(host.control.value).toBe('45,90+10');
      expect(preview(el)).toBe('= R$ 55,90');

      botao.click();
      fixture.detectChanges();
      expect(localStorage.getItem(CHAVE_MODO_VALOR)).toBe('centavos');
      expect(field(el).value).toBe('55,90');
      expect(host.control.value).toBe('55,90');
    });
  });

  describe('separador decimal ponto (Perfil)', () => {
    beforeEach(() => localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora'));
    it('digitação, prévia, placeholder e tecla usam o ponto; o valor do campo fica como digitado', () => {
      redefinirPreferenciasParaTeste({ decimalSeparator: 'dot', language: 'en' });
      const { fixture, host, el } = setup(true);
      const input = el.querySelector('input') as HTMLInputElement;
      expect(input.placeholder).toBe('0.00');

      press(el, '1');
      press(el, 'period');
      press(el, '5');
      fixture.detectChanges();
      expect(host.control.value).toBe('1.5');
      expect(preview(el)).toBe('= R$ 1.50');

      input.value = '1,234.56';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(preview(el)).toBe('= R$ 1,234.56');
    });
  });

  describe('computador (pointer: fine)', () => {
    beforeEach(() => localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora'));
    it('não mostra o teclado e aceita digitação no campo', () => {
      const { fixture, host, el } = setup(false);
      expect(el.querySelector('.keypad')).toBeNull();

      const input = el.querySelector('input') as HTMLInputElement;
      input.value = '12,50+3';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(host.control.value).toBe('12,50+3');
      expect(preview(el)).toBe('= R$ 15,50');
      expect(input.readOnly).toBe(false);
    });

    it('mostra a mensagem de erro do parser e some quando vazio', () => {
      const { fixture, host, el } = setup(false);
      const input = el.querySelector('input') as HTMLInputElement;

      input.value = '10/0';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(preview(el)).toBe('Divisão por zero');
      expect(input.getAttribute('aria-invalid')).toBe('true');

      input.value = 'abc';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(input.value).toBe('');

      input.value = '2+';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(preview(el)).toContain('Valor inválido');

      input.value = '';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(preview(el)).toBe('');
      expect(host.control.value).toBe('');
    });

    it('rejeita zero por padrão e aceita com allowNonPositive', () => {
      const { fixture, host, el } = setup(false);
      host.control.setValue('0');
      fixture.detectChanges();
      expect(preview(el)).toBe('Informe um valor maior que zero');

      host.nonPositive.set(true);
      fixture.detectChanges();
      expect(preview(el)).toBe('= R$ 0,00');
    });
  });

  describe('celular (pointer: coarse)', () => {
    beforeEach(() => localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora'));
    it('mostra as 18 teclas com alvo mínimo de 44 px declarado', () => {
      const { el } = setup(true);
      const buttons = el.querySelectorAll('.keypad button');
      expect(buttons.length).toBe(18);
      const labels = Array.from(buttons).map((b) => b.textContent!.trim());
      expect(labels).toEqual(expect.arrayContaining([...'0123456789,+−×÷()⌫'].map((c) => c)));
      expect((el.querySelector('input') as HTMLInputElement).readOnly).toBe(true);
      expect(el.querySelector('input')!.getAttribute('inputmode')).toBe('none');
    });

    it('monta a expressão com × e − mapeados para * e - e calcula a pré-visualização', () => {
      const { fixture, host, el } = setup(true);
      for (const k of [
        'abrir parênteses',
        '3',
        'somar',
        '2',
        'fechar parênteses',
        'multiplicar',
        '2',
        'vírgula',
        '5',
      ]) {
        press(el, k);
      }
      fixture.detectChanges();
      expect(host.control.value).toBe('(3+2)*2,5');
      expect(preview(el)).toBe('= R$ 12,50');

      press(el, 'subtrair');
      press(el, '2');
      press(el, 'dividir');
      press(el, '4');
      fixture.detectChanges();
      expect(host.control.value).toBe('(3+2)*2,5-2÷4');
      expect(preview(el)).toBe('= R$ 12,00');
    });

    it('⌫ apaga o último caractere', () => {
      const { fixture, host, el } = setup(true);
      press(el, '1');
      press(el, '2');
      press(el, 'apagar');
      fixture.detectChanges();
      expect(host.control.value).toBe('1');
      press(el, 'apagar');
      press(el, 'apagar');
      expect(host.control.value).toBe('');
    });

    it('marca como tocado e respeita desabilitado', () => {
      const { fixture, host, el } = setup(true);
      expect(host.control.touched).toBe(false);
      press(el, '5');
      expect(host.control.touched).toBe(true);

      host.control.disable();
      fixture.detectChanges();
      expect((el.querySelector('input') as HTMLInputElement).disabled).toBe(true);
      expect((el.querySelector('.keypad button') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('calculadora: barra letras e separadores repetidos, ao digitar e ao colar', () => {
    localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora');
    const { fixture, host, el } = setup(false);
    digitar(el, '22.00..m');
    fixture.detectChanges();
    expect(host.control.value).toBe('22.00');
    editar(el, 'deleteContentBackward');
    editar(el, 'deleteContentBackward');
    editar(el, 'deleteContentBackward');
    digitar(el, ',5,5++3x2');
    fixture.detectChanges();
    expect(host.control.value).toBe('22,55+3*2');
    expect(preview(el)).toBe('= R$ 28,55');

    field(el).select();
    editar(el, 'insertFromPaste', 'R$ (10 + 2) × 3abc');
    fixture.detectChanges();
    expect(host.control.value).toBe('(10+2)*3');
  });

  it('calculadora no celular: tecla de separador repetida não entra', () => {
    localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora');
    const { fixture, host, el } = setup(true);
    press(el, '1');
    press(el, 'vírgula');
    press(el, 'vírgula');
    press(el, '5');
    press(el, 'somar');
    press(el, 'somar');
    fixture.detectChanges();
    expect(host.control.value).toBe('1,5+');
  });

  it('reflete valor definido pelo formulário (writeValue)', () => {
    localStorage.setItem(CHAVE_MODO_VALOR, 'calculadora');
    const { fixture, host, el } = setup(false);
    host.control.setValue('100+2,20');
    fixture.detectChanges();
    expect((el.querySelector('input') as HTMLInputElement).value).toBe('100+2,20');
    expect(preview(el)).toBe('= R$ 102,20');
  });
});
