import { Injectable, effect, inject, untracked } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { ApiClient } from '../api/api-client';
import { AuthService } from '../auth/auth.service';
import { TenantDto, UserDto } from '../auth/session';
import { ZardI18nService } from '@/shared/core/i18n/i18n.service';
import { Preferencias, aplicarPreferencias, idiomaAtual, preferencias } from './preferencias';

/**
 * Preferências de exibição da pessoa: o servidor (`UserDto.preferences`, em `/me`, login e refresh)
 * é a fonte da verdade, então elas acompanham a pessoa em todos os aparelhos; o cache local só
 * garante a primeira pintura certa antes da sessão voltar.
 */
@Injectable({ providedIn: 'root' })
export class PreferenciasService {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly zard = inject(ZardI18nService);

  readonly atuais = preferencias;

  constructor() {
    // Sessão aberta ou renovada: aplica o que veio do servidor (e atualiza o cache).
    effect(() => {
      const doServidor = this.auth.user()?.preferences;
      if (doServidor) untracked(() => aplicarPreferencias(doServidor));
    });
    // Textos internos dos componentes do Zard UI no mesmo idioma.
    effect(() => this.zard.setLocale(idiomaAtual() === 'en' ? 'en-US' : 'pt-BR'));
  }

  /** Grava no servidor (`PATCH /me`) e aplica na hora, sem recarregar. */
  salvar(mudancas: Partial<Preferencias>): Observable<Preferencias> {
    return this.api.patch<{ user: UserDto; tenant: TenantDto }>('/me', mudancas).pipe(
      tap((r) => this.auth.updateProfile({ user: r.user, tenant: r.tenant })),
      map((r) => {
        aplicarPreferencias(r.user.preferences ?? mudancas);
        return preferencias();
      }),
    );
  }
}
