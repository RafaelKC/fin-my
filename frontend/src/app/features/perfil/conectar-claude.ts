import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Avisos } from '../../shared/ui/avisos';
import { TPipe, t, traduzivel } from '@/core/i18n';

/** Onde ficam os conectores no claude.ai (Configurações → Conectores). */
export const CLAUDE_CONECTORES_URL = 'https://claude.ai/settings/connectors';
/** Skill do Fin-My (.zip pronto para Configurações → Skills), publicada com os APKs. */
export const SKILL_ZIP_URL =
  'https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my-skill.zip';

/**
 * Perfil › "Conectar ao Claude" (008): endereço do conector para copiar, atalho para a página de conectores do Claude,
 * o passo a passo e as instruções (skill) para copiar numa IA ou baixar como skill.
 */
@Component({
  imports: [TPipe],
  selector: 'app-conectar-claude',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="secao" aria-labelledby="titulo-claude">
      <h2 id="titulo-claude">{{ 'Conectar ao Claude' | t }}</h2>
      <p class="ajuda">
        {{ 'Lance e consulte conversando com o Claude (web, desktop e celular).' | t }}
      </p>

      <label class="rotulo" for="url-conector">{{ 'Endereço do conector' | t }}</label>
      <div class="copiavel">
        <input id="url-conector" readonly [value]="urlConector" data-testid="url-conector" />
        <button
          type="button"
          class="primario"
          data-testid="copiar-url"
          (click)="copiar(urlConector, avisoEnderecoCopiado)"
        >
          {{ 'Copiar' | t }}
        </button>
      </div>

      <ol class="passos">
        <li>
          {{ 'No Claude, abra' | t }} <strong>{{ 'Configurações → Conectores' | t }}</strong>
          {{ 'e toque em' | t }} <strong>{{ 'Adicionar conector personalizado' | t }}</strong>.
        </li>
        <li>
          {{ 'Nome:' | t }} <strong>Fin-My</strong
          >{{ '. URL: cole o endereço acima. Não preencha client id nem secret.' | t }}
        </li>
        <li>
          {{ 'Toque em' | t }} <strong>{{ 'Conectar' | t }}</strong>{{
            ', entre com a sua conta e' | t
          }}
          <strong>{{ 'Autorize' | t }}</strong>{{
            '. Pronto: ele aparece em Aplicativos conectados, logo abaixo.' | t
          }}
        </li>
      </ol>
      <a
        class="botao primario"
        [href]="conectoresUrl"
        target="_blank"
        rel="noopener"
        data-testid="abrir-claude"
      >
        {{ 'Abrir os conectores do Claude' | t }}
      </a>

      <h3 class="subtitulo">{{ 'Instruções para a IA' | t }}</h3>
      <p class="ajuda">
        {{
          'Ensinam o Claude (ou outra IA) a lançar do jeito do Fin-My: padrões, confirmações e perguntas. Cole nas instruções de um Projeto, ou envie como skill em Configurações → Skills.'
            | t
        }}
      </p>
      <div class="acoes">
        <button
          type="button"
          class="neutro"
          data-testid="copiar-instrucoes"
          [disabled]="copiando()"
          (click)="copiarInstrucoes()"
        >
          {{ copiando() ? ('Copiando…' | t) : ('Copiar instruções' | t) }}
        </button>
        <a class="botao neutro" [href]="skillZip" data-testid="baixar-skill">{{
          'Baixar skill (.zip)' | t
        }}</a>
      </div>
    </section>
  `,
  styleUrl: './aplicativos-conectados.scss',
  styles: `
    .ajuda {
      margin: -8px 0 16px;
      color: var(--muted-foreground);
    }
    .rotulo {
      display: block;
      font: var(--fonte-rotulo-g);
      margin-bottom: 6px;
    }
    .copiavel {
      display: flex;
      gap: 8px;
    }
    .copiavel input {
      flex: 1;
      min-width: 0;
      min-height: 44px;
      padding: 0 12px;
      font: inherit;
      font-size: 16px;
      border: 1px solid var(--border);
      border-radius: var(--radius-lg, 12px);
      background: var(--background);
      color: var(--foreground);
    }
    .passos {
      margin: 16px 0;
      padding-left: 20px;
      display: grid;
      gap: 8px;
    }
    .subtitulo {
      font: var(--fonte-rotulo-g);
      margin: 20px 0 12px;
    }
    .acoes {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .primario,
    .neutro,
    .botao {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 16px;
      border-radius: 999px;
      font: var(--fonte-rotulo-g);
      text-decoration: none;
      cursor: pointer;
    }
    .primario {
      background: var(--primary);
      color: var(--primary-foreground);
      border: 0;
    }
    .neutro {
      background: transparent;
      color: var(--foreground);
      border: 1px solid var(--border);
    }
  `,
})
export class ConectarClaude {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(Avisos);
  protected readonly urlConector = `${inject(DOCUMENT).location.origin}/mcp`;
  protected readonly conectoresUrl = CLAUDE_CONECTORES_URL;
  protected readonly skillZip = SKILL_ZIP_URL;
  protected readonly copiando = signal(false);

  protected readonly avisoEnderecoCopiado = traduzivel('Endereço copiado');

  protected async copiar(texto: string, aviso: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      this.avisos.open(aviso);
    } catch {
      this.avisos.open(t('Não deu para copiar. Selecione e copie à mão.'));
    }
  }

  protected async copiarInstrucoes(): Promise<void> {
    this.copiando.set(true);
    try {
      const skill = await firstValueFrom(
        this.http.get('claude/SKILL.md', { responseType: 'text' }),
      );
      await this.copiar(skill, t('Instruções copiadas'));
    } catch {
      this.avisos.open(t('Não deu para buscar as instruções. Tente de novo.'));
    } finally {
      this.copiando.set(false);
    }
  }
}
