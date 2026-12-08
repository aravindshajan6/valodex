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

# %N drops the ".service" suffix, %n keeps it, and a human may type either.
# An older install using %n also yields a doubled "…service.service", so strip
# repeats: normalise to a bare name for matching and a full one for display.
# Any of those forms must still produce the same message and the same hints.
unit=${1:-unknown}
while [ "$unit" != "${unit%.service}" ]; do unit=${unit%.service}; done
unit_full="$unit.service"
host=$(uname -n 2>/dev/null || echo "?")

note() { echo "$(date -Is) valodex-alert: $*"; }

# Under systemd the EnvironmentFile supplies these; a manual run reads the same
# file the deploy uses. Same two names as the repo's CI secrets.
[ -n "${TG_TOKEN:-}" ] || TG_TOKEN=$(grep -m1 '^TG_TOKEN=' /opt/valodex/.env 2>/dev/null | cut -d= -f2- || true)
[ -n "${TG_CHAT:-}" ] || TG_CHAT=$(grep -m1 '^TG_CHAT=' /opt/valodex/.env 2>/dev/null | cut -d= -f2- || true)

if [ -z "${TG_TOKEN:-}" ] || [ -z "${TG_CHAT:-}" ]; then
  note "TG_TOKEN or TG_CHAT is unset - cannot alert for $unit_full (set both in /opt/valodex/.env)"
  exit 0
fi

result=$(systemctl show -p Result --value "$unit_full" 2>/dev/null || true)
code=$(systemctl show -p ExecMainStatus --value "$unit_full" 2>/dev/null || true)

# Started by hand (`systemctl start valodex-alert@…`) the watched unit is
# usually fine, and shouting FAILED at a healthy unit is how you teach someone
# to ignore these messages. Only "success" and "no result yet" are treated as a
# manual check: anything else — including a Result this script has never heard
# of — still reads as a failure, because mislabelling a real failure as a test
# is the far worse mistake.
case "${result:-}" in
  success|"") kind="test" ;;
  *)          kind="failure" ;;
esac

# valodex-sync's exit codes are documented in valodex-sync.sh; translating them
# here is the difference between a useful phone notification and a shrug.
hint=""
case "$unit:$kind" in
  valodex-sync:failure)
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
  if [ "$kind" = "failure" ]; then
    printf '\360\237\232\250 %s FAILED on %s\n' "$unit_full" "$host"
    printf 'result=%s exit=%s\n' "${result:-?}" "${code:-?}"
  else
    # \360\237\224\216 = magnifying glass; deliberately not the siren, so a test
    # is distinguishable from a real alert at a glance on a phone.
    printf '\360\237\224\216 %s - test alert from %s\n' "$unit_full" "$host"
    printf 'the unit is currently fine (result=%s exit=%s)\n' "${result:-none yet}" "${code:-?}"
  fi
  [ -n "$hint" ] && printf '\n%s\n' "$hint"
  printf '\nLast log lines:\n'
  journalctl -u "$unit_full" -n 12 --no-pager -o cat 2>/dev/null | tail -c 2500 || echo "(journal unavailable)"
} > "$msg" 2>/dev/null || true

# `--config -` keeps the token off the command line; the heredoc is stdin, and
# the message comes from a file, so the two never collide.
#
# curl exits 0 on an HTTP 400, so its exit code alone would call a rejected
# message a success - exactly the silent failure this script exists to prevent.
# Check the status AND Telegram's own {"ok":...} before claiming anything.
reply=$(mktemp) || { note "mktemp failed"; exit 0; }
trap 'rm -f "$msg" "$reply"' EXIT

status=$(curl -sS -m 30 -o "$reply" -w '%{http_code}' --config - <<CFG
url = "https://api.telegram.org/bot${TG_TOKEN}/sendMessage"
data-urlencode = "chat_id=${TG_CHAT}"
data-urlencode = "text@${msg}"
CFG
) || status=000

body=$(tr -d '\n' < "$reply" 2>/dev/null | head -c 300)
case "$status" in
  200)
    case "$body" in
      *'"ok":true'*) note "$kind alert sent for $unit_full (result=${result:-?} exit=${code:-?})" ;;
      *) note "Telegram accepted the request but rejected the message: $body" ;;
    esac ;;
  000) note "could not reach Telegram to alert for $unit_full" ;;
  *)   note "Telegram refused the alert for $unit_full (HTTP $status): $body" ;;
esac

exit 0
