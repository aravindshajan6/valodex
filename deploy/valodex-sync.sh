#!/bin/sh
# Trigger valodex's data sync endpoint. One line per run on stdout (journal).
#
# The secret is passed to curl on stdin (header file "-H @-"), never on the
# command line, so it does not show up in `ps` while the request is in flight.
#
# Exit codes: 0 ok (or a sync already running) | 2 secret rejected
#             3 container has no SYNC_SECRET | 4 no healthy backend
#             5 no response | 6 unexpected status
set -eu
URL=${VALODEX_SYNC_URL:-https://valodex.sapper.top/api/sync}
# The app skips when its stored manifest already matches upstream. --force re-runs the
# full upsert anyway (13k rows, ~7 s); the timer never forces.
FORCE=""; [ "${1:-}" = "--force" ] && { FORCE="?force=1"; URL="$URL$FORCE"; }
# Under systemd the EnvironmentFile provides it; a manual run reads the same file.
if [ -z "${SYNC_SECRET:-}" ]; then
  SYNC_SECRET=$(grep -m1 '^SYNC_SECRET=' /opt/valodex/.env 2>/dev/null | cut -d= -f2- || true)
fi
: "${SYNC_SECRET:?SYNC_SECRET is not set (looked in /opt/valodex/.env)}"
export SYNC_SECRET

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
attempt=0

while : ; do
  attempt=$((attempt + 1))
  code=$(printf 'Authorization: Bearer %s\n' "$SYNC_SECRET" \
    | curl -sS -m 180 -o "$tmp" -w '%{http_code}' -X POST -H @- "$URL" 2>/dev/null) || code=000
  body=$(head -c 300 "$tmp" 2>/dev/null || true)

  case "$code" in
    200|202|204)
      echo "$(date -Is) ok $code $(printf '%s' "$body" | tr -d '\n' | cut -c1-160)"
      exit 0 ;;
    409)
      echo "$(date -Is) ok 409 - a sync was already running"
      exit 0 ;;
    401)
      echo "$(date -Is) FAIL 401 - SYNC_SECRET rejected (server and caller disagree)" >&2
      exit 2 ;;
    503)
      case "$body" in
        *'SYNC_SECRET is not configured'*)
          echo "$(date -Is) FAIL 503 - the container has no SYNC_SECRET set" >&2
          exit 3 ;;
        *)
          # Traefik's own 503: no healthy backend, typical mid-deploy.
          echo "$(date -Is) retry $attempt - 503 from the proxy (no healthy backend yet)"
          [ "$attempt" -ge 3 ] && { echo "$(date -Is) FAIL 503 - still no healthy backend" >&2; exit 4; } ;;
      esac ;;
    000)
      echo "$(date -Is) retry $attempt - no response"
      [ "$attempt" -ge 3 ] && { echo "$(date -Is) FAIL - no response after $attempt attempts" >&2; exit 5; } ;;
    *)
      echo "$(date -Is) retry $attempt - HTTP $code $(printf '%s' "$body" | tr -d '\n' | cut -c1-120)"
      [ "$attempt" -ge 3 ] && { echo "$(date -Is) FAIL - unexpected status $code" >&2; exit 6; } ;;
  esac
  sleep 20
done
