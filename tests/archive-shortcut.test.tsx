import { afterEach, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { ARCHIVE_CONFIRM_MS, useArchiveShortcut } from "../client/archive-shortcut";
import { shownToasts } from "../preview/ui";

const ref = { kind: "workspace" as const, hostId: "mini", id: "w1", key: '["mini","w1"]' };
function Harness({ active, connect }: { active: typeof ref | null; connect: any }) { useArchiveShortcut(active, connect); return null; }
// jsdom is not a Mac, so the shortcut is Ctrl+Shift+Backspace here.
const press = (extra: Partial<KeyboardEventInit> = {}) => act(() => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", ctrlKey: true, shiftKey: true, ...extra }));
});
const pressAndWait = () => act(async () => { press(); });
afterEach(() => { shownToasts.length = 0; vi.useRealTimers(); });

it("archives the open workspace on a second press, after a warning on the first", async () => {
  const archive = vi.fn(async () => ({}));
  const connect = vi.fn(() => ({ workspaces: { archive, ref: () => ({ refresh: async () => ({
    gitRuntime: { currentBranch: "topic", isDirty: true, aheadOfOrigin: 0 },
  }) }) } }));
  render(<Harness active={ref} connect={connect} />);
  await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  expect(shownToasts.at(-1)?.message).toBe("Last reported · Uncommitted changes. Press Ctrl+Shift+Backspace again to archive anyway.");
  await pressAndWait();
  expect(connect).toHaveBeenCalledWith("mini");
  expect(archive).toHaveBeenCalledWith("w1");
  await vi.waitFor(() => expect(shownToasts.at(-1)?.message).toBe("Workspace archived"));
});

it("needs the second press within the time limit, ignores other keys, and needs an open workspace", async () => {
  vi.useFakeTimers();
  const archive = vi.fn(async () => ({}));
  const view = render(<Harness active={ref} connect={() => ({ workspaces: { archive } })} />);
  await pressAndWait();
  act(() => { vi.advanceTimersByTime(ARCHIVE_CONFIRM_MS + 1); });
  await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  press({ shiftKey: false });
  press({ key: "Delete" });
  expect(archive).not.toHaveBeenCalled();
  view.rerender(<Harness active={null} connect={() => ({ workspaces: { archive } })} />);
  await pressAndWait(); await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  expect(shownToasts.at(-1)?.message).toBe("Open a workspace to archive it.");
});

it("reports a failed archive", async () => {
  render(<Harness active={ref} connect={() => ({ workspaces: { archive: async () => { throw new Error("worktree busy"); } } })} />);
  await pressAndWait(); await pressAndWait();
  await vi.waitFor(() => expect(shownToasts.at(-1)).toEqual({ message: "Failed to archive workspace: worktree busy", kind: "error" }));
});

it("ignores key repeats and displays archive errors returned by the host", async () => {
  const archive = vi.fn(async () => ({ error: "busy" }));
  render(<Harness active={ref} connect={() => ({ workspaces: { archive } })} />);
  await act(async () => { press(); });
  expect(shownToasts.at(-1)?.message).toContain("Git status unavailable");
  await act(async () => { press({ repeat: true }); });
  expect(archive).not.toHaveBeenCalled();
  await act(async () => { press(); });
  expect(shownToasts.at(-1)).toEqual({ message: "Failed to archive workspace: busy", kind: "error" });
});

it("discards a pending confirmation on a workspace switch", async () => {
  const archive = vi.fn(async () => ({ error: null }));
  const connect = () => ({ workspaces: { archive } });
  const view = render(<Harness active={ref} connect={connect} />);
  await pressAndWait();
  view.rerender(<Harness active={{ ...ref, id: "other", key: "other" }} connect={connect} />);
  await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  await pressAndWait();
  expect(archive).toHaveBeenCalledExactlyOnceWith("other");
});
