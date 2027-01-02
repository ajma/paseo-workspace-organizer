import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ARCHIVE_CONFIRM_MS = 5000;

const count = z.number().int().nonnegative().nullable();
const gitSchema = z.object({ branch: z.string().nullable(), dirty: z.boolean(), ahead: count, behind: count });
export const archiveGit = defineRpc({
  name: "archive.git",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: gitSchema.nullable(),
});

export type ArchiveGit = z.infer<typeof gitSchema> & { snapshot?: boolean };
export type CheckGit = () => Promise<ArchiveGit | null>;

export function archiveNotice(git: ArchiveGit | null) {
  if (!git) return { text: "Git status unavailable", warning: true };
  const parts = [git.dirty ? "Uncommitted changes" : "Working tree clean"];
  if (git.ahead) parts.push(`${git.ahead} commit${git.ahead === 1 ? "" : "s"} ahead`);
  if (git.branch === null) parts.push("Detached HEAD");
  else if (git.ahead === null) parts.push("Upstream unknown");
  return { text: (git.snapshot ? "Last reported · " : "") + parts.join(" · "),
    warning: Boolean(git.snapshot || git.dirty || git.ahead !== 0 || git.branch === null) };
}
