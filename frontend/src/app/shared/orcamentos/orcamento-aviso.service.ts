import { Injectable, inject } from '@angular/core';
import { merge, filter, map, mergeMap, catchError, EMPTY } from 'rxjs';
import { Avisos } from '@/shared/ui/avisos';
import { t } from '@/core/i18n';
import { formatBrl } from '../../core/money';
import { CardPurchasesService } from '../../features/lancamento/card-purchases.service';
import { EntriesService } from '../../features/lancamento/entries.service';
import { LinhaOrcamento, OrcamentosService } from './orcamentos.service';

/** Texto do aviso de orçamento (a partir de 80% ou estourado); `null` quando está tranquilo. */
export function textoAvisoOrcamento(linha: LinhaOrcamento): string | null {
  if (linha.level === 'over') {
    return t('{nome}: passou do orçamento ({gasto} de {orcamento}).', {
      nome: linha.name,
      gasto: formatBrl(linha.spentCents),
      orcamento: formatBrl(linha.budgetCents),
    });
  }
  if (linha.level === 'warning') {
    return t('{nome}: já usou {pct}% do orçamento ({gasto} de {orcamento}).', {
      nome: linha.name,
      pct: linha.percent,
      gasto: formatBrl(linha.spentCents),
      orcamento: formatBrl(linha.budgetCents),
    });
  }
  return null;
}

/**
 * Depois de lançar uma Saída ou compra no cartão com categoria, avisa se a categoria passou de 80% do orçamento do mês
 * (o Mês de referência da Saída; a fatura da compra). Iniciado uma vez pelo app.
 */
@Injectable({ providedIn: 'root' })
export class OrcamentoAvisoService {
  private readonly orcamentos = inject(OrcamentosService);
  private readonly avisos = inject(Avisos);
  private readonly entries = inject(EntriesService);
  private readonly compras = inject(CardPurchasesService);
  private iniciado = false;

  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    const saidas = this.entries.criados$.pipe(
      filter((e) => e.kind === 'expense' && !!e.categoryId),
      map((e) => ({ categoria: e.categoryId!, mes: e.referenceMonth })),
    );
    const cartao = this.compras.criadas$.pipe(
      map((r) => r.purchases.find((p) => p.nature === 'debit' && !!p.categoryId)),
      filter((p) => !!p),
      map((p) => ({ categoria: p!.categoryId!, mes: p!.dueMonth })),
    );
    merge(saidas, cartao)
      .pipe(
        mergeMap(({ categoria, mes }) =>
          this.orcamentos.doMes(mes).pipe(
            map((o) => o.lines.find((l) => l.categoryId === categoria)),
            catchError(() => EMPTY),
          ),
        ),
      )
      .subscribe((linha) => {
        const texto = linha ? textoAvisoOrcamento(linha) : null;
        if (texto) this.avisos.open(texto, undefined, { duration: 6000 });
      });
  }
}
