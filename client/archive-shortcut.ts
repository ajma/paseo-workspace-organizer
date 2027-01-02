import { getPaseoClient, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { ARCHIVE_CONFIRM_MS, type ArchiveConfirmation } from "../shared/archive";
import { archiveAfterConfirmation, checkWorkspaceGit, useArchiveCheck } from "./archive-check";
import { isMacPlatform, onArchiveShortcut } from "./web";

export { ARCHIVE_CONFIRM_MS };
type Notify = { show(message: string, options?: { variant?: "default" | "info" | "success" | "warning" | "error"; durationMs?: number }): void; error(message: string): void };

// Archives a workspace on its own host and reports the result; `onFailed` runs when it could not be archived.
export function archiveWorkspace(workspace: WorkspaceRef, confirmed: ArchiveConfirmation, notify: Notify,
  connect: typeof getPaseoClient = getPaseoClient, onFailed?: () => void) {
  let paseo: ReturnType<typeof getPaseoClient>;
  try { paseo = connect(workspace.hostId); } catch { notify.error("Host is not connected."); onFailed?.(); return; }
  archiveAfterConfirmation(paseo, workspace.id, confirmed).then(() => {
    notify.show("Workspace archived", { variant: "success" });
  }).catch((error: unknown) => {
    notify.error(`Failed to archive workspace${error instanceof Error ? `: ${error.message}` : ""}`);
    onFailed?.();
  });
}

// A workspace's row can take over archiving it, to animate the row away first; otherwise it is archived directly.
type RowArchiver = (confirmed: ArchiveConfirmation) => void;
const rowArchivers = new Map<string, RowArchiver>();
export function useRowArchiver(key: string, archive: RowArchiver) {
  const latest = useRef(archive);
  latest.current = archive;
  useEffect(() => {
    const run: RowArchiver = (confirmed) => latest.current(confirmed);
    rowArchivers.set(key, run);
    return () => { if (rowArchivers.get(key) === run) rowArchivers.delete(key); };
  }, [key]);
}
export function requestArchive(workspace: WorkspaceRef, confirmed: ArchiveConfirmation, notify: Notify, connect: typeof getPaseoClient = getPaseoClient) {
  const row = rowArchivers.get(workspace.key);
  if (row) row(confirmed); else archiveWorkspace(workspace, confirmed, notify, connect);
}

// Paseo's own sidebar handles its archive shortcut; this sidebar replaces it, so it handles the shortcut itself.
// Plugins cannot undo an archive, so the shortcut asks for a second press within a few seconds before archiving.
export function useArchiveShortcut(active: WorkspaceRef | null, connect: typeof getPaseoClient = getPaseoClient) {
  const toast = useToast();
  const combo = isMacPlatform() ? "⌘⇧⌫" : "Ctrl+Shift+Backspace";
  const archive = useArchiveCheck({
    workspaceKey: active?.key,
    checkGit: () => active ? checkWorkspaceGit(active, connect) : Promise.resolve(null),
    onArchive: (confirmed) => { if (active) requestArchive(active, confirmed, toast, connect); },
    onReady: ({ text, warning, changed }) => {
      toast.show(`${changed ? "Status changed. " : ""}${text}. Press ${combo} again to archive${warning ? " anyway" : ""}.`,
        { durationMs: ARCHIVE_CONFIRM_MS, variant: warning ? "warning" : "default" });
    },
  });
  const press = useRef<() => void>(() => {});
  press.current = () => {
    if (!active) { toast.show("Open a workspace to archive it."); return; }
    archive.press();
  };
  useEffect(() => onArchiveShortcut(() => press.current()), []);
}
