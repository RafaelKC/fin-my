import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  forwardRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { Icone } from '@/shared/ui/icone';
import {
  dicaFormato,
  FormatoData,
  FormatoDataService,
  formatarData,
  interpretarData,
  mascararData,
} from './formato-data';
import { TPipe, traduzivel } from '@/core/i18n';

/**
 * Campo de data com exibição fixa no formato do app (padrão `dd/mm/aaaa`), independente do idioma
 * do aparelho ou do WebView. O `<input type="date">` nativo mostra a data no formato do sistema
 * (ex.: `mm/dd/yyyy` num Android em inglês); aqui a pessoa digita num campo de texto com máscara
 * e o botão de calendário abre o seletor nativo só para escolher o dia.
 *
 * O valor do formulário é sempre ISO (`AAAA-MM-DD`); enquanto o texto não é uma data completa e
 * válida, o valor é `''` (como no campo nativo). Funciona com `ngModel` e `formControlName`, e
 * fica desabilitado também dentro de um `<fieldset disabled>`.
 */
@Component({
  selector: 'app-campo-data',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, CampoDirective, Icone],
  templateUrl: './campo-data.html',
  styleUrl: './campo-data.scss',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CampoData), multi: true },
  ],
})
export class CampoData implements ControlValueAccessor {
  /** `id` do campo de texto, para o `<label for>` de quem usa. */
  readonly inputId = input.required<string>();
  /** Formato de exibição; sem ele, o do app (`FormatoDataService`). */
  readonly formato = input<FormatoData | null>(null);
  readonly rotuloCalendario = input<string>(traduzivel('Abrir calendário'));

  private readonly formatos = inject(FormatoDataService);
  private readonly nativo = viewChild<ElementRef<HTMLInputElement>>('nativo');

  protected readonly formatoAtual = computed(() => this.formato() ?? this.formatos.formato());
  protected readonly dica = computed(() => dicaFormato(this.formatoAtual()));
  protected readonly texto = signal('');
  protected readonly iso = signal('');
  protected readonly disabled = signal(false);
  protected readonly tocado = signal(false);
  protected readonly invalido = computed(
    () => this.texto().trim() !== '' && interpretarData(this.texto(), this.formatoAtual()) === null,
  );
  protected readonly erroId = computed(() => `${this.inputId()}-erro`);

  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    // Troca de formato (preferência da pessoa): reescreve a data já escolhida no formato novo.
    effect(() => {
      const formato = this.formatoAtual();
      const iso = untracked(this.iso);
      if (iso !== '') this.texto.set(formatarData(iso, formato));
    });
  }

  writeValue(value: string | null | undefined): void {
    const iso = value ?? '';
    // O próprio campo emitiu este valor (ex.: `''` enquanto digita): não apaga o texto.
    if (iso === this.iso()) return;
    this.iso.set(iso);
    this.texto.set(formatarData(iso, this.formatoAtual()));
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

  protected aoDigitar(event: Event): void {
    const campo = event.target as HTMLInputElement;
    let texto = campo.value;
    // Máscara só digitando no fim: editar no meio não pula o cursor.
    const noFim = campo.selectionStart === null || campo.selectionStart >= texto.length;
    if (noFim) {
      const mascarado = mascararData(texto, this.formatoAtual());
      if (mascarado !== texto) {
        texto = mascarado;
        campo.value = texto;
      }
    }
    this.texto.set(texto);
    this.emitir(interpretarData(texto, this.formatoAtual()) ?? '');
  }

  protected aoSair(): void {
    this.tocado.set(true);
    const iso = interpretarData(this.texto(), this.formatoAtual());
    // Normaliza `1/3/26` → `01/03/2026` ao sair do campo.
    if (iso !== null) this.texto.set(formatarData(iso, this.formatoAtual()));
    this.onTouched();
  }

  protected abrirCalendario(): void {
    const nativo = this.nativo()?.nativeElement;
    if (!nativo || this.disabled()) return;
    nativo.value = this.iso();
    try {
      nativo.showPicker();
    } catch {
      nativo.focus();
      nativo.click();
    }
  }

  protected aoEscolher(event: Event): void {
    const iso = (event.target as HTMLInputElement).value;
    if (interpretarData(iso, this.formatoAtual()) === null) return;
    this.texto.set(formatarData(iso, this.formatoAtual()));
    this.tocado.set(true);
    this.emitir(iso);
    this.onTouched();
  }

  private emitir(iso: string): void {
    if (iso === this.iso()) return;
    this.iso.set(iso);
    this.onChange(iso);
  }
}
