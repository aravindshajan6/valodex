#!/bin/sh
# Telegram alert for a failed systemd unit. Wired up by, in the failing unit:
#
#     [Unit]
#     OnFailure=valodex-alert@%n.service
#
# systemd expands %n to the full unit name, which arrives here as $1.
#
# Nothing sensitive reaches the command line: the bot token goes to curl in a
# config file on stdin, and the message body is read from a file with
# `--data-urlencode name@file`, so neither is visible in `ps` mid-request and
# the message needs no shell quoting or JSON escaping.
#
# This script always exits 0. An alerter that fails is worse than useless — it
# turns one failure into two journal entries and tells nobody. Problems are
# reported to the journal and swallowed.
set -u

unit=${1:-unknown.service}
host=$(uname -n 2>/dev/null || echo "?")

note() { echo "$(date -Is) valodex-alert: $*"; }

# Under systemd the EnvironmentFile supplies these; a manual run reads the same
# file the deploy uses. Same two names as the repo's CI secrets.
[ -n "${TG_TOKEN:-}" ] || TG_TOKEN=$(grep -m1 '^TG_TOKEN=' /opt/valodex/.env 2>/dev/null | cut -d= -f2- || true)
[ -n "${TG_CHAT:-}" ] || TG_CHAT=$(grep -m1 '^TG_CHAT=' /opt/valodex/.env 2>/dev/null | cut -d= -f2- || true)

if [ -z "${TG_TOKEN:-}" ] || [ -z "${TG_CHAT:-}" ]; then
  note "TG_TOKEN or TG_CHAT is unset - cannot alert for $unit (set both in /opt/valodex/.env)"
  exit 0
fi

result=$(systemctl show -p Result --value "$unit" 2>/dev/null || true)
code=$(systemctl show -p ExecMainStatus --value "$unit" 2>/dev/null || true)

# valodex-sync's exit codes are documented in valodex-sync.sh; translating them
# here is the difference between a useful phone notification and a shrug.
hint=""
case "$unit" in
  valodex-sync.service)
    case "$code" in
      2) hint="SYNC_SECRET rejected - the server and the caller disagree" ;;
      3) hint="the container has no SYNC_SECRET set, so it is failing closed" ;;
      4) hint="no healthy backend behind Traefik - a deploy may be stuck" ;;
      5) hint="no response from the site at all" ;;
      6) hint="unexpected HTTP status from /api/sync" ;;
    esac ;;
esac

umask 077
msg=$(mktemp) || { note "mktemp failed"; exit 0; }
trap 'rm -f "$msg"' EXIT

{
  printf '\360\237\232\250 %s FAILED on %s\n' "$unit" "$host"
  printf 'result=%s exit=%s\n' "${result:-?}" "${code:-?}"
  [ -n "$hint" ] && printf '\n%s\n' "$hint"
  printf '\nLast log lines:\n'
  journalctl -u "$unit" -n 12 --no-pager -o cat 2>/dev/null | tail -c 2500 || echo "(journal unavailable)"
} > "$msg" 2>/dev/null || true

# `--config -` keeps the token off the command line; the heredoc is stdin, and
# the message comes from a file, so the two never collide.
if curl -sS -m 30 --config - <<CFG >/dev/null
url = "https://api.telegram.org/bot${TG_TOKEN}/sendMessage"
data-urlencode = "chat_id=${TG_CHAT}"
data-urlencode = "text@${msg}"
CFG
then
  note "alerted for $unit (result=${result:-?} exit=${code:-?})"
else
  note "could not reach Telegram to alert for $unit"
fi

exit 0
