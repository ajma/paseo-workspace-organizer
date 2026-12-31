// How the sidebar groups workspaces: your own groups, groups made automatically from each workspace, or none (one
// list with no headers).
export const groupByModes = ["groups", "host", "project", "pr", "none"] as const;
export type GroupBy = typeof groupByModes[number];
export const groupByLabels: Record<GroupBy, string> = {
  groups: "Your groups", host: "Host", project: "Project", pr: "PR status", none: "None",
};

export type Bucket = { key: string; title: string };

// A workspace with several PRs sits under the most active one.
export const prBuckets: readonly Bucket[] = [
  { key: "open", title: "Open PR" }, { key: "draft", title: "Draft PR" }, { key: "merged", title: "Merged PR" },
  { key: "closed", title: "Closed PR" }, { key: "unknown", title: "PR status unknown" }, { key: "none", title: "No PR" },
];
export function prBucket(states: readonly string[]): string {
  for (const bucket of prBuckets) if (states.includes(bucket.key)) return bucket.key;
  return states.length ? "unknown" : "none";
}

// Newer Paseo versions allow a workspace without a project, whose project fields are all null; the 0.16 plugin types
// this package builds against don't say so. Such workspaces share one group and one filter choice across hosts.
export const NO_PROJECT = { key: "none", title: "No project" };
export function projectBucket(workspace: { project: { key: string } | null; projectDisplayName: string | null }): { key: string; title: string } {
  return workspace.project ? { key: workspace.project.key, title: workspace.projectDisplayName ?? workspace.project.key } : NO_PROJECT;
}
// By name, with No project after every project.
export function compareProjects(a: { key: string; title: string }, b: { key: string; title: string }): number {
  return Number(a.key === NO_PROJECT.key) - Number(b.key === NO_PROJECT.key) || a.title.localeCompare(b.title);
}
