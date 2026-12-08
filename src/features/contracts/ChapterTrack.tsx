import { cn } from "@/lib/cn";
import type { ResolvedChapter } from "@/lib/queries/contracts";
import { compactXp } from "./kinds";
import { RewardTile } from "./RewardTile";

/**
 * The reward ladder, chapter by chapter. Server-rendered on purpose: a 55-level
 * battlepass is a long list of images, and making it a client component would
 * ship the whole track's data twice for no interaction.
 */
export function ChapterTrack({ chapters, totalXp }: { chapters: ResolvedChapter[]; totalXp: number }) {
  // Prefix-summed up front rather than accumulated inside the map: mutating a
  // closed-over counter during render is exactly what React forbids.
  const chapterXp = chapters.map((ch) => ch.levels.reduce((n, lv) => n + lv.xp, 0));
  const cumulative = chapterXp.map((_, i) => chapterXp.slice(0, i + 1).reduce((n, x) => n + x, 0));

  return (
    <ol className="space-y-12">
      {chapters.map((chapter, i) => {
        const first = chapter.levels[0]?.index;
        const last = chapter.levels[chapter.levels.length - 1]?.index;
        // How far into the whole track finishing this chapter leaves you.
        const progress = totalXp > 0 ? Math.round((cumulative[i] / totalXp) * 100) : 0;
        const highlights = chapter.levels.filter((lv) => lv.reward.highlighted).length;

        return (
          <li key={chapter.index} data-reveal>
            <header className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line pb-3">
              <h3 className={cn("display text-2xl sm:text-3xl", chapter.isEpilogue ? "text-gold" : "text-bone")}>
                {chapter.isEpilogue ? "Epilogue" : `Chapter ${chapter.index}`}
              </h3>
              {first != null && (
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute">
                  {first === last ? `level ${first}` : `levels ${first}–${last}`}
                </span>
              )}
              {chapterXp[i] > 0 && (
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute">
                  <span className="text-bone-2">{compactXp(chapterXp[i])}</span> xp
                </span>
              )}
              {highlights > 0 && (
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-red">
                  {highlights} highlight{highlights === 1 ? "" : "s"}
                </span>
              )}
              {totalXp > 0 && (
                <span className="ml-auto flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mute">
                  <span aria-hidden className="relative block h-1 w-24 bg-ink-2">
                    <span className="absolute inset-y-0 left-0 bg-red/70" style={{ width: `${progress}%` }} />
                  </span>
                  {progress}% of the track
                </span>
              )}
            </header>

            {chapter.levels.length > 0 && (
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3 lg:grid-cols-8">
                {chapter.levels.map((lv) => (
                  <li key={`${chapter.index}-${lv.index}`}>
                    <RewardTile reward={lv.reward} level={{ index: lv.index, xp: lv.xp }} />
                    <p className="mt-1 px-0.5 font-mono text-[9px] uppercase tracking-[0.15em] text-mute">
                      {lv.xp > 0 ? `${lv.xp.toLocaleString("en-US")} xp` : "free"}
                      {lv.vpCost > 0 && <span className="ml-1 text-gold">· {lv.vpCost} vp</span>}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {chapter.freeRewards.length > 0 && (
              <div className="mt-5 border-l-2 border-holo/40 pl-4">
                <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-holo">
                  Free track · {chapter.freeRewards.length} reward{chapter.freeRewards.length === 1 ? "" : "s"}
                </p>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3 lg:grid-cols-8">
                  {chapter.freeRewards.map((reward, i) => (
                    <li key={`${chapter.index}-free-${reward.uuid}-${i}`}>
                      <RewardTile reward={reward} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
