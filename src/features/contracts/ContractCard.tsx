import Image from "next/image";
import Link from "next/link";
import { Badge, FavouriteButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ContractSummary } from "@/lib/queries/contracts";
import { compactXp, KIND_LABEL, KIND_TONE, rewardsLabel } from "./kinds";

/**
 * Index card for one reward track. Only 15 of the 88 contracts ship an icon of
 * their own, so the poster is built from the rewards instead: a 2×2 mosaic of
 * the track's best art, skins first.
 */
export function ContractCard({ contract, index, priority = false, className }: { contract: ContractSummary; index?: number; priority?: boolean; className?: string }) {
  const { slug, name, kind, relation, preview, levels, totalXp, rewards, byKind, premiumVpCost, icon } = contract;
  // Always four cells so the mosaic stays square whatever the track hands out.
  const cells = [0, 1, 2, 3].map((i) => preview[i] ?? null);

  // The ★ is a sibling of the link, never nested inside it, so clicking it
  // doesn't navigate. The wrapper carries the hover/focus styling for both.
  return (
    <div
      data-i={index}
      className={cn(
        "group chamfer relative flex flex-col border border-line bg-ink-3 transition-[transform,border-color,box-shadow] duration-300 ease-out-expo",
        "hover:-translate-y-1 hover:border-red/70 hover:shadow-[0_26px_60px_-28px_rgba(255,70,85,0.45)]",
        "focus-within:-translate-y-1 focus-within:border-red/70",
        className,
      )}
    >
      <Link href={`/contracts/${slug}`} className="flex flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-holo">
        {/* ---- reward mosaic -------------------------------------------------- */}
        <div className="relative grid aspect-square grid-cols-2 gap-px overflow-hidden bg-line/40">
          {cells.map((cell, i) =>
            cell ? (
              <div key={cell.uuid} className="relative overflow-hidden bg-ink-2">
                <Image
                  src={cell.icon}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 12vw, (min-width: 640px) 16vw, 25vw"
                  loading={priority ? undefined : "lazy"}
                  priority={priority}
                  unoptimized={cell.icon.endsWith(".gif")}
                  className="object-contain p-2 transition-transform duration-700 ease-out-expo group-hover:scale-[1.06]"
                />
              </div>
            ) : (
              <div key={`empty-${i}`} aria-hidden className="bg-grid bg-ink-2 opacity-50" />
            ),
          )}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-red to-transparent opacity-70" />
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
          {/* The contract's own emblem, when it has one. */}
          {icon && (
            <span className="absolute bottom-2 right-2 h-10 w-10 border border-line/80 bg-ink/80 p-1 backdrop-blur-sm">
              <Image src={icon} alt="" width={32} height={32} className="h-full w-full object-contain" loading="lazy" />
            </span>
          )}
        </div>

        {/* ---- meta ----------------------------------------------------------- */}
        <div className="flex flex-1 flex-col gap-2 border-t border-line/70 p-4">
          <div className="flex items-center gap-2">
            <Badge tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Badge>
            {premiumVpCost != null && <Badge tone="gold">{premiumVpCost.toLocaleString("en-US")} VP</Badge>}
          </div>

          <h3 className="display text-2xl leading-none text-bone transition-colors group-hover:text-red">{name}</h3>

          {relation && <p className="truncate text-xs text-bone-2">{relation.label}</p>}

          <p className="mt-auto truncate font-mono text-[10px] uppercase tracking-[0.18em] text-mute" title={rewardsLabel(byKind, 7)}>
            {rewardsLabel(byKind) || `${rewards} rewards`}
          </p>

          <dl className="flex items-end gap-4 border-t border-line/60 pt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-mute">
            <div>
              <dt className="sr-only">Levels</dt>
              <dd className="text-base tabular-nums text-bone">{levels}</dd>
              <dd>levels</dd>
            </div>
            <div>
              <dt className="sr-only">Rewards</dt>
              <dd className="text-base tabular-nums text-bone">{rewards}</dd>
              <dd>rewards</dd>
            </div>
            {totalXp > 0 && (
              <div className="ml-auto text-right">
                <dt className="sr-only">Total XP</dt>
                <dd className="text-base tabular-nums text-bone">{compactXp(totalXp)}</dd>
                <dd>XP</dd>
              </div>
            )}
          </dl>
        </div>
      </Link>
      <FavouriteButton kind="contracts" id={contract.uuid} name={name} className="absolute right-2 top-2 z-10" />
    </div>
  );
}
