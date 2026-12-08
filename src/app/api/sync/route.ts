import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { runSync, type SyncResult } from "@/sync";

// postgres.js needs the Node runtime, and a sync must never be served from cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A cold full sync moves ~15 MB and takes well under a minute; give it headroom. */
export const maxDuration = 300;

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * Each sync step deletes a table and re-inserts it, so two overlapping runs can
 * delete rows the other has just written. Only one is allowed in flight.
 *
 * This guard is per-process, which covers the case that actually happens: a
 * scheduled run colliding with a manual one on a single-instance deployment.
 * Running more than one replica against the same database would need a Postgres
 * advisory lock instead.
 */
let inFlight: Promise<{ result: SyncResult; log: string[] }> | null = null;

function authorized(req: Request): boolean {
  const secret = process.env.SYNC_SECRET;
  if (!secret) return false;

  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : (req.headers.get("x-sync-secret") ?? "");
  // Compare bytes, not characters: timingSafeEqual throws on length mismatch, and a
  // non-ASCII secret has more bytes than it has characters.
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!process.env.SYNC_SECRET) {
    // Fail closed: an unset secret must not leave the endpoint open.
    return Response.json({ error: "SYNC_SECRET is not configured" }, { status: 503, headers: NO_STORE });
  }
  if (!authorized(req)) {
    return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }

  if (inFlight) {
    return Response.json({ error: "a sync is already running" }, { status: 409, headers: NO_STORE });
  }

  const params = new URL(req.url).searchParams;
  const force = params.get("force") === "1" || params.has("force");
  const only = params.get("only")?.split(",").filter(Boolean);

  const run = (async () => {
    const log: string[] = [];
    const result = await runSync({ force, only, log: (l) => log.push(l) });
    return { result, log };
  })();
  inFlight = run;

  try {
    const { result, log } = await run;

    // ISR pages hold data for an hour; a sync that changed anything should show up now.
    // This also re-generates the pages that were prerendered at build time, so the
    // served HTML converges on the runtime database rather than the build's snapshot.
    if (result.status === "synced") revalidatePath("/", "layout");

    return Response.json({ ...result, log }, { headers: NO_STORE });
  } catch (err) {
    console.error("[sync] failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "sync failed" }, { status: 500, headers: NO_STORE });
  } finally {
    inFlight = null;
  }
}

/** Most schedulers issue GET; the sync workflow POSTs. Both run the same handler. */
export const GET = handle;
export const POST = handle;
