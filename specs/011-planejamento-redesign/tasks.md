---
description: "Tarefas da feature 011 — Planejamento mais claro"
---

# Tasks: Planejamento mais claro (redesenho da tela)

**Input**: [spec.md](spec.md); regras e API da [007](../007-planejamento-anual/spec.md)
([contracts/api.md](../007-planejamento-anual/contracts/api.md)). Só front-end: a API não muda.

**Testes**: obrigatórios no mesmo PR (vitest + e2e Playwright). Dados fictícios.

- [x] T001 Spec e tarefas (`specs/011-planejamento-redesign/`)
- [x] T002 Lógica pura em `planejamento-logic.ts`: resumo dos 12 meses (planejado dos `totals` +
  realizado do Painel, fase passado/atual/futuro), itens do mês com/sem valor, ano vazio, texto
  inicial e valor da célula; testes em `planejamento-logic.spec.ts` (RD-003, RD-004, RD-009)
- [x] T003 Extrair a grade anual para `grade-anual.ts` (componente da visão "Planilha", RD-010) sem
  mudar o comportamento
- [x] T004 Componentes `resumo-meses.ts` (cartões do ano, RD-003/RD-009) e `mes-planejamento.ts`
  (mês aberto, RD-004/RD-005), responsivos
- [x] T005 Página: cabeçalho com explicação e "Como funciona?" (RD-001), `?mes` e `?visao`
  (RD-002/RD-004/RD-010), Painel para o realizado, diálogos com textos de ajuda: célula (RD-005),
  Novo item com valor e meses (RD-006), Repetir em vários meses (RD-007), Copiar em todas as
  larguras com explicação (RD-008)
- [x] T006 Testes de unidade da página (visão por mês, mês aberto, novo item, planilha) e e2e
  `planejamento.spec.ts` / `planejamento-real.spec.ts` atualizados
- [x] T007 Validação: suíte do front, lint, prettier; PR com antes/depois
- [x] T008 RD-012: no celular, o ano atual abre no mês de hoje com "Ver o ano" (`?visao=ano`) e os cartões
  do ano ficam compactos; testes de unidade e e2e
