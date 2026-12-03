import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Icone, NomeIcone } from '@/shared/ui/icone';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDropdownImports } from '@/shared/components/dropdown';
import { BrlPipe } from '../../core/money';
import { CelulaTabela, LinhaTabela, ResumoMes, itensDoMes, nomeDoMes } from './planejamento-logic';
import { CardCell, InvoiceCell, PlanningCell } from './planning.models';
import { TPipe, nomeDoMesNaFrase, traduzivel } from '@/core/i18n';

interface Secao {
  id: 'entradas' | 'saidas' | 'faturas';
  titulo: string;
  icone: NomeIcone;
  ajuda: string;
  comValor: LinhaTabela[];
  semValor: LinhaTabela[];
}

/**
 * Mês aberto do planejamento (011 RD-004/RD-005): resumo planejado x realizado e os itens do mês
 * em Entradas, Saídas e Cartões. Mostra primeiro só o que tem valor; o resto fica atrás de
 * "Mostrar itens sem valor". Tocar num item pede à página para editar o valor do mês.
 */
@Component({
  selector: 'app-planejamento-mes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    BrlPipe,
    Icone,
    NgTemplateOutlet,
    RouterLink,
    ZardButtonComponent,
    ...ZardDropdownImports,
  ],
  templateUrl: './mes-planejamento.html',
  styleUrl: './mes-planejamento.scss',
})
export class MesPlanejamento {
  readonly mes = input.required<string>();
  readonly resumo = input<ResumoMes | undefined>(undefined);
  readonly entradas = input.required<LinhaTabela[]>();
  readonly saidas = input.required<LinhaTabela[]>();
  readonly faturas = input.required<LinhaTabela[]>();

  readonly editar = output<LinhaTabela>();
  readonly preencher = output<LinhaTabela>();
  readonly recorrencia = output<LinhaTabela>();
  readonly novoItem = output<void>();
  readonly trocarMes = output<-1 | 1>();
  readonly voltar = output<void>();

  /** Volta a esconder os itens sem valor ao trocar de mês. */
  protected readonly mostrarVazios = linkedSignal({ source: this.mes, computation: () => false });

  protected readonly nome = computed(() => nomeDoMes(this.mes()));
  /** Nome do mês no meio da frase: `março` (pt) / `March` (en). */
  protected readonly nomeNaFrase = computed(() => nomeDoMesNaFrase(this.mes()));
  protected readonly ano = computed(() => this.mes().slice(0, 4));
  protected readonly primeiro = computed(() => this.mes().endsWith('-01'));
  protected readonly ultimo = computed(() => this.mes().endsWith('-12'));

  protected readonly secoes = computed<Secao[]>(() => {
    const mes = this.mes();
    const secao = (
      id: Secao['id'],
      titulo: string,
      icone: NomeIcone,
      ajuda: string,
      linhas: LinhaTabela[],
    ): Secao => ({ id, titulo, icone, ajuda, ...itensDoMes(linhas, mes) });
    return [
      secao(
        'entradas',
        traduzivel('Entradas'),
        'arrow_down_left',
        traduzivel('O que você espera receber.'),
        this.entradas(),
      ),
      secao(
        'saidas',
        traduzivel('Saídas'),
        'arrow_up_right',
        traduzivel('Contas e gastos previstos.'),
        this.saidas(),
      ),
      secao(
        'faturas',
        traduzivel('Cartões'),
        'credit_card',
        traduzivel(
          'Quanto você espera gastar em cada cartão: a estimativa da fatura e os itens de crédito, que somam na fatura (não como saída).',
        ),
        this.faturas(),
      ),
    ];
  });
  protected readonly totalSemValor = computed(() =>
    this.secoes().reduce((n, s) => n + s.semValor.length, 0),
  );

  protected celula(linha: LinhaTabela): CelulaTabela | undefined {
    return linha.cells.find((c) => c.month === this.mes());
  }

  protected lancamento(linha: LinhaTabela): PlanningCell | null {
    const c = this.celula(linha);
    return c && 'allSettled' in c ? c : null;
  }

  protected credito(linha: LinhaTabela): CardCell | null {
    const c = this.celula(linha);
    return c && 'active' in c ? c : null;
  }

  /** Item de crédito numa fatura já fechada: aparece, mas não conta no previsto. */
  protected creditoInativo(linha: LinhaTabela): boolean {
    const c = this.credito(linha);
    return c !== null && c.itemCount > 0 && !c.active;
  }

  protected fatura(linha: LinhaTabela): InvoiceCell | null {
    const c = this.celula(linha);
    return c && !('itemCount' in c) ? c : null;
  }
}
