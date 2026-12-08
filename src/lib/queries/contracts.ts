import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import {
  agents,
  buddies,
  buddyLevels,
  contentTiers,
  contracts,
  currencies,
  events,
  flex,
  playerCards,
  playerTitles,
  seasons,
  sprays,
  weaponSkinLevels,
  weaponSkins,
  weapons,
  type ContractChapter,
  type ContractReward,
} from "@/db/schema";
import { t, type Localized } from "@/lib/i18n";
import { slugify } from "@/lib/slug";

/**
 * Contracts are the game's reward tracks: battlepasses (`Season`), agent
 * recruitment ladders (`Agent`) and event passes (`Event`).
 *
 * The API gives each level a reward as a bare `{ type, uuid }`, with no payload.
 * Every one of those uuids points at something we already sync, so this module's
 * job is the join: gather the uuids by type, batch-fetch them from the seven
 * tables they live in, and hand back chapters whose rewards carry a name, an
 * icon and — where a page exists for it — a link.
 */

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

export type ContractKind = "season" | "agent" | "event" | "other";
/** `relationType` is stored verbatim from the API, hence the capitalised keys. */
const CONTRACT_KIND: Record<string, ContractKind> = { Season: "season", Agent: "agent", Event: "event" };
const kindOf = (relationType: string | null) => CONTRACT_KIND[relationType ?? ""] ?? "other";

export type RewardKind = "spray" | "card" | "title" | "currency" | "skin" | "buddy" | "totem" | "unknown";
const REWARD_KIND: Record<string, RewardKind> = {
  Spray: "spray",
  PlayerCard: "card",
  Title: "title",
  Currency: "currency",
  EquippableSkinLevel: "skin",
  EquippableCharmLevel: "buddy",
  Totem: "totem",
};

export const REWARD_KINDS: RewardKind[] = ["skin", "card", "spray", "buddy", "title", "currency", "totem"];
const emptyByKind = (): Record<RewardKind, number> =>
  ({ skin: 0, card: 0, spray: 0, buddy: 0, title: 0, currency: 0, totem: 0, unknown: 0 });

// ---------------------------------------------------------------------------
// Shapes handed to components (plain + serialisable)
// ---------------------------------------------------------------------------

/** The thing a reward points at, once looked up. */
export type RewardItem = {
  kind: RewardKind;
  name: string;
  icon: string | null;
  /** Deep link, when the target already has a page of its own. */
  href: string | null;
  /** One extra line of context — the weapon and tier for a skin, the text of a title. */
  detail: string | null;
};

export type ResolvedReward = RewardItem & {
  type: string;
  uuid: string;
  amount: number;
  highlighted: boolean;
};

export type ResolvedLevel = {
  /** 1-based position within the whole track, not the chapter. */
  index: number;
  xp: number;
  vpCost: number;
  doughCost: number;
  reward: ResolvedReward;
};

export type ResolvedChapter = {
  /** 1-based. */
  index: number;
  isEpilogue: boolean;
  levels: ResolvedLevel[];
  freeRewards: ResolvedReward[];
};

export type ContractRelation = { label: string; href: string | null };

/**
 * The API writes `premiumVpCost: -1` on the 48 contracts that have no paid
 * track at all (every agent and event contract, plus "PLAY TO UNLOCK AGENTS").
 * Treat that as "no premium tier" rather than rendering a negative price.
 */
const premiumCost = (raw: number | null) => (raw != null && raw > 0 ? raw : null);

export type ContractSummary = {
  uuid: string;
  slug: string;
  name: string;
  icon: string | null;
  kind: ContractKind;
  relation: ContractRelation | null;
  premiumVpCost: number | null;
  levels: number;
  rewards: number;
  totalXp: number;
  byKind: Record<RewardKind, number>;
  /** A few reward icons for the card's preview strip, weapon skins first. */
  preview: Array<{ uuid: string; icon: string; kind: RewardKind }>;
};

export type ContractDetail = Omit<ContractSummary, "preview"> & {
  chapters: ResolvedChapter[];
};

// ---------------------------------------------------------------------------
// Slugs
// ---------------------------------------------------------------------------

/**
 * `contracts` has no slug column. All 88 display names slugify uniquely, so the
 * slug is derived rather than stored — which also means no migration is needed
 * to ship this. Sorted by uuid so that if a future patch ever does introduce a
 * collision, the `-2` suffix lands on the same row on every request and existing
 * URLs keep working.
 */
function withSlugs<T extends { uuid: string; displayName: Localized | null }>(rows: T[]): Array<T & { slug: string }> {
  const seen = new Map<string, number>();
  return [...rows]
    .sort((a, b) => a.uuid.localeCompare(b.uuid))
    .map((row) => {
      const base = slugify(t(row.displayName));
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { ...row, slug: n === 1 ? base : `${base}-${n}` };
    });
}

// ---------------------------------------------------------------------------
// Reward resolution
// ---------------------------------------------------------------------------

const key = (type: string, uuid: string) => `${type}:${uuid}`;

/** Flatten every reward a contract hands out, levels and free rewards alike. */
function allRewards(chapters: ContractChapter[]): ContractReward[] {
  const out: ContractReward[] = [];
  for (const ch of chapters ?? []) {
    for (const lv of ch.levels ?? []) if (lv?.reward) out.push(lv.reward);
    for (const fr of ch.freeRewards ?? []) if (fr) out.push(fr);
  }
  return out;
}

/**
 * Look up every reward in one batch per type. Returns `type:uuid -> item`;
 * anything that fails to resolve is simply absent, and the caller falls back to
 * a placeholder rather than dropping the level.
 */
async function resolveRewardItems(rewards: ContractReward[]): Promise<Map<string, RewardItem>> {
  const byType = new Map<string, Set<string>>();
  for (const r of rewards) {
    const set = byType.get(r.type) ?? new Set<string>();
    set.add(r.uuid);
    byType.set(r.type, set);
  }
  const ids = (type: string) => [...(byType.get(type) ?? [])];
  const out = new Map<string, RewardItem>();

  const sprayIds = ids("Spray");
  const cardIds = ids("PlayerCard");
  const titleIds = ids("Title");
  const currencyIds = ids("Currency");
  const skinLevelIds = ids("EquippableSkinLevel");
  const charmIds = ids("EquippableCharmLevel");
  const totemIds = ids("Totem");

  const [sprayRows, cardRows, titleRows, currencyRows, skinRows, charmRows, totemRows] = await Promise.all([
    sprayIds.length
      ? db
          .select({ uuid: sprays.uuid, displayName: sprays.displayName, icon: sprays.displayIcon, full: sprays.fullTransparentIcon })
          .from(sprays)
          .where(inArray(sprays.uuid, sprayIds))
      : [],
    cardIds.length
      ? db
          .select({ uuid: playerCards.uuid, displayName: playerCards.displayName, icon: playerCards.displayIcon, small: playerCards.smallArt })
          .from(playerCards)
          .where(inArray(playerCards.uuid, cardIds))
      : [],
    titleIds.length
      ? db
          .select({ uuid: playerTitles.uuid, displayName: playerTitles.displayName, titleText: playerTitles.titleText })
          .from(playerTitles)
          .where(inArray(playerTitles.uuid, titleIds))
      : [],
    currencyIds.length
      ? db
          .select({ uuid: currencies.uuid, displayName: currencies.displayName, icon: currencies.displayIcon, large: currencies.largeIcon })
          .from(currencies)
          .where(inArray(currencies.uuid, currencyIds))
      : [],
    // A skin-level reward is most usefully shown as the skin it belongs to.
    skinLevelIds.length
      ? db
          .select({
            uuid: weaponSkinLevels.uuid,
            levelIcon: weaponSkinLevels.displayIcon,
            skinName: weaponSkins.displayName,
            skinSlug: weaponSkins.slug,
            skinIcon: weaponSkins.displayIcon,
            weaponName: weapons.displayName,
            weaponSlug: weapons.slug,
            tier: contentTiers.devName,
          })
          .from(weaponSkinLevels)
          .innerJoin(weaponSkins, eq(weaponSkinLevels.skinUuid, weaponSkins.uuid))
          .innerJoin(weapons, eq(weaponSkins.weaponUuid, weapons.uuid))
          .leftJoin(contentTiers, eq(weaponSkins.contentTierUuid, contentTiers.uuid))
          .where(inArray(weaponSkinLevels.uuid, skinLevelIds))
      : [],
    charmIds.length
      ? db
          .select({
            uuid: buddyLevels.uuid,
            levelIcon: buddyLevels.displayIcon,
            buddyName: buddies.displayName,
            buddyIcon: buddies.displayIcon,
          })
          .from(buddyLevels)
          .innerJoin(buddies, eq(buddyLevels.buddyUuid, buddies.uuid))
          .where(inArray(buddyLevels.uuid, charmIds))
      : [],
    totemIds.length
      ? db.select({ uuid: flex.uuid, displayName: flex.displayName, icon: flex.displayIcon }).from(flex).where(inArray(flex.uuid, totemIds))
      : [],
  ]);

  for (const r of sprayRows) {
    out.set(key("Spray", r.uuid), { kind: "spray", name: t(r.displayName), icon: r.full ?? r.icon, href: null, detail: null });
  }
  for (const r of cardRows) {
    out.set(key("PlayerCard", r.uuid), { kind: "card", name: t(r.displayName), icon: r.icon ?? r.small, href: null, detail: null });
  }
  for (const r of titleRows) {
    const text = t(r.titleText);
    out.set(key("Title", r.uuid), {
      kind: "title",
      name: t(r.displayName) || text || "Title",
      icon: null,
      href: null,
      detail: text ? `“${text}”` : null,
    });
  }
  for (const r of currencyRows) {
    out.set(key("Currency", r.uuid), { kind: "currency", name: t(r.displayName), icon: r.icon ?? r.large, href: null, detail: null });
  }
  for (const r of skinRows) {
    const weaponName = t(r.weaponName);
    out.set(key("EquippableSkinLevel", r.uuid), {
      kind: "skin",
      name: t(r.skinName),
      icon: r.skinIcon ?? r.levelIcon,
      href: `/skins/${r.weaponSlug}/${r.skinSlug}`,
      detail: [weaponName, r.tier].filter(Boolean).join(" · ") || null,
    });
  }
  for (const r of charmRows) {
    out.set(key("EquippableCharmLevel", r.uuid), {
      kind: "buddy",
      name: t(r.buddyName),
      icon: r.levelIcon ?? r.buddyIcon,
      href: null,
      detail: "Gun buddy",
    });
  }
  for (const r of totemRows) {
    out.set(key("Totem", r.uuid), { kind: "totem", name: t(r.displayName), icon: r.icon, href: null, detail: null });
  }

  return out;
}

function toResolved(reward: ContractReward, items: Map<string, RewardItem>): ResolvedReward {
  const item = items.get(key(reward.type, reward.uuid));
  return {
    type: reward.type,
    uuid: reward.uuid,
    amount: reward.amount ?? 1,
    highlighted: Boolean(reward.isHighlighted),
    kind: item?.kind ?? REWARD_KIND[reward.type] ?? "unknown",
    name: item?.name || reward.type.replace(/([a-z])([A-Z])/g, "$1 $2"),
    icon: item?.icon ?? null,
    href: item?.href ?? null,
    detail: item?.detail ?? null,
  };
}

/**
 * Chapters with every reward looked up. Level numbering is cumulative across the
 * whole track, not per chapter, because that is how the game labels it.
 */
function resolveChapters(chapters: ContractChapter[], items: Map<string, RewardItem>): ResolvedChapter[] {
  let running = 0;
  return (chapters ?? []).map((ch, i) => ({
    index: i + 1,
    isEpilogue: Boolean(ch.isEpilogue),
    levels: (ch.levels ?? []).map((lv) => {
      running += 1;
      return {
        index: running,
        xp: lv?.xp ?? 0,
        vpCost: lv?.vpCost ?? 0,
        doughCost: lv?.doughCost ?? 0,
        reward: toResolved(lv.reward, items),
      };
    }),
    freeRewards: (ch.freeRewards ?? []).map((fr) => toResolved(fr, items)),
  }));
}

// ---------------------------------------------------------------------------
// Relations (what a contract hangs off)
// ---------------------------------------------------------------------------

type RelationRow = { uuid: string; relationType: string | null; relationUuid: string | null };

/** `contractUuid -> relation`, resolving agents to their own page and seasons/events to a label. */
async function resolveRelations(rows: RelationRow[]): Promise<Map<string, ContractRelation>> {
  const pick = (kind: ContractKind) =>
    rows.filter((r) => kindOf(r.relationType) === kind).map((r) => r.relationUuid).filter((v): v is string => Boolean(v));
  const agentIds = pick("agent");
  const seasonIds = pick("season");
  const eventIds = pick("event");

  const [agentRows, seasonRows, eventRows] = await Promise.all([
    agentIds.length
      ? db.select({ uuid: agents.uuid, slug: agents.slug, displayName: agents.displayName }).from(agents).where(inArray(agents.uuid, agentIds))
      : [],
    seasonIds.length
      ? db.select({ uuid: seasons.uuid, displayName: seasons.displayName }).from(seasons).where(inArray(seasons.uuid, seasonIds))
      : [],
    eventIds.length
      ? db.select({ uuid: events.uuid, displayName: events.displayName }).from(events).where(inArray(events.uuid, eventIds))
      : [],
  ]);

  const agentBy = new Map(agentRows.map((r) => [r.uuid, r]));
  const seasonBy = new Map(seasonRows.map((r) => [r.uuid, r]));
  const eventBy = new Map(eventRows.map((r) => [r.uuid, r]));

  const out = new Map<string, ContractRelation>();
  for (const r of rows) {
    if (!r.relationUuid) continue;
    const kind = kindOf(r.relationType);
    if (kind === "agent") {
      const a = agentBy.get(r.relationUuid);
      if (a) out.set(r.uuid, { label: t(a.displayName), href: `/agents/${a.slug}` });
    } else if (kind === "season") {
      const s = seasonBy.get(r.relationUuid);
      if (s) out.set(r.uuid, { label: t(s.displayName), href: "/seasons" });
    } else if (kind === "event") {
      const e = eventBy.get(r.relationUuid);
      if (e) out.set(r.uuid, { label: t(e.displayName), href: null });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public queries
// ---------------------------------------------------------------------------

const KIND_ORDER: ContractKind[] = ["season", "agent", "event", "other"];

function tally(chapters: ContractChapter[], items: Map<string, RewardItem>) {
  const byKind = emptyByKind();
  const preview: ContractSummary["preview"] = [];
  let levels = 0;
  let rewards = 0;
  let totalXp = 0;
  for (const reward of allRewards(chapters)) {
    const r = toResolved(reward, items);
    byKind[r.kind] += 1;
    rewards += 1;
    if (r.icon) preview.push({ uuid: r.uuid, icon: r.icon, kind: r.kind });
  }
  for (const ch of chapters ?? []) {
    for (const lv of ch.levels ?? []) {
      levels += 1;
      totalXp += lv?.xp ?? 0;
    }
  }
  // Skins read best in a thumbnail strip; fall back to whatever else has art.
  preview.sort((a, b) => Number(b.kind === "skin") - Number(a.kind === "skin"));
  return { byKind, levels, rewards, totalXp, preview: preview.slice(0, 4) };
}

/** Every contract with its derived counts, for the index page. */
export async function listContracts(): Promise<ContractSummary[]> {
  const rows = await db
    .select({
      uuid: contracts.uuid,
      displayName: contracts.displayName,
      displayIcon: contracts.displayIcon,
      relationType: contracts.relationType,
      relationUuid: contracts.relationUuid,
      premiumVpCost: contracts.premiumVpCost,
      chapters: contracts.chapters,
    })
    .from(contracts);

  const slugged = withSlugs(rows);
  const [items, relations] = await Promise.all([
    resolveRewardItems(slugged.flatMap((r) => allRewards(r.chapters))),
    resolveRelations(slugged),
  ]);

  return slugged
    .map((r) => ({
      uuid: r.uuid,
      slug: r.slug,
      name: t(r.displayName),
      icon: r.displayIcon,
      kind: kindOf(r.relationType),
      relation: relations.get(r.uuid) ?? null,
      premiumVpCost: premiumCost(r.premiumVpCost),
      ...tally(r.chapters, items),
    }))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        b.rewards - a.rewards ||
        a.name.localeCompare(b.name),
    );
}

/** Slugs only, for `generateStaticParams`. */
export async function listContractSlugs(): Promise<string[]> {
  const rows = await db.select({ uuid: contracts.uuid, displayName: contracts.displayName }).from(contracts);
  return withSlugs(rows).map((r) => r.slug);
}

/** One contract with every reward on every level resolved. */
export async function getContractBySlug(slug: string): Promise<ContractDetail | null> {
  // Two queries rather than one: the slug index is cheap, and it means only the
  // matched contract's `chapters` jsonb is pulled out of Postgres.
  const index = await db.select({ uuid: contracts.uuid, displayName: contracts.displayName }).from(contracts);
  const match = withSlugs(index).find((r) => r.slug === slug);
  if (!match) return null;

  const [row] = await db
    .select({
      uuid: contracts.uuid,
      displayName: contracts.displayName,
      displayIcon: contracts.displayIcon,
      relationType: contracts.relationType,
      relationUuid: contracts.relationUuid,
      premiumVpCost: contracts.premiumVpCost,
      chapters: contracts.chapters,
    })
    .from(contracts)
    .where(eq(contracts.uuid, match.uuid))
    .limit(1);
  if (!row) return null;

  const chapters = row.chapters ?? [];
  const [items, relations] = await Promise.all([
    resolveRewardItems(allRewards(chapters)),
    resolveRelations([row]),
  ]);

  const resolved = resolveChapters(chapters, items);

  const { preview: _preview, ...counts } = tally(chapters, items);
  void _preview;

  return {
    uuid: row.uuid,
    slug: match.slug,
    name: t(row.displayName),
    icon: row.displayIcon,
    kind: kindOf(row.relationType),
    relation: relations.get(row.uuid) ?? null,
    premiumVpCost: premiumCost(row.premiumVpCost),
    ...counts,
    chapters: resolved,
  };
}

/**
 * The recruitment contract for one agent, for the "how to unlock" block on an
 * agent page. Returns null for agents that have never had one — 29 of the 30
 * playable agents do; Hush, the newest, has no contract in the data yet.
 */
export async function getContractForAgent(agentUuid: string): Promise<ContractDetail | null> {
  const rows = await db
    .select({
      uuid: contracts.uuid,
      displayName: contracts.displayName,
      displayIcon: contracts.displayIcon,
      relationType: contracts.relationType,
      relationUuid: contracts.relationUuid,
      premiumVpCost: contracts.premiumVpCost,
      chapters: contracts.chapters,
    })
    .from(contracts);

  const slugged = withSlugs(rows);
  const match = slugged.find((r) => kindOf(r.relationType) === "agent" && r.relationUuid === agentUuid);
  if (!match) return null;

  const items = await resolveRewardItems(allRewards(match.chapters));
  const { preview: _preview, ...counts } = tally(match.chapters, items);
  void _preview;
  return {
    uuid: match.uuid,
    slug: match.slug,
    name: t(match.displayName),
    icon: match.displayIcon,
    kind: "agent",
    relation: null,
    premiumVpCost: premiumCost(match.premiumVpCost),
    ...counts,
    chapters: resolveChapters(match.chapters, items),
  };
}
