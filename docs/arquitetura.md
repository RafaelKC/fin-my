# Arquitetura técnica do Fin-My

Documento técnico normativo. Complementa a constituição (`.specify/memory/constitution.md`), que
define o QUE (regras de negócio RT-xx e princípios); aqui está o COMO. O modelo de dados está em
[`modelo-de-dados.md`](modelo-de-dados.md). Cada `/speckit-plan` de feature MUST seguir este documento;
desvios exigem registro em "Complexity Tracking" do `plan.md` e atualização deste arquivo.

Palavras MUST / MUST NOT / SHOULD / MAY no sentido da RFC 2119.

---

## 1. Visão geral

```
┌──────────────────────────┐      HTTPS (mesma origem)      ┌──────────────────────────────┐
│ Front-end Angular (PWA)  │ ─────────── /api/v1 ─────────▶ │ API ASP.NET Core (.NET 10)   │
│ celular + computador     │ ◀────────── JSON ───────────── │ Application / Domain / Infra │
└──────────────────────────┘                                 └──────────────┬───────────────┘
                                                                            │ EF Core 10 (Npgsql)
                                                                     ┌──────▼──────┐
                                                                     │ PostgreSQL  │
                                                                     └─────────────┘
```

- **Monorepo** neste repositório:
  ```
  backend/
    src/FinMy.Api/              # endpoints, auth, middlewares, ProblemDetails
    src/FinMy.Application/      # casos de uso (commands/queries), validação de entrada, DTOs
    src/FinMy.Domain/           # entidades, enums, regras puras (cálculos), erros de domínio
    src/FinMy.Infrastructure/   # EF Core, interceptors, filtros, jobs, e-mail, relógio
    tests/FinMy.Domain.Tests/        # testes unitários das regras (vetores da spec)
    tests/FinMy.Application.Tests/   # testes de casos de uso com banco real (Testcontainers)
    tests/FinMy.Api.Tests/           # testes HTTP ponta a ponta da API + suíte de isolamento
    tests/FinMy.Architecture.Tests/  # regras de arquitetura (dependências, tenant, auditoria)
  frontend/                     # Angular
  shared/test-vectors/          # vetores JSON usados pelos testes do backend E do frontend
  docs/  specs/  .specify/
  integrations/claude/skill/    # SKILL.md da skill Fin-My (008)
  android/                      # app Android (009): TWA + widget Glance (Gradle, Kotlin)
  integrations/android/         # README: build, instalação, certificado da VPN, release assinado
  backend/Dockerfile  frontend/Dockerfile
  docker-compose.yml
  ```
- Dependências entre camadas: `Api → Application → Domain`; `Infrastructure → Application, Domain`;
  `Api → Infrastructure` apenas como raiz de composição (registro de DI e comando `migrate`; endpoints
  não usam tipos da Infrastructure); `Domain` não depende de nada (nem de EF Core). Verificado por
  teste de arquitetura.
- Ambiente local sem Docker: usar podman (`DOCKER_HOST=unix:///run/user/$UID/podman/podman.sock`,
  `TESTCONTAINERS_RYUK_DISABLED=true`) e `podman compose`/`podman-compose`. O CI usa Docker.

## 2. Stack

| Item | Escolha | Observação |
|---|---|---|
| Runtime | .NET 10 (LTS) | |
| API | ASP.NET Core Minimal APIs agrupadas por feature | OpenAPI gerado (`Microsoft.AspNetCore.OpenApi`) |
| ORM | EF Core 10 + Npgsql | Named query filters (EF 10) |
| Banco | PostgreSQL 17+ | nomes em `snake_case` (`EFCore.NamingConventions`) |
| Jobs | Hangfire + Hangfire.PostgreSql | mesmo padrão do fin-backend |
| E-mail | MailKit (SMTP) | |
| Logs | Serilog estruturado (JSON) | sem dados financeiros nem e-mail em claro nos logs |
| Testes back | xUnit, Testcontainers.PostgreSql, Shouldly (ou AwesomeAssertions) | **não** usar FluentAssertions 8 (licença comercial); **não** usar SQLite/InMemory em testes de dados |
| Front | Angular (última versão estável), standalone components, signals, Angular Material 3 + CDK | `@angular/pwa` (service worker) |
| Gráficos | Chart.js via ng2-charts | só Painel (006) |
| Testes front | runner padrão do Angular CLI; Playwright para e2e (viewports 360×800 e 1280×800) | |
| Deploy | Um `Dockerfile` por aplicação (`backend/Dockerfile`, `frontend/Dockerfile`) e um único `docker-compose.yml` na raiz que sobe `api`, `web` (nginx servindo o build e fazendo proxy de `/api` e `/mcp`) e `db` | mesma origem → sem CORS; ver §13 |
| Integração Claude | MCP server (SDK oficial C# `ModelContextProtocol.AspNetCore`) dentro da API + OpenIddict como servidor OAuth 2.1 | 008; ver §12 |

## 3. Multi-tenancy (Espaços) — automático, nunca caso a caso

Termos: **Espaço = Tenant** no código. Participação = `TenantMember`.

### 3.1 Contexto ambiente

- `ICurrentContext` (scoped, em `Application`), implementado em `Infrastructure`:
  `UserId?`, `TenantId?`, `Channel` (`app`, `claude`, `system`), `IsAuthenticated`, `IsSystem`,
  `BeginSystemScope(Guid tenantId)`.
- Preenchido por um middleware a partir do **access token** já validado pelo `JwtBearer`
  (claims `sub` = UserId, `tid` = TenantId). Nunca ler o token sem validação (o fin-backend usa
  `ReadJwtToken` sem validar — não repetir).
- Jobs em segundo plano usam `ITenantJobRunner.ForEachTenantAsync(func)`, que abre um escopo de DI
  por Espaço, chama `BeginSystemScope(tenantId)` (UserId = `SystemUser.Id`, constante) e executa.
  Assim filtros e interceptors funcionam igual nos jobs.

### 3.2 Marcação das entidades

```csharp
public interface IEntity            { Guid Id { get; } }          // UUID v7 gerado pela aplicação
public interface ITenantEntity : IEntity { Guid TenantId { get; } }
public interface IAudited           { DateTimeOffset CreatedAt; Guid CreatedBy; DateTimeOffset UpdatedAt; Guid UpdatedBy; }
public interface ISoftDeletable     { DateTimeOffset? DeletedAt; Guid? DeletedBy; Guid? DeletionBatchId; }
public interface IArchivable        { DateTimeOffset? ArchivedAt; }

public abstract class TenantEntity : ITenantEntity, IAudited, ISoftDeletable { ... }  // base padrão
```

- Toda tabela financeira MUST herdar `TenantEntity` (ou implementar `ITenantEntity`). Tabelas de
  ligação N:N (`entry_tags`, `card_purchase_tags`) implementam `ITenantLink : ITenantScoped`: têm
  `tenant_id` e chave composta, sem `Id`, auditoria nem exclusão lógica; recebem o filtro de Espaço e
  o `TenantInterceptor` preenche o `TenantId`. Exceções globais (não pertencem a Espaço): `users`, `tenants`, `tenant_members`,
  `refresh_tokens`, `password_reset_tokens`, `login_throttles`, `idempotency_keys`, `statement_links` (link do extrato: achado só pelo hash na página sem conta; as rotas da dona filtram por `tenant_id` explicitamente), `oauth_consent_tickets`, `oauth_authorization_usage` e as tabelas do OpenIddict (`openiddict_*`, 008). Teste de arquitetura falha se uma
  entidade mapeada não for `ITenantEntity` e não estiver nessa lista.
- Setters de `TenantId` e dos campos de auditoria são `internal`/privados: só os interceptors os
  preenchem. Código de aplicação MUST NOT atribuí-los.

### 3.3 Leitura: filtros globais (fail-closed)

No `OnModelCreating`, por reflexão, para cada tipo:
- `ITenantEntity` → filtro nomeado `"Tenant"`: `e.TenantId == _ctx.TenantIdOrEmpty`
  (`TenantIdOrEmpty` = `Guid.Empty` quando não há Espaço no contexto ⇒ **nenhuma linha**). Diferente do
  fin-backend (`!IsLogged || ...`), que desliga o filtro quando não há login.
- `ISoftDeletable` → filtro nomeado `"SoftDelete"`: `e.DeletedAt == null`.
- `IgnoreQueryFilters(["SoftDelete"])` MAY ser usado apenas em: restaurar (desfazer) e job de expurgo.
- Ignorar o filtro `"Tenant"` MUST NOT acontecer em código de aplicação. Teste de arquitetura procura
  `IgnoreQueryFilters()` sem nome e `"Tenant"` fora de `Infrastructure/Jobs`.

### 3.4 Escrita: interceptors (`SaveChangesInterceptor`)

Ordem de registro: `TenantInterceptor` → `SoftDeleteInterceptor` → `AuditInterceptor`.

1. **TenantInterceptor**
   - `Added` de `ITenantEntity`: se não há `TenantId` no contexto → lança `MissingTenantContextException`;
     se a entidade já tem `TenantId` diferente do contexto → lança `CrossTenantWriteException`;
     senão atribui `TenantId` do contexto.
   - `Modified`: se `TenantId` foi alterado → lança `CrossTenantWriteException` (o fin-backend
     apenas ignora a alteração em silêncio; aqui é erro).
   - `Modified`/`Deleted` de entidade de outro Espaço → lança (defesa extra; normalmente o filtro já
     impede carregar).
2. **SoftDeleteInterceptor**: `Deleted` de `ISoftDeletable` vira `Modified` com `DeletedAt = agora`,
   `DeletedBy = UserId`, `DeletionBatchId` = id do lote corrente (`ICurrentContext.DeletionBatchId`,
   gerado por requisição de exclusão). Entidades dependentes (ex.: `entry_tags`) não são apagadas.
3. **AuditInterceptor**: `Added` → `CreatedAt/By/Via` e `UpdatedAt/By/Via` (`Via` = `ICurrentContext.Channel`, 008 FR-002/FR-008); `Modified` → `UpdatedAt/By` e
   marca `CreatedAt/By` como não modificados. `By` = `UserId` do contexto ou `SystemUser.Id` em
   escopo de sistema; se nenhum → lança. Horário vem de `IClock` (nunca `DateTime.Now`).

### 3.5 Integridade entre Espaços no banco

- Toda tabela com `tenant_id` tem `UNIQUE (tenant_id, id)`.
- Toda chave estrangeira entre tabelas de Espaço é **composta**: `(tenant_id, wallet_id)` →
  `wallets (tenant_id, id)`. Assim o banco recusa um lançamento do Espaço A apontando para a carteira
  do Espaço B, mesmo que a aplicação erre (RT-01). Em EF: `HasPrincipalKey(w => new { w.TenantId, w.Id })`
  + `HasForeignKey(e => new { e.TenantId, e.WalletId })`.
- (Opcional, fase 2) Row-Level Security no Postgres com `SET app.tenant_id` via
  `DbConnectionInterceptor`, como terceira camada.

### 3.6 Preparação para compartilhamento (001 FR-005a)

- O `tid` do token só é emitido se existir `tenant_members (tenant_id, user_id)`. O refresh verifica de novo a
  participação, então remover alguém do Espaço vale em no máximo 15 min (validade do access token).
- Nada no código pergunta "é o dono?". Autorização = "participa do Espaço do contexto?" (garantido
  pelo token) + papel (na v1 só `owner`, que pode tudo).
- Trocar de Espaço (futuro) = endpoint que emite novo access token com outro `tid`.

### 3.7 Testes obrigatórios de isolamento

`FinMy.Api.Tests/Isolation`: cria Espaços A e B com uma instância de **cada** tipo `ITenantEntity`
(descobertos por reflexão; teste falha se surgir tipo sem fábrica de dados), e para cada endpoint
listado no OpenAPI verifica: listar/detalhar/buscar/sugerir/relatório como B não retorna nada de A;
GET/PUT/DELETE de id de A como B → 404; POST de B referenciando id de A → 404/422 e nada gravado.

## 4. Auditoria e exclusão

- Colunas automáticas em toda `TenantEntity`: `created_at`, `created_by`, `created_via`, `updated_at`, `updated_by`, `updated_via`,
  `deleted_at`, `deleted_by`, `deletion_batch_id`. Usuário de sistema: `SystemUser.Id =
  00000000-0000-0000-0000-000000000001`.
- Exclusão é sempre lógica (soft delete). **Desfazer** (RT-09): `POST /api/v1/deletions/{batchId}/restore`
  restaura todas as linhas do lote. O servidor aceita restaurar por 10 minutos (folga sobre os
  8 s da interface). Job diário expurga definitivamente linhas com `deleted_at` > 30 dias.
- Índices únicos de regra de negócio são **parciais** (`WHERE deleted_at IS NULL`).
- Concorrência otimista: coluna de sistema `xmin` do Postgres como token de concorrência em toda
  entidade editável; conflito → HTTP 409 com código `concurrency_conflict` (relevante quando houver
  compartilhamento).
- Histórico campo a campo (audit log) não é exigido na v1.

## 5. Dinheiro, datas e cálculos (implementação das RT)

- Dinheiro: `long` em centavos no domínio e no banco (`bigint`, colunas `*_cents`). Value object
  `Money` no domínio. Nenhum `decimal`/`double` em regra de negócio, exceto dentro do parser de
  expressão, que usa `decimal` e converte com arredondamento meio-para-cima (RT-02).
- Datas de negócio: `DateOnly` / `date`. Mês: `DateOnly` com dia 1 / `date` com `CHECK (extract(day
  from x) = 1)`, exposto na API como `"AAAA-MM"`. Instantes técnicos: `DateTimeOffset` / `timestamptz` (UTC).
- `IClock`: `UtcNow` e `Today` (data em America/Sao_Paulo). Testes usam relógio fixo.
- Regras puras ficam em `FinMy.Domain` como funções sem I/O, testadas com os exemplos das specs:
  `ValueExpressionParser` (RT-05), `MoneySplitter` (RT-02), `InvoiceCycle` (003 FR-003/004/008),
  `InstallmentGenerator` (003 FR-012..014), `InvoiceStatusRule` (003 FR-006), `InvoiceForecast`
  (003 FR-022 + 007 FR-010), `MonthSummaryCalculator` (002 FR-015), `SettlementCalculator` (004),
  `RecurrenceScheduler` (005), `InvestmentPerformance` (#287: saldo, rendimento e rentabilidade).
- Exceção ao "nenhum `decimal`": a **rentabilidade** dos investimentos (#287) é uma fração `decimal`
  (Dietz modificado, 8 casas), calculada a partir dos centavos e nunca gravada; o dinheiro continua em `long`.
- Agregações: o banco soma por mês (`GROUP BY reference_month`, faturas por `due_month`); o domínio
  compõe saldos acumulados. Nada de totais desnormalizados gravados em tabelas na v1 (volume
  esperado: poucos milhares de lançamentos/ano por Espaço).
- **Vetores compartilhados**: `shared/test-vectors/*.json` (expressões de valor, divisão de centavos,
  ciclo de fatura, situação de fatura). O backend e o frontend rodam os mesmos vetores, garantindo
  que a pré-visualização da interface bate com o servidor.

## 6. API

- REST JSON em `/api/v1`, recursos em inglês no plural (`/wallets`, `/entries`, `/credit-cards`,
  `/invoices`, `/card-purchases`, `/transfers`, `/tags`, `/recurrences`, `/months/{yyyy-MM}/summary`,
  `/years/{yyyy}/planning`...). Contratos de cada feature em `specs/NNN-*/contracts/` (OpenAPI).
- JSON em camelCase; datas `"AAAA-MM-DD"`; meses `"AAAA-MM"`; dinheiro na resposta em centavos
  inteiros (`amountCents`). Na entrada, campos de valor são **texto** (`amount: "29+73,2"`) avaliado
  pelo servidor (RT-05); a resposta traz o valor calculado.
- Erros: `application/problem+json` com `code` estável (ex.: `invoice.payment_exceeds_remaining`),
  `detail` em pt-BR pronto para exibir e `errors` por campo em validação (HTTP 422). Recurso de
  outro Espaço ou inexistente → 404 `not_found` (RT-01).
- `POST` de criação aceita cabeçalho `Idempotency-Key` (UUID gerado pelo cliente por formulário):
  repetir a mesma chave em 24 h devolve a mesma resposta sem duplicar (toque duplo, rede instável
  no celular). Tabela `idempotency_keys`.
- Listas paginadas por cursor quando puderem passar de 200 itens (busca); listas do mês e da fatura
  vêm inteiras.
- Casos de uso como handlers (`CreateEntry`, `PayInvoice`...) na camada Application; validação de
  formato com FluentValidation; regras de negócio no domínio retornando `Result`/erros de domínio
  (sem exceções para fluxo esperado).

## 7. Autenticação (001)

- Senha: hash com `PasswordHasher<T>` do ASP.NET Core Identity (PBKDF2), sem o resto do Identity.
- Access token JWT assinado, validade 15 min, claims `sub`, `tid`, `sid` (sessão = `family_id` do
  refresh token), `name`, `channel`. Guardado só em memória no front.
- A cada requisição autenticada, um middleware confere se a sessão `sid` está ativa (cache em memória
  invalidado na hora quando a sessão é revogada), para que logout/troca de senha valham na próxima ação
  (001 research R3). Válido para uma instância de API; com várias, usar cache distribuído.
- Refresh token opaco de 256 bits, guardado **hash** (SHA-256) em `refresh_tokens`, enviado em cookie
  `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Validade deslizante de 90 dias desde o
  último uso (001 FR-009); **rotação** a cada uso, com detecção de reuso (reuso de token já trocado
  revoga a família inteira).
- Troca/redefinição de senha: revoga todos os refresh tokens do usuário exceto o da sessão atual
  (troca) ou todos (redefinição) (001 FR-012).
- Bloqueio por e-mail em `login_throttles` (001 FR-010), inclusive para e-mails inexistentes (não
  revelar existência, 001 SC-004); rate limiting por IP (`Microsoft.AspNetCore.RateLimiting`) nos
  endpoints de auth.
- Tokens de redefinição: 256 bits, hash guardado, 1 h, uso único.

## 8. Jobs

| Job | Frequência | Feature |
|---|---|---|
| Estender horizonte das recorrências (até dezembro do ano seguinte) | diário 03:00 BRT, idempotente | 005 |
| Expurgar soft-deletes > 30 dias | diário | todas |
| Limpar refresh tokens expirados, tokens de senha e `idempotency_keys` > 24 h | diário | 001 |

Jobs MUST ser idempotentes e rodar por Espaço via `ITenantJobRunner` (§3.1). Além do job, a extensão
do horizonte também é executada sob demanda ao abrir um mês/ano além do horizonte gerado.

## 9. Front-end

- Angular standalone + signals; estado de servidor via serviços por feature; sem NgRx na v1.
- Layout responsivo: celular (≥ 360 px) com barra de navegação inferior (Mês · Cartões · **+** ·
  Acertos · Mais) e botão "+" central; computador (≥ 1024 px) com menu lateral e tabelas.
- **Campo de valor**: no celular, teclado numérico próprio do app com `+ − × ÷ ( ) ,` e `⌫`, porque
  os teclados nativos `inputmode="decimal"` não têm operadores; no computador, campo de texto.
  Pré-visualização do resultado com o mesmo parser dos vetores compartilhados.
- PWA: service worker só para o *app shell* e ativos; dados nunca ficam em cache offline (constituição).
  Rascunhos de formulário em `localStorage` por formulário, apagados ao salvar.
- Preferências do aparelho (tela inicial, último tipo/carteira/cartão usados) em `localStorage`.
- **Idioma e formatos** (Perfil › Idioma e formatos): pt-BR (padrão) ou inglês, data `dd/MM/yyyy`,
  `MM/dd/yyyy` ou `yyyy-MM-dd` e separador decimal vírgula (`1.234,56`) ou ponto (`1,234.56`). Gravados
  no usuário (`users.language`, `date_format`, `decimal_separator`; `PATCH /me` e `UserDto.preferences`
  em `/me`, login e refresh), valem em todos os aparelhos; cache em `localStorage` só para a primeira
  pintura. A moeda é sempre BRL.
  - Tradução em tempo de execução (`core/i18n`): `t('texto em pt-BR')` e o pipe `t`; a chave é o
    próprio texto em português (idioma de origem) e `core/i18n/en/*.json` traz o inglês. O idioma é um
    signal: trocar não recarrega. `npm run i18n:check` (no CI) recusa texto marcado sem tradução.
    Erros da API (pt-BR) são traduzidos pelo `code` conhecido ou pelo próprio `detail`; sem tradução,
    fica o texto do servidor.
  - Formatação central (`core/i18n/formatos.ts`): datas, meses, dias da semana, números e reais;
    `formatBrl`/`BrlPipe`/`monthLabel` e o `CampoData` seguem as preferências.
  - Valores digitados ficam no formato da pessoa; o `valorInterceptor` converte `amount`,
    `initialBalance` e `limit` para a forma canônica da API (`1.234,56`, `29+73,2`) num lugar só,
    sem mudar o parser do servidor.
  - Widgets Android: a API dos widgets formata os valores no separador da pessoa e devolve
    `preferences`; os widgets traduzem os próprios textos (`WidgetLocale`).
- Acessibilidade: alvos de toque ≥ 44 px, contraste AA, foco visível.

## 10. Qualidade e processo

- Teste primeiro para toda regra de cálculo (constituição, Princípio III): os exemplos numéricos das
  specs viram testes nomeados pelo requisito (`Spec003_FR008_compra_no_dia_do_fechamento_vai_para_proxima`).
- Testes de dados sempre em PostgreSQL real (Testcontainers) — filtros e FKs compostas não funcionam
  em SQLite/InMemory (o fin-backend desliga o filtro de tenant no SQLite; não repetir).
- Testes de arquitetura (NetArchTest ou ArchUnitNET): camadas; toda entidade mapeada é
  `ITenantEntity` ou está na lista global; nenhum `IgnoreQueryFilters` proibido; nenhum `DateTime.Now`.
- Migrações EF versionadas no repositório; aplicadas no start da API em desenvolvimento e por passo
  explícito no deploy.
- CI: build, testes back (com Postgres), testes front, e2e Playwright nos dois viewports.

## 11. Mapa glossário → código

| Domínio (pt-BR) | Código | Tabela |
|---|---|---|
| Usuário | `User` | `users` |
| Espaço | `Tenant` | `tenants` |
| Participação | `TenantMember` | `tenant_members` |
| Carteira | `Wallet` | `wallets` |
| Entrada / Saída | `Entry` (`EntryKind.Income` / `Expense`) | `entries` |
| Situação Prevista / Recebida-Paga | `EntryStatus.Planned` / `Settled` | `entries.status` |
| Mês de referência | `ReferenceMonth` | `entries.reference_month` |
| Transferência | `Transfer` | `transfers` |
| Cartão | `CreditCard` | `credit_cards` |
| Fatura | `Invoice` | `invoices` |
| Estimativa de fatura | `Invoice.EstimateCents` | `invoices.estimate_cents` |
| Compra | `CardPurchase` (`PurchaseNature.Debit` / `Credit`) | `card_purchases` |
| Grupo de parcelamento | `InstallmentPlan` | `installment_plans` |
| Pagamento de fatura | `InvoicePayment` | `invoice_payments` |
| Tag / Tag de acerto | `Tag` (`IsSettlement`) | `tags` |
| Recorrência / Ocorrência | `Recurrence` / lançamento com `RecurrenceId` | `recurrences` |
| Divisão | `SplitGroupId` | coluna em `entries` / `card_purchases` |
| Investimento / reserva | `Wallet` com `InvestmentType` (`Wallet.CreateInvestment`) | `wallets.investment_type` |
| Aporte / Saque com carteira | `Transfer` (um lado é o investimento; `Status` Prevista/Realizada) | `transfers` |
| Aporte / Saque sem carteira, Atualizar valor | `InvestmentMovement` (`InvestmentMovementKind`) | `investment_movements` |
| Aporte recorrente | `Recurrence` (`RecurrenceKind.InvestmentContribution`, `InvestmentWalletId`) | `recurrences` |

## 12. Integração com o Claude (008) — MCP + skill

- **Regra de ouro**: o MCP server é só mais um adaptador da camada `Application`, como os endpoints
  REST. Cada ferramenta MCP chama os MESMOS handlers (`CreateEntry`, `CreateCardPurchase`,
  `GetMonthSummary`, `PayInvoice`...). Nenhuma regra de negócio dentro das ferramentas. Por isso,
  desde a 001, casos de uso MUST NOT depender de HTTP (sem `HttpContext` em `Application`).
- **Transporte**: MCP Streamable HTTP em `/mcp`, mesmo processo da API.
- **Autorização**: OAuth 2.1 com PKCE e registro dinâmico de cliente, como exigido para conectores
  personalizados do Claude, implementado com **OpenIddict** na API (tela de login/consentimento
  servida pelo front). Token de acesso MCP com claims `sub`, `tid` e `channel=claude`; o middleware
  preenche `ICurrentContext` igual ao app, então tenant, auditoria e soft delete continuam
  automáticos (§3–§4). Revogação: "Aplicativos conectados" (008 FR-003) revoga as autorizações do
  OpenIddict; redefinir senha também revoga.
- **Ferramentas**: nomes em inglês `snake_case` (`create_entry`, `create_card_purchase`,
  `create_transfer`, `undo_creation`, `get_month_summary`, `get_wallet_balances`, `list_invoices`,
  `get_invoice`, `list_pending`, `get_settlements`, `search_entries`, `set_entry_status`,
  `pay_invoice`, `generate_settlement_charge`, `delete_entry`, `list_catalog`). Parâmetros aceitam
  **nomes** de carteira/cartão/tag (resolução 008 FR-006) e devolvem erros estruturados com as opções.
  Descrições das ferramentas em pt-BR. Ferramentas que exigem confirmação (008 FR-007:
  `set_entry_status`, `pay_invoice`, `generate_settlement_charge`, `delete_entry`) são marcadas como
  destrutivas (`destructiveHint`) e têm o parâmetro opcional `confirmed`: sem `confirmed: true` nada
  é alterado e a resposta traz o `preview` do que seria feito. `undo_creation` desfaz, sem
  confirmação, o que o Claude criou há até 10 minutos.
- **Idempotência**: cada chamada de criação gera/aceita uma chave de idempotência (§6).
- **Skill**: `integrations/claude/skill/SKILL.md` versionada no repo; contém as instruções da 008
  FR-009 e exemplos de conversa. Distribuída manualmente (upload no Claude dela).
- **Testes**: testes de contrato das ferramentas (entrada/saída), de confirmação (SC-003), de
  paridade com o REST (SC-002) e de isolamento entre Espaços via MCP (`McpIsolationTests`) + roteiro de
  conversas (008 SC-002/003) executado manualmente antes de liberar (`integrations/claude/`).

## 12b. App Android (009) — TWA + widget

- **Dois pedaços, um APK** (`android/`, pacote fixo `br.app.finmy`): (1) a **TWA** abre o próprio site em
  tela cheia (mesma origem: cookie, service worker e atalhos iguais, sem código de tela nativo);
  (2) o **widget "Fatura do cartão"** (Kotlin + Jetpack Glance) mostra Atual × Planejado, vencimento e
  situação de um cartão escolhido. Sem Play Store: APK instalado à mão; release assinado localmente com
  chave fora do repositório (`keystore.properties` ignorado pelo git).
- **Verificação (Digital Asset Links)**: a API serve `GET /.well-known/assetlinks.json` (anônimo; o nginx já
  encaminha `/.well-known/`) com `Android__PackageName` e `Android__CertSha256__N`. Sem configuração → 404.
  Sem verificação a TWA funciona, mas o Chrome mostra a barra de endereço.
- **Autenticação do widget**: o widget não enxerga o cookie do Chrome; usa o OAuth 2.1 + PKCE da 008 (§12)
  como cliente público pré-registrado `finmy-android` (redirect `br.app.finmy:/oauth/callback`, seed
  idempotente), via AppAuth e Custom Tab. Tokens guardados no aparelho cifrados com chave do Android
  Keystore. A tela `/autorizar` e "Aplicativos conectados" mostram o nome e o texto de consentimento de
  cada cliente ("Claude" / "App Fin-My (Android)").
- **Rotas do widget** (somente leitura, `GET`): `/api/v1/widget/credit-cards` e
  `/api/v1/widget/credit-cards/{id}/current-invoice`. Token com recurso `<APP_URL>/api/v1/widget` e
  `channel=android_widget`; o seletor de esquema manda `/mcp` e `/api/v1/widget` para a validação do
  OpenIddict e cada grupo exige o seu recurso: token do Claude não abre o widget, token do widget não abre
  o MCP nem a API do app, e JWT do app não abre o widget (401). O handler é o mesmo da tela da fatura
  (003) e do `InvoiceForecast` (007), então os números são idênticos (007/009 SC-002).
- **Isolamento**: `ICurrentContext` é preenchido pelo token como no MCP, então tenant, filtros globais e
  soft delete continuam automáticos (§3). Cartão de outro Espaço, arquivado ou excluído → 404
  `credit_card.not_found`.
- **Revogação**: desconectar em Perfil → Aplicativos conectados (ou trocar/redefinir a senha) derruba o
  widget na chamada seguinte; ele passa a pedir "Entre de novo" (009 SC-003).
- **Atualização do widget**: WorkManager periódico de 30 min (uma tarefa para todos os widgets) e botão de
  atualizar; o último valor fica no estado do widget e é mostrado, marcado como antigo, se a rede falhar.
- **CI**: job `android` (`./gradlew lint testDebugUnitTest assembleDebug`, Java 21) publica o APK debug
  como artifact. Testes: JUnit + Robolectric.
- **Testes de backend**: `WidgetApiTests` (contrato, paridade com a rota da fatura, isolamento entre
  Espaços, canal e escopo, revogação), `AssetLinksTests`, `OAuthFlowTests` (cliente `finmy-android`).

## 13. Deploy

- `backend/Dockerfile`: build multi-stage (`sdk` → `aspnet`), usuário não-root, healthcheck em
  `/health`.
- `frontend/Dockerfile`: build multi-stage (`node` → `nginx`), nginx serve o build com fallback para
  `index.html` e faz proxy de `/api` e `/mcp` para o serviço `api`.
- `docker-compose.yml` (raiz): serviços `db` (PostgreSQL com volume persistente), `api` (depende de
  `db` saudável; migrações aplicadas por passo explícito `api migrate` antes de subir) e `web`
  (única porta exposta). Variáveis em `.env` (não versionado; `.env.example` versionado).
- HTTPS terminado na frente do `web` (proxy reverso do servidor ou Cloudflare). Obrigatório para o
  conector do Claude (008).
- Backup diário do PostgreSQL (`pg_dump`) para fora do servidor.

## 14. Desvios e decisões de implementação da 001

Registro do que a implementação da 001 (contas, Espaços e fundação) fez de diferente do descrito acima
ou que não estava dito. Quando uma feature futura mexer em um destes pontos, atualize esta lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 1 | `Hangfire:Enabled` (§8) | O Hangfire (servidor e jobs recorrentes) só sobe se houver connection string **e** `Hangfire:Enabled` não for `false` (padrão `true`). Os testes HTTP (`FinMy.Api.Tests`) o desligam. | Cada `WebApplicationFactory` abriria conexões e workers próprios do Hangfire no PostgreSQL do teste, esgotando conexões. |
| 2 | E-mail em segundo plano (§7) | `POST /auth/password-reset/request` só enfileira (`HangfirePasswordResetDispatcher`) e responde 202; o envio roda em `PasswordResetEmailJob`. Com Hangfire desligado, `InlinePasswordResetDispatcher` envia na própria requisição e engole/registra qualquer falha. | O tempo e o resultado da resposta não podem revelar se o e-mail tem conta (001 SC-004/US4.2); falha de SMTP não pode virar erro para quem pediu. Consequência para os e2e: o e-mail chega depois da resposta, então se espera com `expect.poll` no Mailpit. |
| 3 | Limite de auth configurável (§7) | `RateLimiting:Auth:PermitLimit` (padrão 20/min por IP) e `WindowSeconds` (60). No compose de CI vira `RateLimiting__Auth__PermitLimit=100000` (`docker-compose.ci.yml`). A API confia no `X-Forwarded-For` do nginx (porta da API não publicada) para enxergar o IP real. | A suíte e2e roda dezenas de cadastros/logins da mesma máquina contra a mesma API e esbarraria no limite de produção. Nunca subir o limite fora do ambiente de teste. |
| 4 | Migração como passo separado (§13) | O compose tem o serviço `migrate` (mesma imagem da API, comando `migrate`, `restart: "no"`); a `api` só sobe depois de `service_completed_successfully`. A API não aplica migrações ao iniciar, nem em desenvolvimento (contrário ao §10, "aplicadas no start da API em desenvolvimento"). Na primeira execução o `migrate` loga um erro do EF ao consultar `__EFMigrationsHistory` antes de a tabela existir; é esperado e a migração conclui. | Um único caminho de migração em dev, CI e produção; evita corrida entre instâncias da API. |
| 5 | e2e: service worker bloqueado | `playwright.config.ts` usa `serviceWorkers: 'block'`. Só `pwa.spec.ts` religa (`test.use({ serviceWorkers: 'allow' })`). | O worker do build de produção intercepta as requisições antes do `page.route`, e os e2e com API simulada deixariam de funcionar. O worker só é registrado no build de produção (`enabled: !isDevMode()`), então a cobertura de PWA exige `E2E_BASE_URL` apontando para o `web` do compose. |
| 6 | e2e contra a stack real | Além da API simulada, há e2e contra o compose real (cadastro, login, bloqueio, troca de senha em dois aparelhos, recuperação lendo o Mailpit). Exigem `E2E_BASE_URL` (e `MAILPIT_URL`); no CI rodam no job `e2e` com `docker-compose.ci.yml`. Mapa passo a passo em `frontend/e2e/README.md`. | O quickstart §3 precisa ser provado de ponta a ponta nos dois viewports, e o isolamento do refresh token (cookie `HttpOnly`, `Path=/api/v1/auth`) só se prova com a API de verdade. |
| 7 | Testcontainers no Podman | `PostgresFixture` usa `ContainerBuilder` genérico (imagem `postgres:17`, porta aleatória) e testa a prontidão abrindo uma conexão, em vez de `Testcontainers.PostgreSql` com a espera padrão. Localmente: `DOCKER_HOST` no socket do Podman, `TESTCONTAINERS_RYUK_DISABLED=true`, um projeto de teste por vez e `podman container prune -f --filter label=org.testcontainers=true` depois. | A espera padrão usa `exec` (`pg_isready`) e leitura de logs, que travam no socket do Podman rootless. Funciona igual com Docker no CI. |
| 8 | nginx e o IP da API | O nginx do `web` resolve `api` uma vez, ao iniciar. Recriar só o container da `api` (IP novo) exige reiniciar o `web`. | Comportamento do `proxy_pass` com nome fixo; relevante no Podman manual, onde a ordem de criação é feita à mão. |
| 9 | PWA: "instalar" no aparelho | O e2e verifica o que o navegador exige (manifest com `standalone`, ícones 192 e 512, worker registrado, nada de `/api/` no cache). A instalação em si ("Adicionar à tela inicial", abrir em tela cheia já logado) continua passo manual do quickstart §3.8. | O Playwright não aciona o prompt de instalação. |

### Feature 002 (carteiras, lançamentos e visão do mês)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 10 | `idempotency_keys.key` (§6) | A coluna é `uuid` (o cabeçalho `Idempotency-Key` MUST ser UUID), não `varchar`. A entidade é global (`ITenantScoped`, com filtro de Espaço), por isso consta na lista de exceções do §3 e no teste de isolamento (`AccountSnapshot`). | O cliente já gera UUID por formulário; o tipo `uuid` recusa chave malformada na borda. |
| 11 | Filtro de carteira do mês | `GET /months/{mes}?walletIds=` com id inexistente ou de outro Espaço responde **200 com listas vazias**, não 404. | O contrato prevê só 200/422 para a rota (o filtro é um recorte, não um recurso). Nada de outro Espaço aparece; `ApiIsolationTests` cobre. |
| 12 | Isolamento nas rotas novas | `ApiIsolationTests` passa a criar carteiras, lançamentos, transferência e um lote de exclusão em A, para que ids de A em rota batam em linhas reais, e a lista de operações esperadas inclui `entries` e `months`. Carteira de A em corpo/consulta de B tem teste próprio. | Com A sem dados de negócio, o 404 por id de A só provava "id inexistente". |
| 13 | e2e real e o Podman | Todo e2e contra a stack real é pulado (`test.skip`) sem `E2E_BASE_URL`. Para rodar o compose local com Podman: `podman-compose` em um venv, `-p <projeto>`, `WEB_PORT=127.0.0.1:<porta>` e `APP_URL` com a mesma porta (o link do e-mail usa `APP_URL`). | Rodar a suíte sem stack não pode falhar; a 8080 costuma estar ocupada em máquinas de desenvolvimento. |

### Feature 003 (cartões e faturas)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 14 | Único de `invoices` (§3.5) | `UNIQUE (tenant_id, credit_card_id, due_month)` (com `tenant_id`, como toda a unicidade do Espaço) e chave alternativa `(tenant_id, id, credit_card_id)` para a FK tripla das compras. Compra e fatura são sempre do mesmo cartão e do mesmo Espaço, garantido pelo banco. | O get-or-create da fatura usa `ON CONFLICT` neste índice (research R2); sem `tenant_id` a unicidade cruzaria Espaços. |
| 15 | Fatura sem total gravado | Total, pago, restante e situação são calculados (RT-04/RT-05); a linha de `invoices` nasce na primeira compra, pagamento ou estimativa. Fatura "atual" sem linha volta com `id: null`, total 0 e datas calculadas. | Evita estado derivado que diverge; a fatura aberta nunca precisa existir antes de ser usada. |
| 16 | Concorrência em pagamentos | `SELECT … FOR UPDATE` na linha da fatura, em transação, antes de recalcular o Restante em pagamento, "levar restante" e exclusão (research R4). | Dois pagamentos simultâneos não podem ultrapassar o Restante. |
| 17 | Mudança de dias do cartão | Só faturas com fechamento gravado **e** novo fechamento maiores que hoje são recalculadas; compras movidas à mão, parcelas de parcelamento em andamento e compras de saldo levado ficam fora. Compra nunca vai para fatura já fechada. | Fatura fechada não reabre (research R3 + Edge Case da spec). |
| 18 | Códigos de erro além do contrato | `card_purchase.carry_over_not_editable` e `installment_plan.in_progress_needs_installment_amount` (422) existem na API mas não estão em `contracts/openapi.yaml`. | Surgiram na implementação (T006); a spec não foi alterada. |
| 19 | Fatura no mês | Pagamentos entram no Realizado do mês de **vencimento** (SC-003 da 002); a linha da fatura no mês usa o cálculo por carteira do domínio (`InvoiceFigure`), reaproveitado pelo resumo (SC-004). Com filtro de carteiras, a linha só aparece se o filtro toca a carteira de pagamento ou um pagamento. | Mantém `WalletConsistencyTests` e SC-004 verdadeiros por construção. |
| 20 | Isolamento nas rotas de cartão | `ApiIsolationTests` cria em A cartão, compra parcelada e pagamento de fatura (ids de cartão, compra, plano e pagamento entram na varredura) e a lista esperada inclui as rotas de fatura e de pagamento. Cartão ou carteira de A em corpo de B tem teste próprio. | Sem dados em A, o 404 por id de A só provava "id inexistente". |
| 21 | Caixinha da fatura | A caixinha na visão do mês fica marcada só com a fatura **Paga**; pagamento parcial a deixa desmarcada (marcar paga o restante) e os parciais se desfazem na tela da fatura. | Um toque precisa ter um único significado (fatura inteira paga). |

### Feature 004 (tags e acertos)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 22 | Tags nos lançamentos (§3.2) | `tagIds` (todas as tags, até 20) vale em Entradas, Saídas e Compras; o servidor grava a tag de acerto em `settlement_tag_id` e as demais nas ligações `entry_tags`/`card_purchase_tags` (`ITenantLink`, sem auditoria nem soft delete). Mais de uma tag de acerto → 422 `tags.multiple_settlement`; tag arquivada só pode ser mantida, nunca adicionada (`tag.archived`). | Uma tag de acerto por lançamento é a regra que faz o acerto fechar (research R1); o cliente não precisa saber a coluna. |
| 23 | Tag de outro Espaço | Em `tagIds`, no corpo de divisão (`settlementTagId`) e em rota (`/tags/{id}`, `/settlements/{mes}/tags/{tagId}/items`, destino da junção) responde **404**. Nos filtros (`GET /months`, `/credit-cards/{id}/invoices/{mes}`, `/entries/search` com `tagIds=`) vira **filtro vazio (200 sem nada)**, como o filtro de carteira (item 11). | O filtro é um recorte, não um recurso; nada de outro Espaço aparece em nenhum dos dois caminhos. |
| 24 | Isolamento nas rotas de tag | `ApiIsolationTests` cria em A uma tag de acerto, uma comum, um lançamento e uma compra com elas e uma divisão; a lista esperada inclui as rotas de `tags`, `settlements` e `split`. Tag de A em `tagIds`, em parte de divisão, na junção e nos filtros de B tem teste próprio. | Sem dados em A, o 404 por id de A só provava "id inexistente" (como nos itens 12 e 20). |
| 25 | Acertos calculados | Gasto, Cobrado, Recebido, A cobrar, A receber e Saldo acumulado nunca são gravados: `SettlementCalculator` (Domain) soma por tag e mês de referência, com parcela e compra no mês de **vencimento da fatura**. "Gerar cobrança" só abre o formulário de Entrada pré-preenchido no front; nada é salvo sem "Salvar". | RT-04/RT-05 e 004 FR-006..FR-010: estado derivado diverge; cobrança é uma Entrada comum. |
| 26 | Dividir | `POST /entries/split` (só Saída) e `POST /card-purchases/split` (crédito é recusado: `split.credit_not_allowed`) criam as partes numa transação com o mesmo `split_group_id`; parcelada vira um plano por parte. Depois de criadas, as partes são independentes (editar ou excluir uma não toca as outras). Idempotência vale para o lote. | Divisão é um atalho de lançamento, sem entidade própria (004 FR-012..FR-014). |
| 27 | Marcar/juntar tags | Trocar `is_settlement` move as ligações entre a coluna e a tabela na mesma transação; se algum lançamento ficaria com duas tags de acerto → 409 `tag.settlement_conflict` com a lista. Junção aplica a tag destino sem duplicar, faz soft delete da origem e **não tem Desfazer** (a tela confirma). Excluir só sem uso (`tag.in_use_archive_instead`). | Evita lançamento com duas tags de acerto e perda de histórico (004 US5). |
| 28 | Filtro por tag no mês | Com `tagIds`, `GET /months/{mes}` filtra as listas, acrescenta `purchases[]` (compras das faturas do mês) e traz `filterTotals`; faturas e transferências somem da lista e o resumo Previsto/Realizado **não muda**. | O resumo continua sendo o mês inteiro; o filtro só recorta a lista (research R6). |
| 28a | Filtro por categoria no mês | `categoryIds` em `GET /months/{mes}` recorta do mesmo jeito que `tagIds` (Entradas, Saídas e compras das faturas do mês; sem faturas, transferências nem saldo acumulado no extrato; `filterTotals`). Sem categoria conta como a padrão do tipo (compra = padrão de Saída); com `tagIds` e `categoryIds` o item precisa passar nos dois. Categoria de outro Espaço = filtro vazio. | Mesma semântica do filtro de tags: o resumo continua o mês inteiro. |
| 29 | Subtotais da fatura | A fatura sempre devolve `settlementSubtotals` ("Por pessoa", `tagId` nulo = sem tag de acerto) e a soma deles é o Total (SC-004, `InvoiceSettlementSubtotalsTests`). | Dá a cobrança por pessoa sem tela nova (004 FR-011). |

### Feature 005 (recorrências)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista. A numeração segue a ordem de registro (a 008 foi registrada antes).

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 36 | Horizonte (§8) | O horizonte (até dezembro do ano seguinte ao de hoje) é estendido ao criar/alterar a recorrência e pelo `RecurrenceHorizonJob` diário (03:00 de Brasília, `ITenantJobRunner`, todo Espaço). **Não** há extensão sob demanda ao abrir um mês além do horizonte, como o §8 sugeria. | A virada do ano é coberta pelo job (FR-003) e abrir mês não deve escrever dados; o job é idempotente. |
| 37 | Ocorrência excluída não volta | O gerador só cria meses maiores que `generated_until_month`; índice único parcial `(tenant_id, recurrence_id, recurrence_month) WHERE deleted_at IS NULL` em `entries` e `card_purchases` barra duplicata em corrida. | Excluir uma ocorrência isolada é decisão da pessoa (US3.3); o job não pode recriá-la. |
| 38 | Item arquivado | Carteira, cartão ou tag arquivados: o gerador não cria nada e não avança `generated_until_month`; a API devolve `needsReview: true` e `reviewReason` (`wallet_archived`, `card_archived`, `tag_archived`). Ao desarquivar, a próxima execução cria os meses pendentes. | Não gerar lançamentos em carteira/cartão arquivado (Edge Case) sem perder meses. |
| 39 | "Alterada" | `PUT` de lançamento ou compra marca `recurrence_modified` quando muda qualquer campo além de situação e conferida; `PATCH` de situação/conferida nunca marca. "Alterar a partir de" e "encerrar" só mexem em ocorrências não alteradas, e (entrada/saída) previstas ou (compra) em fatura ainda não fechada. | A edição à mão vale mais que o modelo (FR-005/FR-006), mas pagar uma conta não a torna "diferente". |
| 40 | Encerrar e excluir | `POST /recurrences/{id}/end` faz soft delete das ocorrências elegíveis em um lote (`deletionBatchId`), sem "Desfazer" na interface (a tela confirma). `DELETE /recurrences/{id}` encerra a partir de hoje e **desvincula** as ocorrências restantes (viram lançamentos comuns). Compra parcelada ou de crédito, ou lançamento que já é ocorrência, não vira recorrência (422 `recurrence.item_not_eligible`). | Dinheiro já lançado não pode sumir sem a pessoa confirmar (R4/R5). |
| 41 | Isolamento nas rotas de recorrência | `ApiIsolationTests` cria em A uma recorrência de saída (com tag) e uma de compra no cartão (ids e ocorrências entram na varredura) e a lista esperada inclui as 7 rotas de `recurrences`. Carteira, cartão e tag de A em corpo de B e `from-item` com lançamento de A têm teste próprio. | Sem dados em A, o 404 por id de A só provava "id inexistente" (como nos itens 12, 20 e 24). |

### Feature 006 (painel e primeiros passos)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista. A numeração segue a ordem de registro (a 008 foi registrada antes).

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 42 | Gráfico (§2, §9) | O gráfico do Painel é SVG próprio (`Entradas x Saídas` por mês e linha do Saldo final), sem Chart.js/ng2-charts; a linha "Gráficos" da tabela do §2 não vale mais. | Princípio V (sem dependência para um gráfico simples) e `<title>` acessível em cada barra (006 research R5). |
| 43 | Painel sem regra nova | `GET /years/{yyyy}/panel` roda as mesmas consultas agregadas da visão do mês uma vez para o ano (meses ≤ dez/yyyy) e compõe os 12 meses com `MonthSummaryCalculator`; nunca chama o endpoint do mês 12 vezes. `PanelParityTests` prova mês a mês que painel == visão do mês (SC-001); `PanelPerformanceTests` cobre 3.000 lançamentos (SC-003). | Painel e mês nunca podem divergir (RT-04/RT-05); o custo continua constante por ano. |
| 44 | "Agora" calculado | `GET /now` devolve saldos (ativas, linha "Arquivadas" e total), faturas com Restante > 0 e vencimento entre hoje − 30 e hoje + 30 dias, pendências e Saldo acumulado por tag de acerto (só ≠ 0); nada é gravado. | Estado derivado diverge se gravado (RT-04/RT-05). |
| 45 | Estado do guia no Espaço | O progresso do guia fica em `tenants.onboarding_steps` (jsonb) e `onboarding_dismissed_at` (tabela global, migração `Onboarding`), por Espaço. Etapa "concluída" é "a pessoa tocou Continuar", não é inferida dos dados; `autoStart` = não dispensado, Espaço sem carteiras e alguma etapa pendente. | Só a conta recém-criada abre o guia sozinha; depois, pelo cartão "Continuar configuração" no Painel (research R3). |
| 46 | Exportação CSV | `GET /exports/entries.csv?from=&to=` responde `text/csv; charset=utf-8` com BOM, separador `;`, valor `1234,56` sem milhar e até 120 meses (senão 422). Compra e pagamento de fatura entram pelo mês de **vencimento da fatura**. O front baixa com `HttpClient` (bearer, `blob`), não por link. | O Excel/LibreOffice em pt-BR abrem sem ajuste; a rota exige sessão, então não pode ser um `<a href>` (research R4). |
| 47 | Isolamento nas rotas novas | `ApiIsolationTests` inclui na lista esperada `GET /years/{year}/panel`, `GET /now`, `GET /onboarding`, `PUT /onboarding/steps/{step}`, `POST /onboarding/dismiss` e `GET /exports/entries.csv`, e um teste próprio mostra B com painel, "Agora", guia e CSV vazios enquanto A tem dados (com controle positivo em A) e que dispensar o guia em B não toca o de A. | Sem dados em A, o 404/200 vazio em B não provaria isolamento (como nos itens 12, 20, 24 e 41). |

### Feature 007 (planejamento do ano)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista. A numeração segue a ordem de registro (a 008 foi registrada antes).

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 48 | Estimativa de fatura (§5) | `invoices.estimate_cents` (nulo, `> 0`, até 999.999.999) e `InvoiceForecast.Planned` (Domain, vetor `shared/test-vectors/invoice-forecast.json` rodado no back e no front): antes do fechamento vale `max(total, pago, estimativa, 0)`; no dia do fechamento e depois, `max(total, pago, 0)`. Resumo do mês, painel (006) e `GET /months/{mes}` usam a mesma regra; a diferença da estimativa vai para a carteira de pagamento do cartão. | O Previsto de janeiro a dezembro precisa contar o gasto esperado do cartão sem lançar nada falso (RT-04); regra única evita painel e mês divergirem (007 SC-003). |
| 49 | Estimativa não é dinheiro | Total, Restante, situação, limite disponível, acertos e saldo de carteira **ignoram** a estimativa (`InvoiceEstimateTests`). Definir estimativa em fatura sem linha cria a linha. | Estimativa é só uma previsão; tratá-la como lançamento falsearia limite e acertos (007 FR-011/FR-012). |
| 50 | Grade calculada | `GET /years/{yyyy}/planning` agrupa Entradas/Saídas do ano por `(tipo, description_normalized)` e devolve uma linha de fatura por cartão ativo (e arquivado com fatura no ano); `totals` vêm da leitura Previsto do painel. Nada da grade é gravado: compras e transferências não viram linha. `PlanningGridTests` prova grade == painel == mês (007 SC-002). | Linhas derivadas não divergem (RT-04/RT-05, Princípio V). |
| 51 | Edição de célula | `PUT /years/{yyyy}/planning/cells` só edita célula com 0 itens ou 1 item Previsto (cria, altera pelo handler da 002 ou exclui em lote, com `deletionBatchId`); qualquer outro caso → 409 `planning.cell_not_editable` com `items`, e a tela abre a lista para edição individual. Célula de fatura edita só a estimativa. `POST .../fill` preenche só meses vazios (`created`/`skipped`). | Uma célula só pode significar um lançamento; somas de vários itens não têm edição inequívoca (007 US1). |
| 52 | Copiar do ano anterior | `GET .../copy-candidates` lista as linhas do ano anterior **sem** ocorrências de recorrência, separadas por tag de acerto; `POST .../copy` cria Previstas sem vínculo com a origem (mesmo mês e dia, carteira principal se a original foi arquivada, Mês de referência + 1 ano), pula célula de destino já preenchida e, com `copyEstimates`, copia só estimativas ausentes. | Recorrência já cobre o próximo ano (005); copiar duas vezes não pode duplicar (007 US3). |
| 53 | Celular | Computador: edição inline na tabela; celular (< 1024 px): célula editada por diálogo, "Preencher meses" e "Copiar do ano anterior" escondidos. | Edição inline em tela estreita é imprecisa; as ações em lote ficam para o computador (research R5). |
| 54 | Isolamento nas rotas novas | `ApiIsolationTests` inclui na lista esperada as 5 rotas de `planning` e a de estimativa, cria em A uma estimativa de fatura, e um teste próprio mostra B com grade, candidatos a cópia e mês sem nada de A (com controle positivo em A), cartão e carteira de A em `cells`, `fill` e `estimate` dando 404/422 e nada gravado em A. | Sem dados em A, o 404/200 vazio em B não provaria isolamento (como nos itens 12, 20, 24, 41 e 47). |
| 54a | Itens de crédito | "Novo item" tem o tipo **Crédito**: `planned_card_items` (cartão, fatura, descrição, valor), editado por `cells`/`fill` com `kind = card` e `creditCardId` (cartão do Espaço; criar/alterar só em cartão ativo). A grade devolve `cardRows` (chave `card:{cartão}:{descrição normalizada}`) e cada célula de fatura ganha `plannedItemsCents`. O mês da coluna é o de **vencimento** da fatura, como estimativas e compras (RT-04). No Previsto, os itens somam ao total da fatura até o fechamento: `max(total + itens, pago, estimativa, 0)` (`InvoiceForecast`/`InvoiceFigure`); depois do fechamento deixam de contar. Nunca viram Saída de carteira nem mexem em Total, limite ou acertos (`PlannedCardItemTests`). | O gasto no cartão sai do dinheiro pela fatura; contá-lo também como Saída o contaria duas vezes. Somar ao total (e não competir com ele, como a estimativa) cobre o gasto ainda não lançado; depois do fechamento a fatura real é a verdade. |

### Feature 008 (assistente no Claude)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 30 | Nomes das ferramentas (§12) | O desfazer se chama `undo_creation` (não `undo_last`): recebe o `id` de um item criado e desfaz também o grupo criado junto (parcelas, partes da divisão). Só vale para o que o Claude criou há ≤ 10 min (`created_via = claude`); senão `undo_not_allowed`. | Desfazer um item específico é mais seguro do que "o último", que podia pegar outro lançamento. |
| 31 | Confirmação (§12) | `confirmed` é opcional nas 4 ferramentas destrutivas; sem `true` nada muda e vem `requiresConfirmation` + `preview`. | O preview é a própria resposta da ferramenta; o Claude mostra e chama de novo só após o "sim" (SC-003, `McpConfirmationTests`). |
| 32 | Erros de ferramenta | Erro de regra vira resultado com `isError: true` e `{ code, message }` (os mesmos `code` da API REST, mais `ambiguous_or_not_found`, `card_required` e `undo_not_allowed`). Id de outro Espaço responde `not_found` e nome de outro Espaço não resolve, como no REST. | O Claude precisa ler o motivo e as opções para perguntar à pessoa; isolamento provado por `McpIsolationTests`. |
| 33 | Tag nova pelo Claude | Tag **comum** citada num lançamento e inexistente é criada no Espaço de quem pediu (004 US1.2); tag de **acerto** inexistente vira `ambiguous_or_not_found`. | Cadastros não são feitos pelo Claude, exceto esta tag comum (spec 008). |
| 34 | OAuth do conector | OpenIddict com tabelas globais (autorizações, tokens, `oauth_consent_tickets`, `oauth_authorization_usage`); token com `sub`, `tid` e `channel=claude`; validação consulta a autorização a cada chamada, então desconectar ou redefinir a senha bloqueia o Claude de imediato (SC-004). Redirects do registro dinâmico limitados por `Mcp:AllowedRedirectUris`. | Revogação imediata e conector só com os retornos do Claude (research R2). |
| 35 | Skill e validação manual | `integrations/claude/` guarda a skill, o README de publicação (HTTPS obrigatório) e o roteiro de 30 pedidos. A parte com o Claude de verdade (adicionar o conector, enviar a skill, rodar o roteiro) é manual, antes de liberar. | Depende de HTTPS público e de uma conta do Claude; não há como automatizar no CI. |

### Feature 009 (app Android e widget)

Mesma regra: quando uma feature futura mexer em um destes pontos, atualize a lista.

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 36 | TWA em vez de Capacitor (§12b) | `androidbrowserhelper` (`LauncherActivity`) abre o PWA em tela cheia; `applicationId` fixo `br.app.finmy`, mesma chave de assinatura e `versionCode` sempre crescente. | Mantém cookie, service worker e atalhos do site sem duplicar telas; uma troca futura por Capacitor não perde a instalação (research R1). |
| 37 | `assetlinks.json` na API | Rota anônima `/.well-known/assetlinks.json` lê `Android:PackageName` e `Android:CertSha256` (lista); sem pacote ou sem impressão digital → 404. | Verificação sem arquivo estático no nginx e sem rebuild do front para trocar a chave (research R2). |
| 38 | Cliente `finmy-android` | Cliente público pré-registrado por seed idempotente, PKCE S256, `authorization_code` + `refresh_token`, redirect `br.app.finmy:/oauth/callback`; recurso `<APP_URL>/api/v1/widget` e canal `android_widget`. | O widget nativo não vê o cookie do app; reaproveita o servidor OAuth da 008 e a revogação por "Aplicativos conectados" (research R3). |
| 39 | Rotas do widget separadas | `/api/v1/widget/*` só `GET`, com esquema de autenticação próprio (OpenIddict) e exigência do recurso certo; fora da lista de operações do OpenAPI do app e do `ApiIsolationTests`, e cobertas por `WidgetApiTests`. | Token do Claude e token do widget não são intercambiáveis entre si nem com o JWT do app (009 FR-004). |
| 40 | "Fatura atual" | É a fatura em que cairia uma compra feita hoje (`InvoiceCycle`, como `invoice-for`); `today` no fuso `America/Sao_Paulo`; valores vêm dos serviços da tela da fatura e de `InvoiceForecast`, e `WidgetApiTests` compara com a rota da fatura (com e sem estimativa/pagamento). | Widget e tela não podem divergir (009 SC-002, RT-04). |
| 41 | Tokens no aparelho | DataStore com valores cifrados por chave do Android Keystore (`SecretBox`); refresh com rotação (008); resposta 401 do refresh apaga a sessão e o widget mostra "Entre de novo". | Token em texto puro no armazenamento do app seria lido por backup/root (009 FR-007). |
| 42 | Certificado de desenvolvimento | Só a build `debug` aceita certificados de usuário e, opcionalmente, um PEM (`-Pfinmy.devCert`) no `network_security_config`; a `release` não leva nenhum extra. | Testar pela VPN com certificado autoassinado sem enfraquecer o APK de release (research R6). |
| 43 | Validação sem emulador | Os cenários do quickstart 009 foram provados por testes (backend, front, Robolectric), por `curl` contra a stack real (assetlinks, fluxo OAuth PKCE do `finmy-android`, rotas do widget, desconexão) e pelo APK debug gerado. Instalar o APK, ver o widget e a barra de endereço sumindo continuam passos manuais num aparelho (quickstart passos 4 a 7). | Emulador é pesado e o Chrome só verifica a TWA com HTTPS confiável e a chave real. |
| 44 | Cabeçalhos só em ASCII | O `WWW-Authenticate` de "token de outro recurso" (Claude no widget, widget no `/mcp`) usa `error_description` em inglês e ASCII. Com "não" o Kestrel lançava `Invalid non-ASCII or control character in header` e a resposta virava 500. `WidgetApiTests` confere que os cabeçalhos dessas 401 são ASCII. | O `TestServer` dos testes não valida caracteres de cabeçalho; só a stack real mostrou o erro (quickstart 009 contra o compose). Texto para a pessoa vai no corpo (`problem+json`), nunca em cabeçalho. |
| 45 | Atualizar o app pelo app | O deploy publica `version.json` (versionCode, versionName, `apkUrl`, `sha256` do APK) na Release `app-latest`, depois do APK; `GET /api/v1/app/android/latest` (anônima, fora do OpenAPI) o lê pelo link de download, confere e guarda 5 min (falhou → última versão boa; nunca leu → 503). O plugin `AppUpdate` baixa o APK para o cache privado, confere SHA-256, pacote, certificado de assinatura e versionCode e instala por sessão do `PackageInstaller`; a pessoa libera "Instalar apps desconhecidos" uma vez. O relógio segue por `adb`. | Sem loja, o APK novo chega com um toque, sem a API do GitHub (limite e CORS) e sem instalar arquivo trocado; o Android confirma a instalação e o `MY_PACKAGE_REPLACED` religa o leitor de notificações. |

### Issue #287 (investimentos e reservas)

| # | Tema | O que foi feito | Por quê |
|---|---|---|---|
| 46 | Investimento é uma carteira | Linha de `wallets` com `investment_type` preenchido, sempre `exclude_from_total` e nunca principal (`CHECK`). Os stores de carteira, lançamento e transferência só enxergam as comuns (investimento = "não encontrado" lá); as rotas próprias são `/api/v1/investments`. | Aporte com carteira vira `Transfer` sem tabela nova, e o saldo total, o widget e o resumo do mês já tiram o que é `exclude_from_total`. |
| 47 | Transferência com situação | `transfers.status` (`planned`/`settled`, padrão `settled`) e vínculo com recorrência. A prevista entra só no Previsto do mês e não mexe no saldo da carteira nem no do investimento até ser confirmada (`PATCH /transfers/{id}/status` ou do investimento). | Aporte recorrente aparece como Previsto e só conta ao confirmar. |
| 48 | Rendimento sempre calculado | `investment_movements` guarda aportes/saques sem carteira e o **saldo absoluto** de cada "Atualizar valor"; rendimento e % saem de `InvestmentPerformance` a cada leitura. | Editar ou excluir um movimento antigo recalcula os períodos seguintes sem migração de dados. |
| 49 | Converter em aporte | `convert-entry` troca a Saída por uma transferência e exclui a Saída numa transação; `convert-recurrence` muda o tipo da recorrência e converte cada ocorrência gerada (mantém situação e "alterada à mão"). O gerador só cria meses depois de `generated_until_month`, então nada duplica. | A pessoa corrige o que lançou como gasto sem refazer o histórico. |

