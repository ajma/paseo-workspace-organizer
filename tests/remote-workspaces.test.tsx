import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createRemoteWorkspaces, useRemoteWorkspaces } from "../client/remote-workspaces";
import type { PluginHostSummary } from "@getpaseo/plugin/client";
import { OrganizerSidebar } from "../client/sidebar";
import { getOrganization, makeIndex, metadataCalls, resetHost, setWorkspaces, theme, workspace } from "../preview/host";
import { GROUP_METADATA_KEY } from "../shared/new-workspace-group";
import { workspaceKey } from "../shared/organization";

function fakeHost(entries: any[]) {
  let observer: any;
  const release = vi.fn(), unobserve = vi.fn();
  const list = vi.fn(async () => ({ subscription: { subscribe: (callback: any) => { observer = callback; callback.snapshot({ entries }); return unobserve; }, release } }));
  return { paseo: { workspaces: { list } } as any, list, release, unobserve, observer: () => observer };
}
const remotePr = { id: "mini-1", name: "stingy-catfish", title: "Diagnose watch notifications",
  githubRuntime: { pullRequest: { url: "https://github.com/o/r/pull/9001", state: "OPEN", isMerged: false, isDraft: false, checksStatus: "success", reviewDecision: "approved" },
    refreshedAt: new Date().toISOString() },
  gitRuntime: { currentBranch: "watch-ghosting", isDirty: true, aheadOfOrigin: 2, behindOfOrigin: 0 } };

it("leaves another host's group picks intact, even when a group ID exists on both hosts", async () => {
  resetHost();
  const picks = ["active", "only-on-mini"];
  setWorkspaces(picks.map((id) => workspace(id, id, { hostId: "mini" })));
  const mini = fakeHost(picks.map((id) => ({ ...remotePr, id, metadata: { [GROUP_METADATA_KEY]: id } })));
  const store = createRemoteWorkspaces(() => mini.paseo);
  const sidebar = (index: ReturnType<typeof makeIndex>) => <OrganizerSidebar theme={theme}
    layout={{ compact: false, platform: "web" }} index={index} remoteWorkspaces={store}
    active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn() } as any} dismiss={vi.fn()} />;
  const view = render(sidebar(makeIndex()));
  await screen.findAllByLabelText("PR 9001");
  expect(metadataCalls).toEqual([]);
  const key = workspaceKey("mini", "active");
  expect(getOrganization().workspaces[key]).toBeUndefined();
  const own = makeIndex({ hostId: "mini", entries: [{ id: "active", name: "active", group: "active", links: [] }] });
  view.rerender(sidebar(own));
  await waitFor(() => expect(getOrganization().workspaces[key]?.groupId).toBe("active"));
  expect(metadataCalls).toContainEqual({ hostId: "mini", id: "active", patch: { [GROUP_METADATA_KEY]: null } });
  store.dispose();
});

it("follows each other host's workspace list, applies updates, and stops hosts that leave", async () => {
  const mini = fakeHost([remotePr]);
  const store = createRemoteWorkspaces(() => mini.paseo);
  const changed = vi.fn();
  store.subscribe(changed);
  store.sync(["mini"]);
  await vi.waitFor(() => expect(store.get("mini", "mini-1")?.githubRuntime?.pullRequest?.url).toBe("https://github.com/o/r/pull/9001"));
  expect(mini.list).toHaveBeenCalledWith({ subscribe: {}, page: { limit: 200 }, signal: expect.any(AbortSignal) });
  mini.observer().update({ type: "workspace_update", payload: { kind: "remove", id: "mini-1" } });
  expect(store.get("mini", "mini-1")).toBeUndefined();
  store.sync([]);
  expect(mini.unobserve).toHaveBeenCalledOnce();
  expect(mini.release).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalled();
  store.dispose();
});

it("keeps one subscription and the last snapshot through failover, then forgets a removed host", async () => {
  const mini = fakeHost([remotePr]);
  const connect = vi.fn(() => mini.paseo);
  const store = createRemoteWorkspaces(connect);
  const local = { serverId: "local", label: "Local", status: "online" } as const;
  const hosts = (status: PluginHostSummary["status"]) => [local, { serverId: "mini", label: "Mini", status }];
  const view = renderHook((configured: PluginHostSummary[]) => useRemoteWorkspaces(store, configured, "local"),
    { initialProps: hosts("offline") });
  expect(connect).not.toHaveBeenCalled();
  view.rerender(hosts("online"));
  await waitFor(() => expect(store.get("mini", "mini-1")).toBe(remotePr));
  view.rerender(hosts("offline"));
  view.rerender(hosts("connecting"));
  expect(store.get("mini", "mini-1")).toBe(remotePr);
  expect(mini.release).not.toHaveBeenCalled();
  view.rerender(hosts("online"));
  expect(mini.list).toHaveBeenCalledOnce();
  act(() => mini.observer().snapshot({ entries: [{ ...remotePr, id: "mini-2" }] }));
  expect(store.get("mini", "mini-1")).toBeUndefined();
  expect(store.get("mini", "mini-2")).toBeTruthy();
  view.rerender(hosts("offline"));
  view.rerender([local]);
  expect(mini.release).toHaveBeenCalledOnce();
  expect(store.get("mini", "mini-2")).toBeUndefined();
  view.rerender(hosts("online"));
  await waitFor(() => expect(store.get("mini", "mini-1")).toBe(remotePr));
  view.unmount();
  expect(mini.release).toHaveBeenCalledTimes(2);
  store.dispose();
});

it("cancels a first page interrupted by a disconnect and ignores its late result", async () => {
  let finish!: (result: any) => void;
  const mini = fakeHost([remotePr]);
  const late = { release: vi.fn(), subscribe: vi.fn() };
  mini.list.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const store = createRemoteWorkspaces(() => mini.paseo);
  store.sync(["mini"]);
  store.sync([], ["mini"]);
  expect(mini.list.mock.calls[0][0].signal.aborted).toBe(true);
  store.sync(["mini"]);
  finish({ subscription: late });
  await vi.waitFor(() => expect(store.get("mini", "mini-1")).toBe(remotePr));
  expect(late.subscribe).not.toHaveBeenCalled();
  expect(late.release).toHaveBeenCalledOnce();
  store.dispose();
});

it("shows Paseo's detected PR, its status and git status for workspaces on other hosts", async () => {
  resetHost();
  setWorkspaces([workspace("mini-1", "Diagnose watch notifications", { hostId: "mini", branch: "watch-ghosting" })]);
  const mini = fakeHost([remotePr]);
  render(<OrganizerSidebar theme={theme} layout={{ compact: false, platform: "web" }} index={makeIndex()} remoteWorkspaces={createRemoteWorkspaces(() => mini.paseo)}
    active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("link", { name: "Open PR o/r#9001" })).toBeTruthy());
  expect(screen.getByLabelText("PR 9001").textContent).toBe("9001passed");
  expect(screen.getByLabelText("Uncommitted changes")).toBeTruthy();
});

// Paseo's own subscription class: it replays every registered list each time a host reconnects.
it("does not replay lists of a host that dropped before its first page", async () => {
  const client = dirname(createRequire(import.meta.url).resolve("@getpaseo/client"));
  const { OwnedSubscriptions } = await import(/* @vite-ignore */ pathToFileURL(join(client, "connection/owned.js")).href);
  const connection = new OwnedSubscriptions({ release: async () => {}, failed: () => {} });
  let inFlight: Array<(error: Error) => void> = [];
  const list = async ({ signal }: { signal?: AbortSignal }) => {
    const subscription = connection.observe(() => new Promise((_accept, reject) => inFlight.push(reject)), signal);
    await subscription.ready;
    return { subscription };
  };
  const store = createRemoteWorkspaces(() => ({ workspaces: { list } }) as any);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const requestsPerConnect: number[] = [];
  for (let round = 0; round < 5; round++) {
    store.sync(["mini"]);
    connection.restore();
    requestsPerConnect.push(inFlight.length);
    connection.disconnected();
    const lost = inFlight;
    inFlight = [];
    for (const reject of lost) reject(new Error("Host transport failed"));
    await settle();
    store.sync([]);
    await settle();
  }
  expect(requestsPerConnect).toEqual([1, 1, 1, 1, 1]);
  store.dispose();
});

it("keeps the row's branch and status together when the host sends a Git update first", async () => {
  resetHost();
  setWorkspaces([workspace("mini-1", "Watch", { hostId: "mini", branch: "watch-ghosting" })]);
  const mini = fakeHost([remotePr]);
  const store = createRemoteWorkspaces(() => mini.paseo);
  render(<OrganizerSidebar theme={theme} layout={{ compact: false, platform: "web" }} index={makeIndex()} remoteWorkspaces={store}
    active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn() } as any} dismiss={vi.fn()} />);
  await screen.findByLabelText("Uncommitted changes");
  act(() => mini.observer().update({ type: "workspace_update", payload: { kind: "upsert", workspace: {
    ...remotePr, gitRuntime: { currentBranch: "watch-fix", isDirty: false, aheadOfOrigin: 0, behindOfOrigin: 1 },
  } } }));
  expect(screen.getByLabelText("Branch").textContent).toContain("watch-fix");
  expect(screen.getByLabelText("Branch").textContent).toContain("↓1");
  expect(screen.queryByLabelText("Uncommitted changes")).toBeNull();
  store.dispose();
});
