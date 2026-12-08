"use client";

import { animate, stagger } from "animejs";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { ContractKind, ContractSummary } from "@/lib/queries/contracts";
import { ContractCard } from "./ContractCard";
import { CONTRACT_KINDS, KIND_BLURB, KIND_LABEL_PLURAL } from "./kinds";

type Sort = "default" | "rewards" | "xp" | "name";
const SORTS: Array<{ id: Sort; label: string }> = [
  { id: "default", label: "Grouped" },
  { id: "rewards", label: "Most rewards" },
  { id: "xp", label: "Most XP" },
  { id: "name", label: "A–Z" },
];

/** Filterable index of every reward track. Props arrive fully resolved from the server. */
export function ContractGrid({ contracts }: { contracts: ContractSummary[] }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ContractKind | "all">("all");
  const [sort, setSort] = useState<Sort>("default");
  const gridRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const out = new Map<ContractKind, number>();
    for (const c of contracts) out.set(c.kind, (out.get(c.kind) ?? 0) + 1);
    return out;
  }, [contracts]);
  const kinds = useMemo(() => CONTRACT_KINDS.filter((k) => counts.has(k)), [counts]);

  const needle = q.trim().toLowerCase();
  const results = useMemo(() => {
    const matched = contracts.filter(
      (c) =>
        (kind === "all" || c.kind === kind) &&
        (!needle || c.name.toLowerCase().includes(needle) || (c.relation?.label ?? "").toLowerCase().includes(needle)),
    );
    // `default` is the order listContracts() already sorted into: kind, then size.
    if (sort === "default") return matched;
    const by: Record<Exclude<Sort, "default">, (a: ContractSummary, b: ContractSummary) => number> = {
      rewards: (a, b) => b.rewards - a.rewards,
      xp: (a, b) => b.totalXp - a.totalXp,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...matched].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [contracts, kind, needle, sort]);

  useLayoutEffect(() => {
    const root = gridRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const targets = root.querySelectorAll<HTMLElement>("[data-i]");
    if (!targets.length) return;
    animate(targets, {
      opacity: [0, 1],
      translateY: [18, 0],
      duration: 520,
      delay: stagger(16, { grid: [4, Math.ceil(targets.length / 4)], from: "first" }),
      ease: "outExpo",
    });
  }, [needle, kind, sort]);

  const chip = (active: boolean) =>
    cn(
      "chamfer-sm border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-holo",
      active ? "border-red bg-red/10 text-red" : "border-line bg-ink-2 text-bone-2 hover:border-bone-2 hover:text-bone",
    );

  return (
    <section aria-label="Contracts">
      <div className="sticky top-16 z-30 border-y border-line bg-ink/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <label className="relative w-full sm:w-64">
            <span className="sr-only">Search contracts</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search contracts…"
              className="chamfer-sm w-full border border-line bg-ink-2 px-3 py-2 text-sm text-bone placeholder:text-mute focus:border-holo focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by type">
            <button type="button" onClick={() => setKind("all")} className={chip(kind === "all")} aria-pressed={kind === "all"}>
              All {contracts.length}
            </button>
            {kinds.map((k) => (
              <button type="button" key={k} onClick={() => setKind(k)} className={chip(kind === k)} aria-pressed={kind === k} title={KIND_BLURB[k]}>
                {KIND_LABEL_PLURAL[k]} {counts.get(k)}
              </button>
            ))}
          </div>

          <label className="ml-auto flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-mute">
            <span>Sort</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="chamfer-sm border border-line bg-ink-2 px-2 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-bone focus:border-holo focus:outline-none"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <span className="font-mono text-[11px] uppercase tracking-[0.25em] text-mute" aria-live="polite">
            <span className="text-bone">{results.length}</span> / {contracts.length}
          </span>
        </div>
      </div>

      {kind !== "all" && (
        <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
          <p className="max-w-2xl text-sm leading-relaxed text-bone-2">{KIND_BLURB[kind]}</p>
        </div>
      )}

      <div ref={gridRef} className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {results.length === 0 ? (
          <div className="chamfer border border-line bg-ink-3 px-6 py-16 text-center">
            <p className="display text-3xl text-bone">No contracts match</p>
            <p className="mt-2 text-sm text-bone-2">Try another name, or widen the type filter.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {results.map((c, i) => (
              <ContractCard key={c.uuid} contract={c} index={i} priority={i < 4} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
