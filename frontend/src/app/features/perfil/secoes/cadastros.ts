import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe, traduzivel } from '@/core/i18n';
import { Icone, NomeIcone } from '@/shared/ui/icone';

interface Cadastro {
  rota: string;
  rotulo: string;
  descricao: string;
  icone: NomeIcone;
}

const CADASTROS: readonly Cadastro[] = [
  {
    rota: '/carteiras',
    rotulo: traduzivel('Carteiras'),
    descricao: traduzivel('Contas, dinheiro e saldos iniciais'),
    icone: 'account_balance_wallet',
  },
  {
    rota: '/cartoes',
    rotulo: traduzivel('Cartões'),
    descricao: traduzivel('Limite, fechamento e vencimento'),
    icone: 'credit_card',
  },
  {
    rota: '/categorias',
    rotulo: traduzivel('Categorias'),
    descricao: traduzivel('Para agrupar entradas e saídas'),
    icone: 'shapes',
  },
  {
    rota: '/tags',
    rotulo: traduzivel('Tags'),
    descricao: traduzivel('Para marcar e dividir com outras pessoas'),
    icone: 'sell',
  },
  {
    rota: '/recorrencias',
    rotulo: traduzivel('Recorrências'),
    descricao: traduzivel('Contas fixas e assinaturas'),
    icone: 'repeat',
  },
];

/** Perfil › Cadastros (`/perfil/cadastros`): atalhos para as telas de carteiras, cartões, categorias, tags e recorrências. */
@Component({
  selector: 'app-perfil-cadastros',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, RouterLink, Icone],
  template: `
    <section class="secao" aria-labelledby="titulo-cadastros">
      <h2 id="titulo-cadastros">{{ 'O que o Espaço usa nos lançamentos' | t }}</h2>
      <ul class="lista-links" data-testid="cadastros">
        @for (c of cadastros; track c.rota) {
          <li>
            <a
              class="link-item"
              [routerLink]="c.rota"
              [attr.data-testid]="'cadastro-' + c.rota.slice(1)"
            >
              <span class="link-icone"><app-icone [nome]="c.icone" /></span>
              <span class="link-textos">
                <span class="link-rotulo">{{ c.rotulo | t }}</span>
                <span class="link-descricao">{{ c.descricao | t }}</span>
              </span>
              <app-icone nome="chevron_right" />
            </a>
          </li>
        }
      </ul>
    </section>
  `,
  styleUrl: './secao.scss',
})
export class PerfilCadastros {
  protected readonly cadastros = CADASTROS;
}
