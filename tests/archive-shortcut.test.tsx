import { afterEach, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { ARCHIVE_CONFIRM_MS, useArchiveShortcut } from "../client/archive-shortcut";
import { placeSidebar } from "../client/sidebar-placement";
import { shownToasts } from "../preview/ui";
import type { ArchiveGit } from "../shared/archive";

const ref = { kind: "workspace" as const, hostId: "mini", id: "w1", key: '["mini","w1"]' };
function Harness({ active, connect }: { active: typeof ref | null; connect: any }) { useArchiveShortcut(active, connect); return null; }
// jsdom is not a Mac, so the shortcut is Ctrl+Shift+Backspace here.
const press = (extra: Partial<KeyboardEventInit> = {}) => act(() => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", ctrlKey: true, shiftKey: true, ...extra }));
});
const pressAndWait = () => act(async () => { press(); });
afterEach(() => { shownToasts.length = 0; vi.useRealTimers(); });

const dirtyWarning = {
  code: "worktree.uncommitted_changes", params: { files: 729 },
  message: "729 files have uncommitted changes that will be deleted.",
};

const dirty = { branch: "topic", dirty: true, files: 729, ahead: 0, behind: 0 };
function registerGitCheck(git: ArchiveGit | null = dirty) {
  const checkGit = vi.fn(async () => git);
  placeSidebar({ hostId: () => ref.hostId, subscribe: () => () => {}, localHosts: new Set([ref.hostId]),
    initialChoice: null, checkGit, add: () => () => {} });
  return checkGit;
}

it("archives after the user confirms uncommitted changes and Paseo blocks only for those changes", async () => {
  const checkGit = registerGitCheck();
  const archive = vi.fn(async (_id: string, options?: { force: boolean }) => options?.force
    ? { archivedAt: "2027-01-01", error: null }
    : { archivedAt: null, error: dirtyWarning.message, warnings: [dirtyWarning] });
  render(<Harness active={ref} connect={() => ({ workspaces: { archive } })} />);
  await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  expect(shownToasts.at(-1)?.message).toContain("discard changes in 729 files");
  await pressAndWait();
  expect(checkGit).toHaveBeenCalledTimes(2);
  expect(checkGit).toHaveBeenLastCalledWith("w1", { countFiles: true });
  expect(shownToasts.at(-1)?.message).toBe("Workspace archived");
  expect(archive.mock.calls).toEqual([["w1"], ["w1", { force: true }]]);
});

it.each([
  ["another warning", dirty, [dirtyWarning, { code: "agents.running", message: "Agent running" }]],
  ["a plugin with the same code", dirty, [{ ...dirtyWarning, plugin: { id: "other", name: "Other" } }]],
  ["a different file count", dirty, [{ ...dirtyWarning, params: { files: 730 } }]],
  ["an older host that cannot count files", { ...dirty, files: undefined }, [dirtyWarning]],
  ["a missing count in the warning", dirty, [{ ...dirtyWarning, params: undefined }]],
  ["a zero count", { ...dirty, files: 0 }, [{ ...dirtyWarning, params: { files: 0 } }]],
  ["an error without structured warnings", dirty, undefined],
  ["a clean check", { ...dirty, dirty: false, files: 0 }, [dirtyWarning]],
  ["commits ahead only", { ...dirty, dirty: false, files: 0, ahead: 1 }, [dirtyWarning]],
  ["unavailable status", null, [dirtyWarning]],
] as const)("never forces an archive with %s", async (_, git, warnings) => {
  registerGitCheck(git);
  const archive = vi.fn(async () => ({ archivedAt: null, error: dirtyWarning.message, warnings }));
  render(<Harness active={ref} connect={() => ({ workspaces: { archive } })} />);
  await pressAndWait(); await pressAndWait();
  expect(archive).toHaveBeenCalledExactlyOnceWith("w1");
  expect(shownToasts.at(-1)?.kind).toBe("error");
});

it("leaves the workspace alone when only a snapshot showed uncommitted changes", async () => {
  const archive = vi.fn(async () => ({ archivedAt: null, error: dirtyWarning.message, warnings: [dirtyWarning] }));
  const refresh = async () => ({ gitRuntime: { currentBranch: "topic", isDirty: true, aheadOfOrigin: 0 } });
  render(<Harness active={ref} connect={() => ({ workspaces: { archive, ref: () => ({ refresh }) } })} />);
  await pressAndWait(); await pressAndWait();
  expect(archive).toHaveBeenCalledExactlyOnceWith("w1");
  expect(shownToasts.at(-1)?.kind).toBe("error");
});

it("reports a failed override without another retry", async () => {
  registerGitCheck();
  const archive = vi.fn().mockResolvedValueOnce({ archivedAt: null, error: dirtyWarning.message, warnings: [dirtyWarning] })
    .mockResolvedValue({ archivedAt: null, error: "busy", warnings: [dirtyWarning] });
  render(<Harness active={ref} connect={() => ({ workspaces: { archive } })} />);
  await pressAndWait(); await pressAndWait();
  expect(archive).toHaveBeenCalledTimes(2);
  expect(shownToasts.at(-1)).toEqual({ message: "Failed to archive workspace: busy", kind: "error" });
});

it("archives the open workspace on a second press, after a warning on the first", async () => {
  const archive = vi.fn(async () => ({}));
  const connect = vi.fn(() => ({ workspaces: { archive, ref: () => ({ refresh: async () => ({
    gitRuntime: { currentBranch: "topic", isDirty: true, aheadOfOrigin: 0 },
  }) }) } }));
  render(<Harness active={ref} connect={connect} />);
  await pressAndWait();
  expect(archive).not.toHaveBeenCalled();
  expect(shownToasts.at(-1)?.message).toBe("Last reported: uncommitted changes. Press Ctrl+Shift+Backspace again to archive anyway.");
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
