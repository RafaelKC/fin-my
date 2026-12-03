import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { APP_UPDATE } from '../../../core/native/app-update.service';
import { WIDGET_BRIDGE } from '../../../core/native/widget-bridge.service';
import { AppAndroid } from '../app-android';
import { AtualizarApp } from '../atualizar-app';
import { NotificacoesBanco } from '../notificacoes-banco';

/**
 * Perfil › App Android (`/perfil/android`): dentro do app Android, a versão do app (atualizar pelo próprio app) e os
 * ajustes do aparelho (notificações do banco e o diagnóstico da leitura); no navegador, onde baixar o app do celular e
 * do relógio. Um app Android anterior à atualização pelo app (sem o plugin) vê os links de download.
 */
@Component({
  selector: 'app-perfil-android',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppAndroid, AtualizarApp, NotificacoesBanco],
  template: `
    @if (nativo) {
      @if (atualizavel) {
        <app-atualizar-app />
      } @else {
        <app-app-android />
      }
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
  protected readonly atualizavel = inject(APP_UPDATE) !== null;
}
