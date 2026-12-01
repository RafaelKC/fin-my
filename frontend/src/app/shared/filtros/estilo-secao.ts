/**
 * Estilo de um grupo do painel de filtros (legenda + chips que quebram linha). Fica num texto
 * compartilhado porque cada componente que desenha um grupo precisa dele no próprio escopo.
 */
export const ESTILO_SECAO_FILTRO = `
  .secao {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .secao legend {
    padding: 0;
    margin-bottom: 8px;
    font: var(--fonte-rotulo);
    color: var(--muted-foreground);
  }
  .subtitulo {
    margin: 0;
    font: var(--fonte-rotulo-p);
    color: var(--muted-foreground);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips .chip {
    min-height: 40px;
    padding: 0 12px;
  }
  .cor {
    display: inline-block;
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px oklch(0 0 0 / 12%);
  }
  .bolha {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    color: var(--cor);
    background: color-mix(in srgb, var(--cor) 18%, var(--card));
    border-radius: 50%;
  }
  .ajuda,
  .erro {
    margin: 0;
    font: var(--fonte-corpo-p);
    color: var(--muted-foreground);
  }
  .erro {
    color: var(--destructive);
  }
`;
