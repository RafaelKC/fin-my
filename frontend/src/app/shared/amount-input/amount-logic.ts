import { MAX_CENTS } from '../../core/money/value-expression';

/** Modo do campo de valor: `centavos` (padrão, estilo app de banco) ou `calculadora` (expressão). */
export type ModoValor = 'centavos' | 'calculadora';

export const CHAVE_MODO_VALOR = 'finmy.valor.modo.v1';

/** Separadores do formato escolhido no Perfil (`separadores()` em `core/i18n`). */
export interface Separadores {
  readonly decimal: string;
  readonly milhar: string;
}

export interface OpcoesFiltro {
  /** Aceita `+ - * / ( )` (modo calculadora). */
  readonly operadores: boolean;
  /** Sem operadores, ainda aceita um `-` no início (saldo inicial negativo). */
  readonly negativo: boolean;
}

const BINARIOS = '+-*/÷';

/**
 * Limpa o texto de um campo de valor, caractere a caractere, deixando só o que pode formar um valor
 * válido: dígitos, o separador decimal (uma vez por número, depois de um dígito), o de milhar (depois
 * de um dígito, em grupos de 3) e, com `operadores`, `+ - * / ( )` (`x`/`×` viram `*`, `−` vira `-`).
 * Letras, espaços, separadores repetidos (`22.00..m` → `22.00`) e operadores seguidos somem. O
 * resultado ainda pode estar incompleto (`12,` ou `3+`): quem valida é o parser.
 */
export function filtrarValor(texto: string, sep: Separadores, opcoes: OpcoesFiltro): string {
  let saida = '';
  // Estado do número corrente.
  let temDecimal = false;
  let temMilhar = false;
  let grupo = 0; // dígitos desde o último separador de milhar

  const anterior = (): string => saida.slice(-1);
  const anteriorEhDigito = (): boolean => /\d/.test(anterior());
  const fimDoNumero = (): void => {
    temDecimal = false;
    temMilhar = false;
    grupo = 0;
  };

  for (const original of texto) {
    let c = original;
    if (c === '×' || c === 'x' || c === 'X') c = '*';
    if (c === '−' || c === '–') c = '-';

    if (c >= '0' && c <= '9') {
      if (anterior() === ')') continue;
      if (temMilhar && !temDecimal && grupo >= 3) continue;
      saida += c;
      grupo++;
      continue;
    }

    if (c === sep.decimal) {
      if (!anteriorEhDigito() || temDecimal || (temMilhar && grupo !== 3)) continue;
      saida += c;
      temDecimal = true;
      continue;
    }

    if (c === sep.milhar) {
      if (!anteriorEhDigito() || temDecimal || (temMilhar && grupo !== 3)) continue;
      saida += c;
      temMilhar = true;
      grupo = 0;
      continue;
    }

    if (!opcoes.operadores) {
      if (c === '-' && opcoes.negativo && saida === '') saida = '-';
      continue;
    }

    if (c === '=') {
      // Um `=` no início é aceito pelo parser (`=1100-500`, como numa planilha).
      if (saida === '') saida = '=';
      continue;
    }

    if (c === '(') {
      // Abre depois de operador, de outro `(` ou no início.
      if (saida !== '' && !(BINARIOS + '(=').includes(anterior())) continue;
      saida += c;
      fimDoNumero();
      continue;
    }

    if (c === ')') {
      const abertos = [...saida].filter((x) => x === '(').length;
      const fechados = [...saida].filter((x) => x === ')').length;
      if (abertos <= fechados || !(anteriorEhDigito() || anterior() === ')')) continue;
      saida += c;
      fimDoNumero();
      continue;
    }

    if (c === '-') {
      // Menos unário só no início ou depois de `(` (como o parser); binário depois de número ou `)`.
      if (saida !== '' && BINARIOS.includes(anterior())) continue;
      saida += c;
      fimDoNumero();
      continue;
    }

    if (c === '+' || c === '*' || c === '/' || c === '÷') {
      if (!(anteriorEhDigito() || anterior() === ')')) continue;
      saida += c;
      fimDoNumero();
    }
    // Qualquer outro caractere (letra, espaço, `=`, símbolo) é descartado.
  }
  return saida;
}

/**
 * Estado do modo centavos: `bruto` são os dígitos digitados (com no máximo uma `,` interna quando a
 * pessoa digita o separador decimal) e `negativo` o sinal (só onde o campo aceita negativo).
 */
export interface EstadoCentavos {
  readonly bruto: string;
  readonly negativo: boolean;
}

export const CENTAVOS_VAZIO: EstadoCentavos = { bruto: '', negativo: false };

/** Centavos (sem sinal) do texto bruto: sem vírgula, os dígitos entram pela direita (`250` → 2,50). */
export function centavosDoBruto(bruto: string): number {
  const virgula = bruto.indexOf(',');
  if (virgula < 0) return Number(bruto || '0');
  const inteiro = Number(bruto.slice(0, virgula) || '0');
  const fracao = bruto.slice(virgula + 1).padEnd(2, '0');
  return inteiro * 100 + Number(fracao);
}

/** Centavos com sinal do estado. */
export function centavosDoEstado(estado: EstadoCentavos): number {
  const c = centavosDoBruto(estado.bruto);
  return estado.negativo && c !== 0 ? -c : c;
}

/** Estado equivalente a um valor em centavos (para editar um lançamento: `4499` → `4499`). */
export function estadoDeCentavos(cents: number): EstadoCentavos {
  return cents === 0 ? CENTAVOS_VAZIO : { bruto: String(Math.abs(cents)), negativo: cents < 0 };
}

/**
 * Uma tecla no modo centavos: dígito entra pela direita (bank-style: 0,02 → 0,25 → 2,50 → 25,00);
 * o separador decimal (vírgula interna) faz os dígitos seguintes irem para os centavos (`45,9` →
 * 45,90, máx. 2 casas); `-` inverte o sinal quando permitido; o de milhar é ignorado. Teclas que
 * passariam do valor máximo, zeros à esquerda e qualquer outro caractere não mudam nada.
 */
export function teclaCentavos(
  estado: EstadoCentavos,
  tecla: string,
  sep: Separadores,
  permiteNegativo: boolean,
): EstadoCentavos {
  const { bruto } = estado;
  if (tecla >= '0' && tecla <= '9' && tecla.length === 1) {
    const virgula = bruto.indexOf(',');
    if (virgula >= 0 && bruto.length - virgula - 1 >= 2) return estado;
    if (virgula < 0 && bruto === '' && tecla === '0') return estado;
    const novo = bruto + tecla;
    if (centavosDoBruto(novo) > MAX_CENTS) return estado;
    return { ...estado, bruto: novo };
  }
  if (tecla === sep.decimal) {
    return bruto.includes(',') ? estado : { ...estado, bruto: bruto + ',' };
  }
  if ((tecla === '-' || tecla === '−' || tecla === '±') && permiteNegativo) {
    return { ...estado, negativo: !estado.negativo };
  }
  return estado;
}

/** ⌫ no modo centavos: tira o último caractere digitado (e o sinal quando não sobra nada). */
export function apagarCentavos(estado: EstadoCentavos): EstadoCentavos {
  if (estado.bruto === '') return CENTAVOS_VAZIO;
  return { ...estado, bruto: estado.bruto.slice(0, -1) };
}

/** Lê a escolha de modo salva no aparelho (padrão: centavos). */
export function lerModoSalvo(): ModoValor {
  try {
    return localStorage.getItem(CHAVE_MODO_VALOR) === 'calculadora' ? 'calculadora' : 'centavos';
  } catch {
    return 'centavos';
  }
}

export function salvarModo(modo: ModoValor): void {
  try {
    localStorage.setItem(CHAVE_MODO_VALOR, modo);
  } catch {
    // Armazenamento indisponível (modo privado): a escolha vale só nesta sessão.
  }
}

/**
 * Aplica `filtrarValor` ao valor atual do campo, mantendo o cursor no lugar. Devolve `true` quando
 * algo foi removido. Usado no evento `input` (fase de captura), que cobre teclado, colar, arrastar e
 * os teclados (IME) do Android, onde `beforeinput` nem sempre é cancelável.
 */
export function filtrarCampo(
  el: HTMLInputElement,
  sep: Separadores,
  opcoes: OpcoesFiltro,
): boolean {
  const valor = el.value;
  const limpo = filtrarValor(valor, sep, opcoes);
  if (limpo === valor) return false;
  const depoisDoCursor = valor.length - (el.selectionEnd ?? valor.length);
  el.value = limpo;
  const pos = Math.max(0, limpo.length - depoisDoCursor);
  try {
    el.setSelectionRange(pos, pos);
  } catch {
    // Tipos de campo sem seleção.
  }
  return true;
}
