import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AplicativosConectados } from '../aplicativos-conectados';
import { ConectarClaude } from '../conectar-claude';

/** Perfil › Integrações (`/perfil/integracoes`): conectar ao Claude (MCP) e os aplicativos já conectados. */
@Component({
  selector: 'app-perfil-integracoes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConectarClaude, AplicativosConectados],
  template: `
    <app-conectar-claude />
    <app-aplicativos-conectados />
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class PerfilIntegracoes {}
