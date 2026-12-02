import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { TPipe } from '@/core/i18n';
import { Icone } from '@/shared/ui/icone';
import { AuthService } from '../../core/auth/auth.service';
import { WIDGET_BRIDGE } from '../../core/native/widget-bridge.service';
import { SECOES_PERFIL, SecaoPerfil, secaoPorId } from './secoes/secoes';

const DESKTOP = '(min-width: 1024px)';

/** `/perfil/conta?x=1#y` → `conta`; `/perfil` → `null`. */
export function secaoDaUrl(url: string): string | null {
  const caminho = url.split(/[?#]/)[0];
  return /^\/perfil\/([^/]+)/.exec(caminho)?.[1] ?? null;
}

/**
 * Tela `/perfil`. No celular, uma lista no estilo das configurações do Android: cada seção abre a sua tela
 * (`/perfil/conta`, `/perfil/preferencias`…) com Voltar no topo; o Voltar do Android volta para a lista. No computador,
 * menu lateral com as seções e o conteúdo à direita (as mesmas rotas; em `/perfil`, a Conta).
 */
@Component({
  selector: 'app-perfil-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, RouterLink, RouterOutlet, Icone],
  templateUrl: './perfil.page.html',
  styleUrl: './perfil.page.scss',
})
export class PerfilPage {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly auth = inject(AuthService);
  private readonly nativo = inject(WIDGET_BRIDGE) !== null;

  protected readonly secoes = SECOES_PERFIL;
  /** Na lista do celular, a Conta vai no cartão do topo (nome e e-mail). */
  protected readonly secoesDaLista = SECOES_PERFIL.filter((s) => s.id !== 'conta');
  protected readonly usuario = this.auth.user;
  protected readonly inicial = computed(
    () => (this.usuario()?.name ?? '').trim().charAt(0).toUpperCase() || '?',
  );

  protected readonly desktop = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** A seção da URL (`null` em `/perfil`). */
  protected readonly secaoDaRota = computed(() => secaoPorId(secaoDaUrl(this.url())));
  /** A seção mostrada: no computador, `/perfil` mostra a Conta. */
  protected readonly secao = computed<SecaoPerfil | null>(
    () => this.secaoDaRota() ?? (this.desktop() ? SECOES_PERFIL[0] : null),
  );

  /** Se a tela anterior foi a lista: o Voltar do topo então volta no histórico (como o do Android). */
  private veioDaLista = false;

  constructor() {
    const consulta = typeof matchMedia === 'function' ? matchMedia(DESKTOP) : null;
    if (consulta) {
      this.desktop.set(consulta.matches);
      const aoMudar = (e: { matches: boolean }) => this.desktop.set(e.matches);
      consulta.addEventListener?.('change', aoMudar);
      inject(DestroyRef).onDestroy(() => consulta.removeEventListener?.('change', aoMudar));
    }

    let anterior = secaoDaUrl(this.router.url);
    let urlAnterior = this.router.url;
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        const atual = secaoDaUrl(this.router.url);
        this.veioDaLista = urlAnterior.split(/[?#]/)[0] === '/perfil';
        urlAnterior = this.router.url;
        const deOnde = anterior;
        anterior = atual;
        afterNextRender({ write: () => this.focar(atual, deOnde) }, { injector: this.injector });
      });
  }

  protected descricao(s: SecaoPerfil): string {
    return (this.nativo && s.descricaoNativo) || s.descricao;
  }

  /** Voltar do topo (celular): volta para a lista. */
  protected voltar(): void {
    if (this.veioDaLista) this.location.back();
    else void this.router.navigateByUrl('/perfil', { replaceUrl: true });
  }

  /** Ao trocar de seção, o foco vai para o título dela; ao voltar para a lista, para o item de onde se veio. */
  private focar(atual: string | null, deOnde: string | null): void {
    const raiz = this.host.nativeElement;
    const alvo = atual
      ? raiz.querySelector<HTMLElement>('[data-perfil-titulo]')
      : deOnde
        ? raiz.querySelector<HTMLElement>(`[data-testid="perfil-secao-${deOnde}"]`)
        : null;
    alvo?.focus();
  }
}
