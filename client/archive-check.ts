import { getPaseoClient, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useLayoutEffect, useRef, useState } from "react";
import { ARCHIVE_CONFIRM_MS, archiveNotice, type ArchiveGit, type CheckGit } from "../shared/archive";
import { archiveReaderFor } from "./sidebar-placement";

export async function checkWorkspaceGit(workspace: WorkspaceRef, connect = getPaseoClient): Promise<ArchiveGit | null> {
  const read = archiveReaderFor(workspace.hostId);
  if (read) return read(workspace.id);
  // A host without this plugin can only report its last known state. Don't present it as verified.
  const item = await connect(workspace.hostId).workspaces.ref(workspace.id).refresh();
  const git = item?.gitRuntime;
  if (git?.isDirty == null) return null;
  return { branch: git.currentBranch ?? null, dirty: git.isDirty, ahead: git.aheadOfOrigin ?? null,
    behind: git.behindOfOrigin ?? null, snapshot: true };
}

type Review = { git: ArchiveGit | null; text: string; warning: boolean; changed: boolean; needsConfirmation: boolean };
type State = "checking" | Review | null;

// The row and shortcut start on the first press. A recap can show the result as soon as it opens.
export function useArchiveCheck({ checkGit, onArchive, preview = false, workspaceKey, onReady }: {
  checkGit: CheckGit; onArchive: () => void; preview?: boolean; workspaceKey?: string; onReady?: (review: Review) => void;
}) {
  const [state, setState] = useState<State>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reset = () => { generation.current++; if (timer.current !== undefined) clearTimeout(timer.current); };
  const cancel = () => { reset(); setState(null); };

  async function check(previous?: Review) {
    reset();
    const current = generation.current;
    setState("checking");
    let git: ArchiveGit | null = null;
    try {
      git = await Promise.race([checkGit(), new Promise<null>((resolve) => {
        timer.current = setTimeout(() => resolve(null), 8000);
      })]);
    } catch { /* An unavailable host is never a clean result. */ }
    if (generation.current !== current) return;
    if (timer.current !== undefined) clearTimeout(timer.current);
    // A result that differs from the one the user saw needs its own confirmation.
    if (previous && previous.git?.dirty === git?.dirty && previous.git?.ahead === git?.ahead
      && previous.git?.branch === git?.branch && previous.git?.snapshot === git?.snapshot) {
      setState(null);
      onArchive();
      return;
    }
    const notice = archiveNotice(git);
    const review = { git, ...notice, changed: Boolean(previous), needsConfirmation: preview && !previous && notice.warning };
    setState(review);
    onReady?.(review);
    if (!preview) timer.current = setTimeout(cancel, ARCHIVE_CONFIRM_MS);
  }

  useLayoutEffect(() => {
    if (preview) void check();
    else setState(null);
    return reset;
  }, [preview, workspaceKey]);

  function press() {
    if (state === "checking") return;
    if (state?.needsConfirmation) { setState({ ...state, needsConfirmation: false }); return; }
    void check(state ?? undefined);
  }
  return { active: state !== null, review: state === "checking" ? null : state, press, cancel };
}
