// A workspace row in the style of Paseo's own list: an icon, a one-line title with its time, then the chosen fields on
// one line joined by "·", labels, and notes. Resting on a field opens every detail beside the row.
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { formatDuration } from "../shared/activity";
import { limitLabels, type CardField, type LabelLimit, type TitleLines } from "../shared/cards";
import { identityText, identityTint, isDarkSurface } from "../shared/identity-colors";
import { detailExtras, fieldItems, palette, statusColor, type CardModel, type FieldItem, type Piece } from "./card-fields";
import type { Theme } from "./controls";
import { pascal } from "./lucide";
import { blend, raise } from "../shared/group-colors";
import { CardHoverProvider, Tip, useCardHover, useCardHoverControls } from "./tooltip";
import { useDragging } from "./drag";
import { useCloseOnLeave, useDismiss } from "./dismiss";
import type { ArchiveConfirmation, CheckGit } from "../shared/archive";
import { useArchiveCheck } from "./archive-check";
import { Glow, Pulse, Spin } from "./motion";
import { font } from "./typography";
import { canFloat, canHover, showFloatingPanel, useRowVisible, type PanelLine } from "./web";

export { displayPath, statusColor, type CardLink, type CardModel } from "./card-fields";

const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "ui-monospace, SFMono-Regular, Menlo, monospace" });
const metaFont = font.sm;
const metaIcon = font.sm;
const separatorGutter = 14;
// The lines under a row's title start this far in from the icon's left edge.
const LINE_INSET = 2;

// What the hover buttons and ⋯ menu can do for a live workspace. The settings preview passes none.
export type CardActions = {
  setInspecting?: (open: boolean) => void; checkGit: CheckGit; onArchive: (confirmed: ArchiveConfirmation) => void;
  pinned: boolean; onTogglePin?: () => void;
  onEdit?: () => void; onCopyPath?: () => void; onCopyBranch?: () => void;
};

// React Native Web reports hover in Pressable's style callback; React Native's types do not include it.
const isHovered = (state: object) => Boolean((state as { hovered?: boolean }).hovered);

// Visible timers count up each second and catch up as soon as their row scrolls back into view.
function LiveElapsed({ since, color, visible }: { since: number; color: string; visible: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible]);
  const elapsed = formatDuration(Math.max(0, now - since));
  return <Text accessibilityLabel={`Running for ${elapsed}`} style={{ color, fontSize: metaFont }}>{elapsed}</Text>;
}

function PieceView({ piece, wrap, visible, underline = false }: { piece: Piece; wrap: boolean; visible: boolean; underline?: boolean }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1, minWidth: 0 }}>
    {piece.svg ? <Icon icon={{ svg: piece.svg }} size={metaIcon} color={piece.color} />
      : piece.icon ? <Spin on={visible && Boolean(piece.spin)}><Icon name={pascal(piece.icon)} size={metaIcon} color={piece.color} /></Spin> : null}
    {piece.dot ? <View accessibilityLabel="Uncommitted changes" style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: piece.color }} /> : null}
    {piece.liveSince !== undefined ? <LiveElapsed since={piece.liveSince} color={piece.color} visible={visible} />
      : piece.text ? <Text numberOfLines={wrap ? undefined : 1} style={{ color: piece.color, fontSize: metaFont, flexShrink: 1,
        fontWeight: piece.bold ? "600" : "400", fontFamily: piece.mono ? mono : undefined,
        textDecorationLine: underline ? "underline" : "none" }}>{piece.text}</Text> : null}
  </View>;
}

export function FieldView({ item, wrap = false, underline = false, visible = true }: { item: FieldItem; wrap?: boolean; underline?: boolean; visible?: boolean }) {
  return <View accessibilityLabel={item.label} style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0,
    flexWrap: wrap ? "wrap" : "nowrap" }}>
    {/* A hovered link underlines its number and state (its first piece) to show it can be clicked. */}
    {item.pieces.map((piece, index) => <PieceView key={index} piece={piece} wrap={wrap} visible={visible} underline={underline && index === 0} />)}
  </View>;
}

// Paseo labels keep their color: a faint tint behind text in the label's shade.
// On the open workspace's row, whose background is already surface2, an uncolored chip uses surface1 so it still shows.
function LabelChip({ theme, label, onRaised = false }: { theme: Theme; label: CardModel["labels"][number]; onRaised?: boolean }) {
  const dark = isDarkSurface(theme.colors.surface0);
  const text = label.color ? identityText(label.color, dark) : theme.colors.foreground;
  return <View accessibilityLabel={`Label ${label.name}`} style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start",
    maxWidth: "100%", paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999,
    backgroundColor: label.color ? identityTint(label.color) : onRaised ? theme.colors.surface1 : theme.colors.surface2 }}>
    <Text numberOfLines={1} style={{ color: text, fontSize: font.xs }}>{label.name}</Text>
  </View>;
}

function IconButton({ theme, icon, label, onPress, children, danger = false }: {
  theme: Theme; icon?: string; label: string; onPress: () => void; children?: ReactNode; danger?: boolean;
}) {
  const { touch } = useCardHoverControls();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
    onHoverIn={() => touch(true)} onHoverOut={() => touch(false)}
    // As tall as the time it replaces, so showing the buttons never changes the row's height.
    style={(state) => ({ height: children ? 28 : 20, minWidth: 20, paddingHorizontal: children ? 10 : 0, borderRadius: 6,
      alignItems: "center", justifyContent: "center",
      backgroundColor: danger ? theme.colors.statusDanger : isHovered(state) ? theme.colors.surface2 : "transparent",
      opacity: danger && isHovered(state) ? 0.85 : 1 })}>
    {icon ? <Icon name={icon} size={font.md} color={theme.colors.foregroundMuted} /> : children}
  </Pressable>;
}

export function WorkspaceCardView({ theme, model, fields, labelLimit, titleLines, active = false, projectIcon, onOpen, onOpenLink, actions, children,
  nodeRef, dropLine = null, backdrop, observeVisibility = false }: {
  theme: Theme; model: CardModel; fields: ReadonlySet<CardField>; labelLimit: LabelLimit; titleLines: TitleLines;
  active?: boolean; projectIcon?: ReactNode; onOpen?: () => void; onOpenLink?: (url: string) => void; actions?: CardActions; children?: ReactNode;
  // Drag and drop: the row's element for the sidebar to drag and drop on, and where a drop would land.
  nodeRef?: (node: unknown) => void; dropLine?: "before" | "after" | null;
  // The solid color the row sits on when it isn't the sidebar's own, as inside a colored group.
  backdrop?: string;
  // The sidebar pauses animation and elapsed time updates for rows outside its viewport.
  observeVisibility?: boolean;
}) {
  const has = (field: CardField) => fields.has(field);
  const { muted } = palette(theme);
  const pointer = useCardHover();
  // No details or hover buttons while something is being dragged.
  const dragging = useDragging() !== null;
  const hover = dragging ? { ...pointer, open: false, pointerInside: false } : pointer;
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { if (dragging) setMenuOpen(false); }, [dragging]);
  const archive = useArchiveCheck({
    checkGit: () => actions?.checkGit() ?? Promise.resolve(null), onArchive: (confirmed) => actions?.onArchive(confirmed),
  });
  const review = archive.review;
  const inspecting = (hover.open || menuOpen) && !archive.active;
  const setInspecting = actions?.setInspecting;
  useEffect(() => {
    if (!inspecting || !setInspecting) return;
    setInspecting(true);
    return () => setInspecting(false);
  }, [inspecting, setInspecting]);
  // Without hover the ⋯ button always shows, and its menu opens within the row: Android ignores touches outside a parent.
  const touch = !canHover();
  const showActions = actions && !touch && !archive.active && (hover.pointerInside || menuOpen);
  const dismissMenu = useDismiss(menuOpen, () => setMenuOpen(false));
  useCloseOnLeave(menuOpen && !touch, hover.pointerInside, () => setMenuOpen(false));
  const pin = actions?.pinned ? <View accessibilityLabel="Pinned" style={{ height: 20, justifyContent: "center" }}>
    <Icon name="Pin" size={font.sm} color={muted} />
  </View> : null;

  // Every detail, one field per line, in the same pieces and colors as the row.
  const detailLines = () => {
    const extras = detailExtras(model, theme);
    const lines: (PanelLine & { pieces: Piece[] })[] = [];
    if (extras.status.text) lines.push({ pieces: [{ icon: extras.status.icon, spin: extras.status.spin, text: extras.status.text, color: extras.status.color }] });
    for (const item of fieldItems(model, theme, { fields: null, full: true, now: Date.now() })) {
      const link = item.link;
      lines.push({ pieces: item.pieces, onOpen: link && onOpenLink ? () => onOpenLink(link.url) : undefined,
        label: link ? `Open ${link.kind === "pr" ? "PR" : "issue"} ${link.repository}#${link.number}` : undefined });
    }
    if (extras.lastActivity) lines.push({ pieces: [extras.lastActivity] });
    return { lines, notes: extras.notes?.text ?? null };
  };
  // On desktop and web the details float beside the row, above the rest of the app, sized to fit everything.
  const rowRef = useRef<View | null>(null);
  const setRow = useCallback((node: View | null) => { rowRef.current = node; nodeRef?.(node); }, [nodeRef]);
  const floating = canFloat();
  useEffect(() => {
    if (!hover.open || archive.active || !floating || !rowRef.current) return;
    let remove = () => {}, cancelled = false;
    const node = rowRef.current;
    node.measureInWindow((x, y, width, height) => {
      if (cancelled) return;
      const { lines, notes } = detailLines();
      remove = showFloatingPanel({ anchor: { x, y, width, height }, fontSource: node, title: model.title, lines, notes,
        labels: model.labels.map((label) => ({ name: label.name,
          color: label.color ? identityText(label.color, isDarkSurface(theme.colors.surface0)) : theme.colors.foreground,
          background: label.color ? identityTint(label.color) : theme.colors.surface2 })),
        colors: { background: theme.colors.surface1, border: theme.colors.border, foreground: theme.colors.foreground, muted },
        fontSize: { title: font.md, body: font.sm },
        // The pointer on the panel counts as on the row, so it stays open to read and click.
        onPointer: (inside) => { if (inside) hover.enter("panel"); else hover.leave(); } });
    });
    return () => { cancelled = true; remove(); };
  }, [hover.open, archive.active, floating, model.branch, model.git?.dirty, model.git?.ahead, model.git?.behind]);

  // During confirmation the direct check takes precedence over any older dot and counts on the row.
  const rowModel = archive.active ? { ...model, branch: review?.git ? review.git.branch : model.branch, git: null } : model;
  const items = fieldItems(rowModel, theme, { fields, full: false, now: Date.now() });
  // A hovered or open row takes the theme's step up from its surface; over a colored group it takes the same step
  // over the group's tint, so the color still shows. Solid either way, as the hover buttons must hide the title.
  const raised = (target: string) => {
    const step = backdrop ? raise(theme.colors.surface0, target, theme.colors.foreground) : null;
    return backdrop && step ? blend(backdrop, [step]) : target;
  };
  const labels = has("labels") ? limitLabels(model.labels, labelLimit) : { shown: [], hidden: 0 };
  const color = statusColor(theme, model.indicator);
  const badge = model.indicator !== "done";
  const running = model.indicator === "running";
  const visible = useRowVisible(rowRef, observeVisibility && (running ||
    items.some(({ pieces }) => pieces.some((piece) => piece.spin || piece.liveSince !== undefined))));
  const leading = has("projectIcon") && projectIcon ? projectIcon
    : model.agent?.iconSvg ? <Icon icon={{ svg: model.agent.iconSvg }} size={16} color={muted} />
    // A running workspace's ring turns like a spinner, with a gap so the turning shows.
    : <Spin on={running && visible}><View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color,
      borderTopColor: running ? "transparent" : color }} /></Spin>;

  return <CardHoverProvider value={hover}><Pressable ref={setRow} testID="workspace-row" onPress={onOpen} accessible={false} focusable={false}
    // Resting anywhere on the row opens its details, like resting on one of its fields.
    onHoverIn={() => hover.enter("row")} onHoverOut={hover.leave}
    // The icon sits beside the title only; the lines below start under the icon, using the row's full width.
    style={{ gap: 3, marginVertical: 1, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 8,
      zIndex: hover.open || menuOpen ? 1000 : undefined,
      backgroundColor: active ? raised(theme.colors.surface2) : hover.pointerInside ? raised(theme.colors.surface1) : "transparent" }}>
    {/* Details open downward on phones, so each line is layered above the lines below it. */}
    <View style={{ zIndex: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, minHeight: 20 }}>
        <Tip layer={5} grow onPress={onOpen} accessibilityRole="button" accessibilityState={{ selected: active }}
          accessibilityLabel={`Open ${model.title}${model.indicatorLabel ? `, ${model.indicatorLabel}` : ""}`}>
          {/* The icon sits inline at the start of the title, so a title on two lines wraps under it. */}
          <Text numberOfLines={titleLines === "all" ? undefined : Number(titleLines)}
            // Lines after the first sit 2px in from the icon's edge; the icon is pulled back so the first line doesn't move.
            style={{ color: theme.colors.foreground, fontSize: font.md, lineHeight: 20, paddingLeft: LINE_INSET }}>
            <View style={{ width: 18, height: 20, marginLeft: -LINE_INSET, marginRight: 5, alignItems: "center", justifyContent: "center", verticalAlign: "top" } as object}>
              {leading}
            </View>{model.title}</Text>
        </Tip>
        {/* The hover buttons cover this end of the line, so the pin moves in with them. */}
        {showActions ? null : pin}
        {has("lastActivity") && model.lastActivity ? <Tip onPress={onOpen}>
          <Text accessibilityLabel={`Last activity ${model.lastActivity}`} style={{ color: muted, fontSize: metaFont, lineHeight: 20 }}>{model.lastActivity}</Text>
        </Tip> : null}
        {/* The buttons float over the end of the title line instead of taking space in it, so showing them never
            narrows the title (which could wrap it onto another line) or changes the row's height. */}
        {/* Above the title, which spans the line, so presses reach the buttons. */}
        {showActions ? <View {...dismissMenu} style={{ position: "absolute", right: 0, top: 0, height: 20, flexDirection: "row", alignItems: "center", gap: 4,
          paddingLeft: 6, zIndex: 10, backgroundColor: active ? raised(theme.colors.surface2) : raised(theme.colors.surface1) }}>
          {pin}
          <IconButton theme={theme} icon="Archive" label="Archive workspace" onPress={archive.press} />
          <IconButton theme={theme} icon="EllipsisVertical" label="Workspace actions" onPress={() => setMenuOpen((value) => !value)} />
        </View> : null}
        {actions && touch && !archive.active ? <View {...dismissMenu}>
          <IconButton theme={theme} icon="EllipsisVertical" label="Workspace actions" onPress={() => setMenuOpen((value) => !value)} />
        </View> : null}
      </View>
    </View>
    {archive.active ? <View style={{ gap: 5, padding: 8, borderRadius: 7, backgroundColor: theme.colors.surface0 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: !review ? muted : review.warning ? theme.colors.statusWarning : theme.colors.statusSuccess,
        fontSize: font.sm, lineHeight: 18, fontWeight: "600" }}>
        {review?.text ?? "Checking Git…"}
      </Text>
      {review?.changed ? <Text style={{ color: theme.colors.foreground, fontSize: font.xs }}>
        Status changed{review.git?.branch ? ` on ${review.git.branch}` : ""}. Check again before archiving.
      </Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
        <IconButton theme={theme} label="Cancel archive" onPress={archive.cancel}>
          <Text style={{ color: theme.colors.foreground, fontSize: font.sm }}>Cancel</Text>
        </IconButton>
        {review ? <IconButton theme={theme} label={review.warning ? "Archive anyway" : "Confirm archive"} danger onPress={archive.press}>
          <Text style={{ color: theme.colors.surface0, fontSize: font.sm, fontWeight: "600" }}>{review.warning ? "Archive anyway" : "Archive"}</Text>
        </IconButton> : null}
      </View>
    </View> : null}
      {/* Each field carries its "·" in a left gutter. The line is shifted left by one gutter and clipped, so the "·"
          before the first field of every wrapped line falls outside it and only separators between fields show. */}
      {items.length ? <View style={{ overflow: "hidden", zIndex: 4, marginLeft: LINE_INSET }}><View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center",
        rowGap: 2, marginLeft: -separatorGutter }}>
        {items.map((item) => <View key={item.key} style={{ flexDirection: "row", alignItems: "center", flexShrink: 1, minWidth: 0, maxWidth: "100%",
          paddingLeft: separatorGutter }}>
          <Text accessibilityElementsHidden importantForAccessibility="no" style={{ position: "absolute", left: 0, width: separatorGutter,
            textAlign: "center", color: muted, fontSize: metaFont }}>·</Text>
          {item.link ? <Tip accessibilityRole="link" accessibilityLabel={`Open ${item.link.kind === "pr" ? "PR" : "issue"} ${item.link.repository}#${item.link.number}`}
            onPress={onOpenLink ? () => onOpenLink(item.link!.url) : undefined}>{(hovered) => <FieldView item={item} underline={hovered} visible={visible} />}</Tip>
            : <Tip onPress={onOpen}><FieldView item={item} visible={visible} /></Tip>}
        </View>)}
      </View></View> : null}
      {labels.shown.length ? <View accessibilityLabel="Labels" style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, paddingTop: 1, zIndex: 3, marginLeft: LINE_INSET }}>
        {labels.shown.map((label) => <Tip key={label.name} onPress={onOpen}><LabelChip theme={theme} label={label} onRaised={active} /></Tip>)}
        {labels.hidden ? <Tip onPress={onOpen}>
          <View accessibilityLabel={`${labels.hidden} more labels`} style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, backgroundColor: theme.colors.surface2 }}>
            <Text style={{ color: muted, fontSize: font.xs }}>+{labels.hidden}</Text>
          </View>
        </Tip> : null}
      </View> : null}
      {has("notes") && model.notes ? <Tip layer={2} onPress={onOpen}>
        <Text numberOfLines={3} style={{ color: muted, fontSize: metaFont, lineHeight: 18, paddingLeft: LINE_INSET }}>{model.notes}</Text>
      </Tip> : null}
      {children}
    {/* The menu and its items count as the row for hover, so moving onto them keeps the menu open. */}
    {actions && menuOpen ? <Pressable {...dismissMenu} accessibilityRole="menu" accessibilityLabel="Workspace actions menu"
      onHoverIn={() => hover.touch(true)} onHoverOut={() => hover.touch(false)}
      style={{ ...(touch ? { alignSelf: "flex-end", marginTop: 4 } : { position: "absolute", top: 30, right: 6 }),
      zIndex: 30, minWidth: 170, padding: 4, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1,
      shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 8, cursor: "auto" } as object}>
      {/* What changes the workspace, then what copies from it, then archiving, with a line between them. */}
      {[
        [actions.onEdit ? ["Edit workspace", actions.onEdit] as const : null,
          actions.onTogglePin ? [actions.pinned ? "Unpin" : "Pin to top", actions.onTogglePin] as const : null],
        [actions.onCopyPath ? ["Copy path", actions.onCopyPath] as const : null,
          actions.onCopyBranch ? ["Copy branch name", actions.onCopyBranch] as const : null],
        [["Archive…", archive.press] as const],
      ].map((section) => section.filter((item) => item !== null)).filter((section) => section.length).map((section, index) => <View key={section[0][0]}>
        {index ? <View style={{ height: 1, backgroundColor: theme.colors.border, marginVertical: 4 }} /> : null}
        {section.map(([label, run]) => <Pressable key={label} accessibilityRole="menuitem" accessibilityLabel={label}
          // The pressed item goes away without reporting the pointer leaving it, so the row forgets the hover here.
          onPress={() => { setMenuOpen(false); hover.touch(false); run(); }}
          onHoverIn={() => hover.touch(true)} onHoverOut={() => hover.touch(false)}
          style={(state) => ({ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, backgroundColor: isHovered(state) ? theme.colors.surface2 : "transparent" })}>
          <Text style={{ color: theme.colors.foreground, fontSize: font.sm }}>{label}</Text>
        </Pressable>)}
      </View>)}
    </Pressable> : null}
    {hover.open && !archive.active && !floating ? (() => {
      // Phones have no hover or room beside the row, so a long press shows the details below the row instead.
      const { lines, notes } = detailLines();
      return <View accessibilityRole="text" accessibilityLabel="Workspace details" pointerEvents="none"
        style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4, zIndex: 100, gap: 5,
          paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 10 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: font.md, fontWeight: "600" }}>{model.title}</Text>
        {lines.map(({ pieces }, index) => <FieldView key={index} item={{ key: String(index), label: "", pieces }} wrap />)}
        {model.labels.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
          {model.labels.map((label) => <LabelChip key={label.name} theme={theme} label={label} />)}
        </View> : null}
        {notes ? <Text style={{ color: muted, fontSize: metaFont }}>{notes}</Text> : null}
      </View>;
    })() : null}
    {/* Over the content rather than under it, so the hover buttons' solid backdrop takes the tint too; below the menu. */}
    {running ? <Glow color={color} radius={8} dark={isDarkSurface(theme.colors.surface0)} on={visible} /> : null}
    {/* A running, waiting or failed workspace: a bar in its status color down the left edge, tall enough to read the
        color at a glance. */}
    {badge ? <View testID="status-bar" pointerEvents="none" style={{ position: "absolute", left: 0, top: 6, bottom: 6, width: 3 }}>
      <Pulse on={running && visible} style={{ flex: 1 }}>
        <View testID="status-bar-fill" style={{ flex: 1, borderRadius: 2, backgroundColor: color }} />
      </Pulse>
    </View> : null}
    {/* The open workspace is outlined, on a raised background. Drawn over the row rather than as its border, so opening a
        workspace never shifts its content. */}
    {active ? <View testID="active-outline" pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
      borderRadius: 8, borderWidth: 1, borderColor: theme.colors.accent, zIndex: 16 }} /> : null}
    {/* Where a dragged workspace would land: a line above or below this row. */}
    {dropLine ? <View testID="drop-line" pointerEvents="none" style={{ position: "absolute", left: 6, right: 6, height: 2, borderRadius: 1,
      backgroundColor: theme.colors.accent, ...(dropLine === "before" ? { top: -2 } : { bottom: -2 }) }} /> : null}
  </Pressable></CardHoverProvider>;
}
