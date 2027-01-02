// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
