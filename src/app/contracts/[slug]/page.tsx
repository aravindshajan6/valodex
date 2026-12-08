import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RevealGroup } from "@/components/motion";
import { Badge, Container, FavouriteButton, SectionHeading, Stat } from "@/components/ui";
import { SeeAlso } from "@/components/ui/SeeAlso";
import { ChapterTrack } from "@/features/contracts/ChapterTrack";
import { compactXp, KIND_BLURB, KIND_LABEL, KIND_TONE, REWARD_LABEL_PLURAL, rewardsLabel } from "@/features/contracts/kinds";
import { RewardTile } from "@/features/contracts/RewardTile";
import { getContractBySlug, listContractSlugs, REWARD_KINDS } from "@/lib/queries/contracts";

export const revalidate = 3600;

/** 88 contracts — cheap enough to prerender the lot. */
export async function generateStaticParams() {
  const slugs = await listContractSlugs();
  return slugs.map((slug) => ({ slug }));
}

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const contract = await getContractBySlug(slug);
  if (!contract) return { title: "Contract not found" };
  const contents = rewardsLabel(contract.byKind, 4);
  return {
    title: `${contract.name} — ${KIND_LABEL[contract.kind].toLowerCase()}`,
    description: `${contract.levels} levels, ${contract.rewards} rewards${contents ? `: ${contents}` : ""}. Every reward on the ${contract.name} track, resolved to the item it unlocks.`,
    openGraph: contract.icon ? { images: [contract.icon] } : undefined,
  };
}

export default async function ContractPage({ params }: { params: Params }) {
  const { slug } = await params;
  const contract = await getContractBySlug(slug);
  if (!contract) notFound();

  const { name, kind, relation, chapters, levels, rewards, totalXp, byKind, premiumVpCost, icon } = contract;
  const highlights = chapters.flatMap((ch) => ch.levels.map((lv) => lv.reward)).filter((r) => r.highlighted);
  const freeRewards = chapters.reduce((n, ch) => n + ch.freeRewards.length, 0);
  const epilogue = chapters.some((ch) => ch.isEpilogue);
  const present = REWARD_KINDS.filter((k) => byKind[k] > 0);
  // Backdrop: whichever skin render on the track is the most eye-catching.
  const backdrop = highlights.find((r) => r.kind === "skin" && r.icon)?.icon ?? chapters.flatMap((ch) => ch.levels).find((lv) => lv.reward.kind === "skin" && lv.reward.icon)?.reward.icon ?? null;

  return (
    <>
      {/* ---- hero ------------------------------------------------------------- */}
      <section className="relative overflow-hidden pt-28 sm:pt-32">
        <div aria-hidden className="absolute inset-0 -z-10">
          {backdrop ? (
            <>
              <Image src={backdrop} alt="" fill priority sizes="100vw" className="object-contain object-right opacity-[0.12] blur-[1px]" />
              <div className="bg-grid absolute inset-0 opacity-40" />
            </>
          ) : (
            <div className="bg-grid absolute inset-0 opacity-60" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/30" />
        </div>

        <Container>
          <RevealGroup>
            <nav aria-label="Breadcrumb" data-reveal className="mb-8">
              <ol className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.25em] text-bone-2">
                <li>
                  <Link href="/contracts" className="transition-colors hover:text-bone">
                    Contracts
                  </Link>
                </li>
                <li aria-hidden className="text-mute">
                  /
                </li>
                <li className="text-bone" aria-current="page">
                  {name}
                </li>
              </ol>
            </nav>

            <div className="flex items-start gap-5">
              {icon && (
                <span data-reveal className="chamfer-sm hidden h-20 w-20 shrink-0 border border-line bg-ink-3 p-2 sm:block">
                  <Image src={icon} alt="" width={72} height={72} className="h-full w-full object-contain" priority />
                </span>
              )}
              <div className="min-w-0">
                <div data-reveal className="mb-3 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.3em] text-red">
                  <span className="h-px w-8 bg-red" />
                  {KIND_LABEL[kind]}
                </div>
                <h1 data-reveal className="display text-4xl text-bone sm:text-6xl lg:text-7xl">
                  {name}
                </h1>
              </div>
            </div>

            <p data-reveal className="mt-5 max-w-2xl text-base leading-relaxed text-bone-2">
              {KIND_BLURB[kind]}
            </p>

            <div data-reveal className="mt-6 flex flex-wrap items-center gap-2">
              <FavouriteButton kind="contracts" id={contract.uuid} name={name} variant="pill" className="mr-1" />
              <Badge tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Badge>
              {premiumVpCost != null ? <Badge tone="gold">Premium {premiumVpCost.toLocaleString("en-US")} VP</Badge> : <Badge>No paid track</Badge>}
              {epilogue && <Badge tone="gold">Has an epilogue</Badge>}
              {relation &&
                (relation.href ? (
                  <Link
                    href={relation.href}
                    className="chamfer-sm inline-flex items-center gap-1.5 border border-holo/50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.2em] text-holo transition-colors hover:border-holo hover:bg-holo/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-holo"
                  >
                    {relation.label} <span aria-hidden>→</span>
                  </Link>
                ) : (
                  <Badge tone="holo">{relation.label}</Badge>
                ))}
            </div>

            <div data-reveal className="mt-10 flex flex-wrap gap-x-12 gap-y-6 border-t border-line pt-8">
              <Stat label="Chapters" value={chapters.length} />
              <Stat label="Levels" value={levels} />
              <Stat label="Rewards" value={rewards} />
              {totalXp > 0 && <Stat label="XP to finish" value={compactXp(totalXp)} />}
              {freeRewards > 0 && <Stat label="Free track" value={freeRewards} />}
            </div>
          </RevealGroup>
        </Container>
      </section>

      {/* ---- contents breakdown ----------------------------------------------- */}
      <section className="py-14 sm:py-20">
        <Container>
          <RevealGroup>
            <SectionHeading eyebrow="What you get" title="Contents" description={`${rewards} rewards across ${chapters.length} chapter${chapters.length === 1 ? "" : "s"}.`} className="mb-8" />
            <dl className="grid grid-cols-2 gap-px border border-line bg-line/40 sm:grid-cols-4 lg:grid-cols-7">
              {present.map((k) => (
                <div key={k} data-reveal className="bg-ink-3 px-4 py-5">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute">{REWARD_LABEL_PLURAL[k]}</dt>
                  <dd className="mt-1 font-mono text-3xl tabular-nums text-bone">
                    <span data-count={byKind[k]}>{byKind[k]}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </RevealGroup>
        </Container>
      </section>

      {/* ---- highlights -------------------------------------------------------- */}
      {highlights.length > 0 && (
        <section className="border-t border-line py-14 sm:py-20">
          <Container>
            <RevealGroup>
              <SectionHeading
                eyebrow={`${highlights.length} flagged in-game`}
                title="Headline rewards"
                description="The rewards the game itself marks as the draw of this track."
                className="mb-8"
              />
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3 lg:grid-cols-8">
                {highlights.map((reward, i) => (
                  <li key={`${reward.uuid}-${i}`} data-reveal>
                    <RewardTile reward={reward} />
                  </li>
                ))}
              </ul>
            </RevealGroup>
          </Container>
        </section>
      )}

      {/* ---- the full ladder --------------------------------------------------- */}
      <section className="border-t border-line py-14 sm:py-20">
        <Container>
          <RevealGroup>
            <SectionHeading
              eyebrow="Level by level"
              title="The full track"
              description={totalXp > 0 ? `In order, with the XP each level costs. Finishing every chapter takes ${totalXp.toLocaleString("en-US")} XP.` : "In order, exactly as the track runs."}
              className="mb-10"
            />
          </RevealGroup>
          {/* Outside the RevealGroup: a 55-level track is several viewports tall, so
              one intersection threshold would fire while most of it is off-screen. */}
          <ChapterTrack chapters={chapters} totalXp={totalXp} />
        </Container>
      </section>

      <SeeAlso
        links={[
          { href: "/contracts", label: "All contracts", hint: "Every battlepass, agent ladder and event pass" },
          ...(kind === "agent" && relation?.href
            ? [{ href: relation.href, label: relation.label, hint: "The agent this contract unlocks" }]
            : [{ href: "/seasons", label: "Seasons", hint: "Which act each pass belongs to" }]),
          { href: "/skins", label: "Skins", hint: "Every weapon finish in the game" },
        ]}
      />
    </>
  );
}
