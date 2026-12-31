// @vitest-environment node
import { expect, it } from "vitest";
import { identify, type Workspace } from "../../server/celebration/github";

it("reads a workspace without a project from its own folder", () => {
  // Paseo sends null project fields for a workspace created without a project.
  const workspace = { id: "scratch", name: "Scratch", project: null, projectRootPath: null, workspaceDirectory: "/work/scratch",
    gitRuntime: { currentBranch: "fix/total", remoteUrl: "https://github.com/acme/shop.git" } } as unknown as Workspace;
  expect(identify(workspace)).toEqual({ root: "/work/scratch", branch: "fix/total", repository: "acme/shop", prNumber: null });
});
