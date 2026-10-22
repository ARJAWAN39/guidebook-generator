#!/usr/bin/env bash
# Pause other stacks while a guidebook scan runs.
#
# A scan is the heaviest thing on a shared VPS (one browser, one tab, a full
# Elementor page). Freeing memory from services we own lowers the odds of the
# renderer stalling mid-capture.
#
# Rules this script enforces:
#  - it only ever touches containers on the NEIGHBOUR_CONTAINERS allow-list
#  - it refuses containers that belong to another developer or to this
#    project, even if they are allow-listed by mistake
#  - it remembers exactly what it stopped, and brings it back itself after
#    a time limit, so a forgotten pause cannot take a service down for good
#
# Usage:
#   NEIGHBOUR_CONTAINERS="uptime-kuma" \
#     ./scripts/pause-neighbour-stacks.sh start --yes --ttl 90
#   ./scripts/pause-neighbour-stacks.sh stop
#
# Nothing runs by default: with no allow-list the script says so and exits.
set -uo pipefail

SCRIPT_PATH="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
STATE_FILE="${PAUSE_STATE_FILE:-/tmp/guidebook-paused-containers.tsv}"
ALLOW_LIST="${NEIGHBOUR_CONTAINERS:-}"
DEFAULT_TTL=90

# Containers we must never touch, whatever the allow-list says.
REFUSED_PREFIXES="autoqc guidebook-gen"

usage() {
  echo "Usage: $0 start [--yes] [--ttl MINUTES] [--dry-run] | $0 stop"
}

refused_name() {
  local name="$1"
  local prefix
  for prefix in $REFUSED_PREFIXES; do
    case "$name" in
      "$prefix"*) return 0 ;;
    esac
  done
  return 1
}

container_memory() {
  docker stats --no-stream --format "{{.MemUsage}}" "$1" 2>/dev/null | head -1
}

resume_all() {
  local auto="$1"
  if [ ! -f "$STATE_FILE" ]; then
    [ "$auto" = "auto" ] || echo "Nothing was paused by this script."
    return 0
  fi
  local resumed=0
  while IFS=$'\t' read -r name expiry pid; do
    [ -z "${name:-}" ] && continue
    if docker start "$name" >/dev/null 2>&1; then
      echo "Resumed $name."
      resumed=$((resumed + 1))
    else
      echo "Could not resume $name (check it manually)."
    fi
    # Cancel the scheduled self-resume, unless this run IS that resume.
    # Never signal our own process or its parent: a stray kill here would
    # take this script down before it could clean up.
    if [ "$auto" != "auto" ] && [ -n "${pid:-}" ] && [ "$pid" != "$$" ] && [ "$pid" != "$PPID" ]; then
      kill "$pid" >/dev/null 2>&1 && echo "Cancelled the scheduled resume for $name."
    fi
  done < "$STATE_FILE"
  rm -f "$STATE_FILE"
  [ "$auto" = "auto" ] || echo "Resumed ${resumed} container(s)."
}

case "${1:-}" in
  start)
    shift
    CONFIRM=""
    TTL="$DEFAULT_TTL"
    DRY_RUN=""
    while [ $# -gt 0 ]; do
      case "$1" in
        --yes) CONFIRM="yes" ;;
        --dry-run) DRY_RUN="yes" ;;
        --ttl)
          shift
          TTL="${1:-$DEFAULT_TTL}"
          ;;
        --ttl=*) TTL="${1#--ttl=}" ;;
        -h|--help) usage; exit 0 ;;
        *) echo "Unknown option: $1"; usage; exit 1 ;;
      esac
      shift
    done
    if ! [[ "$TTL" =~ ^[0-9]+$ ]] || [ "$TTL" -lt 1 ]; then
      echo "--ttl must be a positive number of minutes."
      exit 1
    fi
    if [ -z "$ALLOW_LIST" ]; then
      echo "No NEIGHBOUR_CONTAINERS allow-list set; nothing to do."
      echo 'Example: NEIGHBOUR_CONTAINERS="uptime-kuma" '"$SCRIPT_PATH"' start --yes'
      exit 0
    fi
    # Clean up anything a previous run left behind.
    if [ -f "$STATE_FILE" ]; then
      echo "A previous pause is still recorded; resuming it first."
      resume_all ""
    fi
    if [ -z "$CONFIRM" ]; then
      echo "About to pause: $ALLOW_LIST (auto-resume after ${TTL} minutes)"
      echo 'Re-run with "start --yes" if that is correct.'
      exit 1
    fi
    : > "$STATE_FILE"
    paused=0
    for name in $ALLOW_LIST; do
      if refused_name "$name"; then
        echo "Refusing to pause $name (not ours to stop)."
        continue
      fi
      if ! docker inspect "$name" >/dev/null 2>&1; then
        echo "Skip $name (not on this host)."
        continue
      fi
      state="$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null)"
      if [ "$state" != "true" ]; then
        echo "Skip $name (already stopped)."
        continue
      fi
      memory="$(container_memory "$name")"
      if [ -n "$DRY_RUN" ]; then
        echo "Would pause $name (memory ${memory:-unknown}); auto-resume in ${TTL} minutes."
        continue
      fi
      if docker stop "$name" >/dev/null 2>&1; then
        expiry=$(( $(date +%s) + TTL * 60 ))
        printf '%s\t%s\t%s\n' "$name" "$expiry" "" >> "$STATE_FILE"
        paused=$((paused + 1))
        echo "Paused $name (memory ${memory:-unknown})."
      else
        echo "Could not pause $name."
      fi
    done
    if [ -n "$DRY_RUN" ]; then
      rm -f "$STATE_FILE"
      echo "Dry run: nothing was changed."
      exit 0
    fi
    if [ "$paused" -gt 0 ]; then
      # Schedule the self-resume so a forgotten pause cannot last.
      nohup setsid bash -c "sleep $((TTL * 60)); $SCRIPT_PATH stop --auto" >/dev/null 2>&1 &
      resume_pid=$!
      # Fill in the resume PID next to each paused container.
      tmp_file="${STATE_FILE}.tmp"
      while IFS=$'\t' read -r name expiry pid; do
        printf '%s\t%s\t%s\n' "$name" "$expiry" "$resume_pid" >> "$tmp_file"
      done < "$STATE_FILE"
      mv "$tmp_file" "$STATE_FILE"
      echo "Paused ${paused} container(s); they come back automatically in ${TTL} minutes."
    else
      rm -f "$STATE_FILE"
      echo "Nothing was paused."
    fi
    ;;
  stop)
    # "--auto" marks the scheduled self-resume: it must not try to cancel
    # itself, and it cleans up quietly.
    auto_flag=""
    if [ "${2:-}" = "--auto" ]; then auto_flag="auto"; fi
    resume_all "$auto_flag"
    ;;
  -h|--help)
    usage
    ;;
  *)
    usage
    exit 1
    ;;
esac
