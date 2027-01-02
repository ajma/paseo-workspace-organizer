import { beforeEach, expect, it, vi } from "vitest";
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { OrganizerSidebar } from "../client/sidebar";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { HINT_DELAY_MS } from "../client/hint";
import { agent, archiveCalls, changeOrganization, failArchives, failRenames, getDocument, getOrganization, makeIndex, reloadCalls, renameCalls, resetHost, setAgents, setDocument, setHostLabels, setWorkspaces, theme, workspace } from "../preview/host";
import { placeSidebar } from "../client/sidebar-placement";
import { emptyDetails, workspaceKey } from "../shared/organization";
import * as search from "../shared/search";
import { LAST_WINDOW_VIEW_KEY, WINDOW_VIEW_KEY } from "../client/web";

beforeEach(resetHost);
const show = () => render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }}
  active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
const openFilterTab = (tab: "Status" | "Tags" | "Host" | "Project" | "PR") => {
  if (!screen.queryByRole("tablist")) fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${tab}`) }));
};
// Hover menus: a group header's ⋯ and a row's ⋯ show while the pointer is on them.
const groupMenu = (name: string, item: string) => {
  fireEvent.pointerEnter(screen.getByRole("button", { name: new RegExp(`^(Collapse|Expand) ${name}$`) }), { pointerType: "mouse" });
  fireEvent.click(screen.getByRole("button", { name: `${name} group actions` }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
const rowMenu = (title: string, item: string) => {
  const row = screen.getByRole("button", { name: new RegExp(`^Open ${title}`) }).closest('[data-testid="workspace-row"]') as HTMLElement;
  fireEvent.pointerEnter(row, { pointerType: "mouse" });
  fireEvent.click(screen.getByRole("button", { name: "Workspace actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
// The Saved pill opens a menu of saved searches and their actions.
const openSaved = () => fireEvent.click(screen.getByRole("button", { name: /^Saved searches/ }));
const typeSearch = (value: string) => {
  if (!screen.queryByRole("textbox", { name: "Search workspaces" })) fireEvent.click(screen.getByRole("button", { name: "Show search" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search workspaces" }), { target: { value } });
};

it("computes live filter counts only while the Filters menu is open", () => {
  const count = vi.spyOn(search, "facetKeys");
  try {
    show();
    typeSearch("Restructure");
    expect(count).not.toHaveBeenCalled();
    openFilterTab("Status");
    expect(within(screen.getByRole("checkbox", { name: "Filter status Running" })).getByLabelText("1 workspaces")).toBeTruthy();
  } finally {
    count.mockRestore();
  }
});

it("reuses cards when a search leaves the displayed rows unchanged", () => {
  let cardReads = 0;
  const item = workspace("row-0", "Workspace zero");
  setWorkspaces([{ ...item, get directory() { cardReads++; return item.directory; } }]);
  show();
  cardReads = 0;
  typeSearch("Workspace");
  expect(screen.getByRole("button", { name: /^Open Workspace zero/ })).toBeTruthy();
  expect(cardReads).toBe(0);
});

it("shares agent collection scans across workspace rows", async () => {
  setWorkspaces(Array.from({ length: 8 }, (_, i) => workspace("row-" + i, "Workspace " + i)));
  let visits = 0;
  const root = agent("main", "row-0");
  const child = agent("child", "row-0", { parentAgentId: "main", status: "running" });
  const counted = [root, child].map((item) => ({
    ...item, get background() { visits++; return item.background; },
    get workspace() { visits++; return item.workspace; },
  }));
  setDocument("cards", { mode: "full" });
  show();
  await act(async () => { setAgents(counted); });
  expect(screen.getByText("1 running")).toBeTruthy();
  expect(visits).toBeLessThan(8 * counted.length * 2);
});

it("renders multiline subtitles, tags and each PR and issue link", () => {
  show();
  expect(screen.getByText(/Custom groups and a calmer workspace list/).textContent).toContain("\nKeep tags");
  expect(screen.getByText("in review")).toBeTruthy();
  // Issues before PRs, each in number order, whatever order they were linked in.
  expect(within(rowOf("Restructure workspace navigation")).getAllByRole("link").map((element) => element.getAttribute("aria-label"))).toEqual([
    "Open issue getpaseo/paseo#385", "Open PR getpaseo/paseo#412", "Open PR getpaseo/paseo#427",
  ]);
});
it("shows each GitHub link like Paseo's list: number, state when not open, and CI result", () => {
  show();
  expect(screen.getByLabelText("PR 412").textContent).toBe("412passed");
  expect(screen.getByLabelText("PR 427").textContent).toBe("427 Draftrunning");
  expect(screen.getByLabelText("Issue 385").textContent).toBe("385 Closed");
});
it("finds a workspace inside collapsed nested groups by an issue number", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse In progress" }));
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
  typeSearch("#385");
  expect(screen.getByText("Restructure workspace navigation")).toBeTruthy();
  expect(screen.queryByText("Search by GitHub references")).toBeNull();
});
it("creates a custom subgroup", async () => {
  show();
  groupMenu("Later", "Add subgroup…");
  fireEvent.change(screen.getByRole("textbox", { name: "Group name" }), { target: { value: "Next sprint" } });
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(getOrganization().groups).toContainEqual(expect.objectContaining({ name: "Next sprint", parentId: "later" })));
});
it("moves a workspace to a custom group and saves multiline notes, tags and multiple links", async () => {
  show();
  rowMenu("Explore next ideas", "Edit workspace");
  fireEvent.click(screen.getByRole("radio", { name: "In progress / Interface" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "First line\nSecond line" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Tags" }), { target: { value: "alpha, beta" } });
  // Several links can be added at once, separated by spaces.
  fireEvent.change(screen.getByRole("textbox", { name: "Add GitHub link" }), { target: { value: "https://github.com/o/r/pull/1 https://github.com/o/r/pull/2" } });
  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove PR o/r#2" })).toBeTruthy());
  expect((screen.getByRole("textbox", { name: "Add GitHub link" }) as HTMLInputElement).value).toBe("");
  // Text left in the box is added on Save rather than lost.
  fireEvent.change(screen.getByRole("textbox", { name: "Add GitHub link" }), { target: { value: "https://github.com/o/r/issues/3" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")]).toMatchObject({ groupId: "interface", subtitle: "First line\nSecond line", tags: ["alpha", "beta"], links: expect.any(Array) }));
  expect(getOrganization().workspaces[workspaceKey("local", "notes")].links).toHaveLength(3);
});
it("renames a workspace in its editor, and an empty name goes back to Paseo's", async () => {
  setWorkspaces([workspace("notes", "Explore next ideas", { name: "notes-default", projectId: "notes", projectDisplayName: "notes", branch: null })]);
  show();
  rowMenu("Explore next ideas", "Edit workspace");
  const field = () => screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
  expect(field().value).toBe("Explore next ideas");
  expect(field().placeholder).toBe("notes-default");
  fireEvent.change(field(), { target: { value: "  Brainstorm  " } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Open Brainstorm/ })).toBeTruthy());
  expect(renameCalls).toEqual([{ id: "notes", title: "Brainstorm" }]);
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  rowMenu("Brainstorm", "Edit workspace");
  fireEvent.change(field(), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Open notes-default/ })).toBeTruthy());
  expect(renameCalls.at(-1)).toEqual({ id: "notes", title: null });
});

it("saves a new name and other details together, and renames once when the details have to be saved again", async () => {
  show();
  rowMenu("Explore next ideas", "Edit workspace");
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Brainstorm" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Keep this draft" } });
  act(() => changeOrganization((values) => ({ ...values, groups: [...values.groups, { id: "new", name: "From another client", parentId: null }] })));
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Settings changed elsewhere"));
  await waitFor(() => expect((screen.getByRole("button", { name: "Save workspace" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(renameCalls).toEqual([{ id: "notes", title: "Brainstorm" }]);
  fireEvent.click(screen.getByRole("button", { name: "Close and reload latest changes" }));
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull());
  rowMenu("Brainstorm", "Edit workspace");
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Ideas" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Saved with it" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")].subtitle).toBe("Saved with it"));
  expect(renameCalls.at(-1)).toEqual({ id: "notes", title: "Ideas" });
});

it("keeps the editor open with the reason when renaming fails", async () => {
  failRenames("Host is offline");
  show();
  rowMenu("Explore next ideas", "Edit workspace");
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Brainstorm" } });
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Host is offline"));
  expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Brainstorm");
  expect(screen.getByRole("button", { name: /^Open Explore next ideas/ })).toBeTruthy();
});

it("offers Groups from in the ⋯ menu once several hosts run the plugin, and keeps the pick on this device", async () => {
  localStorage.setItem("@paseo:daemon-registry", JSON.stringify([{ serverId: "local", connections: [{ id: "direct:localhost:6767", endpoint: "localhost:6767" }] }]));
  setWorkspaces([workspace("notes", "Explore next ideas"), workspace("box-work", "Build box work", { hostId: "box" })]);
  setHostLabels({ box: "Build box" });
  show();
  const openMore = () => fireEvent.click(screen.getByRole("button", { name: "More options" }));
  openMore();
  expect(screen.queryByText("Groups from")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  // Two hosts' copies are running in this window.
  const copies = ["local", "box"].map((id) => {
    let shown = 0;
    const stop = placeSidebar({ hostId: () => id, subscribe: () => () => {}, localHosts: new Set(["local"]), initialChoice: null,
      add: () => { shown++; return () => { shown--; }; } });
    return { stop, shown: () => shown };
  });
  openMore();
  expect(screen.getByText("Groups from")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Groups from This Mac (this computer)" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Groups from Build box" }));
  await waitFor(() => expect(getDocument("preferences").sidebarHost).toBe("box"));
  expect(copies.map((copy) => copy.shown())).toEqual([0, 1]);
  // Picking this computer again goes back to the default.
  openMore();
  fireEvent.click(screen.getByRole("button", { name: "Groups from This Mac (this computer)" }));
  await waitFor(() => expect(getDocument("preferences").sidebarHost).toBeNull());
  expect(copies.map((copy) => copy.shown())).toEqual([1, 0]);
  copies.forEach((copy) => copy.stop());
  localStorage.removeItem("@paseo:daemon-registry");
});

it("switches the sidebar to the picked host's copy and keeps it there, as Paseo swaps the copies' sidebars", async () => {
  localStorage.setItem("@paseo:daemon-registry", JSON.stringify([{ serverId: "local", connections: [{ id: "direct:localhost:6767", endpoint: "localhost:6767" }] }]));
  setWorkspaces([workspace("notes", "Explore next ideas"), workspace("box-work", "Build box work", { hostId: "box" })]);
  setHostLabels({ box: "Build box" });
  // Like Paseo: each host's copy offers its own sidebar, and only the offered one is drawn.
  function Paseo() {
    const [owner, setOwner] = useState<string | null>(null);
    useEffect(() => {
      const stops = ["local", "box"].map((id) => placeSidebar({ hostId: () => id, subscribe: () => () => {}, localHosts: new Set(["local"]),
        initialChoice: null, add: () => { setOwner(id); return () => setOwner((current) => (current === id ? null : current)); } }));
      return () => stops.forEach((stop) => stop());
    }, []);
    return owner ? <View testID={`sidebar-of-${owner}`}><OrganizerSidebar key={owner} theme={theme} layout={{ compact: true, platform: "web" }}
      active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }}
      dismiss={vi.fn()} index={makeIndex()} /></View> : null;
  }
  render(<Paseo />);
  await waitFor(() => expect(screen.getByTestId("sidebar-of-local")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.click(screen.getByRole("button", { name: "Groups from Build box" }));
  await waitFor(() => expect(getDocument("preferences").sidebarHost).toBe("box"));
  await waitFor(() => expect(screen.getByTestId("sidebar-of-box")).toBeTruthy());
  // It stays on the picked host rather than bouncing back.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  expect(screen.getByTestId("sidebar-of-box")).toBeTruthy();
  localStorage.removeItem("@paseo:daemon-registry");
});

it("looks a bare PR or issue number up in the workspace's repository when saving its links", async () => {
  const resolveLinks = vi.fn(async ({ numbers }: { numbers: number[] }) => numbers[0] === 77
    ? { links: [], errors: ["#77 wasn't found in getpaseo/paseo."] }
    : { links: [{ repository: "getpaseo/paseo", number: 42, kind: "pr" as const, url: "https://github.com/getpaseo/paseo/pull/42" }], errors: [] });
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: null, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} resolveLinks={resolveLinks} />);
  rowMenu("Explore next ideas", "Edit workspace");
  const add = () => screen.getByRole("textbox", { name: "Add GitHub link" }) as HTMLInputElement;
  fireEvent.change(add(), { target: { value: "#77" } });
  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("#77 wasn't found"));
  expect(add().value).toBe("#77");
  fireEvent.change(add(), { target: { value: "#42" } });
  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove PR getpaseo/paseo#42" })).toBeTruthy());
  // React Native Web hands a button its new press handler just after drawing it, so on a slow machine Save could still
  // have the one from during the lookup, which does nothing.
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")].links.map((link: { url: string }) => link.url)).toEqual(["https://github.com/getpaseo/paseo/pull/42"]));
  expect(resolveLinks).toHaveBeenLastCalledWith(expect.objectContaining({ hostId: "local", workspaceId: "notes", numbers: [42] }));
});

it("lists a workspace's links with a remove button each, and shows ones found automatically without one", async () => {
  const index = makeIndex({ entries: [{ id: "sidebar", branch: "feature/sidebar-organizer", labels: [], links: [
    { repository: "getpaseo/paseo", number: 500, kind: "pr", url: "https://github.com/getpaseo/paseo/pull/500" }] }] });
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: null, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={index} />);
  rowMenu("Restructure workspace navigation", "Edit workspace");
  const list = screen.getByLabelText("Linked PRs and issues");
  expect(within(list).getAllByRole("button", { name: /^Remove / }).map((button) => button.getAttribute("aria-label"))).toEqual([
    "Remove issue getpaseo/paseo#385", "Remove PR getpaseo/paseo#412", "Remove PR getpaseo/paseo#427"]);
  // Each shows the row's PR or issue icon, not a word, before its repository and number.
  expect(within(list).getAllByText(/^getpaseo\/paseo#\d+$/).map((item) => item.textContent)).toEqual([
    "getpaseo/paseo#385", "getpaseo/paseo#412", "getpaseo/paseo#427", "getpaseo/paseo#500"]);
  expect(within(list).getAllByLabelText(/^(Pull request|Issue)$/).map((icon) => icon.getAttribute("aria-label"))).toEqual([
    "Issue", "Pull request", "Pull request", "Pull request"]);
  // Found automatically (Paseo's detected PR): listed, but not removable here.
  expect(within(list).getByText(/getpaseo\/paseo#500/)).toBeTruthy();
  expect(within(list).queryByRole("button", { name: "Remove PR getpaseo/paseo#500" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove PR getpaseo/paseo#427" }));
  expect(within(list).queryByRole("button", { name: "Remove PR getpaseo/paseo#427" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "sidebar")].links.map((link: { number: number }) => link.number)).toEqual([412, 385]));
});

it("reloads the organization when the index reports a newer revision, as after an outside edit", async () => {
  const listeners = new Set<() => void>();
  let snapshot: any = { hostId: "local", entries: [], organization: null, organizationRevision: "1", error: null, github: {} };
  const index = { subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot, getError: () => null, dispose() {} };
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: null, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={index as any} />);
  reloadCalls.length = 0;
  await act(async () => { snapshot = { ...snapshot, organizationRevision: "outside-2" }; listeners.forEach((listener) => listener()); });
  await waitFor(() => expect(reloadCalls).toContain("organization"));
  // The same revision again doesn't reload again.
  const count = reloadCalls.length;
  await act(async () => { snapshot = { ...snapshot }; listeners.forEach((listener) => listener()); });
  expect(reloadCalls.length).toBe(count);
});

it("keeps an unsaved draft when another client changes the organization", async () => {
  show();
  rowMenu("Explore next ideas", "Edit workspace");
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Keep this draft" } });
  act(() => changeOrganization((values) => ({ ...values, groups: [...values.groups, { id: "new", name: "From another client", parentId: null }] })));
  fireEvent.click(screen.getByRole("button", { name: "Save workspace" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Settings changed elsewhere"));
  expect((screen.getByRole("textbox", { name: "Notes" }) as HTMLTextAreaElement).value).toBe("Keep this draft");
  expect(getOrganization().groups.some((group: any) => group.id === "new")).toBe(true);
});

it("filters by status, keeping collapsed groups collapsed and still collapsible", async () => {
  show();
  openFilterTab("Status");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Running" }));
  expect(screen.getByRole("tab", { name: "Status, 1 selected" }).textContent).toBe("Status (1)");
  expect(screen.getByRole("button", { name: "Filters, 1 selected" }).textContent).toContain("Filters (1)");
  expect(screen.getByText("Restructure workspace navigation")).toBeTruthy();
  expect(screen.queryByText("Search by GitHub references")).toBeNull();
  // Unlike search text, a filter leaves collapsing to the user: groups collapse and expand, and Collapse all works.
  fireEvent.click(screen.getByRole("button", { name: "Collapse In progress" }));
  await waitFor(() => expect(screen.queryByText("Restructure workspace navigation")).toBeNull());
  expect(screen.getByRole("button", { name: "Expand In progress" }).textContent).toContain("1");
  fireEvent.click(screen.getByRole("button", { name: "Expand In progress" }));
  await waitFor(() => expect(screen.getByText("Restructure workspace navigation")).toBeTruthy());
  expect((screen.getByRole("button", { name: "Collapse all groups" }) as HTMLButtonElement).disabled).toBeFalsy();
  // Groups with no matches stay hidden while filtering.
  expect(screen.queryByRole("button", { name: /^(Collapse|Expand) Later$/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getByRole("button", { name: /^(Collapse|Expand) Later$/ })).toBeTruthy();
});

it("keeps a group collapsed when a filter matches inside it", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse In progress" }));
  await waitFor(() => expect(screen.queryByText("Restructure workspace navigation")).toBeNull());
  openFilterTab("Host");
  fireEvent.click(screen.getAllByRole("checkbox", { name: /^Filter host / })[0]);
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
  expect(screen.getByRole("button", { name: "Expand In progress" })).toBeTruthy();
});

it("filters by native workspace tags and organizer tags", () => {
  show();
  openFilterTab("Tags");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag plugin" }));
  expect(screen.getByText("Restructure workspace navigation")).toBeTruthy();
  expect(screen.queryByText("Explore next ideas")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag plugin" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag mobile" }));
  expect(screen.getByText("Polish compact sidebar layout")).toBeTruthy();
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
});

it("shows two-level tags collapsed under their group; checking the group selects every sub-level tag", () => {
  setWorkspaces([workspace("abc", "Attribute abc", { labels: ["tag:abc"] }),
    workspace("def", "Attribute def"), workspace("other", "Other tag", { labels: ["other:abc"] }),
    workspace("phone", "Phone S25", { labels: ["📲 S25"] }), workspace("phone2", "Phone P10", { labels: ["📲 P10"] })]);
  changeOrganization((value) => ({ ...value, workspaces: { ...value.workspaces,
    [workspaceKey("local", "def")]: { ...emptyDetails(), tags: ["tag:def"] },
  } }));
  show();
  openFilterTab("Tags");
  // Only the first level shows; sub-level tags are collapsed.
  expect(screen.queryByRole("checkbox", { name: "Filter exact tag tag:abc" })).toBeNull();
  expect(screen.getByRole("button", { name: "Expand tag tag" })).toBeTruthy();
  // A plain tag with nothing beneath it has no expand button.
  expect(screen.queryByRole("button", { name: "Expand tag mobile" })).toBeNull();
  // Checking the group expands it and checks every sub-level tag.
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag tag" }));
  expect(screen.getByRole("checkbox", { name: "Filter tag tag" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "Filter exact tag tag:abc" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "Filter exact tag tag:def" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("Attribute abc")).toBeTruthy();
  expect(screen.getByText("Attribute def")).toBeTruthy();
  expect(screen.queryByText("Other tag")).toBeNull();
  // Unchecking one sub-level tag stops showing its workspaces; the group shows as partly checked.
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter exact tag tag:abc" }));
  expect(screen.queryByText("Attribute abc")).toBeNull();
  expect(screen.getByText("Attribute def")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Filter tag tag" }).getAttribute("aria-checked")).toBe("mixed");
  // Pressing a partly checked group checks all again; pressing a fully checked group clears it.
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag tag" }));
  expect(screen.getByText("Attribute abc")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag tag" }));
  expect(screen.getByText("Phone S25")).toBeTruthy();
  // Sub-level rows show the part after the group, and collapse again on request.
  fireEvent.click(screen.getByRole("button", { name: "Expand tag 📲" }));
  // The row reads "S25", then its workspace count.
  expect(screen.getByRole("checkbox", { name: "Filter exact tag 📲 S25" }).textContent).toBe("S251");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter exact tag 📲 S25" }));
  expect(screen.getByText("Phone S25")).toBeTruthy();
  expect(screen.queryByText("Phone P10")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Collapse tag 📲" }));
  expect(screen.queryByRole("checkbox", { name: "Filter exact tag 📲 S25" })).toBeNull();
});

it("filters hosts and projects using separate identities", () => {
  setWorkspaces([workspace("local", "Local work"), workspace("remote", "Remote work", { hostId: "remote" }),
    workspace("notes", "Project notes", { projectId: "notes", projectDisplayName: "notes" })]);
  show();
  openFilterTab("Host");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter host remote" }));
  expect(screen.getByText("Remote work")).toBeTruthy();
  expect(screen.queryByText("Local work")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  openFilterTab("Project");
  // Only the project name shared across hosts carries a host suffix.
  expect(screen.getByRole("checkbox", { name: "Filter project paseo on This Mac" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Filter project paseo on remote" })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter project notes" }));
  expect(screen.getByText("Project notes")).toBeTruthy();
  expect(screen.queryByText("Remote work")).toBeNull();
});

it("saves query and filters and restores them after remount", async () => {
  const view = show();
  typeSearch("#385");
  openFilterTab("Status");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Running" }));
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Save search" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search name" }), { target: { value: "My reviews" } });
  fireEvent.click(screen.getByRole("button", { name: "Save named search" }));
  await waitFor(() => expect(getOrganization().savedSearches).toContainEqual(expect.objectContaining({ name: "My reviews", query: "#385", filters: { statuses: ["running"], tags: [], hostIds: [], projectKeys: [], prs: [] } })));
  view.unmount(); show();
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Use saved search My reviews" }));
  // The pill now shows the saved search in use.
  expect(screen.getByRole("button", { name: "Saved searches, currently My reviews" }).textContent).toContain("My reviews");
  expect((screen.getByRole("textbox", { name: "Search workspaces" }) as HTMLInputElement).value).toBe("#385");
  expect(screen.getByText("Restructure workspace navigation")).toBeTruthy();
  expect(screen.queryByText("Search by GitHub references")).toBeNull();
});

it("updates, renames and deletes a saved search while retaining unrelated organization data", async () => {
  changeOrganization((value) => ({ ...value, savedSearches: [{ id: "saved", name: "Reviews", query: "", filters: { statuses: ["running"], tags: [], hostIds: [], projectKeys: [] } }] }));
  show();
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Use saved search Reviews" }));
  typeSearch("#385");
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Update saved search" }));
  await waitFor(() => expect(getOrganization().savedSearches[0].query).toBe("#385"));
  fireEvent.click(screen.getByRole("button", { name: "Rename or delete Reviews" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search name" }), { target: { value: "Ready for review" } });
  fireEvent.click(screen.getByRole("button", { name: "Save named search" }));
  await waitFor(() => expect(getOrganization().savedSearches[0].name).toBe("Ready for review"));
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Search name" })).toBeNull());
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Rename or delete Ready for review" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete saved search" }));
  expect(getOrganization().savedSearches).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete search" }));
  await waitFor(() => expect(getOrganization().savedSearches).toEqual([]));
  expect(getOrganization().groups).toHaveLength(3);
  expect(getOrganization().workspaces[workspaceKey("local", "sidebar")].subtitle).toContain("Custom groups");
});

it("preserves a saved-search draft on a concurrent settings conflict", async () => {
  show();
  openSaved();
  fireEvent.click(screen.getByRole("button", { name: "Save search" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search name" }), { target: { value: "Keep my draft" } });
  act(() => changeOrganization((value) => ({ ...value, groups: [...value.groups, { id: "new", name: "Other client", parentId: null }] })));
  fireEvent.click(screen.getByRole("button", { name: "Save named search" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Settings changed elsewhere"));
  expect((screen.getByRole("textbox", { name: "Search name" }) as HTMLInputElement).value).toBe("Keep my draft");
  expect(getOrganization().savedSearches).toEqual([]);
  expect(getOrganization().groups.some((group: any) => group.id === "new")).toBe(true);
});

it("hides the search box until the search pill is pressed, and keeps hidden search text applied", () => {
  show();
  expect(screen.queryByRole("textbox", { name: "Search workspaces" })).toBeNull();
  typeSearch("#385");
  expect(screen.queryByText("Search by GitHub references")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hide search" }));
  expect(screen.queryByRole("textbox", { name: "Search workspaces" })).toBeNull();
  expect(screen.getByRole("button", { name: "Show search" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Search by GitHub references")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getByRole("button", { name: "Show search" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("Search by GitHub references")).toBeTruthy();
});

it("shows each workspace's last activity", () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 1_000).toISOString();
  setWorkspaces([
    workspace("sidebar", "Restructure workspace navigation", { createdAt: minutesAgo(600), lastPromptAt: minutesAgo(5), statusEnteredAt: minutesAgo(30) }),
    workspace("search", "Search by GitHub references", { createdAt: minutesAgo(3 * 24 * 60), lastPromptAt: null, statusEnteredAt: null }),
    workspace("mobile", "Polish compact sidebar layout"),
  ]);
  show();
  expect(screen.getByLabelText("Last activity 5m")).toBeTruthy();
  expect(screen.getByLabelText("Last activity 3d")).toBeTruthy();
  expect(screen.getAllByLabelText(/^Last activity/)).toHaveLength(2);
});

it("changes workspace sorting from the pill row and remembers it on the device", async () => {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  setWorkspaces([
    workspace("one", "Alpha task", { lastPromptAt: minutesAgo(90) }),
    workspace("two", "Zulu task", { lastPromptAt: minutesAgo(5) }),
  ]);
  const view = show();
  const titles = () => screen.getAllByRole("button", { name: /^Open .* task/ }).map((element) => element.getAttribute("aria-label"));
  expect(titles()).toEqual(["Open Alpha task, Running", "Open Zulu task, Running"]);
  fireEvent.click(screen.getByRole("button", { name: "Sort by, currently Manual" }));
  fireEvent.click(screen.getByRole("button", { name: "Sort by Recent activity" }));
  await waitFor(() => expect(titles()).toEqual(["Open Zulu task, Running", "Open Alpha task, Running"]));
  view.unmount(); show();
  expect(screen.getByRole("button", { name: "Sort by, currently Recent activity" })).toBeTruthy();
  expect(titles()).toEqual(["Open Zulu task, Running", "Open Alpha task, Running"]);
});

it("uses each project's host for its row, group header and filter icon", () => {
  setWorkspaces([workspace("local", "Local work"), workspace("remote", "Remote work", { hostId: "remote" }),
    workspace("scratch", "Scratch", { projectId: null })]);
  show();
  expect(screen.queryAllByTestId("project-icon:local:paseo")).toHaveLength(1);
  expect(screen.queryAllByTestId("project-icon:remote:paseo")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Project" }));
  expect(screen.getAllByTestId("project-icon:local:paseo")).toHaveLength(2);
  expect(screen.getAllByTestId("project-icon:remote:paseo")).toHaveLength(2);
  openFilterTab("Project");
  const option = (name: string) => within(screen.getByRole("checkbox", { name: "Filter project " + name }));
  expect(option("paseo on This Mac").getByTestId("project-icon:local:paseo")).toBeTruthy();
  expect(option("paseo on remote").getByTestId("project-icon:remote:paseo")).toBeTruthy();
  expect(option("No project").queryByTestId(/^project-icon:/)).toBeNull();
});

it("opens one Filters dropdown with a tab per category and closes it with Done", () => {
  show();
  expect(screen.queryByRole("tablist")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Status", "Tags", "Host", "Project", "PR"]);
  expect(screen.getByRole("tab", { name: "Status" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Done" }));
  expect(screen.getByRole("checkbox", { name: "Filter status Done" }).getAttribute("aria-checked")).toBe("true");
  openFilterTab("Tags");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter tag mobile" }));
  expect(screen.getByRole("button", { name: "Filters, 2 selected" })).toBeTruthy();
  expect(screen.getByText("Polish compact sidebar layout")).toBeTruthy();
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
});

it("opens a workspace by pressing its card, but its menu does not", () => {
  const openWorkspace = vi.fn();
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: null, agent: null }}
    navigation={{ openWorkspace, openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
  fireEvent.click(screen.getByText(/Custom groups and a calmer workspace list/));
  expect(openWorkspace).toHaveBeenCalledTimes(1);
  expect(openWorkspace.mock.calls[0][0].id).toBe("sidebar");
  rowMenu("Restructure workspace navigation", "Edit workspace");
  expect(openWorkspace).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("textbox", { name: /subtitle|notes/i })).toBeTruthy();
});

it("filters workspaces by PR from the PR tab", () => {
  show();
  openFilterTab("PR");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter PR Has a PR" }));
  expect(screen.getByText("Restructure workspace navigation")).toBeTruthy();
  expect(screen.queryByText("Polish compact sidebar layout")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter PR Has a PR" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter PR No PR" }));
  expect(screen.queryByText("Restructure workspace navigation")).toBeNull();
  expect(screen.getByText("Polish compact sidebar layout")).toBeTruthy();
});

// Browser drag and drop: start on `source`, then hover and drop on `target` at a height (0 top, 1 bottom).
async function dragTo(source: HTMLElement, find: HTMLElement | (() => HTMLElement), ratio = 0.5) {
  fireEvent.dragStart(source);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const target = typeof find === "function" ? find() : find;
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top: 0, height: 100 } as DOMRect);
  for (const make of [createEvent.dragOver, createEvent.drop]) {
    const event = make(target);
    Object.defineProperty(event, "clientY", { value: ratio * 100 });
    fireEvent(target, event);
  }
  fireEvent.dragEnd(source);
}
const rowOf = (title: string) => screen.getByRole("button", { name: new RegExp(`^Open ${title}`) }).closest('[data-testid="workspace-row"]') as HTMLElement;
const headerOf = (name: string) => screen.getByRole("button", { name: new RegExp(`^(Collapse|Expand) ${name}$`) }).parentElement!.parentElement as HTMLElement;

it("has no Organize mode: rows and group headers can be dragged", () => {
  show();
  expect(screen.queryByRole("button", { name: "Organize" })).toBeNull();
  expect(rowOf("Explore next ideas").getAttribute("draggable")).toBe("true");
  expect(headerOf("Later").getAttribute("draggable")).toBe("true");
});

it("drops a workspace on a group to move it in, and on Ungrouped to take it out", async () => {
  show();
  await dragTo(rowOf("Explore next ideas"), headerOf("Later"));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")].groupId).toBe("later"));
  // With nothing ungrouped, the Ungrouped drop zone appears once a drag starts.
  expect(screen.queryByText("Ungrouped")).toBeNull();
  await dragTo(rowOf("Polish compact sidebar layout"), () => headerOf("Ungrouped"));
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "mobile")].groupId).toBeNull());
});

it("drops a workspace above another to reorder it and move it into that row's group", async () => {
  show();
  await dragTo(rowOf("Explore next ideas"), rowOf("Search by GitHub references"), 0.2);
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")].groupId).toBe("active"));
  const order = getOrganization().workspaceOrder;
  expect(order.indexOf(workspaceKey("local", "notes"))).toBeLessThan(order.indexOf(workspaceKey("local", "search")));
});

it("drops a group inside another, or above it, but never inside itself", async () => {
  show();
  await dragTo(headerOf("Later"), headerOf("Interface"), 0.5);
  await waitFor(() => expect(getOrganization().groups.find((group: any) => group.id === "later").parentId).toBe("interface"));
  await dragTo(headerOf("Later"), headerOf("In progress"), 0.1);
  await waitFor(() => expect(getOrganization().groups.find((group: any) => group.id === "later").parentId).toBeNull());
  expect(getOrganization().groups.map((group: any) => group.id).indexOf("later")).toBe(0);
  const before = JSON.stringify(getOrganization().groups);
  await dragTo(headerOf("In progress"), headerOf("Interface"), 0.5);
  expect(JSON.stringify(getOrganization().groups)).toBe(before);
});

it("reorders pinned workspaces by dragging, and keeps them out of the groups", async () => {
  show();
  const pin = async (title: string) => {
    fireEvent.pointerEnter(rowOf(title), { pointerType: "mouse" });
    fireEvent.click(within(rowOf(title)).getByRole("button", { name: "Workspace actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin to top" }));
    await waitFor(() => expect(within(rowOf(title)).getByLabelText("Pinned")).toBeTruthy());
  };
  await pin("Polish compact sidebar layout");
  await pin("Explore next ideas");
  const first = () => document.querySelector('[data-testid="workspace-row"]');
  const other = first() === rowOf("Explore next ideas") ? "Polish compact sidebar layout" : "Explore next ideas";
  const groups = JSON.stringify(getOrganization().workspaces);
  await dragTo(rowOf(other), first() as HTMLElement, 0.2);
  await waitFor(() => expect(first()).toBe(rowOf(other)));
  await dragTo(rowOf(other), headerOf("Interface"));
  expect(JSON.stringify(getOrganization().workspaces)).toBe(groups);
  expect(first()).toBe(rowOf(other));
});

it("shows every workspace in one list with no group headers when grouping is None", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by None" }));
  await waitFor(() => expect(windowView().groupBy).toBe("none"));
  expect(screen.getByRole("button", { name: "Group by, currently None" })).toBeTruthy();
  // No headers of any kind, and nothing to collapse.
  expect(screen.queryAllByRole("button", { name: /^(Collapse|Expand) / })).toEqual([]);
  expect(screen.queryByText("In progress")).toBeNull();
  expect(screen.queryByText("Ungrouped")).toBeNull();
  // Every workspace is listed.
  for (const title of ["Restructure workspace navigation", "Search by GitHub references", "Polish compact sidebar layout", "Explore next ideas"]) {
    expect(screen.getByRole("button", { name: new RegExp(`^Open ${title}`) })).toBeTruthy();
  }
});

it("groups by host, project or PR status from Group by, remembered on the device", async () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Project" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Collapse notes" })).toBeTruthy());
  expect(screen.getByRole("button", { name: "Collapse paseo" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Collapse Later" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Project" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by PR status" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Collapse No PR" })).toBeTruthy());
  expect(screen.queryByRole("button", { name: "Group by Last active" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently PR status" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Host" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Collapse This Mac" })).toBeTruthy());
  // Collapsing an automatic group works like your own groups.
  fireEvent.click(screen.getByRole("button", { name: "Collapse This Mac" }));
  await waitFor(() => expect(screen.queryByText("Explore next ideas")).toBeNull());
  view.unmount(); show();
  expect(screen.getByRole("button", { name: "Group by, currently Host" })).toBeTruthy();
});

it("creates a group from the toolbar", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "New group" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Group name" }), { target: { value: "Someday" } });
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(getOrganization().groups).toContainEqual(expect.objectContaining({ name: "Someday", parentId: null })));
});

it("opens the group and workspace editors as a popover over the list, so they show wherever it is scrolled", () => {
  show();
  // Open from a group far down the list: the editor floats over the list rather than sitting at its top.
  groupMenu("Later", "Edit group");
  const popover = screen.getByLabelText("Edit group", { selector: "div:not([role])" });
  expect(popover.style.position).toBe("absolute");
  expect(popover.contains(screen.getByRole("textbox", { name: "Group name" }))).toBe(true);
  expect(popover.parentElement!.contains(screen.getByText("Explore next ideas"))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("textbox", { name: "Group name" })).toBeNull();
  rowMenu("Explore next ideas", "Edit workspace");
  const details = screen.getByLabelText("Edit workspace", { selector: "div:not([role])" });
  expect(details.style.position).toBe("absolute");
  expect(details.parentElement!.contains(screen.getByText("Polish compact sidebar layout"))).toBe(false);
});

it("marks the open workspace", () => {
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: { kind: "workspace", hostId: "local", id: "notes", key: workspaceKey("local", "notes") } as any, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
  expect(screen.getAllByTestId("active-outline")).toHaveLength(1);
  expect(rowOf("Explore next ideas").querySelector('[data-testid="active-outline"]')).toBeTruthy();
});

it("opens Group by and Sort by as dropdowns like Filters, checking the current choice", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Sort by, currently Manual" }));
  const sortMenu = screen.getByLabelText("Sort order");
  expect(sortMenu.style.position).toBe("absolute");
  expect(screen.getByRole("button", { name: "Sort by Manual" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("button", { name: "Sort by Name" }).getAttribute("aria-selected")).toBe("false");
  // Opening another dropdown closes this one.
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  await waitFor(() => expect(screen.queryByLabelText("Sort order")).toBeNull());
  expect(screen.getByLabelText("Grouping").style.position).toBe("absolute");
  expect(screen.getByRole("button", { name: "Group by Your groups" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Group by Host" }));
  await waitFor(() => expect(screen.queryByLabelText("Grouping")).toBeNull());
});

it("shows how many workspaces each filter option would show, given the other selections", () => {
  show();
  openFilterTab("Status");
  const count = (name: string) => screen.getByRole("checkbox", { name }).textContent!.match(/(\d+)$/)?.[1];
  expect(count("Filter status Running")).toBe("1");
  expect(count("Filter status Done")).toBe("2");
  expect(count("Filter status Failed")).toBe("0");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Done" }));
  // Its own tab still counts every status; other tabs now count only Done workspaces.
  expect(count("Filter status Running")).toBe("1");
  openFilterTab("Project");
  expect(count("Filter project notes")).toBe("1");
  expect(count("Filter project paseo")).toBe("1");
  openFilterTab("Tags");
  expect(count("Filter tag mobile")).toBe("1");
  expect(count("Filter tag plugin")).toBe("0");
});

it("collapses and expands every group in one press, for your groups and automatic groups", async () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse all groups" }));
  await waitFor(() => expect(screen.queryByText("Restructure workspace navigation")).toBeNull());
  expect(screen.queryByText("Polish compact sidebar layout")).toBeNull();
  // Ungrouped collapses too.
  expect(screen.queryByText("Explore next ideas")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Expand all groups" }));
  await waitFor(() => expect(screen.getByText("Restructure workspace navigation")).toBeTruthy());
  expect(screen.getByText("Polish compact sidebar layout")).toBeTruthy();
  // One open group is enough to offer Collapse all again.
  fireEvent.click(screen.getByRole("button", { name: "Collapse all groups" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Expand all groups" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Expand Later" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Collapse all groups" })).toBeTruthy());
  // Automatic groups too.
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Project" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Collapse notes" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Collapse all groups" }));
  await waitFor(() => expect(screen.queryByText("Explore next ideas")).toBeNull());
  view.unmount();
});

const windowView = () => JSON.parse(sessionStorage.getItem(WINDOW_VIEW_KEY) ?? "null");

it("keeps quick collapses in this window's view, without a conflict", async () => {
  show();
  const later = screen.getByRole("button", { name: "Collapse Later" });
  const interfaceGroup = screen.getByRole("button", { name: "Collapse Interface" });
  // Two presses before the sidebar redraws, as with a quick double click on two headers.
  act(() => { later.click(); interfaceGroup.click(); });
  await waitFor(() => expect([...windowView().collapsed].sort()).toEqual(["interface", "later"]));
  expect(screen.queryByText(/Settings changed elsewhere/)).toBeNull();
  expect(screen.getByRole("button", { name: "Expand Later" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Expand Interface" })).toBeTruthy();
});

it("collapses and expands Ungrouped like any group", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse Ungrouped" }));
  await waitFor(() => expect(screen.queryByText("Explore next ideas")).toBeNull());
  expect(screen.getByRole("button", { name: "Expand Ungrouped" }).textContent).toContain("1");
  fireEvent.click(screen.getByRole("button", { name: "Expand Ungrouped" }));
  await waitFor(() => expect(screen.getByText("Explore next ideas")).toBeTruthy());
});

it("in a sorted (not Manual) view, drops a workspace into a group at its sorted place, outlining the group", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Sort by, currently Manual" }));
  fireEvent.click(screen.getByRole("button", { name: "Sort by Name" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Sort by, currently Name" })).toBeTruthy());
  const orderBefore = getOrganization().workspaceOrder;
  // Hovering a row in another group offers the whole group, not a spot between rows.
  const source = rowOf("Explore next ideas");
  fireEvent.dragStart(source);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const target = rowOf("Polish compact sidebar layout");
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top: 0, height: 100 } as DOMRect);
  const over = createEvent.dragOver(target);
  Object.defineProperty(over, "clientY", { value: 10 });
  fireEvent(target, over);
  expect(screen.queryByTestId("drop-line")).toBeNull();
  // The group is outlined with square corners, like its pinned header.
  let outlined: HTMLElement | null = target;
  while (outlined && outlined.style.outlineStyle !== "solid") outlined = outlined.parentElement;
  expect(outlined).not.toBeNull();
  expect(outlined!.style.borderTopLeftRadius || outlined!.style.borderRadius || "0px").toBe("0px");
  const drop = createEvent.drop(target);
  Object.defineProperty(drop, "clientY", { value: 10 });
  fireEvent(target, drop);
  fireEvent.dragEnd(source);
  await waitFor(() => expect(getOrganization().workspaces[workspaceKey("local", "notes")].groupId).toBe("later"));
  // Name order inside Later: "Explore…" before "Polish…", whatever spot it was dropped on.
  const titles = screen.getAllByRole("button", { name: /^Open (Explore|Polish)/ }).map((element) => element.getAttribute("aria-label"));
  expect(titles).toEqual(["Open Explore next ideas, Done", "Open Polish compact sidebar layout, Done"]);
  // Its manual position is now the end of its new group, after Polish.
  const order = getOrganization().workspaceOrder;
  expect(order.indexOf(workspaceKey("local", "notes"))).toBeGreaterThan(order.indexOf(workspaceKey("local", "mobile")));
  expect(orderBefore).not.toEqual(order);
});

it("labels every toolbar chip with text: Search, Filters, Saved, View, Group and Sort", () => {
  show();
  for (const [name, text] of [["Show search", "Search"], [/^Filters/, "Filters"], [/^Saved searches/, "Saved"], [/^View, currently/, "View"],
    [/^Group by, currently/, "Group"], [/^Sort by, currently/, "Sort"]] as const) {
    expect(screen.getByRole("button", { name }).textContent).toContain(text);
  }
  // Collapse all is an icon button again.
  expect(screen.getByRole("button", { name: "Collapse all groups" }).textContent).toBe("");
  expect(screen.getByRole("button", { name: /^Group by, currently/ }).textContent).toContain("Group");
  expect(screen.getByRole("button", { name: /^Group by, currently/ }).textContent).not.toContain("Group by");
  expect(screen.getByRole("button", { name: /^Sort by, currently/ }).textContent).not.toContain("Sort by");
  expect(screen.queryByRole("button", { name: "Save search" })).toBeNull();
  openSaved();
  expect(screen.getByLabelText("Saved searches", { selector: "div:not([role])" }).style.position).toBe("absolute");
  expect(screen.getByRole("button", { name: "Save search" })).toBeTruthy();
});

// Button labels are switched from the ⋯ menu at the end of the toolbar.
const toggleLabels = () => {
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  fireEvent.click(screen.getByRole("button", { name: "Show button labels" }));
};

it("hides and shows the chips' text from the ⋯ menu, remembered on the device", async () => {
  const view = show();
  expect(screen.queryByRole("button", { name: "Show button labels" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  expect(screen.getByRole("button", { name: "Show button labels" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Show button labels" }));
  expect(screen.queryByRole("button", { name: "Show button labels" })).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: /^Sort by, currently/ }).textContent).not.toContain("Sort"));
  expect(screen.getByRole("button", { name: /^Group by, currently/ }).textContent).not.toContain("Group");
  view.unmount(); show();
  fireEvent.click(screen.getByRole("button", { name: "More options" }));
  expect(screen.getByRole("button", { name: "Show button labels" }).getAttribute("aria-selected")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Show button labels" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Sort by, currently/ }).textContent).toContain("Sort"));
});

it("reorders the toolbar chips by dragging one onto another, remembered on the device", async () => {
  const view = show();
  const chipIds = () => [...document.querySelectorAll('[data-testid^="toolbar-chip-"]')].map((element) => element.getAttribute("data-testid")!.replace("toolbar-chip-", ""));
  expect(chipIds()).toEqual(["search", "filters", "saved", "view", "group", "sort"]);
  const chip = (id: string) => screen.getByTestId(`toolbar-chip-${id}`);
  // Drop Sort on the left half of Search: it moves to the front.
  const source = chip("sort");
  fireEvent.dragStart(source);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const target = chip("search");
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top: 0, height: 28, left: 0, width: 100 } as DOMRect);
  for (const make of [createEvent.dragOver, createEvent.drop]) {
    const event = make(target);
    Object.defineProperty(event, "clientX", { value: 10 });
    Object.defineProperty(event, "clientY", { value: 10 });
    fireEvent(target, event);
  }
  fireEvent.dragEnd(source);
  await waitFor(() => expect(chipIds()).toEqual(["sort", "search", "filters", "saved", "view", "group"]));
  view.unmount(); show();
  expect(chipIds()).toEqual(["sort", "search", "filters", "saved", "view", "group"]);
});

it("goes back and forward through opened workspaces like a browser", () => {
  const openWorkspace = vi.fn();
  const ref = (id: string) => ({ kind: "workspace" as const, hostId: "local", id, key: workspaceKey("local", id) });
  const sidebar = (id: string) => <OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: ref(id), agent: null } as any}
    navigation={{ openWorkspace, openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />;
  const view = render(sidebar("sidebar"));
  expect(screen.getByRole("button", { name: "Back" }).getAttribute("aria-disabled")).toBe("true");
  view.rerender(sidebar("search"));
  view.rerender(sidebar("mobile"));
  fireEvent.click(screen.getByRole("button", { name: "Back to Search by GitHub references" }));
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "search" }));
  // Paseo opens it; arriving there moves through the history instead of adding to it.
  view.rerender(sidebar("search"));
  expect(screen.getByRole("button", { name: "Forward to Polish compact sidebar layout" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to Restructure workspace navigation" }));
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "sidebar" }));
  view.rerender(sidebar("sidebar"));
  // Opening something else drops what was ahead.
  view.rerender(sidebar("notes"));
  expect(screen.getByRole("button", { name: "Forward" }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("button", { name: "Back to Restructure workspace navigation" })).toBeTruthy();
});

it("names icon-only chips and buttons after resting on them for half a second", async () => {
  show();
  // With text shown, chips need no hint.
  vi.useFakeTimers();
  const sort = () => screen.getByRole("button", { name: /^Sort by, currently/ });
  fireEvent.pointerEnter(sort(), { pointerType: "mouse" });
  act(() => { vi.advanceTimersByTime(600); });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerLeave(sort(), { pointerType: "mouse" });
  vi.useRealTimers();
  toggleLabels();
  await waitFor(() => expect(sort().textContent).not.toContain("Sort"));
  vi.useFakeTimers();
  fireEvent.pointerEnter(sort(), { pointerType: "mouse" });
  act(() => { vi.advanceTimersByTime(HINT_DELAY_MS - 50); });
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => { vi.advanceTimersByTime(50); });
  expect(screen.getByRole("tooltip").textContent).toBe("Sort");
  fireEvent.pointerLeave(sort(), { pointerType: "mouse" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  // Icon buttons always name what they do.
  fireEvent.pointerEnter(screen.getByRole("button", { name: "Collapse all groups" }), { pointerType: "mouse" });
  act(() => { vi.advanceTimersByTime(HINT_DELAY_MS); });
  expect(screen.getByRole("tooltip").textContent).toBe("Collapse all groups");
  vi.useRealTimers();
});

it("labels the clear chip \"Clear\" while chip text is shown, and leaves just its ✕ when hidden", async () => {
  show();
  openFilterTab("Status");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Running" }));
  expect(screen.getByRole("button", { name: "Clear search" }).textContent).toContain("Clear");
  toggleLabels();
  await waitFor(() => expect(screen.getByRole("button", { name: "Clear search" }).textContent).not.toContain("Clear"));
});

it("carries the dirty workspace confirmation through the row animation", async () => {
  setWorkspaces([workspace("changes", "Unfinished work", { uncommittedFiles: 729 })]);
  placeSidebar({ hostId: () => "local", subscribe: () => () => {}, localHosts: new Set(["local"]),
    initialChoice: null, checkGit: async () => ({ branch: "topic", dirty: true, files: 729, ahead: 0, behind: 0 }),
    add: () => () => {} });
  show();
  rowMenu("Unfinished work", "Archive…");
  const confirm = await screen.findByRole("button", { name: "Archive anyway" });
  expect(archiveCalls).toEqual([]);
  fireEvent.click(confirm);
  await waitFor(() => expect(archiveCalls).toEqual(["changes", "changes"]));
  await waitFor(() => expect(screen.queryByText("Unfinished work")).toBeNull());
});

it("archives a workspace from its row once confirmed, and brings the row back if archiving fails", async () => {
  show();
  const archiveFrom = async (title: string) => {
    fireEvent.pointerEnter(rowOf(title), { pointerType: "mouse" });
    fireEvent.click(screen.getByRole("button", { name: "Archive workspace" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive anyway" }));
  };
  await archiveFrom("Explore next ideas");
  await waitFor(() => expect(screen.queryByText("Explore next ideas")).toBeNull());
  expect(archiveCalls).toEqual(["notes"]);
  failArchives("Host said no");
  await archiveFrom("Polish compact sidebar layout");
  await waitFor(() => expect(archiveCalls).toEqual(["notes", "mobile"]));
  // The row comes back.
  await waitFor(() => expect(screen.getByText("Polish compact sidebar layout")).toBeTruthy());
});

it("goes back to the workspace you left from a screen like New workspace (⌘N)", () => {
  const openWorkspace = vi.fn();
  const ref = (id: string) => ({ kind: "workspace" as const, hostId: "local", id, key: workspaceKey("local", id) });
  const sidebar = (id: string | null) => <OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }}
    active={{ workspace: id ? ref(id) : null, agent: null } as any}
    navigation={{ openWorkspace, openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />;
  const view = render(sidebar("search"));
  // Only one workspace opened so far: nowhere to go back to while it is open.
  expect(screen.getByRole("button", { name: "Back" }).getAttribute("aria-disabled")).toBe("true");
  view.rerender(sidebar(null));
  fireEvent.click(screen.getByRole("button", { name: "Back to Search by GitHub references" }));
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "search" }));
  // Arriving back there adds nothing; Back is disabled again.
  view.rerender(sidebar("search"));
  expect(screen.getByRole("button", { name: "Back" }).getAttribute("aria-disabled")).toBe("true");
});

it("goes back and forward with ⌘← / ⌘→ like Chrome (not while typing) and with the mouse's side buttons (always)", () => {
  const openWorkspace = vi.fn();
  const ref = (id: string) => ({ kind: "workspace" as const, hostId: "local", id, key: workspaceKey("local", id) });
  const sidebar = (id: string) => <OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: ref(id), agent: null } as any}
    navigation={{ openWorkspace, openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />;
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  const view = render(sidebar("search"));
  view.rerender(sidebar("mobile"));
  const textbox = document.body.appendChild(document.createElement("textarea"));
  // In a text field, ⌘← moves the caret, as in Chrome.
  fireEvent.keyDown(textbox, { key: "ArrowLeft", metaKey: true });
  expect(openWorkspace).not.toHaveBeenCalled();
  // Anywhere else it goes back.
  fireEvent.keyDown(document.body, { key: "ArrowLeft", metaKey: true });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "search" }));
  view.rerender(sidebar("search"));
  // Other modifiers are left alone.
  fireEvent.keyDown(document.body, { key: "ArrowRight", metaKey: true, shiftKey: true });
  expect(openWorkspace).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: "ArrowRight", metaKey: true });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "mobile" }));
  view.rerender(sidebar("mobile"));
  // The mouse's back button works even while typing.
  fireEvent.mouseUp(textbox, { button: 3 });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "search" }));
  view.rerender(sidebar("search"));
  fireEvent.mouseUp(textbox, { button: 4 });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "mobile" }));
  expect(openWorkspace).toHaveBeenCalledTimes(4);
  textbox.remove();
  platform.mockRestore();
});

it("goes back and forward with ⌘[ / ⌘] even while typing, once Paseo's own binding for them is cleared", () => {
  const openWorkspace = vi.fn();
  const ref = (id: string) => ({ kind: "workspace" as const, hostId: "local", id, key: workspaceKey("local", id) });
  const sidebar = (id: string) => <OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: ref(id), agent: null } as any}
    navigation={{ openWorkspace, openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />;
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  const view = render(sidebar("search"));
  view.rerender(sidebar("mobile"));
  const textbox = document.body.appendChild(document.createElement("textarea"));
  // While Paseo still binds ⌘[ to Previous workspace, it handles the key first and the sidebar leaves it alone.
  const handled = createEvent.keyDown(textbox, { key: "[", code: "BracketLeft", metaKey: true });
  handled.preventDefault();
  fireEvent(textbox, handled);
  expect(openWorkspace).not.toHaveBeenCalled();
  // Cleared in Paseo's shortcut settings, ⌘[ goes back, even from a text field (mouse buttons can send it).
  fireEvent.keyDown(textbox, { key: "[", code: "BracketLeft", metaKey: true });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "search" }));
  view.rerender(sidebar("search"));
  // ⌘⇧] is Paseo's next tab, not forward.
  fireEvent.keyDown(document.body, { key: "}", code: "BracketRight", metaKey: true, shiftKey: true });
  expect(openWorkspace).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: "]", code: "BracketRight", metaKey: true });
  expect(openWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ id: "mobile" }));
  expect(openWorkspace).toHaveBeenCalledTimes(2);
  // In a code editor, ⌘[ outdents.
  const editor = document.body.appendChild(document.createElement("div"));
  editor.className = "cm-editor";
  const line = editor.appendChild(document.createElement("div"));
  fireEvent.keyDown(line, { key: "[", code: "BracketLeft", metaKey: true });
  expect(openWorkspace).toHaveBeenCalledTimes(2);
  editor.remove();
  textbox.remove();
  platform.mockRestore();
});

it("offers to show the open workspace when its group is collapsed, and expands every group around it", async () => {
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: { kind: "workspace", hostId: "local", id: "sidebar", key: workspaceKey("local", "sidebar") } as any, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
  // In view: no button.
  expect(screen.queryByRole("button", { name: "Show current workspace" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Collapse Interface" }));
  fireEvent.click(screen.getByRole("button", { name: "Collapse In progress" }));
  await waitFor(() => expect(screen.queryByText("Restructure workspace navigation")).toBeNull());
  // Just an icon; resting on it names what it does.
  const jump = screen.getByRole("button", { name: "Show current workspace" });
  expect(jump.textContent).toBe("");
  fireEvent.pointerEnter(jump, { pointerType: "mouse" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  await waitFor(() => expect(screen.getByRole("tooltip").textContent).toBe("Scroll to the current workspace"));
  fireEvent.click(jump);
  await waitFor(() => expect(screen.getByText("Restructure workspace navigation")).toBeTruthy());
  expect(screen.getByRole("button", { name: "Collapse In progress" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Collapse Interface" })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Show current workspace" })).toBeNull());
});

it("shows the open workspace from a collapsed group while a filter is on", async () => {
  render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} active={{ workspace: { kind: "workspace", hostId: "local", id: "sidebar", key: workspaceKey("local", "sidebar") } as any, agent: null }}
    navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
  openFilterTab("Status");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter status Running" }));
  fireEvent.click(screen.getByRole("button", { name: "Collapse In progress" }));
  await waitFor(() => expect(screen.queryByText("Restructure workspace navigation")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Show current workspace" }));
  await waitFor(() => expect(screen.getByText("Restructure workspace navigation")).toBeTruthy());
  expect(screen.getByRole("button", { name: "Collapse In progress" })).toBeTruthy();
});

it("edits a group from Edit group, including its color, which tints its header or the whole group", async () => {
  show();
  expect(screen.queryAllByTestId("group-tint")).toEqual([]);
  groupMenu("Later", "Edit group");
  expect(screen.getByText("Edit group")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Yellow" }));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(getOrganization().groups.find((group: { id: string }) => group.id === "later").color).toBe("yellow"));
  // The whole group, by default: its header, and more lightly everything in it.
  expect(within(headerOf("Later")).getByTestId("group-tint")).toBeTruthy();
  expect(screen.getAllByTestId("group-body-tint")).toHaveLength(1);
  expect(screen.getByTestId("group-body-tint").contains(rowOf("Polish compact sidebar layout"))).toBe(true);
  // A hovered row keeps the group's color rather than the theme's plain gray.
  fireEvent.pointerEnter(rowOf("Polish compact sidebar layout"), { pointerType: "mouse" });
  const plain = document.createElement("div"); plain.style.backgroundColor = theme.colors.surface1;
  await waitFor(() => expect(rowOf("Polish compact sidebar layout").style.backgroundColor).toMatch(/^rgb/));
  expect(rowOf("Polish compact sidebar layout").style.backgroundColor).not.toBe(plain.style.backgroundColor);
  fireEvent.pointerLeave(rowOf("Polish compact sidebar layout"), { pointerType: "mouse" });
  // The setting to color just the header.
  setDocument("preferences", { ...getDocument("preferences"), groupColorFill: "header" });
  await waitFor(() => expect(screen.queryAllByTestId("group-body-tint")).toEqual([]));
  expect(within(headerOf("Later")).getByTestId("group-tint")).toBeTruthy();
  // No color takes the tint away.
  groupMenu("Later", "Edit group");
  fireEvent.click(screen.getByRole("radio", { name: "No color" }));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(screen.queryAllByTestId("group-tint")).toEqual([]));
});

it("keeps collapsing, sorting and grouping to this window, leaving the shared device preferences alone", async () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse Later" }));
  await waitFor(() => expect(windowView().collapsed).toEqual(["later"]));
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Project" }));
  await waitFor(() => expect(windowView().groupBy).toBe("project"));
  // Another window saving its own view can't collide with this one: nothing here wrote the shared document.
  expect(getDocument("preferences")).toEqual({ collapsed: [] });
  // The window keeps its view across a reload.
  view.unmount();
  show();
  expect(screen.getByRole("button", { name: "Group by, currently Project" })).toBeTruthy();
});

it("starts a new window from the last view used in any window", async () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse Later" }));
  await waitFor(() => expect(JSON.parse(localStorage.getItem(LAST_WINDOW_VIEW_KEY) ?? "null")?.collapsed).toEqual(["later"]));
  view.unmount();
  // A new window has no view of its own yet.
  sessionStorage.clear();
  show();
  expect(screen.getByRole("button", { name: "Expand Later" })).toBeTruthy();
});

it("keeps this window's view when another window changes its own", async () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Collapse Later" }));
  await waitFor(() => expect(windowView().collapsed).toEqual(["later"]));
  localStorage.setItem(LAST_WINDOW_VIEW_KEY, JSON.stringify({ collapsed: [], sort: "manual", groupBy: "none" }));
  view.unmount();
  show();
  expect(screen.getByRole("button", { name: "Expand Later" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Group by, currently Your groups" })).toBeTruthy();
});

it("starts from the collapsed groups saved in device preferences before views were per window", () => {
  setDocument("preferences", { collapsed: ["later"], groupBy: "groups" });
  show();
  expect(screen.getByRole("button", { name: "Expand Later" })).toBeTruthy();
});

it("re-reads the shared device preferences when another window saves them", () => {
  show();
  reloadCalls.length = 0;
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "@paseo:plugin-device-settings:paseo-workspace-organizer/preferences" })); });
  expect(reloadCalls).toContain("preferences");
  // Other keys, such as another window's view, don't reload anything.
  reloadCalls.length = 0;
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: LAST_WINDOW_VIEW_KEY })); });
  expect(reloadCalls).toEqual([]);
});

// Paseo gives a workspace created without a project a null project.
const showWithProjectless = () => {
  setWorkspaces([workspace("scratch", "Scratch pad", { projectId: null }), workspace("zebra", "Stripe work", { projectId: "zebra", projectDisplayName: "zebra" }),
    workspace("remote", "Remote scratch", { projectId: null, hostId: "remote" })]);
  return show();
};

it("lists workspaces that belong to no project", () => {
  showWithProjectless();
  const row = screen.getByRole("button", { name: /^Open Scratch pad/ }).closest('[data-testid="workspace-row"]') as HTMLElement;
  expect(within(row).queryByText(/null|No project/)).toBeNull();
  expect(screen.getByRole("button", { name: /^Open Stripe work/ })).toBeTruthy();
});

it("groups workspaces without a project under No project, after every project", async () => {
  showWithProjectless();
  fireEvent.click(screen.getByRole("button", { name: "Group by, currently Your groups" }));
  fireEvent.click(screen.getByRole("button", { name: "Group by Project" }));
  await waitFor(() => expect(screen.getAllByRole("button", { name: /^Collapse (zebra|No project)/ }).map((header) => header.getAttribute("aria-label")))
    .toEqual(["Collapse zebra", "Collapse No project"]));
});

it("filters to workspaces without a project", () => {
  showWithProjectless();
  openFilterTab("Project");
  const option = screen.getByRole("checkbox", { name: "Filter project No project" });
  expect(within(option).getByLabelText("2 workspaces")).toBeTruthy();
  fireEvent.click(option);
  expect(screen.getByRole("button", { name: /^Open Scratch pad/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Open Stripe work/ })).toBeNull();
});

it("doesn't call a workspace's name its project when it has none", () => {
  setWorkspaces([workspace("scratch", "Fix totals", { projectId: null, name: "scratch-pad" })]);
  setDocument("cards", { mode: "full" });
  show();
  expect(screen.getByLabelText("Workspace scratch-pad")).toBeTruthy();
  expect(screen.queryByLabelText("Project scratch-pad")).toBeNull();
});

it("keeps naming a No project filter after the last such workspace is gone", async () => {
  showWithProjectless();
  openFilterTab("Project");
  fireEvent.click(screen.getByRole("checkbox", { name: "Filter project No project" }));
  act(() => setWorkspaces([workspace("zebra", "Stripe work", { projectId: "zebra", projectDisplayName: "zebra" })]));
  expect(screen.getByRole("checkbox", { name: "Filter project No project" })).toBeTruthy();
  expect(screen.queryByText(/Unavailable project/)).toBeNull();
});

it("checks the active branch directly, follows changes without host events and stops on unmount", async () => {
  vi.useFakeTimers();
  const checkGit = vi.fn().mockResolvedValueOnce({ branch: "first", dirty: true, ahead: 1, behind: 2 })
    .mockResolvedValue({ branch: "second", dirty: false, ahead: 0, behind: 0 });
  const stop = placeSidebar({ hostId: () => "local", subscribe: () => () => {}, localHosts: new Set(["local"]),
    initialChoice: null, checkGit, add: () => () => {} });
  try {
    const w = workspace("sidebar", "Test", { branch: "stale" });
    setWorkspaces([w, workspace("inactive", "Other")]);
    const view = render(<OrganizerSidebar theme={theme} layout={{ compact: false, platform: "web" }}
      active={{ workspace: w.ref, agent: null }} navigation={{ openWorkspace: vi.fn() } as any} dismiss={vi.fn()} index={makeIndex()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(checkGit).toHaveBeenCalledExactlyOnceWith("sidebar");
    const branch = () => within(rowOf("Test")).getByLabelText("Branch").textContent;
    expect(branch()).toBe("first↑1↓2");
    expect(screen.getByLabelText("Uncommitted changes")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(branch()).toBe("second");
    expect(screen.queryByLabelText("Uncommitted changes")).toBeNull();
    fireEvent.pointerEnter(rowOf("Other"), { pointerType: "mouse" });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(checkGit).toHaveBeenLastCalledWith("inactive");
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    expect(checkGit).toHaveBeenCalledTimes(3);
  } finally { stop(); vi.useRealTimers(); }
});
