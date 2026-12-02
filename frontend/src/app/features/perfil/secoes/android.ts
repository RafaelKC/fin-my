import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { WIDGET_BRIDGE } from '../../../core/native/widget-bridge.service';
import { AppAndroid } from '../app-android';
import { NotificacoesBanco } from '../notificacoes-banco';

/**
 * Perfil › App Android (`/perfil/android`): dentro do app Android, os ajustes do aparelho (notificações do banco e o
 * diagnóstico da leitura); no navegador, onde baixar o app do celular e do relógio.
 */
@Component({
  selector: 'app-perfil-android',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppAndroid, NotificacoesBanco],
  template: `
    @if (nativo) {
      <app-notificacoes-banco />
    } @else {
      <app-app-android />
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class PerfilAndroid {
  protected readonly nativo = inject(WIDGET_BRIDGE) !== null;
}
