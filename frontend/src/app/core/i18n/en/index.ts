import auth from './auth.json';
import comum from './comum.json';
import perfil from './perfil.json';
import lancamento from './lancamento.json';
import acertos from './acertos.json';
import busca from './busca.json';
import carteiras from './carteiras.json';
import cartoes from './cartoes.json';
import categorias from './categorias.json';
import mes from './mes.json';
import painel from './painel.json';
import planejamento from './planejamento.json';
import primeirospassos from './primeiros-passos.json';
import recorrencias from './recorrencias.json';
import sugestoes from './sugestoes.json';
import tags from './tags.json';
import erros from './erros.json';
import investimentos from './investimentos.json';

/**
 * Dicionário inglês: chave = texto exato em pt-BR, valor = texto em inglês. Um JSON por área,
 * juntados aqui. `npm run i18n:check` aponta os textos marcados com `t(...)`/`| t` sem tradução.
 */
export const EN: Readonly<Record<string, string>> = {
  ...comum,
  ...auth,
  ...perfil,
  ...lancamento,
  ...acertos,
  ...busca,
  ...carteiras,
  ...cartoes,
  ...categorias,
  ...mes,
  ...painel,
  ...planejamento,
  ...primeirospassos,
  ...recorrencias,
  ...sugestoes,
  ...tags,
  ...investimentos,
  ...erros,
};
