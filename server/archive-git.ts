import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { archiveGit, type ArchiveGit } from "../shared/archive";

const execute = promisify(execFile);

// A merge and the last workspace update can both predate edits. Read this worktree without writing its index.
export async function readArchiveGit(cwd: string): Promise<ArchiveGit | null> {
  try {
    const { stdout } = await execute("git", ["--no-optional-locks", "status", "--porcelain=v2", "--branch", "-z",
      "--untracked-files=normal", "--ignore-submodules=none", "--ahead-behind"], { cwd, timeout: 5000, windowsHide: true });
    const records = stdout.split("\0");
    const head = records.find((record) => record.startsWith("# branch.head "))?.slice("# branch.head ".length);
    if (!head) return null;
    const counts = records.find((record) => record.startsWith("# branch.ab "))?.match(/^# branch\.ab \+(\d+) -(\d+)$/);
    return { branch: head === "(detached)" ? null : head,
      ahead: counts ? Number(counts[1]) : null, behind: counts ? Number(counts[2]) : null,
      dirty: records.some((record) => record !== "" && !record.startsWith("# ")) };
  } catch { return null; }
}

export function registerArchiveGit(server: PluginServerContext) {
  server.handle(archiveGit, async ({ workspaceId }, { paseo }) => {
    // Only the host may choose the directory. Never fall back to the project's main checkout.
    const workspace = await paseo.workspaces.ref(workspaceId).refresh();
    if (!workspace?.workspaceDirectory || workspace.archivingAt) return null;
    return readArchiveGit(workspace.workspaceDirectory);
  });
}
