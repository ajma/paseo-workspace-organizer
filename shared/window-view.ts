import { z } from "zod";
import { sortModes } from "./sort";
import { groupByModes } from "./grouping";

// What each Paseo window keeps for itself, so two windows can show the sidebar differently without their saves
// colliding: which groups are collapsed, the sort and the grouping.
export const windowViewSchema = z.object({
  collapsed: z.array(z.string()).catch([]).default([]),
  sort: z.enum(sortModes).catch("manual").default("manual"),
  groupBy: z.enum(groupByModes).catch("groups").default("groups"),
});
export type WindowView = z.infer<typeof windowViewSchema>;

function parse(stored: string | null): WindowView | null {
  if (stored === null) return null;
  try { return windowViewSchema.parse(JSON.parse(stored)); } catch { return null; }
}

// A window keeps its own view, and a new window starts from the last view used in any window. Null before either exists.
export function storedWindowView({ window, lastUsed }: { window: string | null; lastUsed: string | null }): WindowView | null {
  return parse(window) ?? parse(lastUsed);
}

// The view a window shows: its stored one, else the device preferences that held these choices before views were per window.
export function initialWindowView({ window, lastUsed, device }: { window: string | null; lastUsed: string | null;
  device: Partial<WindowView> | null }): WindowView {
  return storedWindowView({ window, lastUsed }) ?? deviceWindowView(device);
}
export function deviceWindowView(device: Partial<WindowView> | null): WindowView {
  return windowViewSchema.parse({ collapsed: device?.collapsed, sort: device?.sort, groupBy: device?.groupBy });
}
