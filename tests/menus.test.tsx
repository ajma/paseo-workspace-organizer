import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Platform } from "react-native";
import { MENU_LEAVE_MS } from "../client/dismiss";
import { OrganizerSidebar } from "../client/sidebar";
import { changeOrganization, getOrganization, makeIndex, resetHost, theme } from "../preview/host";

const original = Platform.OS;
beforeEach(resetHost);
afterEach(() => { vi.useRealTimers(); Object.defineProperty(Platform, "OS", { value: original, configurable: true }); vi.unstubAllGlobals(); });
const openCardSettings = vi.fn();
const show = () => render(<OrganizerSidebar theme={theme} layout={{ compact: true, platform: "web" }} openCardSettings={openCardSettings}
  active={{ workspace: null, agent: null }} navigation={{ openWorkspace: vi.fn(), openAgent: vi.fn(), openTerminal: vi.fn(), openProject: vi.fn() }} dismiss={vi.fn()} index={makeIndex()} />);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const rowOf = (title: string) => button(new RegExp(`^Open ${title}`)).closest('[data-testid="workspace-row"]') as HTMLElement;
const openRowMenu = (title: string) => {
  fireEvent.pointerEnter(rowOf(title), { pointerType: "mouse" });
  fireEvent.click(button("Workspace actions"));
};
const openGroupMenu = (name: string) => {
  fireEvent.pointerEnter(button(`Collapse ${name}`), { pointerType: "mouse" });
  fireEvent.click(button(`${name} group actions`));
};
const press = (element: Element) => { fireEvent.pointerDown(element); fireEvent.click(element); };

it("closes a toolbar menu with Escape or a press elsewhere, and not with a press inside it", async () => {
  show();
  const open = () => screen.queryByRole("tablist");
  press(button("Filters"));
  press(screen.getByRole("tab", { name: "Tags" }));
  expect(open()).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(open()).toBeNull());
  press(button("Filters"));
  expect(open()).toBeTruthy();
  fireEvent.pointerDown(document.body);
  await waitFor(() => expect(open()).toBeNull());
  // Its own button closes it once, rather than closing and reopening it.
  press(button("Filters")); press(button("Filters"));
  await waitFor(() => expect(open()).toBeNull());
});

it("keeps Escape from reaching Paseo only while something is open", () => {
  show();
  const paseo = vi.fn();
  document.body.addEventListener("keydown", paseo);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(paseo).toHaveBeenCalledTimes(1);
  press(button("Filters"));
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(paseo).toHaveBeenCalledTimes(1);
  document.body.removeEventListener("keydown", paseo);
});

it("closes a row's menu with Escape", () => {
  show();
  openRowMenu("Explore next ideas");
  expect(screen.getByRole("menuitem", { name: "Edit workspace" })).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("menuitem")).toBeNull();
});

it("closes an untouched editor with Escape, and keeps one with changes", async () => {
  show();
  const name = () => screen.queryByRole("textbox", { name: "Name" });
  const edit = () => { openRowMenu("Explore next ideas"); press(screen.getByRole("menuitem", { name: "Edit workspace" })); };
  edit();
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(name()).toBeNull());
  edit();
  fireEvent.change(name()!, { target: { value: "Typed" } });
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.pointerDown(document.body);
  expect((name() as HTMLInputElement).value).toBe("Typed");
});

it("asks before removing a group, from its menu and its editor", async () => {
  show();
  const ids = () => getOrganization().groups.map((group: { id: string }) => group.id);
  openGroupMenu("Later");
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove group…" }));
  expect(screen.getByText(/^Remove “Later”\?/)).toBeTruthy();
  fireEvent.click(button("Cancel remove group"));
  expect(ids()).toContain("later");
  expect(screen.queryByRole("button", { name: "Later group actions" })).toBeNull();
  // Back onto the header, as the pointer would be.
  fireEvent.pointerLeave(button("Collapse Later"), { pointerType: "mouse" });
  openGroupMenu("Later");
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove group…" }));
  fireEvent.click(button("Confirm remove group"));
  await waitFor(() => expect(ids()).not.toContain("later"));
  openGroupMenu("Interface");
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit group" }));
  fireEvent.click(button("Remove group"));
  expect(ids()).toContain("interface");
  fireEvent.click(button("Confirm remove group"));
  await waitFor(() => expect(ids()).not.toContain("interface"));
});

it("moves a pinned workspace to the top of a list without groups and marks it", async () => {
  show();
  const before = (a: string, b: string) => Boolean(rowOf(a).compareDocumentPosition(rowOf(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
  changeOrganization((value) => ({ ...value, groups: [], workspaces: {} }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Collapse Later" })).toBeNull());
  expect(before("Explore next ideas", "Search by GitHub references")).toBe(true);
  openRowMenu("Search by GitHub references");
  fireEvent.click(screen.getByRole("menuitem", { name: "Pin to top" }));
  await waitFor(() => expect(before("Search by GitHub references", "Explore next ideas")).toBe(true));
  expect(rowOf("Search by GitHub references").querySelector('[aria-label="Pinned"]')).toBeTruthy();
  expect(screen.getAllByLabelText("Pinned")).toHaveLength(1);
  // The pressed item is gone, so the row no longer counts as hovered.
  await waitFor(() => expect(screen.queryByRole("button", { name: "Workspace actions" })).toBeNull());
});

it("opens the field settings from the View menu", () => {
  show();
  press(button(/^View, currently/));
  press(button("Choose fields"));
  expect(openCardSettings).toHaveBeenCalledTimes(1);
});

it("manages a saved search that isn't in use without applying it", async () => {
  changeOrganization((value) => ({ ...value, savedSearches: [{ id: "saved", name: "Reviews", query: "nothing matches", filters: { statuses: [], tags: [], hostIds: [], projectKeys: [] } }] }));
  show();
  press(button(/^Saved searches/));
  press(button("Rename or delete Reviews"));
  fireEvent.change(screen.getByRole("textbox", { name: "Search name" }), { target: { value: "Renamed" } });
  press(button("Save named search"));
  await waitFor(() => expect(getOrganization().savedSearches[0].name).toBe("Renamed"));
  expect(button(/^Open Explore next ideas/)).toBeTruthy();
});

it.each(["phone app", "touch browser"])("always shows each row's ⋯ menu in a %s, opening within the row", (kind) => {
  if (kind === "phone app") Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
  else vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: none)", addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  show();
  const buttons = screen.getAllByRole("button", { name: "Workspace actions" });
  expect(buttons).toHaveLength(document.querySelectorAll('[data-testid="workspace-row"]').length);
  fireEvent.click(rowOf("Explore next ideas").querySelector('[aria-label="Workspace actions"]')!);
  expect(screen.getByRole("menu").style.position).not.toBe("absolute");
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit workspace" }));
  expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
});

it.each(["row", "group"])("keeps a %s's ⋯ menu open while the pointer takes an indirect path to it", (kind) => {
  vi.useFakeTimers();
  show();
  if (kind === "row") openRowMenu("Explore next ideas"); else openGroupMenu("Later");
  const from = kind === "row" ? rowOf("Explore next ideas") : button("Collapse Later");
  // In small steps, so React renders between timers as it would in real time.
  const wait = (ms: number) => { for (let at = 0; at < ms; at += 50) act(() => { vi.advanceTimersByTime(50); }); };
  fireEvent.pointerLeave(from, { pointerType: "mouse" });
  wait(MENU_LEAVE_MS - 100);
  const item = screen.getAllByRole("menuitem")[0];
  // Reaching the menu cancels the countdown, and leaving it starts a full one again.
  fireEvent.pointerEnter(item, { pointerType: "mouse" });
  wait(MENU_LEAVE_MS * 2);
  expect(screen.getByRole("menu")).toBeTruthy();
  fireEvent.pointerLeave(item, { pointerType: "mouse" });
  wait(MENU_LEAVE_MS - 100);
  expect(screen.getByRole("menu")).toBeTruthy();
  wait(400);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("shows the pin beside the hover buttons, which cover the title line's own", async () => {
  show();
  openRowMenu("Polish compact sidebar layout");
  fireEvent.click(screen.getByRole("menuitem", { name: "Pin to top" }));
  fireEvent.pointerEnter(rowOf("Polish compact sidebar layout"), { pointerType: "mouse" });
  await waitFor(() => expect(button("Workspace actions").parentElement!.querySelector('[aria-label="Pinned"]')).toBeTruthy());
  expect(screen.getAllByLabelText("Pinned")).toHaveLength(1);
});

it.each(["Your groups", "Project"])("lists pinned workspaces in a section above every group when grouping by %s, and puts them back when unpinned", async (grouping) => {
  show();
  if (grouping !== "Your groups") { press(button(/^Group by, currently/)); press(button(`Group by ${grouping}`)); }
  const headers = () => screen.getAllByRole("button", { name: /^(Collapse|Expand) (?!all)/ }).map((item) => item.getAttribute("aria-label"));
  const before = headers();
  expect(before).not.toContain("Collapse Pinned");
  const title = "Polish compact sidebar layout";
  openRowMenu(title);
  fireEvent.click(screen.getByRole("menuitem", { name: "Pin to top" }));
  await waitFor(() => expect(headers()[0]).toBe("Collapse Pinned"));
  const rows = [...document.querySelectorAll('[data-testid="workspace-row"]')];
  expect(rows[0]).toBe(rowOf(title));
  expect(screen.getAllByRole("button", { name: new RegExp(`^Open ${title}`) })).toHaveLength(1);
  // Its own group is remembered, not changed.
  expect(Object.values(getOrganization().workspaces as Record<string, { groupId: string | null }>).filter((item) => item.groupId === "later")).toHaveLength(1);
  fireEvent.click(button("Collapse Pinned"));
  await waitFor(() => expect(screen.queryByRole("button", { name: new RegExp(`^Open ${title}`) })).toBeNull());
  fireEvent.click(button("Expand Pinned"));
  openRowMenu(title);
  fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));
  await waitFor(() => expect(headers()).toEqual(before));
});
