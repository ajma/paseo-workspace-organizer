// Follows the workspace list of every other connected host, so cards there show Paseo's detected PR and git status
// even when this plugin is installed only on one host.
import { getPaseoClient, type PluginHostSummary } from "@getpaseo/plugin/client";
import { useEffect, useSyncExternalStore } from "react";

// A workspace as a host's Paseo client lists it (its own type lives in a package plugins can't import).
type PaseoWorkspace = Awaited<ReturnType<ReturnType<typeof getPaseoClient>["workspaces"]["list"]>>["entries"][number];

export function createRemoteWorkspaces(connect: (hostId: string) => ReturnType<typeof getPaseoClient> = getPaseoClient) {
  const hosts = new Map<string, { workspaces: Map<string, PaseoWorkspace>; ready: boolean; stop: () => void }>();
  const listeners = new Set<() => void>();
  let version = 0, disposed = false;
  const notify = () => { version++; listeners.forEach((listener) => listener()); };
  function watch(hostId: string) {
    // A list that never got its first page has no subscription to release; only the signal removes it.
    const lifetime = new AbortController();
    const state = { workspaces: new Map<string, PaseoWorkspace>(), ready: false, stop: () => lifetime.abort() };
    hosts.set(hostId, state);
    let paseo: ReturnType<typeof getPaseoClient>;
    try { paseo = connect(hostId); } catch { hosts.delete(hostId); return; }
    const observed = { subscribe: {}, page: { limit: 200 }, signal: lifetime.signal };
    void paseo.workspaces.list(observed).then((result) => {
      if (disposed || hosts.get(hostId) !== state) { void result.subscription.release(); return; }
      state.ready = true;
      const unobserve = result.subscription.subscribe({
        snapshot: ({ entries }) => { state.workspaces = new Map(entries.map((workspace) => [workspace.id, workspace])); notify(); },
        update: (message) => {
          if (message.type !== "workspace_update") return;
          if (message.payload.kind === "upsert") state.workspaces.set(message.payload.workspace.id, message.payload.workspace);
          else state.workspaces.delete(message.payload.id);
          notify();
        },
        // Genuine subscription errors end the watch. Paseo handles temporary disconnects internally.
        error: () => { if (hosts.get(hostId) === state) { state.stop(); hosts.delete(hostId); notify(); } },
      });
      state.stop = () => { unobserve(); void result.subscription.release(); lifetime.abort(); };
    }, () => {
      lifetime.abort();
      if (hosts.get(hostId) === state) hosts.delete(hostId);
    });
  }
  return {
    // Paseo reattaches established subscriptions to the same server after a connection change.
    // Only open a new watch online, and cancel an unfinished first page when its host drops.
    sync(online: readonly string[], configured: readonly string[] = online) {
      if (disposed) return;
      for (const [hostId, state] of hosts) {
        if (configured.includes(hostId) && (state.ready || online.includes(hostId))) continue;
        hosts.delete(hostId);
        state.stop();
      }
      for (const hostId of online) if (!hosts.has(hostId)) watch(hostId);
    },
    get: (hostId: string, workspaceId: string) => hosts.get(hostId)?.workspaces.get(workspaceId),
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getVersion: () => version,
    dispose() { disposed = true; for (const state of hosts.values()) state.stop(); hosts.clear(); listeners.clear(); },
  };
}
export type RemoteWorkspaces = ReturnType<typeof createRemoteWorkspaces>;

const none = () => () => {};
const zero = () => 0;
export function useRemoteWorkspaces(store: RemoteWorkspaces | undefined, hosts: readonly PluginHostSummary[], ownHostId?: string) {
  useSyncExternalStore(store?.subscribe ?? none, store?.getVersion ?? zero);
  useEffect(() => {
    const others = hosts.filter((host) => host.serverId !== ownHostId);
    store?.sync(others.filter((host) => host.status === "online").map((host) => host.serverId),
      others.map((host) => host.serverId));
  }, [store, hosts, ownHostId]);
  useEffect(() => () => store?.sync([]), [store]);
  return store;
}
