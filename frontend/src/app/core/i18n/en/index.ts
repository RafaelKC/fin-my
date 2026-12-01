import auth from './auth.json';
import comum from './comum.json';
import perfil from './perfil.json';

/**
 * Dicionário inglês: chave = texto exato em pt-BR, valor = texto em inglês. Um JSON por área,
 * juntados aqui. `npm run i18n:check` aponta os textos marcados com `t(...)`/`| t` sem tradução.
 */
export const EN: Readonly<Record<string, string>> = {
  ...comum,
  ...auth,
  ...perfil,
};
