import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TPipe, t } from '@/core/i18n';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { Avisos } from '@/shared/ui/avisos';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { Icone } from '@/shared/ui/icone';
import { problemMessage } from '../../../core/errors/problem-details';
import { formatarData } from '../../mes/mes-logic';
import { SettlementRow } from '../settlement.models';
import { SettlementsService } from '../settlements.service';
import { CompartilharService } from './compartilhar.service';

export interface LinkExtratoData {
  row: SettlementRow;
}

/** Endereço público do extrato a partir do segredo. */
export function urlDoExtrato(token: string, origem = window.location.origin): string {
  return `${origem}/extrato/${token}`;
}

/**
 * "Link do extrato": página só de leitura, sem conta, em que a pessoa vê o que deve, os gastos e pagamentos dos últimos meses
 * e paga pelo Pix. Gerar cria um link novo (vale 90 dias) e desativa o anterior; Revogar desativa.
 */
@Component({
  selector: 'app-link-extrato-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, Icone, ZardButtonComponent, ZardDialogFooterComponent, ZardDialogTitleComponent],
  template: `
    <h2 z-dialog-title>{{ 'Extrato de {nome}' | t: { nome: data.row.tagName } }}</h2>
    <div class="dialogo-corpo">
      <p>
        {{
          'Um link só de leitura em que {nome} vê o que deve, os gastos e pagamentos dos últimos 3 meses e paga pelo Pix, sem precisar de conta.'
            | t: { nome: data.row.tagName }
        }}
      </p>
      @if (erro(); as mensagem) {
        <p class="erro" role="alert">{{ mensagem | t }}</p>
      }
      @if (ativoAte(); as ate) {
        <p data-testid="link-ativo">
          <app-icone nome="check_circle" />
          {{ 'Há um link ativo até {data}. Gerar outro desativa esse.' | t: { data: ate } }}
        </p>
      } @else if (ativoAte() === '') {
        <p data-testid="link-inativo">{{ 'Nenhum link ativo.' | t }}</p>
      }
    </div>
    <div z-dialog-footer>
      @if (ativoAte()) {
        <button
          z-button
          zType="outline"
          type="button"
          data-testid="link-revogar"
          [disabled]="ocupado()"
          (click)="revogar()"
        >
          {{ 'Revogar link' | t }}
        </button>
      }
      <button
        z-button
        type="button"
        data-testid="link-gerar"
        [disabled]="ocupado()"
        (click)="gerar()"
      >
        <app-icone nome="share" />
        {{ 'Gerar e compartilhar' | t }}
      </button>
    </div>
  `,
  styles: `
    .dialogo-corpo {
      display: grid;
      gap: 0.75rem;
    }
    .dialogo-corpo p {
      margin: 0;
    }
    [data-testid='link-ativo'] {
      display: flex;
      gap: 0.375rem;
      align-items: center;
    }
    .erro {
      color: var(--destructive);
    }
  `,
})
export class LinkExtratoDialog {
  protected readonly data = inject<LinkExtratoData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<null>>(DialogoRef);
  private readonly service = inject(SettlementsService);
  private readonly compartilhar = inject(CompartilharService);
  private readonly avisos = inject(Avisos);

  /** `null` carregando; `''` sem link; senão a data de validade formatada. */
  protected readonly ativoAte = signal<string | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal<string | null>(null);

  constructor() {
    this.service.linkExtrato(this.data.row.tagId).subscribe({
      next: (s) =>
        this.ativoAte.set(s.active && s.expiresAt ? formatarData(s.expiresAt.slice(0, 10)) : ''),
      error: (e: unknown) => this.erro.set(problemMessage(e)),
    });
  }

  protected gerar(): void {
    this.ocupado.set(true);
    this.erro.set(null);
    this.service.gerarLinkExtrato(this.data.row.tagId).subscribe({
      next: (r) => void this.enviar(urlDoExtrato(r.token)),
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(e));
      },
    });
  }

  protected revogar(): void {
    this.ocupado.set(true);
    this.service.revogarLinkExtrato(this.data.row.tagId).subscribe({
      next: () => {
        this.avisos.open(t('Link revogado. Quem tiver o endereço não vê mais nada.'));
        this.ref.close(null);
      },
      error: (e: unknown) => {
        this.ocupado.set(false);
        this.erro.set(problemMessage(e));
      },
    });
  }

  private async enviar(url: string): Promise<void> {
    const texto = t('Oi, {nome}! Aqui está o seu extrato: {url}', {
      nome: this.data.row.tagName,
      url,
    });
    let compartilhado = false;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: texto });
        compartilhado = true;
      } catch {
        // Cancelado ou recusado: copia o link.
      }
    }
    if (!compartilhado) {
      const copiado = await this.compartilhar.copiar(texto);
      this.avisos.open(copiado ? t('Link copiado.') : url);
    }
    this.ref.close(null);
  }
}
