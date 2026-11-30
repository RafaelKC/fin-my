#!/usr/bin/env bash
# Deploy do fin-my no servidor (não compila: baixa as imagens que o GitHub Actions já construiu).
#
# Instale ROOT-OWNED em /usr/local/bin/deploy-fin-my.sh. É o *comando forçado* da chave SSH do GitHub Actions
# (authorized_keys do usuário `deploy`): qualquer coisa que o pipeline envie, só isto roda, e o usuário de deploy não
# consegue editá-lo. O pipeline manda apenas a tag da imagem (o SHA do commit), que chega em $SSH_ORIGINAL_COMMAND e é
# validada. As migrações rodam no serviço `migrate` antes da API. Se a nova versão não ficar saudável, volta a anterior.
set -euo pipefail

APP_DIR=/opt/fin-my                  # root-owned: docker-compose.yml e .env (grupo deploy, 640)
STATE_DIR=/var/lib/deploy-fin-my     # do usuário deploy: lock + tag atual
COMPOSE=(docker compose -f "$APP_DIR/docker-compose.yml" --env-file "$APP_DIR/.env")

tag="${SSH_ORIGINAL_COMMAND:-latest}"
if [[ ! "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]; then
  echo "recusado: tag de imagem inválida" >&2
  exit 2
fi

exec 9>"$STATE_DIR/lock"
flock -n 9 || { echo "recusado: outro deploy em andamento" >&2; exit 3; }

previous="$(cat "$STATE_DIR/current" 2>/dev/null || true)"

echo "==> baixando as imagens $tag"
FINMY_TAG="$tag" "${COMPOSE[@]}" pull --quiet migrate api web

echo "==> subindo $tag (migrações antes da API)"
FINMY_TAG="$tag" "${COMPOSE[@]}" up -d --remove-orphans

healthy() { [[ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || true)" == "healthy" ]]; }

echo "==> esperando a API e o web ficarem saudáveis"
ok=false
for _ in $(seq 1 60); do
  if healthy fin-my-api && healthy fin-my-web; then ok=true; break; fi
  sleep 3
done

if [[ "$ok" != true ]]; then
  echo "!! $tag não ficou saudável" >&2
  docker logs --tail 40 fin-my-api >&2 || true
  if [[ -n "$previous" ]]; then
    echo "==> voltando para $previous" >&2
    FINMY_TAG="$previous" "${COMPOSE[@]}" up -d --remove-orphans
  fi
  exit 1
fi

echo "$tag" > "$STATE_DIR/current"
# Libera espaço das imagens antigas sem uso (o disco da VM é pequeno).
docker image prune -f >/dev/null
echo "==> publicado $tag"
