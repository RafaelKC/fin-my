# syntax=docker/dockerfile:1
# Build context: ./backend  (podman build -f backend/Dockerfile backend)

# Compila na arquitetura do runner (sem emulação); a saída é IL portátil e roda na imagem final de qualquer arquitetura.
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Restore em camada própria: só muda quando os .csproj / pacotes mudam.
COPY Directory.Build.props Directory.Packages.props ./
COPY src/FinMy.Domain/FinMy.Domain.csproj src/FinMy.Domain/
COPY src/FinMy.Application/FinMy.Application.csproj src/FinMy.Application/
COPY src/FinMy.Infrastructure/FinMy.Infrastructure.csproj src/FinMy.Infrastructure/
COPY src/FinMy.Api/FinMy.Api.csproj src/FinMy.Api/
RUN dotnet restore src/FinMy.Api/FinMy.Api.csproj

COPY src/ src/
RUN dotnet publish src/FinMy.Api/FinMy.Api.csproj \
    --configuration Release --no-restore --output /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app


COPY --from=build /app/publish .

ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080

# Usuário não-root pré-criado na imagem aspnet (UID em $APP_UID).
USER $APP_UID

# /health verifica o servidor e o banco; o compose usa este estado para subir o `web`.
# Sem curl/apt-get (o build não depende dos espelhos do Ubuntu): HTTP simples pelo /dev/tcp do bash.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n1 <&3 | grep -q ' 200 '"]

ENTRYPOINT ["dotnet", "FinMy.Api.dll"]
