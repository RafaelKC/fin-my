import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '@/core/i18n';
import { BrlPipe } from '../../core/money';
import { IconeCategoria } from '../categorias/icones-categoria';
import { LinhaOrcamento, OrcamentosService } from './orcamentos.service';

/** Bloco "Orçamentos" do Painel: quanto cada categoria com orçamento já usou no mês, com barra e cor do nível. */
@Component({
  selector: 'app-orcamentos-bloco',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, RouterLink, IconeCategoria],
  template: `
    <h3 id="agora-orcamentos">{{ 'Orçamentos do mês' | t }}</h3>
    @if (linhas(); as lista) {
      @if (lista.length === 0) {
        <p class="vazio" data-testid="orcamentos-vazio">
          {{ 'Defina um orçamento mensal nas categorias de saída.' | t }}
          <a routerLink="/categorias">{{ 'Categorias' | t }}</a>
        </p>
      } @else {
        <ul class="orcamentos">
          @for (l of lista; track l.categoryId) {
            <li data-testid="orcamento" [attr.data-nivel]="l.level">
              <div class="linha">
                <span class="bolha" [style.--cor]="l.color">
                  <app-icone-categoria [icone]="l.icon" [tamanho]="14" />
                </span>
                <span class="nome">{{ l.name }}</span>
                <span class="valores"> {{ l.spentCents | brl }} / {{ l.budgetCents | brl }} </span>
              </div>
              <div
                class="barra"
                role="progressbar"
                [attr.aria-valuenow]="l.percent"
                aria-valuemin="0"
                aria-valuemax="100"
                [attr.aria-label]="l.name"
              >
                <span [style.width.%]="largura(l)"></span>
              </div>
            </li>
          }
        </ul>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .orcamentos {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.625rem;
    }
    .linha {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.875rem;
    }
    .nome {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .valores {
      font-variant-numeric: tabular-nums;
      color: var(--muted-foreground);
      font-size: 0.8125rem;
    }
    .bolha {
      display: inline-grid;
      place-items: center;
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      color: var(--cor);
      background: color-mix(in srgb, var(--cor) 16%, transparent);
    }
    .barra {
      height: 0.375rem;
      border-radius: 999px;
      background: var(--muted);
      overflow: hidden;
      margin-top: 0.25rem;
    }
    .barra span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--primary);
    }
    [data-nivel='warning'] .barra span {
      background: #f59e0b;
    }
    [data-nivel='over'] .barra span {
      background: var(--destructive);
    }
    [data-nivel='over'] .valores {
      color: var(--destructive);
      font-weight: 600;
    }
    .vazio {
      color: var(--muted-foreground);
      font-size: 0.875rem;
    }
  `,
})
export class OrcamentosBloco {
  private readonly service = inject(OrcamentosService);

  /** Mês AAAA-MM. */
  readonly mes = input.required<string>();

  protected readonly linhas = signal<LinhaOrcamento[] | null>(null);

  constructor() {
    effect(() => {
      const mes = this.mes();
      this.service.doMes(mes).subscribe({
        next: (o) => this.linhas.set(o.lines),
        error: () => this.linhas.set([]),
      });
    });
  }

  protected largura(l: LinhaOrcamento): number {
    return Math.min(100, l.percent);
  }
}
