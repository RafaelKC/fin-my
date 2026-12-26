import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, switchMap, of, catchError } from 'rxjs';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { TPipe, centavosParaTexto, t } from '@/core/i18n';
import { FiltroValor } from '@/shared/amount-input/filtro-valor.directive';
import { formatBrl, parseTypedValue, today, valueExpressionMessage } from '../../core/money';
import { problemMessage } from '../../core/errors/problem-details';
import { Wallet } from '../carteiras/wallet.models';
import {
  Investment,
  InvestmentMovement,
  MovementKind,
  MovementResult,
  MovementStatus,
  ValuationPreview,
  canonico,
  diaMes,
} from './investment.models';
import { InvestmentsService } from './investments.service';

export interface MovimentoData {
  investment: Investment;
  kind: MovementKind;
  carteiras: Wallet[];
  /** Edição de um movimento existente. */
  movimento?: InvestmentMovement;
}

/** Aportar, Sacar ou Atualizar valor (issue #287); antes de salvar a atualização mostra "Rendeu R$ X desde dd/mm". */
@Component({
  selector: 'app-movimento-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    CampoDirective,
    FiltroValor,
    ZardButtonComponent,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
    ZardNativeSelectDirective,
  ],
  template: `
    <h2 z-dialog-title>{{ titulo() | t }}</h2>
    <form class="dialogo-corpo form" (submit)="$event.preventDefault(); salvar()" novalidate>
      <p class="ajuda">
        {{ data.investment.name }} ·
        {{ 'saldo {valor}' | t: { valor: brl(data.investment.balanceCents) } }}
      </p>

      <div class="campo">
        <label for="mov-valor">{{ (valuation ? 'Quanto tem agora' : 'Valor') | t }}</label>
        <input
          appCampo
          id="mov-valor"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          appFiltroValor
          [value]="valor()"
          (input)="mudarValor($any($event.target).value)"
          [attr.aria-invalid]="previa().ok ? null : 'true'"
          data-testid="mov-valor"
        />
        <span [class.erro]="!previa().ok" [class.ajuda]="previa().ok">{{ previa().texto }}</span>
      </div>

      <div class="campo">
        <label for="mov-data">{{ 'Data' | t }}</label>
        <input
          appCampo
          id="mov-data"
          type="date"
          [value]="data_()"
          (change)="mudarData($any($event.target).value)"
          data-testid="mov-data"
        />
      </div>

      @if (!valuation && podeEscolherCarteira) {
        <div class="campo">
          <label for="mov-carteira">{{
            (data.kind === 'contribution' ? 'Sai da carteira' : 'Vai para a carteira') | t
          }}</label>
          <select
            z-native-select
            id="mov-carteira"
            [value]="carteira()"
            (change)="carteira.set($any($event.target).value)"
            data-testid="mov-carteira"
          >
            @if (!data.movimento) {
              <option value="">{{ 'Sem carteira (dinheiro de fora do app)' | t }}</option>
            }
            @for (c of data.carteiras; track c.id) {
              <option [value]="c.id">{{ c.name }}</option>
            }
          </select>
        </div>
        @if (carteira() && !data.movimento) {
          <div class="campo">
            <label for="mov-status">{{ 'Situação' | t }}</label>
            <select
              z-native-select
              id="mov-status"
              [value]="status()"
              (change)="status.set($any($event.target).value)"
              data-testid="mov-status"
            >
              <option value="settled">{{ 'Realizado' | t }}</option>
              <option value="planned">{{ 'Previsto' | t }}</option>
            </select>
          </div>
        }
      }

      <div class="campo">
        <label for="mov-notas">{{ 'Observação' | t }}</label>
        <input
          appCampo
          id="mov-notas"
          type="text"
          maxlength="500"
          [value]="notas()"
          (input)="notas.set($any($event.target).value)"
        />
      </div>

      @if (valuation && rendimento(); as r) {
        <p
          class="previa-rendimento"
          role="status"
          data-testid="previa-rendimento"
          [class.negativo]="r.yieldCents < 0"
        >
          {{ 'Rendeu {valor} desde {data}' | t: { valor: brl(r.yieldCents), data: dm(r.since) } }}
        </p>
      }

      @if (erro(); as mensagem) {
        <p class="erro" role="alert">{{ mensagem | t }}</p>
      }
    </form>
    <div z-dialog-footer>
      <button z-button zType="outline" type="button" (click)="ref.close()">
        {{ 'Cancelar' | t }}
      </button>
      <button
        z-button
        type="button"
        [disabled]="ocupado()"
        (click)="salvar()"
        data-testid="mov-salvar"
      >
        {{ ocupado() ? ('Salvando…' | t) : ('Salvar' | t) }}
      </button>
    </div>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .campo {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .campo label {
      font: var(--fonte-rotulo-g);
    }
    .ajuda {
      font-size: 0.8125rem;
      color: var(--muted-foreground);
      margin: 0;
    }
    .erro {
      color: var(--destructive);
      font-size: 0.8125rem;
      margin: 0;
    }
    .previa-rendimento {
      margin: 0;
      padding: 8px 12px;
      border-radius: var(--radius-lg);
      background: var(--entrada-suave);
      color: var(--entrada);
      font-weight: 600;
    }
    .previa-rendimento.negativo {
      background: var(--saida-suave, var(--muted));
      color: var(--destructive);
    }
  `,
})
export class MovimentoDialog {
  protected readonly data = inject<MovimentoData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<MovimentoDialog, MovementResult>>(DialogoRef);
  private readonly service = inject(InvestmentsService);
  private readonly destroy = inject(DestroyRef);

  protected readonly valuation = this.data.kind === 'valuation';
  protected readonly podeEscolherCarteira =
    !this.data.movimento || this.data.movimento.source === 'transfer';

  protected readonly valor = signal(
    this.data.movimento ? centavosParaTexto(this.data.movimento.amountCents) : '',
  );
  protected readonly data_ = signal(this.data.movimento?.date ?? today());
  protected readonly carteira = signal(this.data.movimento?.walletId ?? '');
  protected readonly status = signal<MovementStatus>('settled');
  protected readonly notas = signal(this.data.movimento?.notes ?? '');
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);
  protected readonly rendimento = signal<ValuationPreview | null>(null);

  protected readonly brl = formatBrl;
  protected readonly dm = diaMes;

  private readonly pedirPrevia = new Subject<void>();

  protected readonly titulo = computed(() => {
    const editar = !!this.data.movimento;
    switch (this.data.kind) {
      case 'contribution':
        return editar ? t('Editar aporte') : t('Aportar');
      case 'withdrawal':
        return editar ? t('Editar saque') : t('Sacar');
      default:
        return editar ? t('Editar atualização de valor') : t('Atualizar valor');
    }
  });

  constructor() {
    this.pedirPrevia
      .pipe(
        debounceTime(250),
        switchMap(() => {
          const r = parseTypedValue(this.valor(), this.valuation);
          if (!this.valuation || !r.ok || !this.data_()) return of(null);
          return this.service
            .preview(
              this.data.investment.id,
              canonico(r.cents),
              this.data_(),
              this.data.movimento?.id,
            )
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((p) => this.rendimento.set(p));
    if (this.data.movimento) this.pedirPrevia.next();
  }

  protected previa(): { ok: boolean; texto: string } {
    if (!this.valor().trim()) return { ok: true, texto: '' };
    const r = parseTypedValue(this.valor(), this.valuation);
    return r.ok
      ? { ok: true, texto: `= ${formatBrl(r.cents)}` }
      : { ok: false, texto: valueExpressionMessage(r.error) };
  }

  protected mudarValor(v: string): void {
    this.valor.set(v);
    this.pedirPrevia.next();
  }

  protected mudarData(v: string): void {
    this.data_.set(v);
    this.status.set(v > today() ? 'planned' : 'settled');
    this.pedirPrevia.next();
  }

  protected salvar(): void {
    this.erro.set(null);
    if (this.ocupado()) return;
    const r = parseTypedValue(this.valor(), this.valuation);
    if (!this.valor().trim()) {
      this.erro.set(t('Informe o valor.'));
      return;
    }
    if (!r.ok) {
      this.erro.set(valueExpressionMessage(r.error));
      return;
    }
    const valor = this.valor().trim();
    const id = this.data.investment.id;
    const notas = this.notas().trim() || null;
    const m = this.data.movimento;
    const chamada = m
      ? this.service.updateMovement(id, m.id, {
          amount: valor,
          date: this.data_(),
          walletId: m.source === 'transfer' ? this.carteira() || null : null,
          description: m.description,
          notes: notas,
          version: m.version,
        })
      : this.valuation
        ? this.service.valuate(id, valor, this.data_(), notas)
        : (this.data.kind === 'contribution'
            ? this.service.contribute.bind(this.service)
            : this.service.withdraw.bind(this.service))(id, {
            amount: valor,
            date: this.data_(),
            walletId: this.carteira() || null,
            status: this.carteira() ? this.status() : null,
            notes: notas,
          });
    this.ocupado.set(true);
    chamada.subscribe({
      next: (resultado) => this.ref.close(resultado),
      error: (error: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }
}
