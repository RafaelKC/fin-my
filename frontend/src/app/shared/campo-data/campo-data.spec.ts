import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CampoData } from './campo-data';
import { FormatoDataService } from './formato-data';
import { redefinirPreferenciasParaTeste } from '../../core/i18n/preferencias';

// O formato de data é estado global (preferências da pessoa): volta ao padrão a cada teste.
afterEach(() => redefinirPreferenciasParaTeste());

@Component({
  imports: [ReactiveFormsModule, CampoData],
  template: `
    <label for="data">Data</label>
    <app-campo-data inputId="data" [formControl]="control" />
  `,
})
class HostReativo {
  control = new FormControl<string>('2026-03-05', { nonNullable: true });
}

@Component({
  imports: [FormsModule, CampoData],
  template: `
    <fieldset [disabled]="bloqueado()">
      <app-campo-data
        inputId="data"
        [ngModel]="data()"
        (ngModelChange)="data.set($event)"
        [ngModelOptions]="{ standalone: true }"
      />
    </fieldset>
  `,
})
class HostSinal {
  data = signal('2026-12-31');
  bloqueado = signal(false);
}

describe('CampoData', () => {
  let fixture: ComponentFixture<HostReativo>;
  let el: HTMLElement;
  const campo = () => el.querySelector<HTMLInputElement>('#data')!;
  const digitar = (valor: string) => {
    campo().value = valor;
    campo().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(HostReativo);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it('mostra a data em dd/mm/aaaa, com rótulo e dica', () => {
    expect(campo().value).toBe('05/03/2026');
    expect(campo().type).toBe('text');
    expect(campo().placeholder).toBe('dd/mm/aaaa');
    expect(el.querySelector('label')!.htmlFor).toBe('data');
    expect(el.querySelector('button[aria-label="Abrir calendário"]')).not.toBeNull();
  });

  it('emite ISO ao completar a data e vazio enquanto incompleta', () => {
    digitar('1');
    expect(fixture.componentInstance.control.value).toBe('');
    digitar('1004');
    expect(campo().value).toBe('10/04');
    digitar('10/04/2026');
    expect(fixture.componentInstance.control.value).toBe('2026-04-10');
  });

  it('aceita ISO colada e normaliza ao sair', () => {
    digitar('2026-01-28');
    expect(fixture.componentInstance.control.value).toBe('2026-01-28');
    campo().dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(campo().value).toBe('28/01/2026');
  });

  it('avisa data inválida só depois de sair do campo', () => {
    digitar('31/02/2026');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    campo().dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Use dd/mm/aaaa');
    expect(campo().getAttribute('aria-invalid')).toBe('true');
    expect(campo().getAttribute('aria-describedby')).toBe('data-erro');
    expect(fixture.componentInstance.control.value).toBe('');
  });

  it('escolher no calendário nativo preenche o campo', () => {
    const nativo = el.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(nativo.getAttribute('aria-hidden')).toBe('true');
    expect(nativo.tabIndex).toBe(-1);
    nativo.value = '2026-07-09';
    nativo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(campo().value).toBe('09/07/2026');
    expect(fixture.componentInstance.control.value).toBe('2026-07-09');
  });

  it('o botão de calendário abre o seletor nativo', () => {
    const nativo = el.querySelector<HTMLInputElement>('input[type="date"]')!;
    const showPicker = vi.fn();
    Object.defineProperty(nativo, 'showPicker', { value: showPicker, configurable: true });
    el.querySelector<HTMLButtonElement>('button[aria-label="Abrir calendário"]')!.click();
    expect(showPicker).toHaveBeenCalled();
    expect(nativo.value).toBe('2026-03-05');
  });

  it('valor novo vindo do formulário substitui o texto', () => {
    fixture.componentInstance.control.setValue('2025-11-30');
    fixture.detectChanges();
    expect(campo().value).toBe('30/11/2025');
  });

  it('desabilita pelo formulário', () => {
    fixture.componentInstance.control.disable();
    fixture.detectChanges();
    expect(campo().disabled).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
  });

  it('segue o formato do app', () => {
    TestBed.inject(FormatoDataService).definir('MM/dd/yyyy');
    fixture.componentInstance.control.setValue('2026-08-01');
    fixture.detectChanges();
    expect(campo().value).toBe('08/01/2026');
    expect(campo().placeholder).toBe('mm/dd/aaaa');
  });

  it('reescreve a data já escolhida quando o formato do app muda', () => {
    TestBed.inject(FormatoDataService).definir('yyyy-MM-dd');
    fixture.detectChanges();
    expect(campo().value).toBe('2026-03-05');
  });
});

describe('CampoData com ngModel e fieldset', () => {
  it('lê e grava o sinal e fica bloqueado no fieldset desabilitado', async () => {
    const fixture = TestBed.createComponent(HostSinal);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const campo = el.querySelector<HTMLInputElement>('#data')!;
    expect(campo.value).toBe('31/12/2026');

    campo.value = '01/01/2027';
    campo.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.data()).toBe('2027-01-01');

    fixture.componentInstance.bloqueado.set(true);
    fixture.detectChanges();
    expect(campo.matches(':disabled')).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('button')!.matches(':disabled')).toBe(true);
  });
});
