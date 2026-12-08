import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type { ResolvedReward } from "@/lib/queries/contracts";
import { REWARD_ACCENT, REWARD_LABEL } from "./kinds";

/**
 * One reward on a track. Skin rewards have a page of their own and become links;
 * everything else is a plain tile, because sprays, cards, buddies, titles and
 * currency have no route to point at.
 */
export function RewardTile({ reward, level, className }: { reward: ResolvedReward; level?: { index: number; xp: number }; className?: string }) {
  const { icon, name, detail, kind, amount, highlighted, href } = reward;
  const body = (
    <>
      {/* The level number doubles as the tile's anchor on the ladder. */}
      {level && (
        <span
          className={cn(
            "absolute left-0 top-0 z-10 flex h-6 min-w-6 items-center justify-center border-b border-r px-1 font-mono text-[10px] tabular-nums",
            highlighted ? "border-red/50 bg-red/15 text-red" : "border-line bg-ink-2 text-mute",
          )}
        >
          {level.index}
        </span>
      )}

      <div className="relative aspect-square w-full overflow-hidden">
        {icon ? (
          <Image
            src={icon}
            alt=""
            fill
            sizes="(min-width: 1024px) 12vw, (min-width: 640px) 20vw, 33vw"
            loading="lazy"
            unoptimized={icon.endsWith(".gif")}
            className={cn(
              "object-contain transition-transform duration-500 ease-out-expo group-hover:scale-105",
              // Skin renders are wide and letterboxed; square art wants less padding.
              kind === "skin" ? "p-2" : "p-3",
            )}
          />
        ) : (
          <div aria-hidden className="absolute inset-0 flex items-center justify-center">
            <span className={cn("font-mono text-[10px] uppercase tracking-[0.2em]", REWARD_ACCENT[kind])}>{REWARD_LABEL[kind]}</span>
          </div>
        )}
        {amount > 1 && (
          <span className="absolute bottom-1 right-1 border border-gold/50 bg-ink/85 px-1 font-mono text-[10px] tabular-nums text-gold">×{amount}</span>
        )}
      </div>

      <div className="border-t border-line/70 px-2 py-2">
        <p className={cn("truncate text-[11px] leading-tight", highlighted ? "text-bone" : "text-bone-2")} title={name}>
          {name}
        </p>
        <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.15em] text-mute" title={detail ?? undefined}>
          {detail ?? REWARD_LABEL[kind]}
        </p>
      </div>
    </>
  );

  const shell = cn(
    "chamfer-sm group relative block border bg-ink-3 transition-[border-color,transform] duration-300 ease-out-expo",
    highlighted ? "border-red/45" : "border-line",
    className,
  );

  if (!href) {
    return (
      <div className={shell} data-reward={kind}>
        {body}
      </div>
    );
  }
  return (
    <Link
      href={href}
      data-reward={kind}
      aria-label={`${name}${detail ? ` — ${detail}` : ""}`}
      className={cn(shell, "hover:-translate-y-0.5 hover:border-red focus-visible:border-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-holo")}
    >
      {body}
    </Link>
  );
}
