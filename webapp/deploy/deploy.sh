#!/usr/bin/env bash
# Server-side deploy for freshorder.dzaky.ai.id (run on the VPS from the repo root).
# Pull, sync Python deps, build the viewer, (re)start the API under PM2, then warm the agent's answer cache in the background.
# Idempotent: safe to run back to back.
# The database is the Docker container portfolio-db on this server (127.0.0.1:5442, see ~/portfolio-db/run.sh). To replace
# the data: `make load-local` on a workstation, then pg_dump --data-only into it. The app uses the read-only fresh_reader.
# Secrets live in ./.env (never committed).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
APP=freshorder-api
PORT=8330
export PATH="$HOME/.local/bin:$PATH"
log() { echo "[$(date '+%H:%M:%S')] $*"; }

cd "$REPO"
[ -f .env ] || { echo "missing $REPO/.env (see .env.example)"; exit 1; }
chmod 600 .env

# Pull first, then re-exec so the rest of the run uses the freshly pulled copy of this script
# (bash reads scripts incrementally; a reset mid-run would otherwise execute the old version).
if [ -z "${FRESHORDER_DEPLOY_REEXEC:-}" ]; then
  log "git pull"
  git fetch origin && git reset --hard origin/main
  FRESHORDER_DEPLOY_REEXEC=1 exec bash "$REPO/webapp/deploy/deploy.sh" "$@"
fi

log "uv sync (app extra)"
uv sync --frozen --no-dev --extra app

log "build viewer"
(cd webapp/viewer && npm ci --no-audit --no-fund && npm run build:site)

log "restart $APP"
ARGS=(api.main:app --app-dir webapp --host 127.0.0.1 --port "$PORT" --workers 1 --proxy-headers --forwarded-allow-ips 127.0.0.1)
# Restart in place, unless the process was started with other arguments (then recreate it).
if pm2 jlist | grep -q "\"name\":\"$APP\"" && pm2 jlist | grep -q "\"args\":\[\"api.main:app\",\"--app-dir\",\"webapp\",\"--host\",\"127.0.0.1\",\"--port\",\"$PORT\""; then
  pm2 restart "$APP" --update-env
else
  pm2 delete "$APP" >/dev/null 2>&1 || true
  pm2 start "$REPO/.venv/bin/uvicorn" --name "$APP" --cwd "$REPO" --interpreter none -- "${ARGS[@]}"
  pm2 save
fi
for _ in $(seq 1 20); do curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 3; done
curl -fsS "http://127.0.0.1:$PORT/api/health" || { echo; log "health check failed"; exit 1; }
echo
log "deploy OK"

# Refill the agent's answer cache (a deploy that changes the prompt, knowledge or results empties it). Paced, one warmer at
# a time, in the background so the deploy returns now; it never fails the deploy. Progress: .cache/warm.log
mkdir -p "$REPO/.cache"
nohup env PYTHONPATH=webapp "$REPO/.venv/bin/python" -m api.analyst warm >> "$REPO/.cache/warm.log" 2>&1 < /dev/null &
disown || true
log "warming the agent cache in the background (log: .cache/warm.log)"
