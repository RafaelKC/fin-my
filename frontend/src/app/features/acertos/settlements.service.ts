import { Injectable, inject } from '@angular/core';
import { Observable, Subject, tap } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import {
  ChargedItemRef,
  PendingChargeItem,
  SettlementItem,
  SettlementRow,
} from './settlement.models';
import { PixConfig } from './cobranca/pix';

/** Acesso à API de acertos (`/api/v1/settlements`, 004 research R3). */
@Injectable({ providedIn: 'root' })
export class SettlementsService {
  private readonly api = inject(ApiClient);
  private readonly acertados = new Subject<void>();

  /** Emite quando gastos são marcados (ou desmarcados) como "Já acertado": os números da tag mudam. */
  readonly acertadosMudou$ = this.acertados.asObservable();

  /** Uma linha por Tag de acerto ativa, mais as arquivadas com algum valor no mês. */
  list(month: string): Observable<SettlementRow[]> {
    return this.api.get<SettlementRow[]>(`/settlements/${month}`);
  }

  /** Lançamentos que compõem os números da tag no mês (`spent` e `charged`). */
  items(month: string, tagId: string): Observable<SettlementItem[]> {
    return this.api.get<SettlementItem[]>(`/settlements/${month}/tags/${tagId}/items`);
  }

  /** Gastos ainda não cobrados da tag até o mês (meses com A cobrar > 0), para o "Gerar cobrança". */
  pending(month: string, tagId: string): Observable<PendingChargeItem[]> {
    return this.api.get<PendingChargeItem[]>(`/settlements/${month}/tags/${tagId}/pending`);
  }

  /**
   * "Já acertado": gastos que a pessoa já pagou por fora saem dos pendentes, sem mudar nenhum número; `settled: false`
   * desfaz.
   */
  marcarAcertados(
    tagId: string,
    items: ChargedItemRef[],
    settled = true,
  ): Observable<{ affected: number }> {
    return this.api
      .post<{ affected: number }>(`/settlements/tags/${tagId}/settled-items`, { items, settled })
      .pipe(tap(() => this.acertados.next()));
  }

  /** Link do extrato da tag: o ativo (sem o segredo), gerar um novo (revoga o anterior) e revogar. */
  linkExtrato(
    tagId: string,
  ): Observable<{ active: boolean; createdAt: string | null; expiresAt: string | null }> {
    return this.api.get(`/settlements/tags/${tagId}/statement-link`);
  }

  gerarLinkExtrato(tagId: string): Observable<{ token: string; expiresAt: string }> {
    return this.api.post(`/settlements/tags/${tagId}/statement-link`, {});
  }

  revogarLinkExtrato(tagId: string): Observable<void> {
    return this.api.delete<void>(`/settlements/tags/${tagId}/statement-link`);
  }

  /** Pix de quem cobra (chave, nome e cidade), para o QR Code do extrato. */
  pix(): Observable<PixConfig> {
    return this.api.get<PixConfig>('/me/pix');
  }

  salvarPix(pix: PixConfig): Observable<PixConfig> {
    return this.api.put<PixConfig>('/me/pix', pix);
  }
}
