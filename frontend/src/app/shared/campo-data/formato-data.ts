import { Injectable } from '@angular/core';
import {
  FormatoData,
  aplicarPreferencias,
  formatoDataAtual,
  idiomaAtual,
} from '../../core/i18n/preferencias';

/**
 * Formatos de exibição de data aceitos pelo `CampoData` (o tipo mora nas preferências). O valor do
 * formulário é sempre ISO (`AAAA-MM-DD`); o formato só muda o que a pessoa vê e digita.
 */
export type { FormatoData };

export const FORMATO_DATA_PADRAO: FormatoData = 'dd/MM/yyyy';

/** Texto de ajuda do formato (ex.: `dd/mm/aaaa`; em inglês `dd/mm/yyyy`), para placeholder e mensagens. */
export function dicaFormato(formato: FormatoData): string {
  const comMes = formato.replace('MM', 'mm');
  return idiomaAtual() === 'en' ? comMes : comMes.replace('yyyy', 'aaaa');
}

interface Partes {
  readonly ordem: readonly ('d' | 'm' | 'y')[];
  readonly separador: string;
}

function partes(formato: FormatoData): Partes {
  switch (formato) {
    case 'MM/dd/yyyy':
      return { ordem: ['m', 'd', 'y'], separador: '/' };
    case 'yyyy-MM-dd':
      return { ordem: ['y', 'm', 'd'], separador: '-' };
    default:
      return { ordem: ['d', 'm', 'y'], separador: '/' };
  }
}

const tamanho = (p: 'd' | 'm' | 'y') => (p === 'y' ? 4 : 2);
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoValida(ano: number, mes: number, dia: number): string | null {
  if (ano < 1000 || ano > 9999 || mes < 1 || mes > 12 || dia < 1) return null;
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  if (dia > ultimo) return null;
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** ISO (`AAAA-MM-DD`) → texto no formato; ISO inválida ou vazia vira `''`. */
export function formatarData(iso: string | null | undefined, formato: FormatoData): string {
  const m = ISO.exec(iso ?? '');
  if (m === null) return '';
  const valores = { y: m[1], m: m[2], d: m[3] };
  const { ordem, separador } = partes(formato);
  return ordem.map((p) => valores[p]).join(separador);
}

/**
 * Texto digitado → ISO, ou `null` se não for uma data completa e válida. Aceita o formato com
 * qualquer separador (`/`, `-`, `.`, espaço), dia e mês com 1 dígito, ano com 2 dígitos (20AA),
 * só dígitos (`01032026`) e também ISO colada (`2026-03-01`).
 */
export function interpretarData(texto: string, formato: FormatoData): string | null {
  const limpo = texto.trim();
  if (limpo === '') return null;
  const iso = ISO.exec(limpo);
  if (iso !== null) return isoValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const { ordem } = partes(formato);
  let pedacos: string[];
  if (/^\d+$/.test(limpo)) {
    const total = ordem.reduce((s, p) => s + tamanho(p), 0);
    if (limpo.length !== total) return null;
    pedacos = [];
    let i = 0;
    for (const p of ordem) {
      pedacos.push(limpo.slice(i, i + tamanho(p)));
      i += tamanho(p);
    }
  } else {
    pedacos = limpo.split(/[\s./-]+/);
    if (pedacos.length !== 3 || pedacos.some((x) => !/^\d+$/.test(x))) return null;
  }

  const valores: Record<'d' | 'm' | 'y', string> = { d: '', m: '', y: '' };
  ordem.forEach((p, i) => (valores[p] = pedacos[i]));
  if (valores.d.length > 2 || valores.m.length > 2) return null;
  if (valores.y.length !== 4 && valores.y.length !== 2) return null;
  const ano = valores.y.length === 2 ? 2000 + Number(valores.y) : Number(valores.y);
  return isoValida(ano, Number(valores.m), Number(valores.d));
}

/**
 * Máscara enquanto digita: só dígitos e separadores, com o separador do formato inserido sozinho
 * quando uma parte completa (`0103` → `01/03`). Separador digitado fecha a parte antes (`9/3/26`
 * fica como está). Texto que já é ISO completa passa intacto (é interpretado depois).
 */
export function mascararData(texto: string, formato: FormatoData): string {
  if (ISO.test(texto.trim())) return texto.trim();
  const { ordem, separador } = partes(formato);
  let saida = '';
  let parte = 0;
  let digitos = 0;
  for (const c of texto) {
    if (/\d/.test(c)) {
      if (digitos === tamanho(ordem[parte])) {
        if (parte === ordem.length - 1) break;
        saida += separador;
        parte++;
        digitos = 0;
      }
      saida += c;
      digitos++;
    } else if (/[\s./-]/.test(c) && digitos > 0 && parte < ordem.length - 1) {
      saida += separador;
      parte++;
      digitos = 0;
    }
  }
  return saida;
}

/**
 * Formato de exibição das datas no app (padrão `dd/MM/yyyy`), escolhido no Perfil e guardado nas
 * preferências da pessoa; os campos de data acompanham na hora.
 */
@Injectable({ providedIn: 'root' })
export class FormatoDataService {
  readonly formato = formatoDataAtual;

  definir(formato: FormatoData): void {
    aplicarPreferencias({ dateFormat: formato });
  }
}
