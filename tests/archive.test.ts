import { expect, it } from "vitest";
import { archiveNotice, canRetryArchive, parseArchiveGit, sameArchiveStatus } from "../shared/archive";

const dirty = { branch: "topic", dirty: true, files: 2, ahead: 1, behind: 0 };
const warning = { code: "worktree.uncommitted_changes", message: "2 files", params: { files: 2 } };

it("counts a rename and a copy once each and ignores branch headers and original paths", () => {
  const output = [
    "# branch.head topic", "# branch.ab +1 -0", "# future.header value",
    "2 R. N... 100644 100644 100644 a b R100 new-name", "old-name",
    "2 C. N... 100644 100644 100644 a b C100 copy", "source", "",
  ].join("\0");
  expect(parseArchiveGit(output, true)).toEqual(dirty);
  expect(parseArchiveGit(output, false)?.files).toBeUndefined();
});

it("requires a fresh positive count to authorize discarding changes", () => {
  expect(archiveNotice(dirty).confirmation).toEqual({ discardChanges: true, files: 2 });
  for (const git of [null, { ...dirty, files: undefined }, { ...dirty, files: 0 }, { ...dirty, snapshot: true },
    { ...dirty, dirty: false }]) {
    expect(archiveNotice(git).confirmation).toEqual({ discardChanges: false });
  }
});

it("requires a new confirmation when the displayed Git status changes", () => {
  expect(sameArchiveStatus(dirty, { ...dirty })).toBe(true);
  for (const update of [{ branch: "other" }, { dirty: false }, { files: 3 }, { ahead: 2 }, { snapshot: true }]) {
    expect(sameArchiveStatus(dirty, { ...dirty, ...update })).toBe(false);
  }
  expect(sameArchiveStatus(dirty, null)).toBe(false);
});

it("only retries the matching built-in warning when the archive did not happen", () => {
  const { confirmation } = archiveNotice(dirty);
  const blocked = { archivedAt: null, warnings: [warning] };
  expect(canRetryArchive(confirmation, blocked)).toBe(true);
  expect(canRetryArchive(confirmation, { ...blocked, archivedAt: "2027-01-01" })).toBe(false);
  expect(canRetryArchive(confirmation, { archivedAt: null, warnings: [{ ...warning, code: "check_failed" }] })).toBe(false);
  expect(canRetryArchive(confirmation, { archivedAt: null, warnings: [{ ...warning, params: { files: 3 } }] })).toBe(false);
  expect(canRetryArchive(confirmation, { archivedAt: null, warnings: [{ ...warning, plugin: { id: "p", name: "P" } }] })).toBe(false);
  expect(canRetryArchive(confirmation, { archivedAt: null, warnings: [warning, warning] })).toBe(false);
});
