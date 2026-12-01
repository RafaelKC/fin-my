# Feature Specification: Planejamento mais claro (redesenho da tela)

**Feature Branch**: `feat/planejamento-redesign`

**Created**: 2026-12-01

**Status**: Draft

**Input**: retorno do dono: "aquela tela de planejamento é péssima, pior no celular, mas mesmo no
computador ela tá ruim e confusa, não entendi até agora como ela funciona".

> Redesenha só a **apresentação** da 007 ([spec](../007-planejamento-anual/spec.md)). As regras de
> negócio (FR-001 a FR-013), a API (`/api/v1/years/{ano}/planning*`) e o que é gravado continuam os
> mesmos. Glossário e RT-xx: `.specify/memory/constitution.md`.

## O que a pessoa quer fazer nesta tela

1. **Ver o ano de uma vez**: em quais meses sobra e em quais falta dinheiro, e como o mês está indo
   (planejado x realizado).
2. **Planejar um mês**: abrir um mês e dizer "em dezembro entra o 13º, sai o Natal, o cartão Azul
   deve ficar em R$ 800".
3. **Planejar algo que se repete**: "R$ 300 de academia de março a dezembro" sem digitar 10 vezes.
4. **Começar o ano novo a partir do anterior**: trazer os itens avulsos do ano passado e ajustar.

Tudo que é planejado vira lançamento **Previsto** comum (ou estimativa de fatura). Por isso os números
são os mesmos do Painel e da visão do mês.

## Problemas da tela atual (007 T005/T006)

| # | Problema | Efeito |
|---|---|---|
| P1 | A tela abre direto numa grade de 13 colunas × dezenas de linhas, sem título explicativo nem ajuda. | Quem não conhece a planilha original não entende o que é uma "linha" nem o que acontece ao digitar. |
| P2 | Não diz que digitar numa célula **cria/altera/exclui um lançamento previsto** nem que a linha do cartão é uma **estimativa**. | Medo de mexer; ninguém sabe o efeito de cada ação. |
| P3 | Só mostra o **Previsto**. Para comparar com o realizado é preciso ir ao Painel. | A tela não responde "como estou indo?". |
| P4 | No celular a grade vira rolagem horizontal com células de 6,5 rem e a 1ª coluna cortada; Copiar e Preencher somem. | Praticamente inutilizável no celular. |
| P5 | Ações importantes ficam escondidas: "Preencher meses" e "Transformar em recorrência" num menu ⋮ por linha; "Nova linha" cria uma linha vazia que some se não receber valor. | O fluxo "novo item → valor → meses" exige 3 passos sem pista de que existem. |
| P6 | Célula com vários lançamentos ou efetivada só se distingue por um sublinhado pontilhado; ao clicar, abre uma lista sem explicar por quê. | Sensação de que a tela "não deixa editar". |
| P7 | Ano vazio mostra blocos com "Nenhuma linha." e nada mais. | Não há ponto de partida (copiar do ano anterior, novo item, recorrências). |
| P8 | Totais (Entradas, Saídas, Resultado, Saldo final) ficam no rodapé, longe do topo, e o gráfico vem depois de tudo. | O resumo, que é o que mais importa, é o último a ser visto. |

## Novo desenho

### Fluxo principal (todas as larguras)

```text
Planejamento                          ← título + 1 frase do propósito + "Como funciona?" (recolhível)
‹ 2027 ›                              ← escolher o ano
[Copiar de 2026] [+ Novo item]        ← ações do ano
┌ Jan ┐ ┌ Fev ┐ ┌ Mar (este mês) ┐ …  ← 12 cartões: planejado x realizado, sobra prevista
└─────┘ └─────┘ └────────────────┘
        toque num mês ↓
‹ Março 2027 ›  ← Todos os meses     ← mês aberto (`?mes=2027-03`), navegável
Entradas  planejado R$ 5.000 · realizado R$ 5.000
Saídas    planejado R$ 2.000 · realizado R$ 1.250
Entradas: Salário ........ R$ 5.000,00 ✓ efetivado
Saídas:   Tim ............ R$ 44,99
Cartões (estimativa de gasto): Azul .. R$ 800,00
[+ Novo item em março]  "Mostrar 3 itens sem valor em março"
        toque num item ↓
Diálogo "Tim — março": valor (calculadora), explicação do efeito, Limpar/Cancelar/Salvar,
e "Repetir em outros meses…" / "Transformar em recorrência" no menu do item.
```

### Requisitos

- **RD-001 Cabeçalho**: título "Planejamento", uma frase ("Quanto você espera receber e gastar em
  cada mês. O que você planeja vira lançamento previsto no mês e no Painel.") e um bloco recolhível
  "Como funciona?" explicando: item = lançamentos com a mesma descrição; valor planejado = lançamento
  previsto; cartão = estimativa de gasto da fatura; recorrências aparecem sozinhas; "Copiar" e
  "Repetir em vários meses".
- **RD-002 Ano**: navegador ‹ ano › igual ao do Painel; trocar o ano fecha o mês aberto.
- **RD-003 Visão do ano (padrão)**: 12 cartões de mês. Cada cartão mostra Entradas e Saídas
  **planejadas** (dos `totals` da grade, atualizados a cada edição, FR-008) e **realizadas** (do
  `GET /years/{ano}/panel`, `actual`, só para meses já iniciados), a **sobra prevista** (Resultado
  previsto) e o **saldo final previsto**. O mês de hoje recebe o selo "Este mês". No celular os
  cartões ficam empilhados (1 coluna); no computador, 3 ou 4 colunas. Se o Painel falhar, os cartões
  mostram só o planejado.
- **RD-004 Mês aberto**: tocar num cartão abre o mês (`?mes=AAAA-MM`, o voltar do navegador fecha).
  Mostra o resumo planejado x realizado do mês, com link "Ver lançamentos do mês" (`/mes/AAAA-MM`), e
  três seções: Entradas, Saídas e Cartões (estimativa de gasto). Por padrão aparecem só os itens com
  valor no mês; os demais ficam atrás de "Mostrar N itens sem valor em <mês>" (divulgação
  progressiva). Navegação ‹ mês › dentro do ano e "Todos os meses".
- **RD-005 Editar um item no mês**: tocar no item abre um diálogo com o valor (calculadora, RT-05),
  um texto que explica o efeito (criar / alterar / excluir o previsto; ou definir/remover a estimativa
  do cartão) e "Limpar" quando há valor. Item com vários lançamentos ou já efetivado mostra o selo
  ("2 lançamentos" / "efetivado") e, ao tocar, abre a lista de lançamentos já explicando por que não
  dá para editar o total (FR-003).
- **RD-006 Novo item**: um só diálogo com tipo (Saída/Entrada), descrição, **valor**, **meses**
  (chips dos 12 meses com "Todos" e "Limpar"; já marcado o mês aberto), carteira e dia. Com valor e
  meses, cria tudo de uma vez (`POST …/fill` com `walletId`/`day`); sem valor, cria o item vazio como
  a "Nova linha" de antes.
- **RD-007 Repetir em vários meses** (antigo "Preencher meses"): disponível no menu de cada item em
  todas as larguras, com texto "Cria o mesmo valor nos meses marcados; meses que já têm valor não
  mudam." e atalhos "Todos" / "Até dezembro" / "Limpar".
- **RD-008 Copiar do ano anterior**: botão "Copiar de <ano−1>" em todas as larguras. O diálogo
  começa explicando o que entra (itens avulsos e estimativas de cartão) e o que não entra
  (recorrências, que já geram o ano novo sozinhas).
- **RD-009 Ano vazio**: sem itens nem estimativas, a visão do ano mostra um estado vazio com as três
  saídas: "Copiar de <ano−1>", "Novo item" e "Cadastrar recorrências" (`/recorrencias`).
- **RD-010 Planilha (computador)**: em ≥ 1024 px, a alternância "Por mês | Planilha" mostra a grade
  anual da 007 (edição inline, Enter/Tab/Esc, totais no rodapé) para quem prefere o jeito da planilha
  (`?visao=planilha`). No celular a alternância não aparece e a visão é sempre "Por mês".
- **RD-012 Celular abre no mês de hoje** (decisão do dono, 2026-12-01): abaixo de 1024 px, sem `?mes`,
  a tela do ano atual abre direto no mês de hoje, com o botão "Ver o ano de <ano>" no topo. Ele leva
  aos 12 cartões (`?visao=ano`, para não reabrir o mês; trocar de ano mantém essa visão). Outros anos
  (passados ou futuros) abrem nos 12 cartões, porque não há "mês de hoje" neles e a visão geral é o
  melhor ponto de partida. O computador sempre abre nos 12 cartões. No celular, os cartões ficam
  compactos: Entradas, Saídas e Sobra lado a lado.
- **RD-011 Avisos**: erros e avisos ("11 meses preenchidos; 1 já tinha valor…") ficam logo abaixo
  das ações, como hoje.

### Decisões do dono (2026-12-01)

- A visão "Planilha" continua no computador; o gráfico do ano fica só no Painel; no "Novo item", a
  carteira e o dia continuam recolhidos; orçamento por categoria fica para uma feature futura (abaixo).

### Fora do escopo / follow-up

- **Categorias (PR #243, já na `main`)**: a grade agrupa por descrição e a API de planejamento
  não devolve `categoryId` por linha. Mostrar ícone/cor da categoria em cada item (ou agrupar por
  categoria, "orçamento por categoria") exige mudar `GET /years/{ano}/planning` para devolver a
  categoria do lançamento mais recente da linha e, no caso de orçamento, um novo modelo. Fica para
  uma feature própria depois do merge da #243.
- Realizado **por item** (só há realizado por mês no Painel; por item exigiria mudar a API).
- Comparar "plano original x previsto atual" (já fora da 007).

## Critérios de sucesso

- **SC-001**: Alguém que nunca viu a tela entende, só pelo cabeçalho e pela ajuda, o que acontece ao
  planejar um valor (validação com o dono).
- **SC-002**: No celular (360 px) não há rolagem horizontal na visão "Por mês" e todas as ações
  (copiar, novo item, repetir, recorrência) estão disponíveis.
- **SC-003**: Planejar "R$ 300 de academia de março a dezembro" leva 1 diálogo (Novo item).
- **SC-004**: Os números continuam idênticos aos do Painel (mesma API; testes da 007 seguem válidos).
