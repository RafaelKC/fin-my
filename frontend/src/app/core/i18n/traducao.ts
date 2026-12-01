import { idiomaAtual } from './preferencias';
import { EN } from './en';

export type ParametrosTraducao = Readonly<Record<string, string | number | null | undefined>>;

/**
 * Tradução no estilo gettext: a chave é o próprio texto em pt-BR (o idioma de origem, que fica
 * exatamente como sempre foi) e o dicionário `en` mapeia para o inglês. Texto sem tradução cai no
 * português. `{nome}` é trocado pelo parâmetro de mesmo nome.
 *
 * Lê o idioma de um signal: `computed`, efeitos e templates que chamam `t` acompanham a troca.
 */
export function t(texto: string, parametros?: ParametrosTraducao): string {
  const traduzido = idiomaAtual() === 'en' ? (EN[texto] ?? texto) : texto;
  return parametros ? interpolar(traduzido, parametros) : traduzido;
}

/** Troca `{chave}` pelos parâmetros; chave sem parâmetro fica como está. */
export function interpolar(texto: string, parametros: ParametrosTraducao): string {
  return texto.replace(/\{(\w+)\}/g, (inteiro, chave: string) => {
    const valor = parametros[chave];
    return valor === undefined || valor === null ? inteiro : String(valor);
  });
}

/** O texto tem tradução para o inglês (usado pela verificação de cobertura). */
export function temTraducao(texto: string): boolean {
  return Object.prototype.hasOwnProperty.call(EN, texto);
}

/**
 * Só marca um texto como traduzível (para a verificação de cobertura) e o devolve igual: para
 * tabelas de rótulos que o template traduz depois com `| t`.
 */
export function traduzivel<T extends string>(texto: T): T {
  return texto;
}
