import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { asProblem, problemMessage } from '../../core/errors/problem-details';
import { isYearMonth, parseTypedValue, today, valueExpressionMessage } from '../../core/money';
import { AmountInput } from '../../shared/amount-input/amount-input';
import { TagPicker } from '../../shared/tag-picker/tag-picker';
import { DiaRegra } from '../../shared/dia-regra/dia-regra';
import {
  DayRule,
  erroDoDia,
  lerRegra,
  numeroDaRegra,
} from '../../shared/dia-regra/dia-regra-logic';
import { CardsService } from '../cartoes/cards.service';
import { ConfirmarDialog, ConfirmarData, ConfirmarResultado } from '../carteiras/confirmar.dialog';
import { centavosParaCampo } from '../carteiras/carteira-form.page';
import { WalletsService } from '../carteiras/wallets.service';
import { InvestmentsService } from '../investimentos/investments.service';
import {
  ConverterAporteData,
  ConverterAporteDialog,
} from '../investimentos/converter-aporte.dialog';
import { ConversionResult } from '../investimentos/investment.models';
import { DESCRICAO_MAX } from '../lancamento/entry.models';
import { APartirDeData, APartirDeDialog, APartirDeResultado } from './a-partir-de.dialog';
import {
  OCORRENCIAS_MAX,
  RECURRENCE_END_TYPES,
  RECURRENCE_KINDS,
  REFERENCE_MONTH_RULES,
  Recurrence,
  RecurrenceEndType,
  RecurrenceInput,
  RecurrenceKind,
  ReferenceMonthRule,
} from './recurrence.models';
import { RecurrencesService } from './recurrences.service';
import { Dialogo } from '@/shared/ui/dialogo';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { TPipe, t, traduzivel } from '@/core/i18n';

interface Opcao {
  id: string;
  name: string;
}

type Campo =
  'description' | 'amount' | 'dayOfMonth' | 'origin' | 'startMonth' | 'end' | 'investment';

/**
 * Telas `/recorrencias/nova` e `/recorrencias/:id` (005 US1, US3; FR-001, FR-005–FR-007): tipo, descrição,
 * valor com calculadora, dia, carteira/cartão, tags, mês inicial, término e, só para Entrada/Saída, a regra de
 * mês de referência. Ao salvar uma edição pergunta "a partir de qual mês?"; Encerrar e Excluir confirmam.
 * Na edição, Entrada ↔ Saída muda no lugar; carteira ↔ cartão encerra esta e cria uma nova (`/convert`). Cada
 * trava (mês inicial, conversão, "a partir de") tem o porquê escrito junto do campo.
 */
@Component({
  selector: 'app-recorrencia-form-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    ZardButtonComponent,
    CampoDirective,
    ZardNativeSelectDirective,
    ReactiveFormsModule,
    RouterLink,
    AmountInput,
    TagPicker,
    DiaRegra,
  ],
  templateUrl: './recorrencia-form.page.html',
  styleUrl: './recorrencia-form.page.scss',
})
export class RecorrenciaFormPage {
  private readonly recurrences = inject(RecurrencesService);
  private readonly wallets = inject(WalletsService);
  private readonly cards = inject(CardsService);
  private readonly investments = inject(InvestmentsService);
  private readonly router = inject(Router);
  private readonly dialog = inject(Dialogo);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly rota = inject(ActivatedRoute).snapshot;
  /** Muda quando a conversão cria a recorrência nova e a tela passa a mostrá-la. */
  private id = this.rota.paramMap.get('id');
  /** Uma chave por formulário, reaproveitada em reenvios (a criação é idempotente). */
  private readonly chaveIdempotencia = crypto.randomUUID();

  /** No guia de primeiros passos (006 US3) o formulário é embutido: ao salvar, avisa em vez de navegar. */
  readonly embutido = input(false);
  readonly salvou = output<void>();

  /** O aporte recorrente não troca de tipo (vira aporte pelo "Converter em aporte"). */
  protected readonly tipos = computed(() => {
    const r = this.recorrencia();
    if (!r) return RECURRENCE_KINDS;
    return r.kind === 'investment_contribution'
      ? RECURRENCE_KINDS.filter((k) => k.value === 'investment_contribution')
      : RECURRENCE_KINDS.filter((k) => k.value !== 'investment_contribution');
  });
  protected readonly terminos = RECURRENCE_END_TYPES;
  protected readonly regras = REFERENCE_MONTH_RULES;
  protected readonly descricaoMax = DESCRICAO_MAX;
  protected readonly ocorrenciasMax = OCORRENCIAS_MAX;
  protected readonly edicao = this.id !== null;

  protected readonly kind = signal<RecurrenceKind>('expense');
  protected readonly endType = signal<RecurrenceEndType>('none');
  protected readonly tagIds = signal<string[]>([]);

  protected readonly form = this.fb.group({
    description: [''],
    amount: [''],
    dayOfMonth: [today().slice(8, 10)],
    startMonth: [today().slice(0, 7)],
    endMonth: [''],
    occurrenceLimit: [''],
  });

  // Escolhas de lista ficam em signals: as opções chegam depois (HTTP) e `[selected]` acerta a marcação.
  protected readonly walletId = signal('');
  protected readonly creditCardId = signal('');
  protected readonly investmentId = signal('');
  protected readonly investimentos = signal<Opcao[]>([]);
  protected readonly referenceMonthRule = signal<ReferenceMonthRule>('same_month');
  /** Regra do dia (#273): dia fixo, último dia, último dia útil ou Nº dia útil. */
  protected readonly dayRule = signal<DayRule>('fixed');

  protected readonly recorrencia = signal<Recurrence | null>(null);
  protected readonly carteiras = signal<Opcao[]>([]);
  protected readonly cartoes = signal<Opcao[]>([]);
  protected readonly carregando = signal(this.edicao);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);
  protected readonly info = signal<string | null>(null);
  protected readonly erros = signal<Partial<Record<Campo, string>>>({});

  /** Na edição, o tipo escolhido difere do salvo. */
  protected readonly mudouTipo = computed(() => {
    const r = this.recorrencia();
    return r !== null && r.kind !== this.kind();
  });
  /** Carteira ↔ cartão: geram lançamentos de espécies diferentes; salvar encerra esta e cria uma nova. */
  protected readonly converte = computed(() => {
    const r = this.recorrencia();
    return r !== null && (r.kind === 'card_purchase') !== (this.kind() === 'card_purchase');
  });
  protected readonly rotuloTipo = computed(
    () => RECURRENCE_KINDS.find((k) => k.value === this.kind())?.label ?? '',
  );

  constructor() {
    this.carregarOpcoes();
    if (!this.id) this.preencherDaGrade();
    if (this.id) {
      this.recurrences
        .get(this.id)
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (r) => {
            this.preencher(r);
            this.carregando.set(false);
          },
          error: (error: unknown) => {
            this.carregando.set(false);
            this.erro.set(
              asProblem(error)?.code === 'not_found'
                ? t('Recorrência não encontrada.')
                : problemMessage(error),
            );
          },
        });
    }
  }

  /**
   * "Transformar em recorrência" da grade do ano (007 US1.9): a grade abre o cadastro com tipo,
   * descrição, valor, dia, carteira e mês inicial já preenchidos (query params), para a pessoa revisar.
   */
  private preencherDaGrade(): void {
    const q = this.rota.queryParamMap;
    if (!q?.has('description')) return;
    const tipo = q.get('kind');
    if (tipo === 'income' || tipo === 'expense') this.kind.set(tipo);
    const mes = q.get('startMonth');
    this.form.patchValue({
      description: q.get('description') ?? '',
      amount: q.get('amount') ?? '',
      dayOfMonth: q.get('dayOfMonth') ?? this.form.controls.dayOfMonth.value,
      startMonth: mes !== null && isYearMonth(mes) ? mes : this.form.controls.startMonth.value,
    });
    this.walletId.set(q.get('walletId') ?? '');
    this.dayRule.set(lerRegra(q.get('dayRule')));
  }

  /** Mês do exemplo do campo de dia: o inicial (se ainda não passou) ou o de hoje. */
  protected mesDoExemplo(): string {
    const inicio = this.form.controls.startMonth.value;
    const atual = today().slice(0, 7);
    return isYearMonth(inicio) && inicio > atual ? inicio : atual;
  }

  protected escolherTipo(tipo: RecurrenceKind): void {
    this.kind.set(tipo);
    if (tipo === 'investment_contribution') this.carregarInvestimentos();
    // Na edição a outra origem não veio preenchida: sugere o cartão ativo / a carteira principal.
    if (tipo === 'card_purchase' && !this.creditCardId()) {
      const primeiro = this.todosCartoes.find((c) => !c.archived);
      if (primeiro) this.creditCardId.set(primeiro.id);
    }
    if (tipo !== 'card_purchase' && !this.walletId()) {
      const principal =
        this.todasCarteiras.find((w) => w.isPrimary && !w.archived) ??
        this.todasCarteiras.find((w) => !w.archived);
      if (principal) this.walletId.set(principal.id);
    }
  }

  protected escolherCarteira(id: string): void {
    this.walletId.set(id);
  }

  protected escolherCartao(id: string): void {
    this.creditCardId.set(id);
  }

  protected escolherRegra(regra: string): void {
    this.referenceMonthRule.set(regra as ReferenceMonthRule);
  }

  protected escolherTermino(tipo: RecurrenceEndType): void {
    this.endType.set(tipo);
  }

  protected salvar(): void {
    if (this.ocupado()) return;
    this.erro.set(null);
    this.info.set(null);
    const entrada = this.validar();
    if (!entrada) return;

    const atual = this.recorrencia();
    if (!atual || !this.id) {
      this.executar(this.recurrences.create(entrada, this.chaveIdempotencia), () =>
        this.concluirCriacao(),
      );
      return;
    }
    if (this.converte()) {
      this.converter(atual, entrada);
      return;
    }
    this.perguntarMes(
      {
        titulo: t('Salvar alterações'),
        mensagem: t(
          'As ocorrências previstas e não alteradas à mão, desse mês em diante, receberão as mudanças.',
        ),
        confirmar: t('Salvar'),
        mesPadrao: this.mesPadrao(atual),
      },
      (fromMonth) =>
        this.executar(
          this.recurrences.update(this.id!, { ...entrada, fromMonth, version: atual.version }),
          (r) => {
            this.info.set(
              t('Alterada a partir de {mes}: {n} lançamento(s) atualizado(s).', {
                mes: fromMonth,
                n: r.affectedCount,
              }),
            );
            this.recarregar();
          },
        ),
    );
  }

  /**
   * Carteira ↔ cartão: confirma o mês e, numa só chamada, encerra esta (o mês anterior vira o último) e cria a nova
   * começando nele, com os mesmos dados; depois a tela passa a mostrar a nova.
   */
  private converter(atual: Recurrence, entrada: RecurrenceInput): void {
    const tipo = t(this.rotuloTipo());
    this.perguntarMes(
      {
        titulo: t('Encerrar esta e criar uma nova'),
        mensagem: t(
          '"{nome}" termina no mês anterior ao escolhido: os lançamentos previstos desse mês em diante são excluídos; os pagos e os alterados à mão ficam. Uma nova recorrência de {tipo} começa no mês escolhido, com a mesma descrição, valor, dia e tags.',
          { nome: atual.description, tipo },
        ),
        confirmar: t('Encerrar e criar nova'),
        mesPadrao: this.mesPadrao(atual),
      },
      (fromMonth) => {
        // "Após N ocorrências" conta a partir do mês inicial antigo: vira o mesmo último mês.
        const porContagem = entrada.endType === 'after_count';
        const semIncome = atual.kind !== 'income' && entrada.kind !== 'income';
        this.executar(
          this.recurrences.convert(
            atual.id,
            {
              ...entrada,
              endType: porContagem ? 'until_month' : entrada.endType,
              endMonth: porContagem
                ? somarMeses(entrada.startMonth, (entrada.occurrenceLimit ?? 1) - 1)
                : entrada.endMonth,
              occurrenceLimit: null,
              categoryId: semIncome ? (atual.categoryId ?? null) : null,
              fromMonth,
              version: atual.version,
            },
            crypto.randomUUID(),
          ),
          (r) => {
            this.id = r.recurrence.id;
            this.preencher(r.recurrence);
            this.info.set(
              r.previous
                ? t(
                    'A anterior foi encerrada em {fim} ({n} lançamento(s) excluído(s)); esta é a nova, a partir de {mes}.',
                    { fim: r.previous.endMonth ?? '', n: r.deletedCount, mes: fromMonth },
                  )
                : t(
                    'A anterior foi excluída ({n} lançamento(s) previsto(s) removido(s)); esta é a nova, a partir de {mes}.',
                    { n: r.deletedCount, mes: fromMonth },
                  ),
            );
            if (!this.embutido())
              void this.router.navigateByUrl(`/recorrencias/${r.recurrence.id}`, {
                replaceUrl: true,
              });
          },
        );
      },
    );
  }

  /** Mês sugerido para "a partir de": o de hoje, mas nunca antes do mês inicial. */
  private mesPadrao(atual: Recurrence): string {
    const hoje = today().slice(0, 7);
    return atual.startMonth > hoje ? atual.startMonth : hoje;
  }

  protected encerrar(): void {
    const atual = this.recorrencia();
    if (!atual || this.ocupado()) return;
    this.erro.set(null);
    this.info.set(null);
    this.perguntarMes(
      {
        titulo: t('Encerrar recorrência'),
        mensagem: t(
          'Encerrar "{nome}"? As ocorrências previstas e não alteradas, desse mês em diante, serão excluídas e nenhuma nova será criada.',
          { nome: atual.description },
        ),
        confirmar: t('Encerrar'),
        mesPadrao: this.mesPadrao(atual),
      },
      (fromMonth) =>
        this.executar(this.recurrences.end(atual.id, fromMonth), (r) => {
          this.info.set(
            t('Encerrada a partir de {mes}: {n} lançamento(s) excluído(s).', {
              mes: fromMonth,
              n: r.deletedCount,
            }),
          );
          this.recarregar();
        }),
    );
  }

  protected excluir(): void {
    const atual = this.recorrencia();
    if (!atual || this.ocupado()) return;
    this.erro.set(null);
    this.info.set(null);
    const data: ConfirmarData = {
      titulo: t('Excluir recorrência'),
      mensagem: t(
        'Excluir "{nome}"? As ocorrências previstas a partir deste mês serão excluídas; as demais ficam como lançamentos comuns. Isso não pode ser desfeito.',
        { nome: atual.description },
      ),
      confirmar: t('Excluir'),
    };
    this.dialog
      .open<ConfirmarDialog, ConfirmarData, ConfirmarResultado>(ConfirmarDialog, { data })
      .afterClosed()
      .subscribe((resultado) => {
        if (resultado === null || resultado === undefined) return;
        this.executar(
          this.recurrences.delete(atual.id),
          () => void this.router.navigateByUrl('/recorrencias'),
        );
      });
  }

  private concluirCriacao(): void {
    if (this.embutido()) this.salvou.emit();
    else void this.router.navigateByUrl('/recorrencias');
  }

  private perguntarMes(data: APartirDeData, aoConfirmar: (mes: string) => void): void {
    this.dialog
      .open<APartirDeDialog, APartirDeData, APartirDeResultado>(APartirDeDialog, { data })
      .afterClosed()
      .subscribe((mes) => {
        if (mes) aoConfirmar(mes);
      });
  }

  /** Confere os campos; devolve a entrada pronta ou `null` (com as mensagens em `erros`). */
  private validar(): RecurrenceInput | null {
    const v = this.form.getRawValue();
    const kind = this.kind();
    const endType = this.endType();
    const erros: Partial<Record<Campo, string>> = {};

    const descricao = v.description.trim();
    if (descricao === '') erros.description = t('Informe a descrição.');
    else if (descricao.length > DESCRICAO_MAX)
      erros.description = t('A descrição pode ter até {n} caracteres.', { n: DESCRICAO_MAX });

    const valor = parseTypedValue(v.amount, false);
    if (!valor.ok) erros.amount = valueExpressionMessage(valor.error);

    const dayRule = this.dayRule();
    const erroDia = erroDoDia(dayRule, String(v.dayOfMonth));
    if (erroDia !== null) erros.dayOfMonth = erroDia;
    const dia = numeroDaRegra(dayRule, String(v.dayOfMonth));

    const origem = kind === 'card_purchase' ? this.creditCardId() : this.walletId();
    if (!origem)
      erros.origin = kind === 'card_purchase' ? t('Escolha o cartão.') : t('Escolha a carteira.');
    const aporte = kind === 'investment_contribution';
    if (aporte && !this.investmentId()) erros.investment = t('Escolha o investimento.');

    if (!isYearMonth(v.startMonth)) erros.startMonth = t('Informe o mês inicial.');

    const limite = Number(v.occurrenceLimit);
    if (endType === 'until_month') {
      if (!isYearMonth(v.endMonth)) erros.end = t('Informe o mês final.');
      else if (isYearMonth(v.startMonth) && v.endMonth < v.startMonth)
        erros.end = t('O mês final não pode ser antes do mês inicial.');
    } else if (endType === 'after_count') {
      if (!Number.isInteger(limite) || limite < 1 || limite > OCORRENCIAS_MAX)
        erros.end = t('Informe de 1 a {n} ocorrências.', { n: OCORRENCIAS_MAX });
    }

    this.erros.set(erros);
    if (Object.keys(erros).length > 0) return null;

    return {
      kind,
      description: descricao,
      amount: v.amount.trim(),
      dayOfMonth: dia,
      dayRule,
      walletId: kind === 'card_purchase' ? null : this.walletId(),
      creditCardId: kind === 'card_purchase' ? this.creditCardId() : null,
      ...(aporte ? { investmentId: this.investmentId() } : {}),
      tagIds: aporte ? [] : this.tagIds(),
      startMonth: v.startMonth,
      endType,
      endMonth: endType === 'until_month' ? v.endMonth : null,
      occurrenceLimit: endType === 'after_count' ? limite : null,
      referenceMonthRule: kind === 'card_purchase' || aporte ? null : this.referenceMonthRule(),
    };
  }

  private preencher(r: Recurrence): void {
    this.recorrencia.set(r);
    this.kind.set(r.kind);
    this.endType.set(r.endType);
    this.tagIds.set([...r.tagIds]);
    this.form.reset({
      description: r.description,
      amount: centavosParaCampo(r.amountCents),
      dayOfMonth: String(r.dayOfMonth),
      startMonth: r.startMonth,
      endMonth: r.endMonth ?? '',
      occurrenceLimit: r.occurrenceLimit === null ? '' : String(r.occurrenceLimit),
    });
    this.walletId.set(r.walletId ?? '');
    this.creditCardId.set(r.creditCardId ?? '');
    this.investmentId.set(r.investmentId ?? '');
    if (r.kind === 'investment_contribution') this.carregarInvestimentos();
    this.referenceMonthRule.set(r.referenceMonthRule ?? 'same_month');
    this.dayRule.set(lerRegra(r.dayRule));
    // Carteira/cartão arquivados da recorrência continuam escolhidos (a lista traz todos).
    this.garantirOpcoes();
  }

  /** "Converter em aporte" (issue #287): a recorrência de Saída e as ocorrências viram aporte num investimento. */
  protected converterEmAporte(): void {
    const r = this.recorrencia();
    if (!r || r.kind !== 'expense') return;
    this.dialog
      .open<ConverterAporteDialog, ConverterAporteData, ConversionResult>(ConverterAporteDialog, {
        data: { recurrenceId: r.id, descricao: r.description },
      })
      .afterClosed()
      .subscribe((resultado) => {
        if (!resultado) return;
        this.info.set(
          t('Convertida em aporte: {n} lançamento(s) agora são aportes em {nome}.', {
            n: resultado.convertedCount,
            nome: resultado.investment.name,
          }),
        );
        this.recarregar();
      });
  }

  private recarregar(): void {
    this.recurrences.get(this.id!).subscribe({
      next: (r) => this.preencher(r),
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
  }

  private executar<T>(chamada: Observable<T>, aoConcluir: (resultado: T) => void): void {
    this.ocupado.set(true);
    this.erro.set(null);
    chamada.subscribe({
      next: (resultado) => {
        this.ocupado.set(false);
        aoConcluir(resultado);
      },
      error: (error: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(error));
      },
    });
  }

  private todasCarteiras: (Opcao & { archived: boolean; isPrimary?: boolean })[] = [];
  private todosCartoes: (Opcao & { archived: boolean })[] = [];

  /** Carteiras e cartões ativos; os arquivados só aparecem se forem os da recorrência. */
  private carregarOpcoes(): void {
    this.wallets.list('all').subscribe({
      next: (lista) => {
        this.todasCarteiras = lista;
        if (!this.edicao && !this.walletId()) {
          const principal =
            lista.find((w) => w.isPrimary && !w.archived) ?? lista.find((w) => !w.archived);
          if (principal) this.walletId.set(principal.id);
        }
        this.garantirOpcoes();
      },
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
    this.cards.list('all').subscribe({
      next: (lista) => {
        this.todosCartoes = lista;
        if (!this.edicao && !this.creditCardId()) {
          const primeiro = lista.find((c) => !c.archived);
          if (primeiro) this.creditCardId.set(primeiro.id);
        }
        this.garantirOpcoes();
      },
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
  }

  private investimentosCarregados = false;

  /** Investimentos só quando o tipo é aporte (issue #287): os outros tipos não precisam da lista. */
  private carregarInvestimentos(): void {
    if (this.investimentosCarregados) return;
    this.investimentosCarregados = true;
    this.investments.list('all').subscribe({
      next: (lista) => {
        const atual = this.recorrencia()?.investmentId;
        this.investimentos.set(
          lista.items
            .filter((i) => !i.archived || i.id === atual)
            .map((i) => ({
              id: i.id,
              name: i.archived ? `${i.name} (${t('arquivado')})` : i.name,
            })),
        );
        if (!this.investmentId() && !this.edicao)
          this.investmentId.set(lista.items.find((i) => !i.archived)?.id ?? '');
      },
      error: () => undefined,
    });
  }

  private garantirOpcoes(): void {
    const atual = this.recorrencia();
    const filtrar = (
      lista: (Opcao & { archived: boolean })[],
      escolhido: string | null | undefined,
      sufixo: string,
    ) =>
      lista
        .filter((i) => !i.archived || i.id === escolhido)
        .map((i) => ({ id: i.id, name: i.archived ? `${i.name} (${t(sufixo)})` : i.name }));
    this.carteiras.set(filtrar(this.todasCarteiras, atual?.walletId, traduzivel('arquivada')));
    this.cartoes.set(filtrar(this.todosCartoes, atual?.creditCardId, traduzivel('arquivado')));
  }
}

/** `AAAA-MM` + n meses. */
function somarMeses(mes: string, n: number): string {
  const [ano, m] = mes.split('-').map(Number);
  const total = ano * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
