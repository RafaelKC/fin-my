import { Routes } from '@angular/router';
import { PerfilPage } from './perfil.page';

const conta = () => import('./secoes/conta').then((m) => m.PerfilConta);

/**
 * `/perfil`: no celular, a lista de seções (cada uma abre a sua tela, com Voltar); no computador, menu lateral + a seção
 * escolhida (em `/perfil`, a Conta).
 */
export const PERFIL_ROUTES: Routes = [
  {
    path: '',
    component: PerfilPage,
    children: [
      // Só aparece no computador: no celular, `/perfil` é a lista.
      { path: '', loadComponent: conta },
      { path: 'conta', loadComponent: conta },
      {
        path: 'preferencias',
        loadComponent: () => import('./secoes/preferencias').then((m) => m.PerfilPreferencias),
      },
      {
        path: 'espaco',
        loadComponent: () => import('./secoes/espaco').then((m) => m.PerfilEspaco),
      },
      {
        path: 'cadastros',
        loadComponent: () => import('./secoes/cadastros').then((m) => m.PerfilCadastros),
      },
      {
        path: 'android',
        loadComponent: () => import('./secoes/android').then((m) => m.PerfilAndroid),
      },
      {
        path: 'integracoes',
        loadComponent: () => import('./secoes/integracoes').then((m) => m.PerfilIntegracoes),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
