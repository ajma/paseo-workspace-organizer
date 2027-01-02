import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ARCHIVE_CONFIRM_MS = 5000;

const count = z.number().int().nonnegative().nullable();
const gitSchema = z.object({ branch: z.string().nullable(), dirty: z.boolean(), ahead: count, behind: count,
  files: z.number().int().nonnegative().optional() });
export const archiveGit = defineRpc({
  name: "archive.git",
  input: z.object({ workspaceId: z.string().min(1), countFiles: z.boolean().optional() }),
  output: gitSchema.nullable(),
});

export type ArchiveGit = z.infer<typeof gitSchema> & { snapshot?: boolean };
export type CheckGit = () => Promise<ArchiveGit | null>;
export type ArchiveConfirmation = { discardChanges: false } | { discardChanges: true; files: number };

// Shared code cannot import the client SDK. Keep only the fields that decide whether to retry.
type ArchiveResult = {
  archivedAt: string | null;
  warnings?: readonly { code?: string; plugin?: unknown; params?: Record<string, unknown> }[];
};

export function parseArchiveGit(output: string, countFiles: boolean): ArchiveGit | null {
  const records = output.split("\0");
  let head: string | undefined, ahead: number | null = null, behind: number | null = null;
  let files = 0;
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (!record) continue;
    if (record.startsWith("# ")) {
      if (record.startsWith("# branch.head ")) head = record.slice("# branch.head ".length);
      const counts = record.match(/^# branch\.ab \+(\d+) -(\d+)$/);
      if (counts) { ahead = Number(counts[1]); behind = Number(counts[2]); }
      continue;
    }
    files++;
    // A rename or copy has a second NUL-delimited path, not a second file.
    if (record.startsWith("2 ")) i++;
  }
  if (!head) return null;
  return { branch: head === "(detached)" ? null : head, ahead, behind, dirty: files > 0, ...(countFiles ? { files } : {}) };
}

export function sameArchiveStatus(before: ArchiveGit | null, after: ArchiveGit | null) {
  return before?.dirty === after?.dirty && before?.files === after?.files && before?.ahead === after?.ahead
    && before?.branch === after?.branch && before?.snapshot === after?.snapshot;
}

// Force skips every Paseo and plugin check. Only retry the single built-in warning the user reviewed.
export function canRetryArchive(confirmed: ArchiveConfirmation, result: ArchiveResult) {
  const warning = result.warnings?.length === 1 ? result.warnings[0] : undefined;
  return confirmed.discardChanges && confirmed.files > 0 && result.archivedAt === null
    && warning?.code === "worktree.uncommitted_changes" && warning.plugin === undefined && confirmed.files === warning.params?.files;
}

export function archiveNotice(git: ArchiveGit | null) {
  // Older copies on other hosts can report a dirty tree without counting the files at risk.
  const confirmation: ArchiveConfirmation = git?.dirty && !git.snapshot && git.files !== undefined && git.files > 0
    ? { discardChanges: true, files: git.files } : { discardChanges: false };
  if (!git) return { text: "Git status unavailable", warning: true, confirmation };
  const parts = [git.dirty ? "uncommitted changes" : "working tree clean"];
  if (git.ahead) parts.push(`${git.ahead} commit${git.ahead === 1 ? "" : "s"} ahead`);
  if (git.branch === null) parts.push("detached HEAD");
  else if (git.ahead === null) parts.push("upstream unknown");
  let text = parts.join(", ");
  if (confirmation.discardChanges) {
    text += `. Archiving can discard changes in ${confirmation.files} file${confirmation.files === 1 ? "" : "s"}`;
  }
  return { text: git.snapshot ? `Last reported: ${text}` : text[0].toUpperCase() + text.slice(1),
    warning: Boolean(git.snapshot || git.dirty || git.ahead !== 0 || git.branch === null), confirmation };
}
