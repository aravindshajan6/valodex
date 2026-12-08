import Link from "next/link";
import { RevealGroup } from "@/components/motion";
import { Container, SectionHeading } from "@/components/ui";
import type { ContractDetail } from "@/lib/queries/contracts";
import { compactXp, rewardsLabel } from "./kinds";
import { RewardTile } from "./RewardTile";

/**
 * "How to unlock" block for an agent page. Agent contracts are a single chapter
 * of ten levels, so the whole ladder fits on one row and is worth showing in
 * full rather than teasing.
 */
export function AgentRecruitment({ agentName, contract }: { agentName: string; contract: ContractDetail }) {
  const levels = contract.chapters.flatMap((ch) => ch.levels);
  const free = contract.chapters.flatMap((ch) => ch.freeRewards);
  const contents = rewardsLabel(contract.byKind, 4);

  return (
    <section id="recruitment" className="border-t border-line py-16 sm:py-24">
      <Container>
        <RevealGroup>
          <SectionHeading
            eyebrow="Recruitment // How to unlock"
            title={
              <>
                Unlock <span className="text-red">{agentName}</span>
              </>
            }
            description={`${agentName} is free: play through the ${contract.levels}-level ${contract.name} contract and the agent drops at the end. ${
              contents ? `The ladder also pays out ${contents}.` : ""
            }`}
            className="mb-10"
          />

          <div data-reveal className="mb-8 flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-line py-4 font-mono text-[10px] uppercase tracking-[0.2em] text-mute">
            <span>
              <span className="mr-1.5 text-xl tabular-nums text-bone">{contract.levels}</span> levels
            </span>
            <span>
              <span className="mr-1.5 text-xl tabular-nums text-bone">{contract.rewards}</span> rewards
            </span>
            {contract.totalXp > 0 && (
              <span>
                <span className="mr-1.5 text-xl tabular-nums text-bone">{compactXp(contract.totalXp)}</span> xp
              </span>
            )}
            <Link
              href={`/contracts/${contract.slug}`}
              className="ml-auto text-red transition-colors hover:text-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-holo"
            >
              Full contract →
            </Link>
          </div>

          {levels.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3 lg:grid-cols-10">
              {levels.map((lv) => (
                <li key={lv.index} data-reveal>
                  <RewardTile reward={lv.reward} level={{ index: lv.index, xp: lv.xp }} />
                </li>
              ))}
            </ul>
          )}

          {free.length > 0 && (
            <div data-reveal className="mt-6 border-l-2 border-holo/40 pl-4">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-holo">Also granted · {free.length}</p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3 lg:grid-cols-10">
                {free.map((reward, i) => (
                  <li key={`${reward.uuid}-${i}`}>
                    <RewardTile reward={reward} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </RevealGroup>
      </Container>
    </section>
  );
}
