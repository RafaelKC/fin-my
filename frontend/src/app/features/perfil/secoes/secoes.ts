import { traduzivel } from '@/core/i18n';
import { NomeIcone } from '@/shared/ui/icone';

export type IdSecaoPerfil =
  'conta' | 'preferencias' | 'espaco' | 'cadastros' | 'android' | 'integracoes';

/** Uma seção do Perfil: vira um item da lista (celular) / do menu lateral (computador) e a rota `/perfil/<id>`. */
export interface SecaoPerfil {
  id: IdSecaoPerfil;
  rotulo: string;
  descricao: string;
  /** Descrição no app Android, quando muda (o App Android mostra outra coisa lá). */
  descricaoNativo?: string;
  icone: NomeIcone;
}

/** Ordem da lista e do menu lateral. */
export const SECOES_PERFIL: readonly SecaoPerfil[] = [
  {
    id: 'conta',
    rotulo: traduzivel('Conta'),
    descricao: traduzivel('Nome, e-mail, Pix, senha e sair'),
    icone: 'person',
  },
  {
    id: 'preferencias',
    rotulo: traduzivel('Preferências'),
    descricao: traduzivel('Idioma, formatos, tema e navegação'),
    icone: 'sliders',
  },
  {
    id: 'espaco',
    rotulo: traduzivel('Espaço'),
    descricao: traduzivel('Nome do Espaço e exportar lançamentos'),
    icone: 'group',
  },
  {
    id: 'cadastros',
    rotulo: traduzivel('Cadastros'),
    descricao: traduzivel('Carteiras, cartões, categorias, tags e recorrências'),
    icone: 'shapes',
  },
  {
    id: 'android',
    rotulo: traduzivel('App Android'),
    descricao: traduzivel('Baixar o app do celular e do relógio'),
    descricaoNativo: traduzivel('Atualizar o app, notificações do banco e diagnóstico'),
    icone: 'smartphone',
  },
  {
    id: 'integracoes',
    rotulo: traduzivel('Integrações'),
    descricao: traduzivel('Claude e aplicativos conectados'),
    icone: 'sparkles',
  },
];

export function secaoPorId(id: string | null | undefined): SecaoPerfil | null {
  return SECOES_PERFIL.find((s) => s.id === id) ?? null;
}
