import type { MetadataRoute } from "next";
import { db } from "@/db/client";
import { agents, bundles, maps, weaponSkins, weapons } from "@/db/schema";
import { eq, isNotNull } from "drizzle-orm";

import { NAV_LINKS, SITE } from "@/config/site";
import { listContractSlugs } from "@/lib/queries/contracts";

const BASE = SITE.url;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Contract slugs are derived from display names rather than stored, so they
  // come from the query that derives them rather than a column select.
  const [a, w, m, b, s, c] = await Promise.all([
    db.select({ slug: agents.slug }).from(agents).where(eq(agents.isPlayableCharacter, true)),
    db.select({ slug: weapons.slug }).from(weapons),
    db.select({ slug: maps.slug }).from(maps),
    db.select({ slug: bundles.slug }).from(bundles),
    db
      .select({ slug: weaponSkins.slug, weapon: weapons.slug })
      .from(weaponSkins)
      .innerJoin(weapons, eq(weaponSkins.weaponUuid, weapons.uuid))
      .where(isNotNull(weaponSkins.contentTierUuid)),
    listContractSlugs(),
  ]);
  const url = (p: string, priority = 0.6): MetadataRoute.Sitemap[number] => ({ url: `${BASE}${p}`, changeFrequency: "weekly", priority });
  return [
    url("/", 1),
    ...NAV_LINKS.map((l) => url(l.href, 0.9)),
    ...a.map((r) => url(`/agents/${r.slug}`, 0.8)),
    ...w.map((r) => url(`/weapons/${r.slug}`, 0.8)),
    ...m.map((r) => url(`/maps/${r.slug}`, 0.7)),
    ...b.map((r) => url(`/bundles/${r.slug}`, 0.5)),
    ...c.map((slug) => url(`/contracts/${slug}`, 0.6)),
    ...s.map((r) => url(`/skins/${r.weapon}/${r.slug}`, 0.4)),
  ];
}
