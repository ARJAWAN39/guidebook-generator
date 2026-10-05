#!/usr/bin/env bash
# Post-deploy verification: proves the VPS actually runs the code just
# synced. Catches the silent stale-worker failure mode (tsx caches modules
# at startup, so files on disk mean nothing until the process restarts).
#
# Usage: ./scripts/verify-deploy.sh [ssh-host]   (default: guidebook-staging)
# Exit 0 = healthy and fresh. Non-zero = investigate before scanning.
set -u
HOST="${1:-guidebook-staging}"
FAIL=0

echo "== verify-deploy ($HOST) =="

# 1. App answers.
HTTP=$(ssh -o ConnectTimeout=15 "$HOST" 'curl -s -o /dev/null -w "%{http_code}" --max-time 20 http://localhost:3000/' 2>&1 | tail -1)
if [ "$HTTP" = "200" ]; then
  echo "OK   web returns HTTP 200"
else
  echo "FAIL web HTTP status: ${HTTP:-unreachable}"
  FAIL=1
fi

# 2. Worker process is fresh (restarted by this deploy, not months old).
# Prints container start time; fails if older than 10 minutes.
STARTED=$(ssh -o ConnectTimeout=15 "$HOST" 'cd /root/guidebook-gen && docker inspect guidebook-gen-worker-1 --format "{{.State.StartedAt}}" 2>/dev/null' 2>&1 | tail -1)
if [ -z "$STARTED" ] || [ "$STARTED" = "null" ]; then
  echo "FAIL could not inspect worker container"
  FAIL=1
else
  START_EPOCH=$(date -d "$STARTED" +%s 2>/dev/null || echo 0)
  NOW_EPOCH=$(date +%s)
  AGE_MIN=$(( (NOW_EPOCH - START_EPOCH) / 60 ))
  echo "INFO worker started ${AGE_MIN} min ago ($STARTED)"
  if [ "$AGE_MIN" -gt 10 ]; then
    echo "FAIL worker predates this deploy (stale code risk) — recreate it: docker compose up -d --force-recreate worker"
    FAIL=1
  else
    echo "OK   worker is fresh"
  fi
fi

# 3. Worker booted cleanly (tsx loaded, queue listening).
if ssh -o ConnectTimeout=15 "$HOST" 'cd /root/guidebook-gen && docker compose logs worker --tail 5 2>/dev/null | grep -q "listening on"'; then
  echo "OK   worker boot line present"
else
  echo "FAIL worker boot line missing from recent logs"
  FAIL=1
fi

if [ "$FAIL" = "0" ]; then
  echo "== verify-deploy: PASS =="
else
  echo "== verify-deploy: FAIL =="
fi
exit "$FAIL"
