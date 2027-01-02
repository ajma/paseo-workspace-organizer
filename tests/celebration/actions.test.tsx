import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CelebrationOverlay } from "../../client/celebration/celebration";
import { createCelebrationStore } from "../../client/celebration/store";
import type { CelebrationShortcutActions } from "../../client/celebration/shortcuts";
import { previewCelebration } from "../../shared/celebration/celebration";
import { defaultSettings } from "../../shared/celebration/settings";
import { theme } from "../../preview/host";

const clean = { branch: "feature", dirty: false, ahead: 0, behind: 0 };
const dirty = { ...clean, dirty: true, files: 729, ahead: 2, behind: 0 };
function recap(checkGit: ReturnType<typeof vi.fn>) {
  const store = createCelebrationStore();
  const onArchive = vi.fn(async () => {});
  store.show({ ...previewCelebration, workspaceId: "merged" });
  let keys: CelebrationShortcutActions;
  render(<CelebrationOverlay store={store} theme={theme} layout={{ compact: false, platform: "web" }}
    settings={{ ...defaultSettings, confetti: false }} checkGit={checkGit} onArchive={onArchive}
    shortcuts={{ labels: { archiveWorkspace: "Alt+A", openWorkspace: "Alt+O" },
      subscribe(actions) { keys = actions; return () => {}; } }} />);
  return { store, onArchive, press: () => act(() => { keys.archiveWorkspace?.(); }) };
}

it("shows the merged workspace's status before archiving and rechecks even a clean result", async () => {
  const check = vi.fn().mockResolvedValueOnce(clean).mockResolvedValue(dirty);
  const { onArchive, store } = recap(check);
  expect(screen.getByText("Checking Git…")).toBeTruthy();
  await screen.findByText("Working tree clean");
  fireEvent.click(screen.getByRole("button", { name: "Archive workspace" }));
  await screen.findByText(/Uncommitted changes, 2 commits ahead/);
  expect(check).toHaveBeenCalledWith("merged");
  expect(onArchive).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Archive anyway" }));
  await waitFor(() => expect(onArchive).toHaveBeenCalledExactlyOnceWith("merged", { discardChanges: true, files: 729 }));
  expect(store.getSnapshot()).toBeNull();
});

it("requires an explicit override by shortcut for unknown status", async () => {
  const { press, onArchive } = recap(vi.fn().mockRejectedValue(new Error("offline")));
  press();
  await screen.findByText(/Git status unavailable/);
  press();
  expect(onArchive).not.toHaveBeenCalled();
  await screen.findByRole("button", { name: "Archive anyway" });
  press();
  await waitFor(() => expect(onArchive).toHaveBeenCalledExactlyOnceWith("merged", { discardChanges: false }));
});

it("never archives a dismissed celebration after a slow recheck", async () => {
  let resolve!: (value: typeof clean) => void;
  const check = vi.fn().mockResolvedValueOnce(clean).mockImplementation(() => new Promise((done) => { resolve = done; }));
  const { press, onArchive } = recap(check);
  await screen.findByText("Working tree clean");
  press();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss celebration" }));
  await act(async () => { resolve(clean); });
  expect(onArchive).not.toHaveBeenCalled();
});

it("allows a verified clean workspace to archive on one press", async () => {
  const check = vi.fn().mockResolvedValue(clean);
  const { onArchive, press } = recap(check);
  await screen.findByText("Working tree clean");
  press();
  await waitFor(() => expect(onArchive).toHaveBeenCalledExactlyOnceWith("merged", { discardChanges: false }));
  expect(check).toHaveBeenCalledTimes(2);
});

it("keeps the recap open when a different branch is checked out during confirmation", async () => {
  const check = vi.fn().mockResolvedValueOnce(clean).mockResolvedValue({ ...clean, branch: "new-branch" });
  const { onArchive, press } = recap(check);
  await screen.findByText("Working tree clean");
  press();
  await screen.findByText(/Status changed on new-branch/);
  expect(onArchive).not.toHaveBeenCalled();
});
