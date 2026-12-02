import { asProblem, mensagemDoCampo, problemMessage } from '../../../core/errors/problem-details';

/** A primeira mensagem de validação do servidor para `campo`, ou a mensagem geral do problema. */
export function mensagemDeCampo(error: unknown, campo: string): string {
  const mensagens = asProblem(error)?.errors?.[campo];
  return mensagens?.[0] ? mensagemDoCampo(mensagens[0]) : problemMessage(error);
}
