// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readArchiveGit } from "../server/archive-git";

it("checks the workspace itself for untracked, staged and unstaged work and distinguishes commits ahead", async () => {
  const dir = mkdtempSync(join(tmpdir(), "organizer-archive-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: dir });
  try {
    expect(await readArchiveGit(dir)).toBeNull();
    git("init", "-q", "-b", "feature");
    git("commit", "--allow-empty", "-qm", "initial");
    expect(await readArchiveGit(dir)).toEqual({ branch: "feature", dirty: false, ahead: null, behind: null });
    git("branch", "base");
    git("branch", "--set-upstream-to=base");
    git("config", "status.showUntrackedFiles", "no");
    git("config", "status.renames", "true");
    const file = join(dir, "new file");
    writeFileSync(file, "untracked");
    expect(await readArchiveGit(dir)).toEqual({ branch: "feature", dirty: true, ahead: 0, behind: 0 });
    git("add", ".");
    expect((await readArchiveGit(dir))?.dirty).toBe(true);
    git("commit", "-qm", "first");
    expect(await readArchiveGit(dir)).toEqual({ branch: "feature", dirty: false, ahead: 1, behind: 0 });
    writeFileSync(file, "changed");
    expect((await readArchiveGit(dir))?.dirty).toBe(true);
    git("checkout", "-q", "--detach");
    expect(await readArchiveGit(dir)).toEqual({ branch: null, dirty: true, ahead: null, behind: null });
    git("mv", "new file", "renamed");
    mkdirSync(join(dir, "untracked"));
    writeFileSync(join(dir, "untracked", "a"), "a");
    writeFileSync(join(dir, "untracked", "b"), "b");
    // A rename is one change, and an untracked directory can contain many files.
    expect(await readArchiveGit(dir, { countFiles: true })).toMatchObject({ dirty: true, files: 3 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("counts changes when Git status exceeds the default 1 MiB output limit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "organizer-large-archive-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "feature"], { cwd: dir });
    // Populate the index through stdin to avoid writing thousands of files.
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: dir, input: "test" }).toString().trim();
    const entries = Array.from({ length: 6000 }, (_, i) => `100644 ${blob}\t${"example/".repeat(13)}${i}\n`);
    execFileSync("git", ["update-index", "--index-info"], { cwd: dir, input: entries.join("") });
    expect(await readArchiveGit(dir, { countFiles: true })).toMatchObject({ dirty: true, files: entries.length });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
