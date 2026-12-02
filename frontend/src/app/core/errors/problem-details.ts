import { HttpErrorResponse } from '@angular/common/http';
import { t, traduzivel } from '../i18n/traducao';
import { mensagemPorCodigo } from './mensagens-erro';

/** `application/problem+json` da API (contracts/openapi.yaml, schema `Problem`). */
export interface Problem {
  type?: string;
  title?: string;
  status?: number;
  /** Código estável (ex.: `token_expired`, `login_locked`). */
  code?: string;
  /** Mensagem pronta para exibir, em pt-BR. */
  detail?: string;
  traceId?: string;
  /** Só em `validation_failed`: mensagens por campo. */
  errors?: Record<string, string[]>;
  /** Só em `login_locked` / `rate_limited`. */
  retryAfterSeconds?: number;
  /** Só em `tag.name_taken` (004): a tag que já tem esse nome. */
  existingTagId?: string;
  /** Só em `tag.settlement_conflict` (004): lançamentos que ficariam com duas tags de acerto. */
  conflicts?: { type: string; id: string; description: string; date: string }[];
}

export const MENSAGEM_ERRO_GENERICO = traduzivel('Algo deu errado. Tente novamente.');
export const MENSAGEM_SEM_CONEXAO = traduzivel(
  'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.',
);

/** Extrai o ProblemDetails do corpo de um erro HTTP, ou `null` se não for um. */
export function asProblem(error: unknown): Problem | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body: unknown = error.error;
  if (body === null || typeof body !== 'object') return null;
  const problem = body as Problem;
  return typeof problem.code === 'string' || typeof problem.detail === 'string' ? problem : null;
}

/**
 * Mensagem para mostrar ao usuário: o `detail` da API quando existir (em pt-BR, como vem do
 * servidor). Em inglês, usa a tradução do código conhecido ou do próprio texto; sem tradução, fica o
 * texto do servidor.
 */
export function problemMessage(error: unknown): string {
  const problem = asProblem(error);
  const detail = problem?.detail;
  if (typeof detail === 'string' && detail.trim() !== '') {
    return mensagemPorCodigo(problem?.code) ?? t(detail);
  }
  if (error instanceof HttpErrorResponse && error.status === 0) return t(MENSAGEM_SEM_CONEXAO);
  return t(MENSAGEM_ERRO_GENERICO);
}

/** Mensagem de um campo em `errors` (validação da API), traduzida quando houver tradução. */
export function mensagemDoCampo(mensagem: string): string {
  return t(mensagem);
}
