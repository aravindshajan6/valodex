import type { ContractKind, RewardKind } from "@/lib/queries/contracts";

/** Index-page filter order, matching the sort `listContracts()` already applies. */
export const CONTRACT_KINDS: ContractKind[] = ["season", "agent", "event", "other"];

export const KIND_LABEL: Record<ContractKind, string> = {
  season: "Battlepass",
  agent: "Agent",
  event: "Event pass",
  other: "Other",
};

/** Plural, for filter chips and counts. */
export const KIND_LABEL_PLURAL: Record<ContractKind, string> = {
  season: "Battlepasses",
  agent: "Agent contracts",
  event: "Event passes",
  other: "Other",
};

export const KIND_BLURB: Record<ContractKind, string> = {
  season: "An act's paid pass: eleven chapters of levels earned with XP, with a premium track unlocked for VP.",
  agent: "A recruitment ladder. Grind its levels and the agent at the end is yours for free.",
  event: "A short pass tied to a live event — usually free, always time-limited.",
  other: "Doesn't hang off an act, an agent or an event.",
};

type Tone = "neutral" | "red" | "holo" | "gold";
export const KIND_TONE: Record<ContractKind, Tone> = {
  season: "red",
  agent: "holo",
  event: "gold",
  other: "neutral",
};

export const REWARD_LABEL: Record<RewardKind, string> = {
  skin: "skin",
  card: "player card",
  spray: "spray",
  buddy: "gun buddy",
  title: "title",
  currency: "currency",
  totem: "totem",
  unknown: "item",
};

export const REWARD_LABEL_PLURAL: Record<RewardKind, string> = {
  skin: "skins",
  card: "cards",
  spray: "sprays",
  buddy: "buddies",
  title: "titles",
  currency: "currency",
  totem: "totems",
  unknown: "items",
};

/**
 * Reward kinds are shown in an accent colour rather than a label wherever space
 * is tight — skins are the headline reward, so they take the red signal.
 */
export const REWARD_ACCENT: Record<RewardKind, string> = {
  skin: "text-red",
  card: "text-holo",
  spray: "text-holo",
  buddy: "text-gold",
  title: "text-bone-2",
  currency: "text-gold",
  totem: "text-holo",
  unknown: "text-mute",
};

/** "19 skins · 22 cards · 25 sprays", longest category first, capped so cards stay one line. */
export function rewardsLabel(byKind: Record<RewardKind, number>, limit = 3): string {
  return Object.entries(byKind)
    .filter((entry): entry is [RewardKind, number] => entry[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([kind, n]) => `${n} ${n === 1 ? REWARD_LABEL[kind] : REWARD_LABEL_PLURAL[kind]}`)
    .join(" · ");
}

/** Compact XP ("1.16M", "47.5K", "900") — tracks run to millions and don't fit raw. */
export function compactXp(xp: number): string {
  if (xp >= 1_000_000) return `${(xp / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (xp >= 1_000) return `${(xp / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(xp);
}
