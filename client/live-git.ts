import type { WorkspaceRef } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { ArchiveGit } from "../shared/archive";
import type { IndexEntry } from "../shared/workspace-index";
import { archiveReaderFor } from "./sidebar-placement";

// Some hosts keep reporting the same Git snapshot after a checkout. Only poll the active or inspected row.
export function useLiveGit(ref: WorkspaceRef, watching: boolean, branch: string | null, git: IndexEntry["git"]) {
  const [fresh, setFresh] = useState<ArchiveGit | null>(null);
  const read = archiveReaderFor(ref.hostId);
  // A host update supersedes a previous direct read, even after we stop watching.
  useEffect(() => setFresh(null), [ref.key, branch, git?.dirty, git?.ahead, git?.behind, read]);
  useEffect(() => {
    if (!watching || !read) return;
    let stopped = false, pending = false;
    const refresh = async () => {
      if (pending || AppState.currentState === "background") return;
      pending = true;
      try {
        const result = await read(ref.id);
        if (!stopped) setFresh(result);
      } catch { if (!stopped) setFresh(null); }
      finally { pending = false; }
    };
    void refresh();
    const interval = setInterval(refresh, 10_000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") void refresh(); });
    return () => { stopped = true; clearInterval(interval); subscription?.remove(); };
  }, [watching, read, ref.id, branch, git?.dirty, git?.ahead, git?.behind]);
  return fresh ? { branch: fresh.branch, git: fresh } : { branch, git };
}
