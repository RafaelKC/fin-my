import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map, switchMap, tap, catchError, of } from 'rxjs';
import { TPipe, formatarDiaMes } from '@/core/i18n';
import { Icone } from '@/shared/ui/icone';
import { problemMessage } from '../../core/errors/problem-details';
import {
  BrlPipe,
  isYearMonth,
  monthLabel,
  nextMonth,
  previousMonth,
  today,
} from '../../core/money';
import { IconeCategoria } from '../../shared/categorias/icones-categoria';
import { Fechamento, FechamentoService, variacao } from './fechamento.service';

/**
 * `/mes/:mes/fechamento`: "Fechamento do mês". Quanto entrou e saiu (Realizado, com o Previsto ao lado e a variação do mês
 * anterior), os maiores gastos, as categorias que mais gastaram, o que ficou pendente e quem ainda deve.
 */
@Component({
  selector: 'app-fechamento-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, RouterLink, Icone, IconeCategoria],
  templateUrl: './fechamento.page.html',
  styleUrl: './fechamento.page.scss',
})
export class FechamentoPage {
  private readonly service = inject(FechamentoService);

  protected readonly mes = signal(today().slice(0, 7));
  protected readonly dados = signal<Fechamento | null>(null);
  protected readonly erro = signal<string | null>(null);

  protected readonly rotulo = computed(() => monthLabel(this.mes()));
  protected readonly anterior = computed(() => previousMonth(this.mes()));
  protected readonly seguinte = computed(() => nextMonth(this.mes()));
  protected readonly maiorCategoria = computed(() =>
    Math.max(1, ...(this.dados()?.topCategories ?? []).map((c) => c.cents)),
  );

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(
        map((p) => p.get('mes') ?? ''),
        map((m) => (isYearMonth(m) ? m : previousMonth(today().slice(0, 7)))),
        tap((m) => {
          this.mes.set(m);
          this.dados.set(null);
          this.erro.set(null);
        }),
        switchMap((m) =>
          this.service.doMes(m).pipe(
            catchError((e: unknown) => {
              this.erro.set(problemMessage(e));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((f) => this.dados.set(f));
  }

  protected variacao(atual: number, anterior: number): number | null {
    return variacao(atual, anterior);
  }

  protected abs(n: number): number {
    return Math.abs(n);
  }

  protected dia(data: string): string {
    return formatarDiaMes(data);
  }

  protected largura(cents: number): number {
    return Math.round((cents / this.maiorCategoria()) * 100);
  }
}
