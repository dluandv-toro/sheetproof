#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ ! -f ".env" ]]; then
  echo "Notice: .env not found (copy .env.example to enable LLM Q&A)."
  echo "        Workspace upload, 0-LLM trap scanning, and SQL Playground still work."
fi

if [[ -x ".venv/bin/uvicorn" ]]; then
  UVICORN_CMD=(".venv/bin/uvicorn")
elif command -v uv >/dev/null 2>&1; then
  UVICORN_CMD=("uv" "run" "uvicorn")
else
  echo "Error: Neither .venv/bin/uvicorn nor uv found. Run: uv sync --extra web"
  exit 1
fi

if command -v fnm >/dev/null 2>&1; then
  FRONTEND_CMD=("fnm" "exec" "--using=default" "pnpm" "--dir" "web" "dev")
elif command -v pnpm >/dev/null 2>&1; then
  FRONTEND_CMD=("pnpm" "--dir" "web" "dev")
else
  echo "Error: Neither pnpm nor fnm found. Install Node + pnpm for web/."
  exit 1
fi

API_PID=""
WEB_PID=""

cleanup() {
  local code=$?
  echo ""
  echo "Stopping SheetProof..."
  if [[ -n "$WEB_PID" ]] && kill -0 "$WEB_PID" 2>/dev/null; then
    kill "$WEB_PID" 2>/dev/null || true
  fi
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
  exit "$code"
}

trap cleanup INT TERM EXIT

echo "Starting SheetProof"
echo "  • Backend  : http://127.0.0.1:8000 (Swagger: /docs)"
echo "  • Frontend : http://localhost:3000"
echo "  Press Ctrl+C to stop both services."
echo ""

"${UVICORN_CMD[@]}" src.api:app --reload --host 127.0.0.1 --port 8000 &
API_PID=$!

"${FRONTEND_CMD[@]}" &
WEB_PID=$!

wait -n "$API_PID" "$WEB_PID"
