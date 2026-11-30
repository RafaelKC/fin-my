import { ChangeDetectionStrategy, Component } from '@angular/core';

const RELEASE = 'https://github.com/RafaelKC/fin-my/releases/download/app-latest';
export const APK_CELULAR_URL = `${RELEASE}/fin-my.apk`;
export const APK_RELOGIO_URL = `${RELEASE}/fin-my-wear.apk`;

/** Perfil › "App Android": links fixos da versão mais nova (publicada a cada deploy na Release app-latest). */
@Component({
  selector: 'app-app-android',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="secao" aria-labelledby="titulo-android">
      <h2 id="titulo-android">App Android e relógio</h2>
      <p class="ajuda">
        App com widgets (fatura, mês, vencimentos, acertos e Lançar), conexão automática dos widgets
        e leitura das notificações do banco. Abra este link no celular e permita instalar.
      </p>
      <div class="acoes">
        <a class="botao primario" [href]="celular" data-testid="baixar-apk">Baixar app Android</a>
        <a class="botao neutro" [href]="relogio" data-testid="baixar-apk-relogio"
          >App do relógio (Wear OS)</a
        >
      </div>
      <p class="nota">O do relógio se instala pelo computador, com <code>adb install</code>.</p>
    </section>
  `,
  styleUrl: './aplicativos-conectados.scss',
  styles: `
    .ajuda {
      margin: -8px 0 16px;
      color: var(--muted-foreground);
    }
    .nota {
      margin: 12px 0 0;
      font-size: 0.875rem;
      color: var(--muted-foreground);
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
      font: var(--fonte-rotulo-g);
      text-decoration: none;
    }
    .primario {
      background: var(--primary);
      color: var(--primary-foreground);
    }
    .neutro {
      color: var(--foreground);
      border: 1px solid var(--border);
    }
  `,
})
export class AppAndroid {
  protected readonly celular = APK_CELULAR_URL;
  protected readonly relogio = APK_RELOGIO_URL;
}
