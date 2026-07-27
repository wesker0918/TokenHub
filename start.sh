#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

# All configuration is read from backend/.env via godotenv.
# Only set defaults for paths that start.sh needs internally.
TOKENHUB_HTTP_ADDR="${TOKENHUB_HTTP_ADDR:-}"
TOKENHUB_ENV="${TOKENHUB_ENV:-}"
TOKENHUB_PUBLIC_BASE_URL="${TOKENHUB_PUBLIC_BASE_URL:-http://localhost:8080}"
TOKENHUB_CORS_ALLOWED_ORIGINS="${TOKENHUB_CORS_ALLOWED_ORIGINS:-}"
TOKENHUB_DATABASE_URL="${TOKENHUB_DATABASE_URL:-}"
NEXT_PUBLIC_API_BASE_URL="${NEXT_PUBLIC_API_BASE_URL:-http://localhost:8080}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
FRONTEND_HOST="${FRONTEND_HOST:-0.0.0.0}"
BACKEND_BIN="$ROOT_DIR/.tmp/tokenhub-backend"
NEXT_BIN="$FRONTEND_DIR/node_modules/.bin/next"

BACKEND_PID=""
FRONTEND_PID=""
LITELLM_PID=""

log() {
  printf '[TokenHub] %s\n' "$*"
}

find_go() {
  if [ -n "${GO_BIN:-}" ]; then
    printf '%s\n' "$GO_BIN"
    return
  fi

  if command -v go >/dev/null 2>&1; then
    command -v go
    return
  fi

  if [ -x "/tmp/tokenhub-go126/go/bin/go" ]; then
    printf '%s\n' "/tmp/tokenhub-go126/go/bin/go"
    return
  fi

  log "Go not found. Please install Go, or specify via GO_BIN=/path/to/go."
  exit 1
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    log "Command not found: $1"
    exit 1
  fi
}

kill_tree() {
  local pid="$1"
  local children child

  children="$(pgrep -P "$pid" 2>/dev/null || true)"
  for child in $children; do
    kill_tree "$child"
  done

  if kill -0 "$pid" >/dev/null 2>&1; then
    kill -TERM "$pid" >/dev/null 2>&1 || true
  fi
}


start_litellm() {
  local venv_python="$ROOT_DIR/.venv/bin/python3"
  local venv_litellm="$ROOT_DIR/.venv/bin/litellm"
  local venv_prisma="$ROOT_DIR/.venv/bin/prisma"
  local lite_schema
  lite_schema="$("$venv_python" -c "import litellm.proxy; import os; print(os.path.join(os.path.dirname(litellm.proxy.__file__), 'schema.prisma'))" 2>/dev/null)"
  if [ ! -x "$venv_litellm" ]; then
    log "litellm not found, skipping. Run: uv pip install 'litellm[proxy]'"
    return
  fi
  if ! "$venv_python" -c "import litellm.proxy.proxy_server" 2>/dev/null; then
    log "litellm proxy dependencies missing. Run: uv pip install 'litellm[proxy]'"
    return
  fi
  if [ -n "${lite_schema:-}" ] && [ -f "$lite_schema" ]; then
    if ! "$venv_python" -c "from prisma import Prisma" 2>/dev/null; then
      log "Generating Prisma client..."
      "$venv_prisma" generate --schema="$lite_schema" 2>&1 | while IFS= read -r line; do log "prisma: $line"; done
    fi
  fi
  if [ -z "${TOKENHUB_DATABASE_URL:-}" ] && [ -f "$ROOT_DIR/backend/.env" ]; then
    export TOKENHUB_DATABASE_URL="$(grep '^TOKENHUB_DATABASE_URL=' "$ROOT_DIR/backend/.env" | cut -d= -f2-)"
  fi
  local port="${LITELLM_PORT:-4000}"
  local tokenhub_url="${TOKENHUB_API_BASE:-http://localhost:8080/v1}"
  local config="$ROOT_DIR/deploy/.litellm_dev_config.yaml"
  mkdir -p "$(dirname "$config")"
  cat > "$config" << LITELLM_YAML
general_settings:
  master_key: ${LITELLM_MASTER_KEY:-sk-litellm-dev}
  database_url: os.environ/TOKENHUB_DATABASE_URL
  forward_client_headers_to_llm_api: true
  forward_llm_provider_auth_headers: true
model_list:
  - model_name: "*"
    litellm_params:
      model: openai/*
      api_base: ${tokenhub_url}
LITELLM_YAML
  "$venv_litellm" --config "$config" --port "$port" &
  LITELLM_PID=$!
  log "LiteLLM started PID=$LITELLM_PID on http://localhost:$port"
}

cleanup() {
  local code=$?

  trap - INT TERM EXIT

  if [ -n "$FRONTEND_PID" ] && kill -0 "$FRONTEND_PID" >/dev/null 2>&1; then
    log "Stopping frontend service PID=$FRONTEND_PID"
    kill_tree "$FRONTEND_PID"
  fi

  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    log "Stopping backend service PID=$BACKEND_PID"
    kill_tree "$BACKEND_PID"
  fi

	if [ -n "$LITELLM_PID" ] && kill -0 "$LITELLM_PID" >/dev/null 2>&1; then
	  log "Stopping LiteLLM PID=$LITELLM_PID"
	  kill_tree "$LITELLM_PID"
	  rm -f "$ROOT_DIR/deploy/.litellm_dev_config.yaml"
	  fi

	  wait "$LITELLM_PID" >/dev/null 2>&1 || true
  wait "$FRONTEND_PID" >/dev/null 2>&1 || true
  wait "$BACKEND_PID" >/dev/null 2>&1 || true

  exit "$code"
}

trap cleanup INT TERM EXIT

GO_CMD="$(find_go)"
require_command npm

if [ ! -d "$FRONTEND_DIR/node_modules" ]; then
  log "Frontend dependencies not found, running npm install"
  (cd "$FRONTEND_DIR" && npm install)
fi

mkdir -p "$(dirname "$BACKEND_BIN")"

log "Building backend binary"
(cd "$BACKEND_DIR" && "$GO_CMD" build -o "$BACKEND_BIN" ./cmd/tokenhub)

log "Starting backend: $TOKENHUB_HTTP_ADDR"
(
  cd "$BACKEND_DIR"
  # Pass only explicitly set env vars; godotenv loads the rest from backend/.env
  backend_env=()
  append_env() { local val="${!1:-}"; if [ -n "$val" ]; then backend_env+=("$1=$val"); fi; }
  append_env TOKENHUB_ENV
  append_env TOKENHUB_HTTP_ADDR
  append_env TOKENHUB_PUBLIC_BASE_URL
  append_env TOKENHUB_CORS_ALLOWED_ORIGINS
  append_env TOKENHUB_DATABASE_URL
  exec env "${backend_env[@]}" "$BACKEND_BIN"
) &
BACKEND_PID=$!

log "Starting frontend: http://localhost:$FRONTEND_PORT"
(
  cd "$FRONTEND_DIR"
  exec
    "$NEXT_BIN" dev --hostname "$FRONTEND_HOST" --port "$FRONTEND_PORT"
) &
FRONTEND_PID=$!

	start_litellm

cat <<EOF

TokenHub started:
  Backend API:  $TOKENHUB_PUBLIC_BASE_URL
  Frontend:     http://localhost:$FRONTEND_PORT
	  LiteLLM:      http://localhost:${LITELLM_PORT:-4000}  (Anthropic + OpenAI compatible)

Press Ctrl-C to stop all services.
EOF

while true; do
  if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    log "Backend service exited"
    wait "$BACKEND_PID" || exit $?
    exit 0
  fi

	  if [ -n "$LITELLM_PID" ] && ! kill -0 "$LITELLM_PID" >/dev/null 2>&1; then
	    log "LiteLLM exited"
	    wait "$LITELLM_PID" || true
	  fi


  if ! kill -0 "$FRONTEND_PID" >/dev/null 2>&1; then
    log "Frontend service exited"
    wait "$FRONTEND_PID" || exit $?
    exit 0
  fi

  sleep 1
done
