import { idiomaAtual } from '../i18n/preferencias';

/**
 * Mensagens em inglês para códigos de erro da API cujo `detail` traz partes variáveis (nomes,
 * valores) e por isso não casa com o dicionário por texto. Em pt-BR devolve `null` (vale o texto do
 * servidor). Códigos sem entrada aqui caem na tradução do texto (`t(detail)`).
 */
const EN_POR_CODIGO: Readonly<Record<string, string>> = {
  rate_limited: 'Too many requests. Please wait a moment and try again.',
  login_locked: 'Too many attempts. Please try again in a few minutes.',
  invalid_credentials: 'Incorrect email or password.',
  email_already_registered: 'This email is already registered.',
  session_revoked: 'Your session has ended. Please sign in again.',
  token_expired: 'Your session has expired. Please sign in again.',
  unauthorized: 'Please sign in again to continue.',
  forbidden: 'You do not have access to this.',
  not_found: 'Not found. It may have been deleted.',
  concurrency_conflict: 'This item was changed somewhere else. Reload and try again.',
  current_password_incorrect: 'Your current password is incorrect.',
  'tag.name_taken': 'A tag with this name already exists.',
  'wallet.name_taken': 'A wallet with this name already exists.',
  'credit_card.name_taken': 'A card with this name already exists.',
  'category.name_taken': 'A category with this name already exists.',
  'tag.settlement_conflict': 'Some entries would end up with two settlement tags.',
};

export function mensagemPorCodigo(codigo: string | undefined, _detail: string): string | null {
  if (idiomaAtual() !== 'en' || codigo === undefined) return null;
  return EN_POR_CODIGO[codigo] ?? null;
}
