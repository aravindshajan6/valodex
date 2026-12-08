# Data notes

Everything comes from [valorant-api.com](https://valorant-api.com) — the game's own content
catalogue. **It has no player, match, rank or leaderboard data**; player-facing stats would
need Riot's production API or an unofficial service.

## Keeping it fresh

Riot ships a patch every few weeks; without a re-sync the site silently serves stale data.

Valodex has **two** paths for data, and they are refreshed differently:

1. **Build-time snapshot.** CI runs `npm run sync` against a throwaway Postgres on the
   runner, then `npm run build` prerenders the pages that have `generateStaticParams`
   (agents, weapons, maps, bundles). That HTML ships inside the image.
2. **The runtime database.** The container reads a persistent Postgres via `DATABASE_URL`.
   Everything else — on-demand skin pages, and every ISR revalidation — comes from there.

So a code deploy alone refreshes (1) but leaves (2) at whatever was last synced into it.
Syncing the runtime database is what actually keeps the live site current, and it also
re-generates the prerendered pages, which converges the two.

**By hand:** `npm run sync` (version-gated on the upstream `manifestId`, so it is a no-op
when nothing changed; `-- --force` to re-run anyway, `-- --only=weapons,maps` for a subset).
~15 MB, about 7 seconds.

**On a schedule:** `GET|POST /api/sync`, guarded by `SYNC_SECRET`. It runs the same
`runSync()` the CLI does, then calls `revalidatePath("/", "layout")` so ISR pages pick the
new data up immediately instead of waiting out their hour.

```bash
curl -H "Authorization: Bearer $SYNC_SECRET" https://<host>/api/sync
# ?force=1             re-run even when the manifest is unchanged
# ?only=maps,weapons   partial re-run (skips the manifest bookkeeping)
```

Responses: `200` with the step table, `409` if a sync is already in flight, `401` on a bad
token, `503` when `SYNC_SECRET` is unset. The endpoint **fails closed** — while the secret
is missing it refuses to run at all rather than leaving itself open.

### The scheduler

A **systemd timer on the server** drives the refresh. It costs nothing, keeps running when
the repo goes quiet (GitHub disables scheduled workflows after 60 days of inactivity), and
reads the token from the same `/opt/valodex/.env` that compose already feeds the container —
so there is only ever one copy of it on the box.

Five files in [`deploy/`](../deploy), kept byte-identical to what is installed:

| file | installed as | role |
|---|---|---|
| `valodex-sync.sh` | `/usr/local/bin/valodex-sync` | makes the authenticated call, one log line per run |
| `valodex-sync.service` | `/etc/systemd/system/` | one-shot; `EnvironmentFile=/opt/valodex/.env` |
| `valodex-sync.timer` | `/etc/systemd/system/` | `06:17:00` daily, `Persistent=true` |
| `valodex-alert.sh` | `/usr/local/bin/valodex-alert` | posts a failure to Telegram |
| `valodex-alert@.service` | `/etc/systemd/system/` | templated; `OnFailure=` target for any unit |

`OnCalendar` is evaluated in the **host timezone**. The server runs IST, so the daily run is
00:47 UTC. `Persistent=true` means a run missed while the box was down happens once it is
back. Riot ships a patch every few weeks and the endpoint skips when the upstream manifest
has not moved, so once a day is ample; add more `OnCalendar=` lines if you want it tighter.

**Install.** The repo is not checked out on the server — `/opt/valodex` holds only the
compose file and `.env` — so copy the files up, then install them:

```bash
scp deploy/valodex-sync.* deploy/valodex-alert.sh 'deploy/valodex-alert@.service' <server>:/tmp/
ssh <server> '
  sudo install -m 0755 /tmp/valodex-sync.sh  /usr/local/bin/valodex-sync
  sudo install -m 0755 /tmp/valodex-alert.sh /usr/local/bin/valodex-alert
  sudo install -m 0644 /tmp/valodex-sync.service /tmp/valodex-sync.timer \
                       "/tmp/valodex-alert@.service" /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl enable --now valodex-sync.timer'
```

**Check it.**

```bash
sudo systemctl start valodex-sync          # run once, now
journalctl -u valodex-sync -n 20 --no-pager
systemctl list-timers valodex-sync.timer   # when it next fires
```

A healthy run logs `… ok 200 {"status":"synced"…}`, or `{"status":"skipped"}` when the
upstream manifest has not moved — both exit 0. The script distinguishes failures so a
monitor can tell them apart:

| exit | meaning |
|---:|---|
| 0 | synced, skipped, or `409` (a sync was already running) |
| 2 | `401` — the caller's token and the container's disagree |
| 3 | `503` whose body says `SYNC_SECRET is not configured` — the container is failing closed |
| 4 | `503` from Traefik — no healthy backend after 3 tries (typically mid-deploy) |
| 5 | no response at all after 3 tries |
| 6 | some other unexpected status |

Telling the two `503`s apart matters: one is permanent and one is not. Anything retryable
gets three attempts, 20s apart.

### When it fails, you hear about it

A sync that quietly stops working is the whole problem this section exists to solve, so
`valodex-sync.service` carries:

```ini
[Unit]
OnFailure=valodex-alert@%N.service
```

systemd expands `%N` to the failing unit's name with the type suffix removed, so the
instance reads `valodex-alert@valodex-sync.service`. (`%n`, the more commonly quoted
specifier, keeps the suffix and yields a doubled `valodex-sync.service.service` — valid, but
confusing in `journalctl`.) One templated unit covers anything you point at it: add the same
line to another service and it alerts for that too, no new files. The script normalises
whatever name it is handed, so `%n`, `%N` and a hand-typed `valodex-sync` all behave the
same. `valodex-alert` reads `TG_TOKEN` and `TG_CHAT` from `/opt/valodex/.env` (the same two
names the build workflow uses as repo secrets) and sends the unit name, the host, the exit
code, a plain-English reading of it from the table above, and the last twelve journal lines.

Two deliberate choices:

- **It always exits 0.** An alerter that fails turns one failure into two and still tells
  nobody, so problems go to the journal instead. A missing token logs a line and stops; it
  does not mask the original failure.
- **It tells a test from a failure.** Started by hand the watched unit is usually fine, and
  shouting FAILED at a healthy unit is how you teach someone to ignore these messages. Only
  `Result=success` (or none yet) is treated as a test; any other result — including one the
  script has never heard of, like `oom-kill` — still reads as a failure, since mislabelling a
  real failure as a test is the worse mistake.
- **It does not trust curl's exit code.** `curl` returns 0 on an HTTP 400, so a rejected
  message — wrong chat id, revoked token — would otherwise be logged as `alerted` and
  believed. The status *and* Telegram's own `{"ok":...}` are both checked, and a refusal is
  logged with Telegram's description of it.
- **Nothing sensitive reaches the command line.** The token goes to curl in a config file on
  stdin and the message body via `--data-urlencode text@file`, so neither shows up in `ps`
  mid-request — and the log text needs no shell quoting or JSON escaping, which is what
  usually breaks these scripts the first time a log line contains a quote or a `%`.

Test it without breaking anything:

```bash
# 1. the alert path itself — sends a real message about the last sync run.
#    If the unit is healthy this arrives as "🔎 … test alert", not "🚨 … FAILED":
#    the alerter reads the unit's Result and only cries wolf when there is one.
sudo systemctl start valodex-alert@valodex-sync.service
journalctl -u valodex-alert@valodex-sync.service -n 10 --no-pager

# 2. confirm the sync unit is actually wired to it
systemctl show -p OnFailure valodex-sync.service
#   -> OnFailure=valodex-alert@valodex-sync.service

# 3. the trigger end to end, against a throwaway unit that just fails.
#    NOTE: %n is NOT expanded in transient properties, so name the instance.
sudo systemd-run --unit=valodex-alert-test \
  --property='OnFailure=valodex-alert@valodex-alert-test.service' /bin/false
journalctl -u valodex-alert-test.service -n 10 --no-pager   # "Triggering OnFailure="
sudo systemctl reset-failed valodex-alert-test.service
```

If no message arrives, check `TG_TOKEN`/`TG_CHAT` are in `/opt/valodex/.env` and that the
chat id is the one the bot can post to (a group id starts with `-100`).

**Verifying the token.** Valodex publishes no port; it is reachable only through Traefik.
So test over public HTTPS, not `localhost:3000`:

```bash
curl -i https://valodex.sapper.top/api/sync
```

`401` means the secret is set and the endpoint is guarded — the healthy answer to an
unauthenticated request. `503` means it is unset and the sync is a no-op.

### Manual refresh without SSH

[`.github/workflows/valodex-sync.yml`](../.github/workflows/valodex-sync.yml) is the same
call behind a `workflow_dispatch` button, with `force` / `only` inputs. It is deliberately
**not** scheduled — the timer owns that — so it burns Actions minutes only when clicked. It
needs the repo secret `SYNC_SECRET` to hold the same value as the server's, and writes a
step summary of what changed.

Useful for forcing a re-sync from a phone, re-running one step after a schema change, or
checking the endpoint from outside the server.

Note this project is **not** deployed on Vercel (CI builds an image and pushes it to GHCR),
so Vercel Cron is not an option here — a `vercel.json` cron would never fire.

A sync is a full replace per step, each in its own transaction, so a mid-run failure leaves
every table it did not reach untouched. Overlapping runs are rejected with a `409` rather
than allowed to delete each other's rows.

## Shape

- **Localisation.** Every string arrives as an 18-locale object via `?language=all`, stored as `jsonb`.
- **`raw` column.** Every table keeps the untouched upstream record, so new API fields are never lost.
- **Enums** are normalised to kebab-case at sync time (`EWallPenetrationDisplayType::Medium` → `medium`).
- **Colours** are RGBA hex without `#` (`"6ae2afff"`). Convert via `@/lib/color`.
- **Media** is hotlinked from `media.valorant-api.com` (CORS open, 14-day cache). Skin videos
  are served from `valorant.dyn.riotcdn.net` — a different host, which matters if a CSP is added.

## Quirks worth knowing

- **Flat skin endpoints carry no parent id.** `/weapons/skins` doesn't say which weapon a skin
  belongs to, so the sync walks `weapons → skins → chromas/levels` to derive the foreign keys.
- **Skin slugs are only unique per weapon**, hence the `/skins/[weapon]/[slug]` route.
- **Bundles have no item list.** Contents are derived by matching a bundle to its theme via a
  stable key in `raw.assetPath` (`StorefrontItem_<Key>` ↔ `Theme_<Key>_PrimaryAsset`), falling
  back to a name match. The name alone is ambiguous — there are three distinct "Reaver" themes.
- **Not every map has usable callouts.** 16 of 26 maps have any; District, Drift and Kasbah (TDM)
  have callouts but an all-zero minimap transform, so their pins would collapse to one point —
  those pages show a grouped list instead of the 3D board.
- **The minimap transform swaps axes:** `u = y·xMultiplier + xScalarToAdd`,
  `v = x·yMultiplier + yScalarToAdd`. Verified against Ascent's real minimap; no flip needed.
- **`listViewIconTall` is landscape** 960×540 art, despite the name.
- **Buy-menu grid positions are unreliable** — Ghost and Bandit both report `0,3`; Shorty and
  Bucky report none. The weapons page groups by shop category and orders by cost instead.
- **Melee has no `weaponStats`**, so every stat field is nullable.
- **Competitive tiers** ship five historical sets; the highest `order` is the live ladder.
  Each set includes `unranked` and an `invalid` placeholder row that should be filtered out.

## TTK model

Implemented in `src/lib/ttk.ts`. 100 HP plus an armor pool: light 25, heavy 50, regen 25.

Absorption is **per armor type**, quoted from the game's own `gear` records:

| armor | absorbs | pool |
|---|---|---|
| Light Armor | 66% of each hit | breaks after 25 damage absorbed |
| Heavy Armor | 66% of each hit | breaks after 50 damage absorbed |
| Regen Shield | **100%** of each hit | 50 regeneration pool across the round |

Each hit: `toArmor = min(armor, damage × absorb)`, the remainder goes to health.

Worth knowing: the absorption **rate does not change shots-to-kill or TTK**. The armor pool
always empties before health reaches 0, so the damage a kill requires is `100 + pool`
whatever the rate — the rate only changes the per-shot split shown in the shot log. Regen and
light therefore kill in the same number of shots, and differ only in how the first hit or two
are divided between shield and health. (The API gives the absorption and the regeneration
pool but not the instantaneous shield value; 25 is the in-game figure, and regeneration is
ignored inside a single burst.)

No rounding inside the simulation — the game tracks fractional damage and only rounds for
display. `TTK = (shots − 1) / fireRate`, so a one-shot kill is 0 ms. Shotguns assume every
pellet lands. Spin-up weapons (Odin, Ares) use their base fire rate, with a note in the UI.
