import { HttpInterceptorFn } from '@angular/common/http';
import { API_BASE } from '../api/api-client';
import { paraExpressaoCanonica } from './formatos';
import { separadorAtual } from './preferencias';

/** Campos de valor digitado (texto/expressão) nos corpos da API: `amount`, `initialBalance`, `limit`, `balance`, `goalAmount`. */
const CAMPOS_DE_VALOR = new Set(['amount', 'initialBalance', 'limit', 'balance', 'goalAmount']);

/**
 * No app, todo texto de valor fica no formato escolhido pela pessoa (`1,234.56` com ponto). A API só
 * aceita a forma canônica (vírgula decimal: `1.234,56`, `29+73,2`), então os campos de valor dos
 * corpos JSON enviados a `/api/v1` são convertidos aqui, num lugar só, em vez de em cada tela. Com
 * vírgula (o padrão), nada muda.
 */
export const valorInterceptor: HttpInterceptorFn = (req, next) => {
  if (separadorAtual() !== 'dot' || !req.url.startsWith(API_BASE) || req.body === null) {
    return next(req);
  }
  if (typeof req.body !== 'object' || req.body instanceof FormData || req.body instanceof Blob) {
    return next(req);
  }
  return next(req.clone({ body: converterValores(req.body) }));
};

/** Copia o corpo trocando os campos de valor (em qualquer nível) pela forma canônica. */
export function converterValores<T>(corpo: T): T {
  if (Array.isArray(corpo)) return corpo.map((x) => converterValores(x)) as T;
  if (corpo === null || typeof corpo !== 'object') return corpo;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(corpo as Record<string, unknown>)) {
    saida[chave] =
      CAMPOS_DE_VALOR.has(chave) && typeof valor === 'string'
        ? paraExpressaoCanonica(valor)
        : converterValores(valor);
  }
  return saida as T;
}
