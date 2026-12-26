import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { startWith } from 'rxjs/operators';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { TPipe, centavosParaTexto, t } from '@/core/i18n';
import { FiltroValor } from '@/shared/amount-input/filtro-valor.directive';
import { CampoData } from '../../shared/campo-data/campo-data';
import { Banco } from '../../shared/bancos/bancos';
import { BancoPicker } from '../../shared/bancos/banco-picker';
import { asProblem, problemMessage } from '../../core/errors/problem-details';
import { formatBrl, parseTypedValue, today, valueExpressionMessage } from '../../core/money';
import { WALLET_COLORS } from '../carteiras/wallet.models';
import {
  INVESTMENT_TYPES,
  Investment,
  InvestmentInput,
  InvestmentType,
  NOME_INVESTIMENTO_MAX,
} from './investment.models';
import { InvestmentsService } from './investments.service';

/** Telas `/investimentos/novo` e `/investimentos/:id/editar` (issue #287): nome, tipo, banco, cor, saldo inicial e meta. */
@Component({
  selector: 'app-investimento-form-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    FiltroValor,
    BancoPicker,
    CampoData,
    CampoDirective,
    ReactiveFormsModule,
    RouterLink,
    ZardButtonComponent,
    ZardNativeSelectDirective,
  ],
  templateUrl: './investimento-form.page.html',
  styleUrl: './investimento-form.page.scss',
})
export class InvestimentoFormPage {
  private readonly service = inject(InvestmentsService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id');

  protected readonly tipos = INVESTMENT_TYPES;
  protected readonly cores = WALLET_COLORS;
  protected readonly nomeMax = NOME_INVESTIMENTO_MAX;
  protected readonly edicao = this.id !== null;

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(NOME_INVESTIMENTO_MAX)]],
    type: ['reserve' as InvestmentType],
    color: [WALLET_COLORS[1].value],
    bank: [null as string | null],
    initialBalance: ['0', [Validators.required]],
    initialBalanceDate: [today(), [Validators.required]],
    goalAmount: [''],
    goalDate: [''],
  });

  protected readonly item = signal<Investment | null>(null);
  protected readonly carregando = signal(this.edicao);
  protected readonly tentou = signal(false);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);

  private readonly saldoTexto = toSignal(
    this.form.controls.initialBalance.valueChanges.pipe(
      startWith(this.form.controls.initialBalance.value),
    ),
    { initialValue: '0' },
  );
  private readonly metaTexto = toSignal(
    this.form.controls.goalAmount.valueChanges.pipe(startWith(this.form.controls.goalAmount.value)),
    { initialValue: '' },
  );

  protected previa(): { ok: boolean; texto: string } {
    const r = parseTypedValue(this.saldoTexto(), true);
    return r.ok
      ? { ok: true, texto: `= ${formatBrl(r.cents)}` }
      : { ok: false, texto: valueExpressionMessage(r.error) };
  }

  protected previaMeta(): { ok: boolean; texto: string } {
    if (!this.metaTexto().trim()) return { ok: true, texto: t('Opcional') };
    const r = parseTypedValue(this.metaTexto(), false);
    return r.ok
      ? { ok: true, texto: `= ${formatBrl(r.cents)}` }
      : { ok: false, texto: valueExpressionMessage(r.error) };
  }

  constructor() {
    if (this.id) {
      this.service
        .get(this.id)
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: ({ investment: i }) => {
            this.item.set(i);
            this.form.reset({
              name: i.name,
              type: i.type,
              color: i.color,
              bank: i.bank,
              initialBalance: centavosParaTexto(i.initialBalanceCents),
              initialBalanceDate: i.initialBalanceDate,
              goalAmount: i.goalCents ? centavosParaTexto(i.goalCents) : '',
              goalDate: i.goalDate ?? '',
            });
            this.carregando.set(false);
          },
          error: (error: unknown) => {
            this.carregando.set(false);
            this.erro.set(
              asProblem(error)?.code === 'investment.not_found'
                ? t('Investimento não encontrado.')
                : problemMessage(error),
            );
          },
        });
    }
  }

  protected erroDoNome(): string | null {
    const c = this.form.controls.name;
    if ((this.tentou() || c.touched) && c.errors) {
      return c.errors['required']
        ? t('Informe o nome.')
        : t('O nome pode ter até {n} caracteres.', { n: NOME_INVESTIMENTO_MAX });
    }
    return null;
  }

  protected escolherBanco(banco: Banco | null): void {
    this.form.controls.bank.setValue(banco?.codigo ?? null);
    if (!banco) return;
    this.form.controls.color.setValue(banco.cor);
    if (!this.form.controls.name.value.trim()) this.form.controls.name.setValue(banco.nome);
  }

  protected escolherCor(cor: string): void {
    this.form.controls.color.setValue(cor);
  }

  protected salvar(): void {
    this.tentou.set(true);
    this.erro.set(null);
    if (this.ocupado() || this.form.invalid || !this.previa().ok || !this.previaMeta().ok) return;

    const v = this.form.getRawValue();
    const input: InvestmentInput = {
      ...v,
      name: v.name.trim(),
      initialBalance: v.initialBalance.trim(),
      goalAmount: v.goalAmount.trim() || null,
      goalDate: v.goalDate || null,
    };
    const atual = this.item();
    const chamada = atual
      ? this.service.update(atual.id, input, atual.version)
      : this.service.create(input);
    this.ocupado.set(true);
    chamada.subscribe({
      next: (salvo) => void this.router.navigate(['/investimentos', salvo.id]),
      error: (error: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }
}
