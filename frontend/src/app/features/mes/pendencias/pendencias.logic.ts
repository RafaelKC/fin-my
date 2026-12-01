import { Entry } from '../../lancamento/entry.models';
import { t } from '@/core/i18n';

/** "1 pendência de meses anteriores" / "3 pendências de meses anteriores" (FR-019). */
export function tituloAviso(count: number): string {
  return count === 1
    ? t('1 pendência de meses anteriores')
    : t('{n} pendências de meses anteriores', { n: count });
}

/** Rótulo da ação de realizar conforme o que está selecionado (Recebida/Paga). */
export function rotuloRealizar(selecionadas: readonly Entry[]): string {
  const entradas = selecionadas.filter((e) => e.kind === 'income').length;
  if (selecionadas.length > 0 && entradas === selecionadas.length) return t('Marcar como recebida');
  if (entradas === 0 && selecionadas.length > 0) return t('Marcar como paga');
  return t('Marcar como recebida/paga');
}

export function mensagemExclusao(afetadas: number): string {
  return afetadas === 1
    ? t('Lançamento excluído.')
    : t('{n} lançamentos excluídos.', { n: afetadas });
}
