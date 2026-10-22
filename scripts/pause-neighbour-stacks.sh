#!/usr/bin/env bash
# Pause other stacks while a guidebook scan runs.
#
# A scan is the heaviest thing on a shared VPS (one browser, one tab, a full
# Elementor page). Freeing a few hundred megabytes of *other* services before
# a run lowers the odds of the renderer stalling mid-capture.
#
# It only ever touches containers that are explicitly allow-listed, never a
# guidebook-gen container, and it remembers exactly what it stopped so the
# resume is exact.
#
# Usage:
#   NEIGHBOUR_CONTAINERS="autoqc-staging-api-1 uptime-kuma-1" \
#     ./scripts/pause-neighbour-stacks.sh start --yes
#   ./scripts/pause-neighbour-stacks.sh stop
#
# Nothing runs by default: with no allow-list the script says so and exits.
set -uo pipefail

ACTION="${1:-}"
CONFIRM="${2:-}"
STATE_FILE="${PAUSE_STATE_FILE:-/tmp/guidebook-paused-containers.txt}"
ALLOW_LIST="${NEIGHBOUR_CONTAINERS:-}"

if [ -z "$ALLOW_LIST" ]; then
  echo "No NEIGHBOUR_CONTAINERS allow-list set; nothing to do."
  echo "Example: NEIGHBOUR_CONTAINERS=\"uptime-kuma-1\" $0 start --yes"
  exit 0
fi

case "$ACTION" in
  start)
    if [ "$CONFIRM" != "--yes" ]; then
      echo "About to pause: $ALLOW_LIST"
      echo "Re-run with 'start --yes' if that is correct."
      exit 1
    fi
    : > "$STATE_FILE"
    for name in $ALLOW_LIST; do
      case "$name" in
        guidebook-gen-*)
          echo "Refusing to pause $name (it belongs to this project)."
          continue
          ;;
      esac
      if ! docker inspect "$name" >/dev/null 2>&1; then
        echo "Skip $name (not on this host)."
        continue
      fi
      state="$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null)"
      if [ "$state" != "true" ]; then
        echo "Skip $name (already stopped)."
        continue
      fi
      if docker stop "$name" >/dev/null 2>&1; then
        echo "$name" >> "$STATE_FILE"
        echo "Paused $name."
      else
        echo "Could not pause $name."
      fi
    done
    echo "Paused $(wc -l < "$STATE_FILE" | tr -d ' ') container(s). Free memory now, then run the scan."
    ;;
  stop)
    if [ ! -f "$STATE_FILE" ]; then
      echo "Nothing was paused by this script."
      exit 0
    fi
    while read -r name; do
      [ -z "$name" ] && continue
      if docker start "$name" >/dev/null 2>&1; then
        echo "Resumed $name."
      else
        echo "Could not resume $name (check it manually)."
      fi
    done < "$STATE_FILE"
    rm -f "$STATE_FILE"
    echo "All paused containers resumed."
    ;;
  *)
    echo "Usage: $0 start --yes | $0 stop"
    exit 1
    ;;
esac
