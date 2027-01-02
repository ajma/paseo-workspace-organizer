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
  const parts = [git.dirty ? "uncommitted changes" : "working tree clean"];
  if (git.ahead) parts.push(`${git.ahead} commit${git.ahead === 1 ? "" : "s"} ahead`);
  if (git.branch === null) parts.push("detached HEAD");
  else if (git.ahead === null) parts.push("upstream unknown");
  const text = parts.join(", ");
  return { text: git.snapshot ? `Last reported: ${text}` : text[0].toUpperCase() + text.slice(1),
    warning: Boolean(git.snapshot || git.dirty || git.ahead !== 0 || git.branch === null) };
}
