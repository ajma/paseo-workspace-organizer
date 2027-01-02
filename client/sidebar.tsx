import {
  getPaseoClient, openExternalUrl, useAgent, useHosts, useProjects, useSettings, useWorkspace, useWorkspaces,
  type AgentRef, type PluginSidebarViewProps, type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { descendants, preferences, dissolveGroup, emptyDetails, matchesSearch, mergeLinks, orderLinks, organization, placeGroup, placeWorkspace, searchTerms,
  type Group, type Organization } from "../shared/organization";
import { compareProjects, NO_PROJECT, prBucket, prBuckets, projectBucket, type GroupBy } from "../shared/grouping";
import { useDragDrop, useDragging, useTargetGroup, type DragPayload, type DropPosition } from "./drag";
import { Button, ConfirmRemoval, ErrorText, type Theme } from "./controls";
import { GroupEditor, groupPath, removeGroupMessage, WorkspaceEditor, type Save } from "./editors";
import { useWorkspaceIndex, type WorkspaceIndex } from "./workspace-index";
import type { IndexEvent } from "../shared/workspace-index";
import { exactTag, facetKeys, filtersSchema, hasFilters, matchesFilters, prFilters, statuses, tagName, type FilterOptionIds } from "../shared/search";
import { SearchToolbar } from "./search-toolbar";
import { useQueuedSave } from "./queued-save";
import { useBracketShortcuts } from "./paseo-shortcuts";
import type { GithubLink } from "../shared/organization";
import { chooseSidebarHost, initializeSidebarHost, useSidebarHosts } from "./sidebar-placement";
import { sidebarHostFor } from "../shared/sidebar-placement";
import { Dropdown } from "./dropdown";
import { githubStatusLabel, type GithubStatus } from "../shared/github-status";
import { font } from "./typography";
import { formatActivity, lastActivityAt, runTimes } from "../shared/activity";
import { agentLabels } from "../shared/agent-labels";
import { cards, defaultCardSettings, effectiveCard, type CardField, type CardMode, type LabelLimit, type TitleLines } from "../shared/cards";
import { copyText, Icon, ProjectIcon, useToast } from "@getpaseo/plugin/client/ui";
import { WorkspaceCardView, type CardLink, type CardModel } from "./card";
import { noWorkspaceAgents, useAgentsByWorkspace, useProviderCatalog, type WorkspaceAgents } from "./agents";
import { compareWorkspaces, type SortMode } from "../shared/sort";
import { useLabelColors, type LabelColorStore } from "./label-colors";
import { useRemoteWorkspaces, type RemoteWorkspaces } from "./remote-workspaces";
import { useLiveGit } from "./live-git";
import { checkWorkspaceGit } from "./archive-check";
import type { ArchiveConfirmation } from "../shared/archive";
import { archiveWorkspace, useArchiveShortcut, useRowArchiver } from "./archive-shortcut";
import { Leaving } from "./motion";
import { dismissRootProps, useCloseOnLeave, useDismiss } from "./dismiss";
import { GROUP_HEADER, stickyTop, SUBGROUP_HEADER } from "../shared/group-header";
import { blend, groupTint, type GroupColorFill } from "../shared/group-colors";
import { JumpToActiveButton, useJumpToActive } from "./jump-to-active";
import { collapsedAround, groupChain } from "../shared/jump-to-active";
import { Collapsible, TurningChevron } from "./collapsible";
import { backgroundBehind, canHover, historyShortcutLabel, hostBadge, isElectron, onHistoryInput, readHostAppearance, readLocalHostIds } from "./web";
import { useDevicePreferencesSync, useWindowView } from "./window-view";
import { detectedStatus, workspaceEntry } from "../shared/workspace-entry";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { ToolbarChip } from "../shared/toolbar";
import { useWorkspaceHistory } from "./history";
import { fileNewWorkspaces, GROUP_METADATA_KEY } from "../shared/new-workspace-group";
import { identityText, isDarkSurface, tagGroupColor, type IdentityColor } from "../shared/identity-colors";

type Snapshot = PluginWorkspaceSnapshot;
const visibleWorkspace = (workspace: Snapshot) => !workspace.background && !workspace.archivingAt;
const defaultDetails = emptyDetails();
const noGithubStatuses: Record<string, GithubStatus> = {};
const noWorkspaces: readonly WorkspaceRef[] = [];

// One clock for every row so relative activity times stay current.
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(timer); }, [intervalMs]);
  return now;
}

type ReadySettings = Extract<ReturnType<typeof useSettings<typeof organization.schema>>, { status: "ready" }>;
type ResolveLinks = (input: { hostId: string; workspaceId: string; numbers: number[] }) =>
  Promise<{ links: GithubLink[]; errors: string[] }>;
type Editor = { kind: "group"; group?: Group; parentId: string | null }
  | { kind: "workspace"; reference: WorkspaceRef; title: string; defaultName: string } | null;

type CardConfig = { fields: ReadonlySet<CardField>; labelLimit: LabelLimit; titleLines: TitleLines };
type WorkspaceDrag = Extract<DragPayload, { kind: "workspace" }>;
type RowDrop = (key: string, bucket: string, groupId: string | null | undefined, payload: WorkspaceDrag, position: DropPosition) => void;

function linkTone(status: GithubStatus | undefined): CardLink["tone"] {
  if (status?.state === "merged") return "success";
  if (status?.checks === "failure" || status?.review === "changes_requested") return "danger";
  return status?.checks === "success" ? "success" : "muted";
}

// The workspace's latest top-level agent, resolved to readable provider, model and thinking names.
function WithAgent({ agent, hostId, children }: { agent: AgentRef; hostId: string; children: (agent: CardModel["agent"]) => ReactNode }) {
  const snapshot = useAgent(agent, (item) => ({ provider: item.provider, model: item.model, thinkingOptionId: item.thinkingOptionId, status: item.status }));
  const catalog = useProviderCatalog(hostId);
  return <>{children(snapshot ? { ...agentLabels(catalog, snapshot), modelId: snapshot.model, status: snapshot.status } : null)}</>;
}

const WorkspaceRow = memo(function WorkspaceRow({ reference, theme, navigation, active, now, details, detectedLinks, gitBranch, git, github, hostLabel, hostIconOnly, hostColor, card, labelList, setEditor, openInBrowser, rowRef, backdrop, main, running, done, failed, bucket, groupId, ownGroups, manual, busy, onDropRow }: WorkspaceAgents & {
  reference: WorkspaceRef; theme: Theme; navigation: PluginSidebarViewProps["navigation"]; active: boolean; now: number;
  details: ReturnType<typeof emptyDetails>; detectedLinks: ReturnType<typeof mergeLinks>; gitBranch: string | null; git: CardModel["git"]; hostLabel?: string;
  hostIconOnly: boolean; hostColor: IdentityColor | null;
  github: Record<string, GithubStatus>; card: CardConfig;
  labelList: readonly { name: string; color: IdentityColor }[];
  setEditor: (editor: Editor) => void;
  bucket: string; groupId: string | null | undefined; ownGroups: boolean; manual: boolean; busy: boolean; onDropRow: RowDrop;
  openInBrowser?: (url: string, workspace: WorkspaceRef) => void;
  // The open workspace's row hands its element to the Current workspace button.
  rowRef?: (node: unknown) => void;
  // The solid color under the row inside a colored group.
  backdrop?: string;
}) {
  const workspace = useWorkspace(reference);
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const key = reference.key;
  const pinned = Boolean(workspace?.pinnedAt);
  const dnd = useDragDrop({
    payload: ((ownGroups && !pinned) || manual) && !busy ? { kind: "workspace", key, bucket, pinned } : null,
    label: workspace?.title ?? workspace?.name ?? "Workspace",
    group: bucket,
    // Manual sort allows positioning before or after a row. Other sorts only move a workspace into a different group.
    decide: (payload, ratio) => {
      if (payload.kind !== "workspace" || payload.key === key || busy) return null;
      // Pinned workspaces only reorder among themselves: they stay above the groups, whichever group they belong to.
      if (payload.pinned !== pinned) return null;
      const sameGroup = payload.bucket === bucket;
      if (!ownGroups && !sameGroup) return null;
      if (!manual) return sameGroup ? null : ownGroups ? "inside" : null;
      return ratio < 0.5 ? "before" : "after";
    },
    onDrop: (payload, position) => {
      if (payload.kind === "workspace") onDropRow(key, bucket, groupId, payload, position);
    },
  });
  // Archiving animates the row away first, then asks the host; if that fails the row comes back.
  const [pendingArchive, setPendingArchive] = useState<ArchiveConfirmation | null>(null);
  const leaving = pendingArchive !== null;
  const [inspecting, setInspecting] = useState(false);
  const live = useLiveGit(reference, (active || inspecting) && !leaving, gitBranch ?? workspace?.branch ?? null, git);
  const archive = (confirmed: ArchiveConfirmation) => setPendingArchive((pending) => pending ?? confirmed);
  useRowArchiver(reference.key, archive);
  const nodeRef = useCallback((node: unknown) => { dnd.ref(node); rowRef?.(node); }, [dnd.ref, rowRef]);
  if (!workspace) return null;
  const title = workspace.title ?? workspace.name;
  const { branch } = live;
  const activityAt = lastActivityAt([workspace.lastPromptAt, workspace.statusEnteredAt, workspace.createdAt]);
  const base: Omit<CardModel, "agent"> = {
    title, workspaceName: workspace.name, indicator: workspace.indicator, indicatorLabel: workspace.indicatorLabel,
    project: workspace.projectDisplayName, hostLabel, hostColor, hostIconOnly,
    branch, git: live.git, directory: workspace.directory,
    projectPath: workspace.projectRootPath, statusSince: lastActivityAt([workspace.statusEnteredAt]), lastActivityAt: activityAt,
    labels: [...new Set([...workspace.labels, ...details.tags])].map((name) => ({ name,
      source: workspace.labels.includes(name) ? "label" as const : "tag" as const,
      color: labelList.find((label) => label.name.toLowerCase() === name.toLowerCase())?.color ?? tagGroupColor(tagName(name), labelList, tagName) })),
    notes: details.subtitle || null,
    links: orderLinks(mergeLinks(detectedLinks, details.links)).map((link) => ({ ...link, status: githubStatusLabel(github[link.url]) || null,
      tone: linkTone(github[link.url]), hint: [githubStatusLabel(github[link.url]), github[link.url]?.error].filter(Boolean).join(". "),
      state: github[link.url]?.state, checks: github[link.url]?.checks ?? null, review: github[link.url]?.review ?? null })),
    subtasks: { running, done, failed },
    timer: runTimes(workspace, now), lastActivity: activityAt === null ? null : formatActivity(activityAt, now),
  };
  const render = (agent: CardModel["agent"]) => <WorkspaceCardView theme={theme} model={{ ...base, agent }} fields={card.fields}
    labelLimit={card.labelLimit} titleLines={card.titleLines} active={active}
    nodeRef={nodeRef} observeVisibility backdrop={backdrop} dropLine={dnd.position === "inside" ? null : dnd.position}
    // Without a project, the row falls back to its agent's mark or status ring.
    projectIcon={workspace.project ? <ProjectIcon project={workspace.project} size={font.md} /> : undefined}
    onOpen={() => navigation.openWorkspace(reference)}
    actions={{
      setInspecting, checkGit: () => checkWorkspaceGit(reference), onArchive: archive,
      onEdit: () => setEditor({ kind: "workspace", reference, title, defaultName: workspace.name }),
      onCopyPath: workspace.directory ? () => void copyText(workspace.directory).then(() => toast.show("Path copied")) : undefined,
      onCopyBranch: branch ? () => void copyText(branch).then(() => toast.show("Branch name copied")) : undefined,
      pinned,
      onTogglePin: () => {
        try {
          void getPaseoClient(reference.hostId).workspaces.ref(reference.id).setPinned(!workspace.pinnedAt)
            .catch((failure: unknown) => toast.error(`Couldn't ${workspace.pinnedAt ? "unpin" : "pin"} workspace: ${failure instanceof Error ? failure.message : String(failure)}`));
        } catch { toast.error("Host is not connected."); }
      },
    }}
    onOpenLink={(url) => {
      setError(null);
      // In the desktop app links open as a browser tab in this workspace; elsewhere Paseo has no workspace browser.
      if (openInBrowser && isElectron()) { openInBrowser(url, reference); return; }
      void openExternalUrl(url).catch((failure: unknown) => setError(String(failure)));
    }}>
    <ErrorText theme={theme} message={error} />
  </WorkspaceCardView>;
  return <Leaving leaving={leaving} onGone={() => {
    if (pendingArchive) archiveWorkspace(reference, pendingArchive, toast, undefined, () => setPendingArchive(null));
  }}>
    {main ? <WithAgent agent={main} hostId={reference.hostId}>{render}</WithAgent> : render(null)}
  </Leaving>;
});

export function OrganizerSidebar(props: PluginSidebarViewProps & { index: WorkspaceIndex; labelColors?: LabelColorStore;
  openCardSettings?: () => void; remoteWorkspaces?: RemoteWorkspaces; openInBrowser?: (url: string, workspace: WorkspaceRef) => void;
  resolveLinks?: ResolveLinks }) {
  const settings = useSettings(organization);
  const device = useSettings(preferences);
  // Per-device preferences, with quick successive changes saved one after another.
  const { values: prefs, update: updatePrefs } = useQueuedSave(device);
  useDevicePreferencesSync(device);
  // Collapsed groups, sort and grouping belong to this window, so two windows can differ.
  const { view, update: updateView } = useWindowView(prefs, updatePrefs);
  const runtime = useWorkspaceIndex(props.index);
  // Paseo only tells this sidebar about organization changes it saved itself; the index reports the host's revision,
  // so an edit made outside Paseo (a script adding links) reloads it here, once per new revision.
  const indexRevision = runtime?.organizationRevision ?? null;
  const reloadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!indexRevision || settings.status !== "ready" || indexRevision === settings.revision || reloadedFor.current === indexRevision) return;
    reloadedFor.current = indexRevision;
    void settings.reload();
  }, [indexRevision]);
  // Groups from: when several hosts run the plugin, the saved pick tells every copy whose sidebar to show.
  const sidebarHosts = useSidebarHosts();
  const allHosts = useHosts();
  const savedHost = prefs ? prefs.sidebarHost : undefined;
  // Switching hands the sidebar to another copy and removes this one, so it only happens once the pick is saved: this
  // effect runs after the preference queue has sent it. A sidebar's first value only fills in a missing pick.
  const seenHost = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (savedHost === undefined) return;
    if (seenHost.current === undefined) initializeSidebarHost(savedHost);
    else if (seenHost.current !== savedHost) chooseSidebarHost(savedHost);
    seenHost.current = savedHost;
  }, [savedHost]);
  const localHosts = readLocalHostIds();
  const hostChoice = sidebarHosts.running.length > 1 ? {
    hosts: sidebarHosts.running.map((id) => ({ id, label: `${allHosts.find((host) => host.serverId === id)?.label ?? id}${localHosts.has(id) ? " (this computer)" : ""}` })),
    current: sidebarHostFor({ chosen: sidebarHosts.chosen, localHosts, running: new Set(sidebarHosts.running), waited: true }),
    // This computer's host is the default, so picking it clears the pick.
    choose: (id: string) => { const sidebarHost = localHosts.has(id) ? null : id; updatePrefs((values) => ({ ...values, sidebarHost })); },
  } : undefined;
  useArchiveShortcut(props.active.workspace);
  const cardSettings = useSettings(cards);
  const cardValues = cardSettings.status === "ready" ? cardSettings.values : null;
  const titleLines = prefs?.titleLines ?? "2";
  const card = useMemo(() => effectiveCard(cardValues ?? defaultCardSettings(), props.layout.compact, titleLines),
    [cardValues, props.layout.compact, titleLines]);
  if (settings.status !== "ready") return <View style={{ padding: 12, gap: 8 }}>
    <Text style={{ color: props.theme.colors.foregroundMuted, fontSize: font.md }}>{settings.status === "loading" ? "Loading workspaces…" : settings.error}</Text>
    {settings.status !== "loading" ? <Button theme={props.theme} label="Try again" onPress={() => void settings.reload()} /> : null}
  </View>;
  const cardMode = { ready: cardSettings.status === "ready" && !cardSettings.saving,
    value: cardSettings.status === "ready" ? cardSettings.values.mode : "custom" as CardMode,
    set: (mode: CardMode) => { if (cardSettings.status === "ready") void cardSettings.save({ ...cardSettings.values, mode }, cardSettings.revision); } };
  return <WorkspaceTree {...props} settings={settings} runtime={runtime} cardMode={cardMode}
    card={card}
    // Without a browser-tab opener, rows fall back to the default browser.
    openInBrowser={!prefs || prefs.linksInPaseo ? props.openInBrowser : undefined}
    collapsed={view ? view.collapsed : []}
    canCollapse={Boolean(view)}
    toggleCollapsed={(id) => updateView((values) => ({ ...values, collapsed: values.collapsed.includes(id)
      ? values.collapsed.filter((item) => item !== id) : [...values.collapsed, id] }))}
    setCollapsed={(ids, collapse) => updateView((values) => ({ ...values, collapsed: collapse
      ? [...new Set([...values.collapsed, ...ids])] : values.collapsed.filter((item) => !ids.includes(item)) }))}
    sort={view ? view.sort : "manual"}
    canSort={Boolean(view)}
    setSort={(sort) => updateView((values) => ({ ...values, sort }))}
    hostChoice={hostChoice} localHosts={localHosts}
    toolbar={prefs ? { order: prefs.toolbarOrder, labels: prefs.toolbarLabels,
      setOrder: (toolbarOrder) => updatePrefs((values) => ({ ...values, toolbarOrder })),
      setLabels: (toolbarLabels) => updatePrefs((values) => ({ ...values, toolbarLabels })) } : undefined}
    stickyHeaders={prefs ? prefs.stickyHeaders : true}
    groupColorFill={prefs ? prefs.groupColorFill : "group"}
    groupBy={view ? view.groupBy : "groups"}
    setGroupBy={(groupBy) => updateView((values) => ({ ...values, groupBy }))}
    displayError={device.status === "invalid" || device.status === "error" ? device.error : device.saveError} />;
}

function WorkspaceTree({ theme, navigation, active, layout, settings, runtime, collapsed, toggleCollapsed, setCollapsed, canCollapse, sort, setSort, canSort, groupBy, setGroupBy, toolbar, hostChoice, localHosts, stickyHeaders, groupColorFill, displayError, index, labelColors, card, openCardSettings, cardMode, remoteWorkspaces, openInBrowser, resolveLinks }: PluginSidebarViewProps & {
  localHosts: ReadonlySet<string>;
  settings: ReadySettings; runtime: IndexEvent | null; collapsed: string[]; toggleCollapsed: (id: string) => void;
  setCollapsed: (ids: string[], collapse: boolean) => void;
  sort: SortMode; setSort: (sort: SortMode) => void; canSort: boolean; groupBy: GroupBy; setGroupBy: (groupBy: GroupBy) => void;
  toolbar?: { order: readonly string[]; labels: boolean; setOrder: (order: ToolbarChip[]) => void; setLabels: (labels: boolean) => void };
  hostChoice?: { hosts: { id: string; label: string }[]; current: string | null; choose: (id: string) => void };
  stickyHeaders: boolean; groupColorFill: GroupColorFill;
  canCollapse: boolean; displayError: string | null; index: WorkspaceIndex; labelColors?: LabelColorStore; card: CardConfig; openCardSettings?: () => void;
  cardMode: { ready: boolean; value: CardMode; set: (mode: CardMode) => void }; remoteWorkspaces?: RemoteWorkspaces; resolveLinks?: ResolveLinks;
  openInBrowser?: (url: string, workspace: WorkspaceRef) => void;
}) {
  const labelList = useLabelColors(labelColors);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(() => filtersSchema.parse({}));
  const [editor, setEditor] = useState<Editor>(null);
  const lastEditor = useRef<{ title: string; element: ReactNode } | null>(null);
  const [treeHeight, setTreeHeight] = useState(0), [toolbarHeight, setToolbarHeight] = useState(0);
  const now = useNow(60_000);
  const hosts = useHosts();
  // Rows follow each host's badge choice in Paseo (Name, Icon or Hidden), with Paseo's defaults.
  const hostAppearance = readHostAppearance();
  const hostBadgeFor = (hostId: string) => hostBadge(hostAppearance.get(hostId)?.badge, localHosts.has(hostId));
  const remote = useRemoteWorkspaces(remoteWorkspaces, hosts, runtime?.hostId);
  // PR links and git status: this installation's host from the daemon side, every other host from its own workspace list.
  const indexEntries = runtime?.entries;
  const entriesById = useMemo(() => new Map(indexEntries?.map((entry) => [entry.id, entry])), [indexEntries]);
  const knownGithub = runtime?.github ?? noGithubStatuses;
  const remoteDetails = useMemo(() => new WeakMap<NonNullable<ReturnType<RemoteWorkspaces["get"]>>, {
    entry: ReturnType<typeof workspaceEntry>; github: Record<string, GithubStatus>;
  }>(), [knownGithub]);
  const remoteDetailsFor = (hostId: string, id: string) => {
    const workspace = remote?.get(hostId, id);
    if (!workspace) return undefined;
    const cached = remoteDetails.get(workspace);
    if (cached) return cached;
    const url = workspace.githubRuntime?.pullRequest?.url;
    const status = url && !knownGithub[url] ? detectedStatus(workspace) : null;
    const details = { entry: workspaceEntry(workspace), github: url && status ? { ...knownGithub, [url]: status } : knownGithub };
    remoteDetails.set(workspace, details);
    return details;
  };
  const entryFor = (hostId: string, id: string) => {
    if (runtime?.hostId === hostId) return entriesById.get(id) ?? null;
    return remoteDetailsFor(hostId, id)?.entry ?? null;
  };
  const githubFor = (hostId: string, id: string): Record<string, GithubStatus> => {
    if (runtime?.hostId === hostId) return knownGithub;
    return remoteDetailsFor(hostId, id)?.github ?? knownGithub;
  };
  const value = settings.values;
  const queryActive = Boolean(query.trim());
  const filtersActive = hasFilters(filters);
  // Search text opens every group so its matches show; filters only narrow the list, so collapsing stays the user's.
  const searching = queryActive;
  // Either one hides groups with nothing left to show.
  const filtering = queryActive || filtersActive;
  const agentsByWorkspace = useAgentsByWorkspace();
  const tagGroups = useWorkspaces({ where: visibleWorkspace, groupBy: (workspace) => {
    const names = [...workspace.labels, ...(value.workspaces[workspace.ref.key]?.tags ?? [])].map(tagName).filter(Boolean);
    return [...new Map(names.map((name) => [name.toLowerCase(), name]))].map(([key, title]) => ({ key, title }));
  } });
  const fullTags = useWorkspaces({ where: visibleWorkspace, groupBy: (workspace) => {
    const names = [...workspace.labels, ...(value.workspaces[workspace.ref.key]?.tags ?? [])].map((name) => name.trim()).filter(Boolean);
    return [...new Map(names.map((name) => [name.toLowerCase(), name]))].map(([key, title]) => ({ key, title }));
  } });
  // Each tag group lists its individual tags beneath it, unless its only tag is the group name itself.
  const tagsByGroup = new Map<string, string[]>();
  for (const tag of fullTags) {
    const name = tag.title ?? tag.key;
    const key = tagName(name).toLowerCase();
    const group = tagsByGroup.get(key);
    if (group) group.push(name);
    else tagsByGroup.set(key, [name]);
  }
  const tagOptions = tagGroups.map((group) => {
    const label = group.title ?? group.key;
    const children = tagsByGroup.get(group.key)?.sort((a, b) => a.localeCompare(b)) ?? [];
    const single = children.length === 1 && children[0].toLowerCase() === group.key;
    return { id: group.key, label, children: single ? [] : children.map((tag) => ({ id: exactTag(tag), label: tag })) };
  }).sort((a, b) => a.label.localeCompare(b.label));
  const projectGroups = useWorkspaces({ where: visibleWorkspace, groupBy: projectBucket });
  const projectRefs = new Map(useProjects().map((ref) => [ref.key, ref]));
  const hostLabels = new Map(hosts.map((host) => [host.serverId, host.label]));
  const projectNames = new Map<string, number>();
  for (const group of projectGroups) {
    const key = (group.title ?? group.key).toLowerCase();
    projectNames.set(key, (projectNames.get(key) ?? 0) + 1);
  }
  // Name each project plainly; add "on <host>" only when another listed project shares its name.
  const projectOptions = projectGroups.map((group) => {
    const name = group.title ?? group.key;
    if (group.key === NO_PROJECT.key) return { id: group.key, label: name };
    const hostId = group.items[0]?.hostId;
    const shared = (projectNames.get(name.toLowerCase()) ?? 0) > 1;
    const hostLabel = hostId && (hostLabels.get(hostId) ?? hostId);
    return { id: group.key, label: shared && hostLabel ? `${name} on ${hostLabel}` : name,
      project: projectRefs.get(group.key) };
  }).sort((a, b) => compareProjects({ key: a.id, title: a.label }, { key: b.id, title: b.label }));
  const projectByKey = new Map(projectOptions.map((option) => [option.id, option]));
  const prStatesFor = (workspace: Snapshot) => {
    const pulls = mergeLinks(entryFor(workspace.hostId, workspace.id)?.links ?? [], value.workspaces[workspace.ref.key]?.links ?? [])
      .filter((link) => link.kind === "pr");
    if (!pulls.length) return [];
    const statuses = githubFor(workspace.hostId, workspace.id);
    return pulls.map((link) => statuses[link.url]?.state ?? "unknown");
  };
  const factsFor = (workspace: Snapshot, withPrStates: boolean) => ({ indicator: workspace.indicator,
    tags: [...workspace.labels, ...(value.workspaces[workspace.ref.key]?.tags ?? [])],
    hostId: workspace.hostId, projectKey: projectBucket(workspace).key, prStates: withPrStates ? prStatesFor(workspace) : undefined });
  const groupPaths = new Map<string, string>();
  const matchesQuery = (workspace: Snapshot) => {
    if (!queryActive) return true;
    const details = value.workspaces[workspace.ref.key] ?? defaultDetails;
    const entry = entryFor(workspace.hostId, workspace.id);
    if (details.groupId && !groupPaths.has(details.groupId)) groupPaths.set(details.groupId, groupPath(value.groups, details.groupId));
    return matchesSearch(query, searchTerms(workspace.title ?? workspace.name, entry?.branch ?? workspace.branch, workspace.labels, details,
      mergeLinks(entry?.links ?? [], details.links), details.groupId ? [groupPaths.get(details.groupId)!] : []));
  };
  const shown = (workspace: Snapshot) => visibleWorkspace(workspace)
    && (!filtersActive || matchesFilters(factsFor(workspace, filters.prs.length > 0), filters)) && matchesQuery(workspace);
  // How many workspaces each filter option would show, given the search text and the other tabs' selections.
  const facetOptions: FilterOptionIds = { statuses, prs: prFilters,
    tags: tagOptions.flatMap((option) => [option.id, ...(option.children ?? []).map((child) => child.id)]),
    hostIds: hosts.map((host) => host.serverId), projectKeys: projectOptions.map((option) => option.id) };
  const filterCountsQuery = { where: (workspace: Snapshot) => visibleWorkspace(workspace) && matchesQuery(workspace),
    groupBy: (workspace: Snapshot) => facetKeys(factsFor(workspace, true), filters, facetOptions) };
  const orderBy = useMemo(() => compareWorkspaces(sort, value.workspaceOrder), [sort, value.workspaceOrder]);
  // Filter and sort once. Manual groups are laid out from the items in the single bucket.
  const ownGroups = groupBy === "groups";
  // Pinned workspaces leave their group for a section above them all. A list without headers has no use for one: they
  // simply sort first there.
  const pinsApart = ownGroups ? value.groups.length > 0 : groupBy !== "none";
  const shownBuckets = useWorkspaces({ where: shown, orderBy, groupBy: (workspace) => {
    if (pinsApart && workspace.pinnedAt) return PINNED;
    if (groupBy === "host") return { key: workspace.hostId, title: hostLabels.get(workspace.hostId) ?? workspace.hostId };
    if (groupBy === "project") {
      const bucket = projectBucket(workspace);
      return { key: bucket.key, title: projectByKey.get(bucket.key)?.label ?? bucket.title };
    }
    if (groupBy === "pr") return prBucket(prStatesFor(workspace));
    return "all";
  } });
  const pinnedRows = shownBuckets.find((bucket) => bucket.key === PINNED)?.items ?? noWorkspaces;
  const shownGroups = shownBuckets.filter((bucket) => bucket.key !== PINNED);
  const groupRows = ownGroups ? shownGroups[0]?.items ?? noWorkspaces : noWorkspaces;
  const hasRows = shownBuckets.length > 0;
  const fixedOrder = groupBy === "pr" ? prBuckets : null;
  const buckets = ownGroups ? [] : shownGroups.map((group) => ({ ...group,
    title: fixedOrder?.find((bucket) => bucket.key === group.key)?.title ?? group.title ?? group.key })).sort((a, b) => fixedOrder
    ? fixedOrder.findIndex((bucket) => bucket.key === a.key) - fixedOrder.findIndex((bucket) => bucket.key === b.key)
    : groupBy === "host" ? hosts.findIndex((host) => host.serverId === a.key) - hosts.findIndex((host) => host.serverId === b.key)
    : compareProjects(a, b));
  const save: Save = (next, revision) => settings.save(next, revision);
  const closeEditor = () => { setEditor(null); if (settings.saveError) void settings.reload(); };
  const busy = settings.saving || editor !== null;
  const manual = sort === "manual";
  const dragging = useDragging();
  // The group a dragged workspace would land in is outlined whole, so a drop anywhere on it is clearly "into this group".
  const targetGroup = useTargetGroup();
  const dropHighlight = (id: string) => targetGroup === id
    ? { outlineWidth: 1, outlineStyle: "solid", outlineColor: theme.colors.accent, backgroundColor: theme.colors.surface1 } as object : {};
  const groupLayout = useMemo(() => {
    const children = new Map<string | null, Group[]>();
    for (const group of value.groups) {
      const siblings = children.get(group.parentId);
      if (siblings) siblings.push(group);
      else children.set(group.parentId, [group]);
    }
    const rows = new Map<string | null, WorkspaceRef[]>();
    for (const ref of groupRows) {
      const id = value.workspaces[ref.key]?.groupId ?? null;
      const siblings = rows.get(id);
      if (siblings) siblings.push(ref);
      else rows.set(id, [ref]);
    }
    const counts = new Map<string, number>();
    const count = (id: string): number => {
      const known = counts.get(id);
      if (known !== undefined) return known;
      const total = (rows.get(id)?.length ?? 0) + (children.get(id) ?? []).reduce((sum, group) => sum + count(group.id), 0);
      counts.set(id, total);
      return total;
    };
    return { children, rows, count };
  }, [groupRows, value.groups, value.workspaces]);
  const members = (id: string | null) => groupLayout.rows.get(id) ?? noWorkspaces;
  const countMembers = groupLayout.count;
  const commit = (next: Organization | null) => { if (next && !settings.saving) void save(next, settings.revision); };

  // Resolve siblings on drop so retained rows can reuse their callbacks across search and filter updates.
  const latestRowDrop = useRef<RowDrop>(() => {});
  const onDropRow = useCallback<RowDrop>((...args) => latestRowDrop.current(...args), []);
  useLayoutEffect(() => {
    latestRowDrop.current = (key, bucket, groupId, payload, position) => {
      const rows = ownGroups && bucket !== PINNED ? members(groupId ?? null) : shownBuckets.find((group) => group.key === bucket)?.items ?? noWorkspaces;
      const siblings = rows.map((ref) => ref.key);
      const rest = siblings.filter((item) => item !== payload.key);
      const before = position === "before" ? key : position === "after" ? rest[rest.indexOf(key) + 1] ?? null : null;
      commit(placeWorkspace(value, payload.key, { groupId, siblings, before }));
    };
  });
  // Group headers (your groups only): a workspace drops inside; a group drops above, below or inside.
  function headerDrag(group: Group | null): DragSpec {
    const id = group?.id ?? null;
    return {
      payload: group && !busy ? { kind: "group", id: group.id } : null,
      group: id ?? "",
      decide: (payload, ratio) => {
        if (busy) return null;
        if (payload.kind === "workspace") return payload.pinned ? null : "inside";
        if (!group) return "inside";
        if (payload.id === group.id || descendants(value.groups, payload.id).has(group.id)) return null;
        return ratio < 0.3 ? "before" : ratio > 0.7 ? "after" : "inside";
      },
      onDrop: (payload, position) => {
        if (payload.kind === "workspace") {
          commit(placeWorkspace(value, payload.key, { groupId: id, siblings: members(id).map((ref) => ref.key), before: null }));
          return;
        }
        if (!group || position === "inside") { commit(placeGroup(value, payload.id, { parentId: id, before: null })); return; }
        const siblings = value.groups.filter((item) => item.parentId === group.parentId && item.id !== payload.id).map((item) => item.id);
        const before = position === "before" ? group.id : siblings[siblings.indexOf(group.id) + 1] ?? null;
        commit(placeGroup(value, payload.id, { parentId: group.parentId, before }));
      },
    };
  }
  // `tints`: the whole-group tints of the colored groups the rows sit in, which hovered and open rows keep showing.
  function renderRows(rows: readonly WorkspaceRef[], bucket: string, groupId: string | null | undefined, tints: readonly string[] = []) {
    const backdrop = tints.length ? blend(listBackground ?? theme.colors.surface0, tints) : undefined;
    return rows.map((ref) => {
      const entry = entryFor(ref.hostId, ref.id);
      const badge = hostBadgeFor(ref.hostId);
      return <WorkspaceRow key={ref.key} reference={ref} theme={theme} navigation={navigation} now={now} openInBrowser={openInBrowser}
        active={ref.key === active.workspace?.key} details={value.workspaces[ref.key] ?? defaultDetails} {...(agentsByWorkspace.get(ref.key) ?? noWorkspaceAgents)}
        github={githubFor(ref.hostId, ref.id)} card={card} labelList={labelList}
        gitBranch={entry?.branch ?? null} git={entry?.git ?? null} detectedLinks={entry?.links ?? defaultDetails.links}
        hostLabel={hosts.length > 1 && badge !== "hidden" ? hostLabels.get(ref.hostId) : undefined}
        hostIconOnly={badge === "icon"} hostColor={hostAppearance.get(ref.hostId)?.color ?? null}
        setEditor={setEditor} bucket={bucket} groupId={groupId} ownGroups={ownGroups} manual={manual} busy={busy} onDropRow={onDropRow}
        rowRef={ref.key === active.workspace?.key ? jumpToActive.rowRef : undefined} backdrop={backdrop} />;
    });
  }
  const groupMenu = (group: Group) => busy ? [] : [
    { label: "Edit group", run: () => setEditor({ kind: "group", group, parentId: group.parentId }) },
    { label: "Add subgroup…", run: () => setEditor({ kind: "group", parentId: group.id }) },
    { label: "Remove group…", confirm: { message: removeGroupMessage(group.name), action: "Remove group" }, run: () => commit(dissolveGroup(value, group.id)) },
  ];
  // `tints`: the tints of colored groups around this one that cover their whole group, outermost first.
  function renderGroups(parentId: string | null, depth = 0, tints: readonly string[] = []) {
    const siblings = groupLayout.children.get(parentId) ?? [];
    return siblings.filter((group) => !filtering || countMembers(group.id) > 0).map((group, position) => {
      const isCollapsed = !searching && collapsed.includes(group.id);
      const { header, body } = tintsFor(group);
      const sticky = stickyAt(depth);
      const inside = body ? [...tints, body] : tints;
      const inner = () => <>{renderGroups(group.id, depth + 1, inside)}{renderRows(members(group.id), group.id, group.id, inside)}</>;
      // Earlier groups sit above later ones so a row's menu is never covered by the next group.
      return <View key={group.id} style={{ zIndex: siblings.length - position + 1, marginLeft: depth === 0 ? 0 : 10, marginBottom: 6,
        borderLeftWidth: depth ? 1 : 0, borderLeftColor: theme.colors.border, ...dropHighlight(group.id) }}>
        <GroupHeader theme={theme} title={group.name} count={countMembers(group.id)} open={!isCollapsed} animate={!searching} subgroup={depth > 0}
          // Pinned, it hides the rows beneath it, so it carries the tints it sits on as one solid color.
          sticky={sticky && { ...sticky, background: blend(sticky.background, tints) }} tint={header}
          canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(group.id)} drag={headerDrag(group)}
          menu={groupMenu(group)} />
        {/* Searching opens matching groups instantly; collapsing and expanding by hand slides. */}
        <Collapsible open={!isCollapsed} animate={!searching}>{() => body
          // Layers pass through, so a row's menu can still rise above the groups after it.
          ? <View testID="group-body-tint" style={{ backgroundColor: body, zIndex: "auto" } as object}>{inner()}</View> : inner()}</Collapsible>
      </View>;
    });
  }
  // A colored group's header tint, and its whole-group tint when the device's setting colors the whole group.
  const dark = isDarkSurface(theme.colors.surface0);
  const tintsFor = (group: Group) => ({
    header: group.color ? groupTint(group.color, dark, "header") : undefined,
    body: group.color && groupColorFill === "group" ? groupTint(group.color, dark, "body") : undefined,
  });
  const pinnedOpen = searching || !collapsed.includes(PINNED);
  const pinnedHeader = (sticky: { top: number; background: string } | undefined) => <GroupHeader theme={theme} title="Pinned" count={pinnedRows.length}
    open={pinnedOpen} animate={!searching} sticky={sticky} canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(PINNED)} />;
  const pinnedBody = () => <Collapsible open={pinnedOpen} animate={!searching}>{() => renderRows(pinnedRows, PINNED, undefined)}</Collapsible>;
  function renderBuckets() {
    if (groupBy === "none") return buckets.map((bucket) => <View key="all">{renderRows(bucket.items, bucket.key, undefined)}</View>);
    return buckets.map((bucket, position) => {
      const id = `${groupBy}:${bucket.key}`;
      const isCollapsed = !searching && collapsed.includes(id);
      const project = groupBy === "project" ? projectByKey.get(bucket.key)?.project : undefined;
      const hostColor = groupBy === "host" ? hostAppearance.get(bucket.key)?.color : undefined;
      return <View key={id} style={{ zIndex: buckets.length - position + 1, marginBottom: 6 }}>
        <GroupHeader theme={theme} title={bucket.title} count={bucket.items.length} open={!isCollapsed} animate={!searching} sticky={stickyAt(0)}
          canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(id)}
          leading={project ? <ProjectIcon project={project} size={font.sm} />
            : hostColor ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: identityText(hostColor, isDarkSurface(theme.colors.surface0)) }} /> : undefined} />
        <Collapsible open={!isCollapsed} animate={!searching}>{() => renderRows(bucket.items, bucket.key, undefined)}</Collapsible>
      </View>;
    });
  }
  // Phones: React Native pins only the scroll list's own children (stickyHeaderIndices), so there the tree is laid out
  // flat: each header is its own item, followed by its open subgroups and then its rows. Each header stays at the top
  // until the next one pushes it away. Nesting shows as indentation with the same line as on desktop.
  type ListItem = { key: string; element: ReactNode; sticky: boolean };
  const nativeSticky = stickyHeaders && Platform.OS !== "web";
  const indent = (depth: number) => ({ marginLeft: depth * 10, borderLeftWidth: depth ? 1 : 0, borderLeftColor: theme.colors.border });
  const headerBackground = { top: 0, background: theme.colors.surface0 };
  // Subgroups are separate items here, so each item carries the whole-group tints of the colored groups around it.
  function flatGroups(parentId: string | null, depth = 0, tints: readonly string[] = []): ListItem[] {
    const siblings = (groupLayout.children.get(parentId) ?? []).filter((group) => !filtering || countMembers(group.id) > 0);
    return siblings.flatMap((group) => {
      const isCollapsed = !searching && collapsed.includes(group.id);
      const { header, body } = tintsFor(group);
      const inside = body ? [...tints, body] : tints;
      return [
        { key: `header:${group.id}`, sticky: true, element: <View style={indent(depth)}>
          <GroupHeader theme={theme} title={group.name} count={countMembers(group.id)} open={!isCollapsed} animate={!searching} subgroup={depth > 0}
            sticky={{ ...headerBackground, background: blend(headerBackground.background, tints) }} tint={header}
            canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(group.id)} menu={groupMenu(group)} />
        </View> },
        ...(isCollapsed ? [] : flatGroups(group.id, depth + 1, inside)),
        { key: `rows:${group.id}`, sticky: false, element: <View testID={body ? "group-body-tint" : undefined}
          style={{ ...indent(depth), marginBottom: 6, ...(inside.length ? { backgroundColor: blend(theme.colors.surface0, inside) } : {}) }}>
          <Collapsible open={!isCollapsed} animate={!searching}>{() => renderRows(members(group.id), group.id, group.id, inside)}</Collapsible>
        </View> },
      ];
    });
  }
  function flatList(): ListItem[] {
    return pinnedRows.length ? [{ key: "header:pinned", sticky: true, element: pinnedHeader(headerBackground) },
      { key: "rows:pinned", sticky: false, element: <View style={{ marginBottom: 6 }}>{pinnedBody()}</View> }, ...flatSections()] : flatSections();
  }
  function flatSections(): ListItem[] {
    if (groupBy === "none") return buckets.map((bucket) => ({ key: "rows:all", sticky: false, element: renderRows(bucket.items, bucket.key, undefined) }));
    if (!ownGroups) return buckets.flatMap((bucket) => {
      const id = `${groupBy}:${bucket.key}`;
      const isCollapsed = !searching && collapsed.includes(id);
      return [{ key: `header:${id}`, sticky: true, element: <GroupHeader theme={theme} title={bucket.title} count={bucket.items.length} open={!isCollapsed}
        animate={!searching} sticky={headerBackground} canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(id)} /> },
        { key: `rows:${id}`, sticky: false, element: <View style={{ marginBottom: 6 }}>
          <Collapsible open={!isCollapsed} animate={!searching}>{() => renderRows(bucket.items, bucket.key, undefined)}</Collapsible>
        </View> }];
    });
    const items = flatGroups(null);
    if (ungrouped.length && value.groups.length) items.push(
      { key: "header:ungrouped", sticky: true, element: <GroupHeader theme={theme} title="Ungrouped" count={ungrouped.length} open={ungroupedOpen}
        animate={!searching} sticky={headerBackground} canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(UNGROUPED)} /> },
      { key: "rows:ungrouped", sticky: false, element: <Collapsible open={ungroupedOpen} animate={!searching}>{() => renderRows(ungrouped, "", null)}</Collapsible> });
    else if (ungrouped.length) items.push({ key: "rows:ungrouped", sticky: false, element: <>{renderRows(ungrouped, "", null)}</> });
    return items;
  }
  const ungrouped = members(null);
  // Sticky headers (web only): each pins at the top of the list while its group scrolls beneath it, and subgroup
  // headers pin just below their parents'. They cover the rows with the sidebar's own color, read from the page.
  const [listBackground, setListBackground] = useState<string | null>(null);
  const stickyAt = (depth: number) => stickyHeaders && Platform.OS === "web"
    ? { top: stickyTop(depth), background: listBackground ?? theme.colors.surface0 } : undefined;
  // Back and forward through the workspaces opened this session, skipping any since archived.
  const visibleRefs = useWorkspaces({ where: visibleWorkspace });
  const openable = new Set(visibleRefs.map((ref) => ref.key));
  // The New workspace picker reads the creating host's groups. Only that host's sidebar may consume its pick,
  // even when another host happens to use the same group ID.
  const groupRequests = visibleRefs.flatMap((ref) => {
    if (ref.hostId !== runtime?.hostId) return [];
    const groupId = entriesById.get(ref.id)?.group;
    return groupId ? [{ ref, groupId }] : [];
  });
  const groupRequestKey = groupRequests.map((request) => `${request.ref.key}=${request.groupId}`).join("|");
  useEffect(() => {
    if (!groupRequests.length || settings.saving) return;
    const clearPicks = () => { for (const { ref } of groupRequests) {
      try { void getPaseoClient(ref.hostId).workspaces.ref(ref.id).setMetadata({ [GROUP_METADATA_KEY]: null }).catch(() => {}); }
      catch { /* A disconnected host keeps its pick; filing it again is a no-op once its details exist. */ }
    } };
    const filed = fileNewWorkspaces(value, groupRequests.map((request) => ({ key: request.ref.key, groupId: request.groupId })));
    if (!filed) { clearPicks(); return; }
    void save(filed.value, settings.revision).then((saved) => { if (saved) clearPicks(); });
  }, [groupRequestKey, settings.revision]);
  const nav = useWorkspaceHistory(active.workspace, (workspace) => navigation.openWorkspace(workspace), (key) => openable.has(key));
  // The buttons' hints name ⌘[ / ⌘] once Paseo has handed them over (they also work while typing), else ⌘← / ⌘→.
  const brackets = useBracketShortcuts();
  const historyKeys = brackets.freed ? { back: "⌘[", forward: "⌘]" } : { back: historyShortcutLabel(-1), forward: historyShortcutLabel(1) };
  // ⌘← / ⌘→ (Alt+← / Alt+→ off macOS) and the mouse's side buttons press Back and Forward.
  const latestNav = useRef(nav);
  latestNav.current = nav;
  useEffect(() => onHistoryInput((direction) => { if (direction < 0) latestNav.current.goBack(); else latestNav.current.goForward(); }), []);
  const navTitles = new Map(useWorkspaces({ where: (workspace) => workspace.ref.key === nav.back?.key || workspace.ref.key === nav.forward?.key,
    groupBy: (workspace) => ({ key: workspace.ref.key, title: workspace.title ?? workspace.name }) }).map((group) => [group.key, group.title ?? group.key]));
  // Collapse all / Expand all acts on the groups the current grouping shows. Any open group makes it Collapse all.
  const showsUngrouped = ownGroups && value.groups.length > 0 && ungrouped.length > 0;
  const ungroupedOpen = searching || !collapsed.includes(UNGROUPED);
  // Only the groups on screen, so hidden empty groups don't keep it saying Collapse all.
  const sectionIds = ownGroups ? [...value.groups.filter((group) => !filtering || countMembers(group.id) > 0).map((group) => group.id), ...(showsUngrouped ? [UNGROUPED] : [])]
    : groupBy === "none" ? [] : buckets.map((bucket) => `${groupBy}:${bucket.key}`);
  const groupIds = pinnedRows.length ? [PINNED, ...sectionIds] : sectionIds;
  const anyOpen = groupIds.some((id) => !collapsed.includes(id));
  // The open workspace's sections, outermost first, for the Current workspace button to open when they're collapsed.
  const activeKey = active.workspace?.key ?? null;
  const activeBucket = activeKey !== null ? shownBuckets.find((bucket) => bucket.items.some((ref) => ref.key === activeKey)) : undefined;
  const activeListed = Boolean(activeBucket);
  const activeChain = !activeListed || searching ? [] : activeBucket?.key === PINNED ? [PINNED] : ownGroups
    ? (() => { const chain = groupChain(value.groups, value.workspaces[activeKey!]?.groupId ?? null); return chain.length ? chain : showsUngrouped ? [UNGROUPED] : []; })()
    : groupBy === "none" || !activeBucket ? [] : [`${groupBy}:${activeBucket.key}`];
  const jumpToActive = useJumpToActive({ activeKey, listed: activeListed, hiddenBy: collapsedAround(activeChain, collapsed),
    expand: (ids) => setCollapsed(ids, false) });
  // No background of its own: the sidebar shows Paseo's sidebar color behind it.
  // Bare PR or issue numbers are looked up by this daemon in the workspace's own repository, which it finds from the
  // workspace's git remote. Another host's workspace can't be checked here, so it takes full URLs only.
  const resolverFor = ({ hostId, id: workspaceId }: WorkspaceRef) => {
    if (!resolveLinks) return undefined;
    return (numbers: number[]) => resolveLinks({ hostId, workspaceId, numbers });
  };
  // The group and workspace editors float over the list below the toolbar, so they show wherever the list is scrolled.
  const editorPopover = editor?.kind === "group"
    ? { title: editor.group ? "Edit group" : "New group", element: <GroupEditor key={`group-editor:${editor.group?.id ?? `new-${editor.parentId}`}`} theme={theme} value={value}
      revision={settings.revision} group={editor.group} parentId={editor.parentId} save={save} close={closeEditor} saving={settings.saving} saveError={settings.saveError} /> }
    : editor?.kind === "workspace"
      ? { title: "Edit workspace", element: <WorkspaceEditor key={`workspace-editor:${editor.reference.key}`} theme={theme} reference={editor.reference}
        title={editor.title} defaultName={editor.defaultName} value={value} revision={settings.revision} save={save} close={closeEditor}
        saving={settings.saving} saveError={settings.saveError} resolveNumbers={resolverFor(editor.reference)}
        detected={entryFor(editor.reference.hostId, editor.reference.id)?.links ?? []} statuses={githubFor(editor.reference.hostId, editor.reference.id)} /> }
      : null;
  // Kept while the popover fades out after closing.
  if (editorPopover) lastEditor.current = editorPopover;
  const editorMaxHeight = treeHeight && toolbarHeight ? Math.max(160, treeHeight - toolbarHeight - 12) : undefined;
  return <View ref={(node) => { if (node && !listBackground) setListBackground(backgroundBehind(node)); }} {...dismissRootProps()} style={{ flex: 1, minHeight: 0 }}
    onLayout={(event) => setTreeHeight(Math.round(event.nativeEvent.layout.height))}>
    <View onLayout={(event) => setToolbarHeight(Math.round(event.nativeEvent.layout.height))} style={{ padding: 8, gap: 7, zIndex: 10, position: "relative" }}>
      <SearchToolbar theme={theme} criteria={{ query, filters }} onChange={(next) => { setQuery(next.query); setFilters(next.filters); }}
        tags={tagOptions}
        hosts={hosts.map((host) => ({ id: host.serverId, label: host.label }))}
        projects={projectOptions} filterCountsQuery={filterCountsQuery} labelColors={labelColors}
        value={value} revision={settings.revision} save={save} disabled={busy} saveFailed={Boolean(settings.saveError)} onReload={() => void settings.reload()}
        sort={sort} onSortChange={setSort} sortDisabled={!canSort}
        groupBy={groupBy} onGroupByChange={setGroupBy} newGroup={{ disabled: busy, onPress: () => { setGroupBy("groups"); setEditor({ kind: "group", parentId: null }); } }}
        view={cardMode} openCardSettings={openCardSettings} toolbar={toolbar} hostChoice={hostChoice}
        history={{ back: nav.back ? navTitles.get(nav.back.key) ?? "previous workspace" : null,
          forward: nav.forward ? navTitles.get(nav.forward.key) ?? "next workspace" : null, goBack: nav.goBack, goForward: nav.goForward,
          keys: historyKeys }}
        collapseAll={groupIds.length ? { collapse: anyOpen, disabled: !canCollapse || searching, onPress: () => setCollapsed(groupIds, anyOpen) } : undefined} />
      <ErrorText theme={theme} message={editor ? null : settings.saveError} />
      <ErrorText theme={theme} message={displayError ?? index.getError()} />
      {/* Inset like the toolbar, and out of the flow so it adds no gap below it. */}
      <View style={{ position: "absolute", left: 8, right: 8, top: "100%" }}>
        <Dropdown theme={theme} open={editorPopover !== null} label={lastEditor.current?.title ?? "Editor"}>{() =>
          <ScrollView style={editorMaxHeight ? { maxHeight: editorMaxHeight } : undefined} keyboardShouldPersistTaps="handled">
            {lastEditor.current?.element}
          </ScrollView>}</Dropdown>
      </View>
    </View>
    {(() => {
      const empty = !hasRows ? <Text key="empty" style={{ color: theme.colors.foregroundMuted, fontSize: font.md, padding: 16 }}>
        {filtering ? "No matching workspaces" : "No active workspaces"}
      </Text> : null;
      const contentStyle = { paddingHorizontal: layout.compact ? 4 : 6, paddingBottom: 20 };
      if (nativeSticky) {
        const items = flatList();
        const stickyHeaderIndices = items.flatMap((item, index) => (item.sticky ? [index] : []));
        return <ScrollView ref={jumpToActive.listRef} {...jumpToActive.scrollProps} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled" stickyHeaderIndices={stickyHeaderIndices}>
          {/* A pinned item covers its full width, including a nested header's indentation, so rows never show beside it. */}
          {items.map((item) => <View key={item.key} style={item.sticky ? { backgroundColor: theme.colors.surface0 } : undefined}>{item.element}</View>)}
          {empty}
        </ScrollView>;
      }
      return <ScrollView ref={jumpToActive.listRef} {...jumpToActive.scrollProps} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
        {/* Above every group's layer, so a pinned row's menu is never covered. */}
        {pinnedRows.length ? <View style={{ zIndex: value.groups.length + buckets.length + 2, marginBottom: 6 }}>{pinnedHeader(stickyAt(0))}{pinnedBody()}</View> : null}
        {ownGroups ? <>
          {renderGroups(null)}
          {/* Workspaces outside every group; while dragging it also takes workspaces and groups out of their groups. */}
          {/* Spaced like the groups above it. */}
          {ungrouped.length || (dragging && !(dragging.kind === "workspace" && dragging.pinned) && value.groups.length) ? <View style={{ marginBottom: 6, ...dropHighlight("") }}>
            {value.groups.length ? <>
              <GroupHeader theme={theme} title="Ungrouped" count={ungrouped.length} open={ungroupedOpen} animate={!searching} sticky={stickyAt(0)}
                canCollapse={canCollapse && !searching} onToggle={() => toggleCollapsed(UNGROUPED)} drag={headerDrag(null)} />
              <Collapsible open={ungroupedOpen} animate={!searching}>{() => renderRows(ungrouped, "", null)}</Collapsible>
            </> : renderRows(ungrouped, "", null)}
          </View> : null}
        </> : renderBuckets()}
        {empty}
      </ScrollView>;
    })()}
    {jumpToActive.show ? <JumpToActiveButton theme={theme} onPress={jumpToActive.jump} /> : null}
  </View>;
}


// The Ungrouped section's id in the device's collapsed list; group ids never start with "__".
const UNGROUPED = "__ungrouped";
// Likewise the Pinned section's, which is also its rows' bucket.
const PINNED = "__pinned";

type DragSpec = { payload: DragPayload | null; decide?: (payload: DragPayload, ratio: number) => DropPosition | null;
  onDrop?: (payload: DragPayload, position: DropPosition) => void; group?: string };

// An item with `confirm` asks in the menu before it runs.
type GroupMenuItem = { label: string; run: () => void; confirm?: { message: string; action: string } };

// A group's header: its chevron, name and count; a ⋯ menu for your own groups; and drag and drop.
function GroupHeader({ theme, title, count, open, animate, canCollapse, onToggle, leading, drag, menu = [], sticky, tint, subgroup = false }: {
  theme: Theme; title: string; count: number; open: boolean; animate: boolean; canCollapse: boolean; onToggle?: () => void;
  leading?: ReactNode; drag?: DragSpec; menu?: GroupMenuItem[];
  // Pinned this far from the top of the list while its group scrolls beneath it, over the list's own background.
  sticky?: { top: number; background: string };
  // A colored group's tint, laid over whatever background the header has.
  tint?: string;
  // A subgroup's header is a fifth shorter than a top-level one's.
  subgroup?: boolean;
}) {
  const size = subgroup ? SUBGROUP_HEADER : GROUP_HEADER;
  const dnd = useDragDrop({ payload: drag?.payload ?? null, decide: drag?.decide, onDrop: drag?.onDrop, group: drag?.group, label: title });
  const [hovered, setHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [asking, setAsking] = useState<GroupMenuItem | null>(null);
  const closeMenu = () => { setMenuOpen(false); setAsking(null); };
  const dismissMenu = useDismiss(menuOpen, closeMenu);
  const touch = !canHover();
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);
  // A question stays until it's answered or dismissed.
  useCloseOnLeave(menuOpen && !asking && !touch, hovered, closeMenu);
  // The header and its ⋯ button hand hover to each other, so a short grace keeps the button while moving between them.
  const presence = (inside: boolean) => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    if (inside) setHovered(true);
    else leaveTimer.current = setTimeout(() => setHovered(false), 150);
  };
  const muted = theme.colors.foregroundMuted;
  const showMenu = menu.length > 0 && (touch || hovered || menuOpen);
  // The web pins the header with CSS; on phones the scroll list pins it, and the header only needs its background.
  const cssSticky = sticky && Platform.OS === "web";
  return <View ref={dnd.ref} style={{ position: cssSticky ? "sticky" : "relative", top: cssSticky ? sticky.top : undefined, zIndex: cssSticky ? 4 : 2,
    // A pinned header is square, so rows scrolling beneath it never show through rounded corners.
    paddingHorizontal: 8, paddingVertical: size.padding, borderRadius: sticky ? 0 : 6, borderWidth: 1,
    borderColor: dnd.position === "inside" ? theme.colors.accent : "transparent",
    backgroundColor: dnd.position === "inside" ? theme.colors.surface2 : sticky?.background ?? "transparent" } as object}>
    {tint ? <View testID="group-tint" pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
      borderRadius: sticky ? 0 : 6, backgroundColor: tint }} /> : null}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${open ? "Collapse" : "Expand"} ${title}`}
          accessibilityState={{ expanded: open }} disabled={!canCollapse} onPress={onToggle}
          onHoverIn={() => presence(true)} onHoverOut={() => presence(false)}
          style={{ flex: 1, minHeight: size.line, flexDirection: "row", alignItems: "center", gap: 5 }}>
          <TurningChevron open={open} animate={animate} size={font.md} color={muted} />
          {leading}
          <Text numberOfLines={1} style={{ color: muted, fontWeight: "600", fontSize: font.sm, flex: 1 }}>{title}</Text>
          <Text style={{ color: muted, fontSize: font.xs }}>{count}</Text>
        </Pressable>
      {showMenu ? <View {...dismissMenu}><Pressable accessibilityRole="button" accessibilityLabel={`${title} group actions`} onPress={() => { if (menuOpen) closeMenu(); else setMenuOpen(true); }}
        onHoverIn={() => presence(true)} onHoverOut={() => presence(false)} style={{ padding: 4, borderRadius: 4 }}>
        <Icon name="Ellipsis" size={font.md} color={muted} />
      </Pressable></View> : null}
    </View>
    {menuOpen ? <View {...dismissMenu} accessibilityRole={asking ? undefined : "menu"} style={{
      // Within the header on phones, as Android ignores touches outside a parent.
      ...(touch ? { alignSelf: "flex-end", marginTop: 4 } : { position: "absolute", top: "100%", right: 6 }), zIndex: 30, minWidth: 170, maxWidth: 240, padding: 4,
      borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1,
      shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 8 }}>
      {asking?.confirm ? <View style={{ padding: 8 }}><ConfirmRemoval theme={theme} {...asking.confirm} onCancel={closeMenu}
        onConfirm={() => { closeMenu(); asking.run(); }} /></View>
        : menu.map((item) => <Pressable key={item.label} accessibilityRole="menuitem" accessibilityLabel={item.label}
        onPress={() => {
          // The pressed item goes away without reporting the pointer leaving it, so the header forgets the hover here.
          if (item.confirm) { setHovered(false); setAsking(item); return; }
          closeMenu(); item.run(); }} onHoverIn={() => presence(true)} onHoverOut={() => presence(false)}
        style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: font.sm }}>{item.label}</Text>
      </Pressable>)}
    </View> : null}
    {dnd.position === "before" || dnd.position === "after" ? <View testID="drop-line" pointerEvents="none" style={{ position: "absolute", left: 6, right: 6, height: 2,
      borderRadius: 1, backgroundColor: theme.colors.accent, ...(dnd.position === "before" ? { top: -2 } : { bottom: -2 }) }} /> : null}
  </View>;
}
