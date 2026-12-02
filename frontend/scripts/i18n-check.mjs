// Verifica a cobertura do dicionário inglês (src/app/core/i18n/en/*.json).
//
// Os textos traduzíveis são marcados no código com `t('...')`, `traduzivel('...')` (só marca, para
// tabelas de rótulos traduzidas depois no template) ou `'...' | t` nos templates. A chave é o texto
// exato em pt-BR. Falha (exit 1) se algum texto marcado não tiver tradução, se uma chave aparecer em
// dois arquivos ou se os `{parametros}` da tradução não baterem com os do original.
//
// Uso: node scripts/i18n-check.mjs [--unused]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const raiz = new URL('..', import.meta.url).pathname;
const app = join(raiz, 'src/app');
const dicionarios = join(app, 'core/i18n/en');

function arquivos(dir, saida = []) {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) {
      if (caminho.includes('/shared/components') || caminho.includes('/shared/core/')) continue;
      arquivos(caminho, saida);
    } else if (/\.(ts|html)$/.test(nome) && !nome.endsWith('.spec.ts')) {
      saida.push(caminho);
    }
  }
  return saida;
}

function desescapar(texto) {
  return texto.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
}

const padroes = [
  /\b(?:t|traduzivel)\(\s*'((?:[^'\\]|\\.)*)'/g,
  /\b(?:t|traduzivel)\(\s*"((?:[^"\\]|\\.)*)"/g,
  /\b(?:t|traduzivel)\(\s*`((?:[^`\\$]|\\.)*)`/g,
  /'((?:[^'\\]|\\.)*)'\s*\|\s*t\b/g,
];

const usados = new Map();
for (const arquivo of arquivos(app)) {
  const fonte = readFileSync(arquivo, 'utf8');
  for (const padrao of padroes) {
    for (const m of fonte.matchAll(padrao)) {
      const chave = desescapar(m[1]);
      if (chave.trim() === '') continue;
      if (!usados.has(chave)) usados.set(chave, relative(raiz, arquivo));
    }
  }
  // Ternário entre parênteses traduzido de uma vez: `(cond ? 'A' : 'B') | t`.
  for (const m of fonte.matchAll(/\(((?:[^()]|\([^()]*\))*?)\)\s*\|\s*t\b/g)) {
    for (const lit of m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)) {
      const chave = desescapar(lit[1]);
      if (/[A-Za-zÀ-ÿ]/.test(chave) && !/^[a-z_]+$/.test(chave) && !usados.has(chave))
        usados.set(chave, relative(raiz, arquivo));
    }
  }
}

const en = new Map();
const problemas = [];
for (const nome of readdirSync(dicionarios)
  .filter((n) => n.endsWith('.json'))
  .sort()) {
  const conteudo = JSON.parse(readFileSync(join(dicionarios, nome), 'utf8'));
  for (const [chave, valor] of Object.entries(conteudo)) {
    if (en.has(chave))
      problemas.push(`chave repetida em ${nome} e ${en.get(chave).arquivo}: "${chave}"`);
    en.set(chave, { valor, arquivo: nome });
    const params = (s) =>
      [...s.matchAll(/\{(\w+)\}/g)]
        .map((x) => x[1])
        .sort()
        .join(',');
    if (params(chave) !== params(valor)) {
      problemas.push(`parâmetros diferentes em ${nome}: "${chave}" → "${valor}"`);
    }
  }
}

const faltando = [...usados].filter(([chave]) => !en.has(chave));
for (const [chave, arquivo] of faltando) problemas.push(`sem tradução (${arquivo}): "${chave}"`);

if (process.argv.includes('--unused')) {
  for (const [chave, { arquivo }] of en) {
    if (!usados.has(chave)) console.log(`não usada (${arquivo}): "${chave}"`);
  }
}

console.log(`i18n: ${usados.size} textos marcados, ${en.size} traduções.`);
if (problemas.length > 0) {
  for (const p of problemas) console.error(p);
  process.exit(1);
}
