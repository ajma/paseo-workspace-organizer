import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { archiveGit, parseArchiveGit, type ArchiveGit } from "../shared/archive";

const execute = promisify(execFile);

// A merge and the last workspace update can both predate edits. Read this worktree without writing its index.
export async function readArchiveGit(cwd: string, { countFiles = false } = {}): Promise<ArchiveGit | null> {
  try {
    // Match Paseo's file count for confirmation without walking untracked folders on every sidebar refresh.
    const { stdout } = await execute("git", ["--no-optional-locks", "status", "--porcelain=v2", "--branch", "-z",
      countFiles ? "--untracked-files=all" : "--untracked-files=normal", "--ignore-submodules=none", "--ahead-behind"],
      // Use Paseo's Git output limit. Enumerating untracked files can exceed Node's 1 MiB default.
      { cwd, timeout: 5000, windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    return parseArchiveGit(stdout, countFiles);
  } catch { return null; }
}

export function registerArchiveGit(server: PluginServerContext) {
  server.handle(archiveGit, async ({ workspaceId, countFiles }, { paseo }) => {
    // Only the host may choose the directory. Never fall back to the project's main checkout.
    const workspace = await paseo.workspaces.ref(workspaceId).refresh();
    if (!workspace?.workspaceDirectory || workspace.archivingAt) return null;
    return readArchiveGit(workspace.workspaceDirectory, { countFiles });
  });
}
