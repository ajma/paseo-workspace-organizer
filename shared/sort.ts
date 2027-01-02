import { lastActivityAt } from "./activity";

export const sortModes = ["manual", "activity", "name", "created"] as const;
export type SortMode = typeof sortModes[number];
export const sortLabels: Record<SortMode, string> = {
  manual: "Manual", activity: "Recent activity", name: "Name", created: "Newest",
};

type Sortable = {
  ref: { key: string }; title: string | null; name: string;
  lastPromptAt: string | null; statusEnteredAt: string | null; createdAt: string | null; pinnedAt?: string | null;
};

const byName = (a: Sortable, b: Sortable) => (a.title ?? a.name).localeCompare(b.title ?? b.name);
// Newest first; workspaces without a time go last.
const newest = (a: number | null, b: number | null) => (b ?? -Infinity) - (a ?? -Infinity) || 0;
const created = (w: Sortable) => lastActivityAt([w.createdAt]);
const active = (w: Sortable) => lastActivityAt([w.lastPromptAt, w.statusEnteredAt, w.createdAt]);

// Orders workspaces within each group, pinned ones first. Manual uses the saved order, then name.
export function compareWorkspaces(mode: SortMode, manualOrder: readonly string[]) {
  const manualRanks = new Map<string, number>();
  if (mode === "manual") {
    manualOrder.forEach((key, index) => { if (!manualRanks.has(key)) manualRanks.set(key, index); });
  }
  return (a: Sortable, b: Sortable): number => {
    if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
    if (mode === "name") return byName(a, b);
    if (mode === "activity") return newest(active(a), active(b)) || byName(a, b);
    if (mode === "created") return newest(created(a), created(b)) || byName(a, b);
    const aIndex = manualRanks.get(a.ref.key) ?? Infinity, bIndex = manualRanks.get(b.ref.key) ?? Infinity;
    return aIndex - bIndex || byName(a, b);
  };
}
