import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import qrcode from 'qrcode-generator';
import { TPipe, formatarDiaMes, t } from '@/core/i18n';
import { Icone } from '@/shared/ui/icone';
import { ApiClient } from '../../core/api/api-client';
import { BrlPipe, monthLabel } from '../../core/money';
import { pixCompleto, pixCopiaECola } from '../acertos/cobranca/pix';

export interface ItemExtratoPublico {
  kind: 'spent' | 'paid';
  description: string;
  date: string;
  cents: number;
}

export interface MesExtratoPublico {
  month: string;
  spentCents: number;
  paidCents: number;
  items: ItemExtratoPublico[];
}

/** `GET /public/statements/{token}`. */
export interface ExtratoPublico {
  tagName: string;
  today: string;
  owedCents: number;
  pix: { key: string; name: string | null; city: string | null } | null;
  expiresAt: string;
  months: MesExtratoPublico[];
}

/**
 * `/extrato/:token`: extrato aberto pelo link, sem conta e só leitura. Mostra quanto a pessoa deve, o QR e o Pix copia e cola
 * com o valor, e os gastos e pagamentos dos últimos meses.
 */
@Component({
  selector: 'app-extrato-publico-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BrlPipe, Icone],
  templateUrl: './extrato-publico.page.html',
  styleUrl: './extrato-publico.page.scss',
})
export class ExtratoPublicoPage {
  private readonly api = inject(ApiClient);

  protected readonly dados = signal<ExtratoPublico | null>(null);
  protected readonly erro = signal<string | null>(null);
  protected readonly copiado = signal(false);

  protected readonly codigoPix = computed(() => {
    const d = this.dados();
    if (!d || d.owedCents <= 0 || !d.pix) return null;
    const pix = { key: d.pix.key, name: d.pix.name, city: d.pix.city };
    return pixCompleto(pix) ? pixCopiaECola(pix, d.owedCents) : null;
  });

  protected readonly qr = computed(() => {
    const codigo = this.codigoPix();
    if (!codigo) return null;
    const qr = qrcode(0, 'M');
    qr.addData(codigo, 'Byte');
    qr.make();
    return qr.createDataURL(6, 16);
  });

  constructor() {
    const meta = inject(Meta);
    meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    meta.updateTag({ name: 'referrer', content: 'no-referrer' });
    const token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
    this.api.get<ExtratoPublico>(`/public/statements/${encodeURIComponent(token)}`).subscribe({
      next: (d) => this.dados.set(d),
      error: (e: unknown) =>
        this.erro.set(
          e instanceof HttpErrorResponse && e.status === 404
            ? t('Este link não existe mais. Peça um novo para quem te enviou.')
            : t('Não foi possível carregar o extrato. Tente de novo em instantes.'),
        ),
    });
  }

  protected rotuloMes(mes: string): string {
    return monthLabel(mes);
  }

  protected dia(data: string): string {
    return formatarDiaMes(data);
  }

  protected abs(n: number): number {
    return Math.abs(n);
  }

  protected async copiar(): Promise<void> {
    const codigo = this.codigoPix();
    if (!codigo) return;
    try {
      await navigator.clipboard.writeText(codigo);
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 3000);
    } catch {
      this.copiado.set(false);
    }
  }
}
