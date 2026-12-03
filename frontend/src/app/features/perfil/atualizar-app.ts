import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { TPipe } from '@/core/i18n';
import { AtualizacaoAppService } from '../../core/native/app-update.service';
import { APK_CELULAR_URL } from './app-android';

/**
 * Perfil › App Android › Versão do app (só dentro do app Android): versão instalada, procurar atualização e atualizar
 * (baixa da Release, confere e abre a confirmação do Android). Se falhar, dá para tentar de novo ou baixar pelo
 * navegador. O app do relógio continua por `adb install`.
 */
@Component({
  selector: 'app-atualizar-app',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe],
  template: `
    <section class="secao" aria-labelledby="titulo-atualizar-app">
      <h2 id="titulo-atualizar-app">{{ 'Versão do app' | t }}</h2>
      @if (servico.instalada(); as instalada) {
        <p class="versao" data-testid="versao-instalada">
          {{ 'Versão instalada {versao}' | t: { versao: instalada.versionName } }}
        </p>
      }

      @switch (servico.fase()) {
        @case ('em-dia') {
          <p class="estado ok" data-testid="app-em-dia">
            {{ 'Você está na versão mais recente.' | t }}
          </p>
        }
        @case ('baixando') {
          <p class="estado" data-testid="baixando">
            {{
              servico.progresso() === null
                ? ('Baixando…' | t)
                : ('Baixando… {pct}%' | t: { pct: servico.progresso() })
            }}
          </p>
        }
        @case ('conferindo') {
          <p class="estado">{{ 'Conferindo o arquivo…' | t }}</p>
        }
        @case ('permissao') {
          <p class="estado" data-testid="pedindo-permissao">
            {{ 'Permita "Instalar apps desconhecidos" para o Fin-My e volte para o app.' | t }}
          </p>
        }
        @case ('instalando') {
          <p class="estado">{{ 'Preparando a instalação…' | t }}</p>
        }
        @case ('confirmar') {
          <p class="estado" data-testid="confirmar">
            {{ 'Confirme a atualização na tela do Android.' | t }}
          </p>
        }
        @case ('instalado') {
          <p class="estado ok">{{ 'Atualizado. Abra o app de novo se ele fechar.' | t }}</p>
        }
        @case ('erro') {
          <p class="estado ruim" role="alert" data-testid="erro-atualizacao">
            {{ servico.mensagemErro() }}
          </p>
        }
      }

      @if (servico.fase() === 'baixando') {
        <progress
          max="100"
          data-testid="progresso-atualizacao"
          [attr.value]="servico.progresso()"
          [attr.aria-label]="'Progresso do download' | t"
        ></progress>
      }

      <div class="acoes">
        @if (servico.disponivel()) {
          <button
            type="button"
            class="botao primario"
            data-testid="atualizar-app"
            [disabled]="servico.ocupado()"
            (click)="servico.atualizar()"
          >
            {{
              (servico.fase() === 'erro' ? 'Tentar de novo ({versao})' : 'Atualizar para {versao}')
                | t: { versao: servico.publicada()?.versionName }
            }}
          </button>
        } @else {
          <button
            type="button"
            class="botao neutro"
            data-testid="procurar-atualizacao"
            [disabled]="servico.ocupado() || servico.fase() === 'procurando'"
            (click)="servico.procurar()"
          >
            {{ (servico.fase() === 'procurando' ? 'Procurando…' : 'Procurar atualização') | t }}
          </button>
        }
        @if (servico.fase() === 'erro') {
          <a class="botao neutro" data-testid="baixar-navegador" [href]="apkUrl()">{{
            'Baixar pelo navegador' | t
          }}</a>
        }
      </div>
      <p class="nota">
        {{ 'O app do relógio (Wear OS) continua sendo instalado pelo computador, com' | t }}
        <code>{{ 'adb install' | t }}</code>.
      </p>
    </section>
  `,
  styleUrl: './aplicativos-conectados.scss',
  styles: `
    .versao {
      margin: -8px 0 8px;
      font-variant-numeric: tabular-nums;
    }
    .estado {
      margin: 0 0 8px;
      color: var(--muted-foreground);
    }
    .ok {
      color: var(--primary);
    }
    .ruim {
      color: var(--destructive);
    }
    progress {
      display: block;
      width: 100%;
      height: 8px;
      margin: 0 0 12px;
      accent-color: var(--primary);
    }
    .acoes {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .botao {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      border: 0;
      font: var(--fonte-rotulo-g);
      text-decoration: none;
      cursor: pointer;
    }
    .botao:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .primario {
      background: var(--primary);
      color: var(--primary-foreground);
    }
    .neutro {
      background: transparent;
      color: var(--foreground);
      border: 1px solid var(--border);
    }
    .nota {
      margin: 12px 0 0;
      font-size: 0.875rem;
      color: var(--muted-foreground);
    }
  `,
})
export class AtualizarApp implements OnInit {
  protected readonly servico = inject(AtualizacaoAppService);

  protected apkUrl(): string {
    return this.servico.publicada()?.apkUrl ?? APK_CELULAR_URL;
  }

  async ngOnInit(): Promise<void> {
    await this.servico.lerInstalada();
    // Ao abrir a seção, já confere se há versão nova (sem mostrar erro; o botão "Procurar" continua ali).
    if (this.servico.fase() === 'ocioso') await this.servico.procurar(true);
  }
}
