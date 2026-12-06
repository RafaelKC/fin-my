import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { monthShortLabel, parseTypedValue, valueExpressionMessage } from '../../core/money';
import { AmountInput } from '../../shared/amount-input/amount-input';
import { DESCRICAO_MAX } from '../lancamento/entry.models';
import { NovoItemKind } from './planning.models';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { TPipe, t } from '@/core/i18n';
import { Icone } from '@/shared/ui/icone';
import { DiaRegra } from '../../shared/dia-regra/dia-regra';
import { DayRule, erroDoDia, numeroDaRegra } from '../../shared/dia-regra/dia-regra-logic';

export interface OpcaoCarteira {
  id: string;
  name: string;
}

export interface NovaLinhaData {
  carteiras: OpcaoCarteira[];
  /** Cartões ativos, para o tipo "Crédito" (sem cartões, a opção não aparece). */
  cartoes?: OpcaoCarteira[];
  /** Carteira principal, escolhida de início. */
  carteiraPadrao: string;
  /** Meses `AAAA-MM` do ano mostrado. */
  meses: string[];
  /** Meses já marcados (o mês aberto, se houver). */
  mesesMarcados: string[];
}

export interface NovaLinhaResultado {
  kind: NovoItemKind;
  description: string;
  /** Só no crédito: o cartão. */
  creditCardId?: string;
  walletId: string;
  /** O dia (dia fixo) ou o N (Nº dia útil); 31 nas regras de último dia. */
  day: number;
  /** Regra do dia (#273). */
  dayRule: DayRule;
  /** Valor planejado (`''` cria o item vazio). */
  amount: string;
  /** Meses que recebem o valor (vazio quando não há valor). */
  months: string[];
}

/**
 * Diálogo "Novo item" (antiga "Nova linha", US1.7; 011 RD-006): tipo, descrição, valor, meses,
 * carteira e dia. Com valor e meses, a página cria os previstos de uma vez; sem valor, o item vazio
 * só vive na tela até receber valores. No tipo "Crédito", o item é um gasto previsto num cartão:
 * pede o cartão (no lugar de carteira e dia) e o valor conta na fatura que vence em cada mês marcado.
 */
@Component({
  selector: 'app-nova-linha-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    Icone,
    ZardButtonComponent,
    CampoDirective,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
    ZardNativeSelectDirective,
    ReactiveFormsModule,
    AmountInput,
    DiaRegra,
  ],
  styleUrl: './dialogos.scss',
  template: `
    <h2 z-dialog-title>{{ 'Novo item' | t }}</h2>
    <div class="dialogo-corpo">
      <p class="ajuda">
        {{
          'Um item é algo que entra ou sai do seu dinheiro, como "Salário", "IPVA" ou "Academia". O valor vira um lançamento previsto em cada mês marcado (no crédito, um gasto previsto na fatura do cartão).'
            | t
        }}
      </p>
      <div class="campo">
        <span id="nl-tipo">{{ 'Tipo' | t }}</span>
        <div class="opcoes" role="group" aria-labelledby="nl-tipo">
          <button
            type="button"
            class="chip"
            data-testid="nova-linha-saida"
            [attr.aria-pressed]="kind() === 'expense'"
            (click)="kind.set('expense')"
          >
            {{ 'Saída' | t }}
          </button>
          <button
            type="button"
            class="chip"
            data-testid="nova-linha-entrada"
            [attr.aria-pressed]="kind() === 'income'"
            (click)="kind.set('income')"
          >
            {{ 'Entrada' | t }}
          </button>
          @if (cartoes.length > 0) {
            <button
              type="button"
              class="chip"
              data-testid="nova-linha-credito"
              [attr.aria-pressed]="kind() === 'card'"
              (click)="kind.set('card')"
            >
              <app-icone nome="credit_card" />
              {{ 'Crédito' | t }}
            </button>
          }
        </div>
      </div>
      @if (kind() === 'card') {
        <div class="campo">
          <label for="nl-cartao">{{ 'Cartão' | t }}</label>
          <select
            z-native-select
            id="nl-cartao"
            data-testid="nova-linha-cartao"
            (change)="cartao.set($any($event.target).value)"
          >
            @for (c of cartoes; track c.id) {
              <option [value]="c.id" [selected]="c.id === cartao()">{{ c.name }}</option>
            }
          </select>
          <span class="ajuda" data-testid="nova-linha-ajuda-credito">{{
            'O valor entra na fatura do cartão que vence em cada mês marcado, sem criar compra nem saída da carteira. Conta no previsto até a fatura fechar.'
              | t
          }}</span>
        </div>
      }
      <div class="campo">
        <label for="nl-descricao">{{ 'Descrição' | t }}</label>
        <input
          appCampo
          id="nl-descricao"
          type="text"
          data-testid="nova-linha-descricao"
          autocomplete="off"
          [maxLength]="descricaoMax"
          [value]="descricao()"
          (input)="descricao.set($any($event.target).value)"
        />
      </div>
      <app-amount-input [formControl]="valor" [label]="'Valor por mês (opcional)' | t" />
      <fieldset class="meses" data-testid="nova-linha-meses">
        <legend class="legenda-meses">
          {{ 'Em quais meses?' | t }}
          <span class="atalhos">
            <button type="button" class="link" data-testid="meses-todos" (click)="marcarTodos()">
              {{ 'Todos' | t }}
            </button>
            <button type="button" class="link" data-testid="meses-nenhum" (click)="limparMeses()">
              {{ 'Nenhum' | t }}
            </button>
          </span>
        </legend>
        @for (m of data.meses; track m) {
          <label>
            <input
              type="checkbox"
              [attr.data-mes]="m"
              [checked]="meses().has(m)"
              (change)="alternarMes(m)"
            />
            {{ rotulo(m) }}
          </label>
        }
      </fieldset>
      @if (erroValor(); as mensagem) {
        <p class="erro" role="alert" data-testid="nova-linha-erro">{{ mensagem | t }}</p>
      }
      @if (kind() !== 'card') {
        <details class="mais" data-testid="nova-linha-mais">
          <summary>{{ 'Carteira e dia do mês' | t }}</summary>
          <div class="campo">
            <label for="nl-carteira">{{ 'Carteira' | t }}</label>
            <select
              z-native-select
              id="nl-carteira"
              data-testid="nova-linha-carteira"
              (change)="carteira.set($any($event.target).value)"
            >
              @for (c of data.carteiras; track c.id) {
                <option [value]="c.id" [selected]="c.id === carteira()">{{ c.name }}</option>
              }
            </select>
          </div>
          <div class="campo" data-testid="nova-linha-dia">
            <app-dia-regra
              id="nl-dia"
              [(regra)]="regraDia"
              [(dia)]="dia"
              [mesExemplo]="mesDoExemplo()"
            />
          </div>
        </details>
      }
    </div>
    <footer z-dialog-footer>
      <button
        z-button
        zType="outline"
        type="button"
        class="botao"
        data-testid="cancelar"
        (click)="ref.close(null)"
      >
        {{ 'Cancelar' | t }}
      </button>
      <button
        z-button
        type="button"
        class="botao principal"
        data-testid="nova-linha-criar"
        [disabled]="!valido()"
        (click)="criar()"
      >
        {{ 'Criar item' | t }}
      </button>
    </footer>
  `,
})
export class NovaLinhaDialog {
  protected readonly data = inject<NovaLinhaData>(DADOS_DIALOGO);
  protected readonly ref =
    inject<DialogoRef<NovaLinhaDialog, NovaLinhaResultado | null>>(DialogoRef);
  protected readonly descricaoMax = DESCRICAO_MAX;

  protected readonly cartoes = this.data.cartoes ?? [];
  protected readonly kind = signal<NovoItemKind>('expense');
  protected readonly cartao = signal(this.cartoes[0]?.id ?? '');
  protected readonly descricao = signal('');
  protected readonly carteira = signal(this.data.carteiraPadrao);
  protected readonly dia = signal('1');
  protected readonly regraDia = signal<DayRule>('fixed');
  /** Mês do exemplo da regra de dia: o primeiro marcado, senão o primeiro do ano. */
  protected readonly mesDoExemplo = computed(
    () => this.data.meses.find((m) => this.meses().has(m)) ?? this.data.meses[0],
  );
  protected readonly valor = new FormControl('', { nonNullable: true });
  private readonly textoValor = toSignal(this.valor.valueChanges, { initialValue: '' });
  protected readonly meses = signal<ReadonlySet<string>>(new Set(this.data.mesesMarcados));
  protected readonly rotulo = (m: string): string => monthShortLabel(m).slice(0, 3);

  /** Com valor, ele precisa ser válido e ter ao menos um mês. */
  protected readonly erroValor = computed(() => {
    const texto = this.textoValor().trim();
    if (texto === '') return null;
    const analise = parseTypedValue(texto, false);
    if (!analise.ok) return valueExpressionMessage(analise.error);
    return this.meses().size === 0 ? t('Marque ao menos um mês para o valor.') : null;
  });

  protected readonly diaValido = computed(() => erroDoDia(this.regraDia(), this.dia()) === null);
  protected readonly valido = computed(
    () =>
      this.descricao().trim() !== '' &&
      this.erroValor() === null &&
      (this.kind() === 'card' ? this.cartao() !== '' : this.diaValido() && this.carteira() !== ''),
  );

  protected alternarMes(mes: string): void {
    const novo = new Set(this.meses());
    if (!novo.delete(mes)) novo.add(mes);
    this.meses.set(novo);
  }

  protected marcarTodos(): void {
    this.meses.set(new Set(this.data.meses));
  }

  protected limparMeses(): void {
    this.meses.set(new Set());
  }

  protected criar(): void {
    if (!this.valido()) return;
    const amount = this.valor.value.trim();
    this.ref.close({
      kind: this.kind(),
      description: this.descricao().trim(),
      ...(this.kind() === 'card' ? { creditCardId: this.cartao() } : {}),
      walletId: this.carteira(),
      day: numeroDaRegra(this.regraDia(), this.dia()),
      dayRule: this.regraDia(),
      amount,
      months: amount === '' ? [] : this.data.meses.filter((m) => this.meses().has(m)),
    });
  }
}
