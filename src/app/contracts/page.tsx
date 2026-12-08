import type { Metadata } from "next";
import { PageHero, Stat } from "@/components/ui";
import { ContractGrid } from "@/features/contracts/ContractGrid";
import { listContracts } from "@/lib/queries/contracts";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Contracts",
  description:
    "Every Valorant reward track — battlepasses, agent recruitment contracts and event passes — with all 3,000+ rewards resolved to the skin, card, spray, buddy or title they actually hand out.",
};

export default async function ContractsPage() {
  const contracts = await listContracts();

  const rewards = contracts.reduce((n, c) => n + c.rewards, 0);
  const levels = contracts.reduce((n, c) => n + c.levels, 0);
  const skins = contracts.reduce((n, c) => n + c.byKind.skin, 0);

  return (
    <>
      <PageHero
        eyebrow="Codex / Contracts"
        title={
          <>
            Reward <span className="text-red">Tracks</span>
          </>
        }
        description="The API gives every contract level a reward as a bare id and nothing else. Valodex resolves all of them, so each track reads as what it actually hands out — the skin, the card, the spray, the buddy, the title."
      >
        <div className="flex flex-wrap gap-x-12 gap-y-6">
          <div data-reveal>
            <Stat label="Contracts" value={contracts.length} />
          </div>
          <div data-reveal>
            <Stat label="Levels" value={levels} />
          </div>
          <div data-reveal>
            <Stat label="Rewards" value={rewards} />
          </div>
          <div data-reveal>
            <Stat label="Weapon skins" value={skins} />
          </div>
        </div>
      </PageHero>

      <ContractGrid contracts={contracts} />
    </>
  );
}
