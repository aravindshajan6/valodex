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

Three files in [`deploy/`](../deploy), kept byte-identical to what is installed:

| file | installed as | role |
|---|---|---|
| `valodex-sync.sh` | `/usr/local/bin/valodex-sync` | makes the authenticated call, one log line per run |
| `valodex-sync.service` | `/etc/systemd/system/` | one-shot; `EnvironmentFile=/opt/valodex/.env` |
| `valodex-sync.timer` | `/etc/systemd/system/` | `00,06,12,18:17:00`, `Persistent=true` |

`OnCalendar` is evaluated in the **host timezone**. The server runs IST, so those four runs
are 18:47 / 00:47 / 06:47 / 12:47 UTC. `Persistent=true` means a run missed while the box
was down happens once it is back.

**Install.** The repo is not checked out on the server — `/opt/valodex` holds only the
compose file and `.env` — so copy the three files up, then install them:

```bash
scp deploy/valodex-sync.* <server>:/tmp/
ssh <server> '
  sudo install -m 0755 /tmp/valodex-sync.sh /usr/local/bin/valodex-sync
  sudo install -m 0644 /tmp/valodex-sync.service /tmp/valodex-sync.timer /etc/systemd/system/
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
