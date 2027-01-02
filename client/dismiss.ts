// Closes an open menu, dropdown or editor with Escape or a press anywhere else. The web listens on the window, so presses
// outside the sidebar count too. Phones have no window to listen on: the sidebar's root sees every touch before the
// parts inside it do, so it closes whatever the same touch doesn't then reach.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Platform } from "react-native";
import { canFloat } from "./web";

// The way from a ⋯ button to its menu is rarely straight, so a menu waits this long after the pointer leaves.
export const MENU_LEAVE_MS = 1000;

type NodeLike = { contains?(node: unknown): boolean; isConnected?: boolean };
type Entry = { nodes: Set<NodeLike>; touched: boolean; close: () => void };
type InputEvent = { key?: string; target?: unknown; isComposing?: boolean; preventDefault(): void; stopPropagation(): void };
type Target = { addEventListener(type: string, listener: (event: InputEvent) => void, capture: boolean): void;
  removeEventListener(type: string, listener: (event: InputEvent) => void, capture: boolean): void };

// What is open now, the most recently opened last.
const entries: Entry[] = [];

function onKey(event: InputEvent) {
  if (event.key !== "Escape" || event.isComposing || !entries.length) return;
  // Paseo has its own uses for Escape; while something here is open, it's for that.
  event.preventDefault(); event.stopPropagation();
  entries.at(-1)!.close();
}
function onPointer(event: InputEvent) {
  for (const entry of [...entries]) {
    const inside = [...entry.nodes].some((node) => node.isConnected !== false && node.contains?.(event.target));
    if (!inside) entry.close();
  }
}
function listen(on: boolean) {
  const target = canFloat() ? Reflect.get(globalThis, "window") as Target | undefined : undefined;
  if (!target) return;
  const method = on ? "addEventListener" : "removeEventListener";
  target[method]("keydown", onKey, true);
  target[method]("pointerdown", onPointer, true);
}

// Spread the result on every part that counts as inside, including the button that opens it, so pressing that button
// while open closes it once rather than closing and reopening it.
export function useDismiss(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  const entry = useRef<Entry | null>(null);
  entry.current ??= { nodes: new Set(), touched: false, close: () => latest.current() };
  useEffect(() => {
    if (!open) return;
    const item = entry.current!;
    if (!entries.length) listen(true);
    entries.push(item);
    return () => { entries.splice(entries.indexOf(item), 1); if (!entries.length) listen(false); };
  }, [open]);
  const ref = useCallback((node: unknown) => {
    const { nodes } = entry.current!;
    for (const old of nodes) if (old.isConnected === false) nodes.delete(old);
    if (node) nodes.add(node as NodeLike);
  }, []);
  return useMemo(() => ({ ref, ...(Platform.OS === "web" ? {} : {
    onStartShouldSetResponderCapture: () => { entry.current!.touched = true; return false; } }) }), [ref]);
}

// Closes a hover-revealed menu once the pointer has been away from it and its row for a while; coming back cancels that.
export function useCloseOnLeave(open: boolean, inside: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open || inside) return;
    const timer = setTimeout(() => latest.current(), MENU_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [open, inside]);
}

// For the sidebar's root. It never takes the touch, so whatever was pressed still works.
export function dismissRootProps() {
  return Platform.OS === "web" ? {} : { onStartShouldSetResponderCapture: () => {
    const open = [...entries];
    for (const entry of open) entry.touched = false;
    if (open.length) setTimeout(() => { for (const entry of open) if (!entry.touched) entry.close(); }, 0);
    return false;
  } };
}
