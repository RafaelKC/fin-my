# App Android (009)

APK do Fin-My com **Capacitor** (desde a 010; antes era uma TWA): a WebView do app carrega o próprio site
(`server.url` = `finmy.appUrl`), com o mesmo login por cookie, sem barra de endereço. O widget "Fatura do cartão"
usa a sessão do app: estando logado, o app conecta o widget sozinho (sem segundo login).
Sem Play Store: o APK é instalado à mão. O projeto fica em [`android/`](../../android) e usa o
pacote fixo **`br.app.finmy`**.

## 1. Pré-requisitos

- Java 21 e o Android SDK (variável `ANDROID_HOME`, plataforma 36).
- `npm ci` em `frontend/` antes do Gradle: a biblioteca Android do Capacitor vem de `frontend/node_modules`.
- O site publicado com **HTTPS** (`APP_URL`).

## 2. Compilar

```bash
cd android
./gradlew assembleDebug -Pfinmy.appUrl=https://fin-my.exemplo.com.br
```

O APK sai em `android/app/build/outputs/apk/debug/app-debug.apk`. Para conferir tudo como o CI:

```bash
./gradlew lint testDebugUnitTest assembleDebug
```

| Propriedade Gradle | Para quê |
|---|---|
| `finmy.appUrl` | Endereço do site, `https://...` sem barra final (padrão `https://localhost:8443`, só para compilar). |
| `finmy.devCert` | (opcional, só debug) caminho de um PEM extra aceito pelo app nativo. Fica fora do repositório. |
| `finmy.versionCode` / `finmy.versionName` | Versão do APK. O `versionCode` precisa **sempre crescer** a cada release. |

Podem ficar em `~/.gradle/gradle.properties` para não repetir na linha de comando.

## 3. Instalar o APK no celular

1. Copie `app-debug.apk` (ou o de release) para o celular, ou use `adb install -r app-debug.apk`.
2. Permita "instalar apps de fontes desconhecidas" para o app que abriu o arquivo.
3. Abra o "Fin-My". O site abre em tela cheia; entre com seu usuário.

Os atalhos (segurar o ícone) abrem **Mês atual** e **Painel**. O APK debug do CI fica como artifact
`fin-my-debug-apk` de cada execução do workflow.

### Atualizar pelo próprio app

A cada deploy, a Release `app-latest` recebe o `fin-my.apk` assinado e um `version.json` (versão e SHA-256 do APK),
servido também em `GET /api/v1/app/android/latest`. Em **Perfil › App Android › Versão do app**, o app mostra a versão
instalada e, havendo uma nova, **Atualizar para 1.0.N**: baixa o APK, confere o hash, a assinatura (a mesma do app
instalado) e a versão e abre a confirmação do Android. Na primeira vez o Android pede para liberar **Instalar apps
desconhecidos** para o Fin-My. Ao abrir o app, no máximo uma vez por dia, um aviso oferece a versão nova.

Só funciona entre APKs com a mesma chave (o de release do deploy); um APK debug instalado à mão recusa
("outra assinatura") e a seção oferece **Baixar pelo navegador**. O relógio continua por `adb` (seção 8).

## 4. Release assinado (local)

A chave **nunca** vai para o repositório. Guarde-a fora dele, por exemplo em
`~/.local/share/fin-my-android/`:

```bash
mkdir -p ~/.local/share/fin-my-android
keytool -genkeypair -v -keystore ~/.local/share/fin-my-android/finmy.jks \
  -alias finmy -keyalg RSA -keysize 2048 -validity 10000
```

Crie `android/keystore.properties` (já ignorado pelo git):

```properties
storeFile=/home/voce/.local/share/fin-my-android/finmy.jks
storePassword=...
keyAlias=finmy
keyPassword=...
```

```bash
./gradlew assembleRelease -Pfinmy.appUrl=https://fin-my.exemplo.com.br -Pfinmy.versionCode=2
```

Use **sempre a mesma chave** e um `versionCode` maior a cada release: assim o celular atualiza o app
em vez de recusar a instalação. A build release não inclui nenhum certificado extra. Sem
`keystore.properties`, ela sai sem assinatura (`app-release-unsigned.apk`).

## 5. Certificado da VPN (HTTPS autoassinado) no celular

Quando o servidor só é acessível pela VPN com certificado autoassinado, o app (WebView) e o
app nativo precisam confiar nele:

1. Exporte o certificado da CA (ou do servidor) em PEM/CRT e leve ao celular.
2. No Android: **Configurações → Segurança → Mais configurações de segurança → Criptografia e
   credenciais → Instalar um certificado → Certificado de CA** e escolha o arquivo (os nomes dos menus
   variam por fabricante). É preciso ter um bloqueio de tela configurado.
3. Abra o site no Chrome e confira que não há aviso de certificado.
4. (Só build debug, para o app nativo) o `network_security_config` já aceita os certificados de usuário
   instalados no passo 2. Se preferir embutir o PEM no APK debug, compile com
   `-Pfinmy.devCert=/caminho/ca.pem`.

> O app (WebView) e o widget respeitam o `network_security_config` da build debug, que aceita os certificados
> de usuário instalados no passo 2.

## 6. Widget "Fatura do cartão"

1. Abra o app e entre. Logado, o app conecta o widget: pede ao nativo um `code_challenge` (PKCE), cria o ticket de
   consentimento do cliente `finmy-android` com a sessão do app e o nativo troca o ticket por tokens
   (`/oauth/authorize` sem seguir o redirect e `/oauth/token`). Nenhum navegador é aberto.
2. Na tela inicial: segurar → Widgets → **Fatura do cartão** → escolher o cartão. Se o widget ainda não estiver
   conectado, a configuração mostra **Abrir o app**; ao voltar, lista os cartões.
3. Sair do app desconecta o widget. Também dá para desconectar em Perfil → Aplicativos conectados
   ("App Fin-My (Android)").

## 7. Outros widgets (010)

Todos usam a mesma conexão do widget (sessão do app) e atualizam juntos a cada 30 minutos, com o botão de atualizar.

| Widget | Mostra | Toque abre |
|---|---|---|
| **Mês atual** (4x2) | Saldo previsto no fim do mês, entradas e saídas previstas, barra de quanto das saídas já saiu, quanto falta pagar | `/mes/<mês>` |
| **Próximos vencimentos** (4x3) | Até 8 itens: previstas atrasadas (vermelho), previstas do mês e faturas com restante, por data | `/mes/<mês>` |
| **Acertos** (4x2) | Quanto cada pessoa (Tag de acerto) deve ou tem de crédito, com o total a receber | `/acertos/<mês>` |
| **Lançar** (2x1 ou 1x1) | Botão "+" | o app com o formulário rápido aberto (`/mes?lancar=1`) |

Os três primeiros leem `GET /api/v1/widget/overview` (mesmos números das telas do mês, de agora e dos acertos).

## 8. Relógio (Wear OS, 010)

Módulo `android/wear/` (mesmo `applicationId` `br.app.finmy` e **a mesma chave de assinatura** do app do celular — exigência
da Data Layer). O relógio não fala com o servidor: pede tudo ao app do celular (`PhoneBridgeService`, caminhos `/finmy/*`),
que já tem a VPN, o certificado e a conexão do widget.

- **App**: saldo previsto do mês, entradas/saídas, próximos vencimentos (tocar → marcar como pago/recebido), **Lançar**
  (Saída/Entrada → valor no teclado → descrição falada, digitada ou das sugestões). Data = hoje; carteira e situação pelos
  padrões do Claude.
- **Tile**: mês, saldo previsto e "+ Lançar".
- **Complicações**: *Saldo do mês* (texto curto) e *Lançar* (ícone "+" que abre direto o lançamento).
- Servidor: `POST /api/v1/widget/entries` e `POST /api/v1/widget/entries/{id}/settle`; `upcoming[].entryId` no overview.

### Sugestões das notificações do banco

A notificação "Lançar R$ 45,90?" tem **Adicionar**, **Com descrição** e **Descartar**; o toque abre o formulário
pré-preenchido, como antes. Adicionar troca a própria notificação por "Confirmar R$ 45,90 no cartão PicPay?"
(Confirmar/Cancelar), sem abrir o app; Confirmar grava com os mesmos padrões do formulário (cartão/carteira do mesmo banco;
sem eles, os padrões do Claude; data = dia da notificação) e marca a sugestão como lançada. Sucesso some sozinho; falha
mostra o motivo e "Abrir no app".

**Com descrição** abre um campo de resposta na própria notificação (`RemoteInput`, como num app de mensagens; no relógio
pareado, voz ou teclado). Enviar já é a confirmação: grava direto, com os mesmos padrões, e a descrição digitada (aparada,
até 80 caracteres; vazia mantém a da notificação). Sem rede, o pedido fica numa tarefa do WorkManager e lança quando a
conexão voltar; servidor fora oferece "Tentar de novo" com a mesma descrição.

- Servidor (token do app Android, canal `android_widget`): `POST /api/v1/widget/suggestions` (celular envia),
  `GET /api/v1/widget/suggestions/{id}` (o que Adicionar vai gravar), `POST .../{id}/accept` (grava; corpo opcional
  `{"description": "..."}` troca a descrição; 409 se já lançada ou descartada) e `POST .../{id}/dismiss`.

Leitura confiável (Perfil › Notificações do banco):

- **Apps lidos**: os apps de banco conhecidos e qualquer outro app que a pessoa adicionar (ex.: outro app do mesmo
  banco), com o banco escolhido para achar o cartão/carteira certos. Um app não lido que avisa uma movimentação aparece
  no diagnóstico como "App não ligado", com **Ligar este app** (nada é enviado ao servidor).
- **Compras com "Limite disponível"/"fatura"** no texto são lidas (o limite/saldo sai antes de escolher o valor); só
  avisos (fatura fechou, limite aumentou, boleto disponível, promoção, código) são ignorados.
- **Sem rede ou sessão expirada**: a sugestão fica numa tarefa do WorkManager e é reenviada com espera crescente
  (o `dedupeKey` evita duplicar); o cliente renova o token num 401.
- **Leitor religado**: depois de atualizar o APK ou ligar o aparelho (e ao abrir o app), o app pede ao Android para
  religar o leitor e, se preciso, desliga/liga o componente — o Android às vezes não religa sozinho e parece que a
  configuração "sumiu". O Perfil mostra se o leitor está ligado de fato, com **Reconectar leitor**.
- **Bateria**: o Perfil mostra se o app está na otimização de bateria e abre o pedido para tirá-lo (recomendado).
- **Diagnóstico**: as últimas 30 notificações de apps de banco e o resultado (sugestão criada, ignorada e o motivo,
  falhou o envio e vai tentar de novo, app desligado), só no aparelho — sem o texto da notificação. **Testar leitura**
  passa um texto pelo leitor sem enviar nada.

### Instalar no Galaxy Watch (sem Play Store)

1. Relógio: Configurações → Sobre o relógio → Software → toque 5× em "Versão do software" (modo desenvolvedor).
2. Configurações → Opções do desenvolvedor → **Depuração ADB** e **Depuração por Wi-Fi** (relógio e PC no mesmo Wi-Fi).
3. Em "Depuração por Wi-Fi" → "Parear novo dispositivo": `adb pair <ip>:<porta>` (código) e depois `adb connect <ip>:<porta>`.
4. `adb -s <ip>:<porta> install -r android/wear/build/outputs/apk/debug/wear-debug.apk`
5. Instale o app do celular da mesma build (mesma chave), abra-o e entre: é a conexão dele que o relógio usa.
6. No relógio: abra "Fin-My"; Tile: deslize até o fim → "+" → Fin-My; complicações: tocar e segurar o mostrador →
   Personalizar → Complicações → Fin-My.
