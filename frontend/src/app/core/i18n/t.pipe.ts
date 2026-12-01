import { Pipe, PipeTransform } from '@angular/core';
import { ParametrosTraducao, t } from './traducao';

/**
 * `{{ 'Salvar' | t }}` e `{{ 'Vence {data}' | t: { data } }}`. Impuro de propósito: lê o idioma de
 * um signal, então a troca de idioma reflete sem recarregar (a busca no dicionário é barata).
 */
@Pipe({ name: 't', pure: false })
export class TPipe implements PipeTransform {
  transform(texto: string | null | undefined, parametros?: ParametrosTraducao): string {
    return texto === null || texto === undefined || texto === '' ? '' : t(texto, parametros);
  }
}
