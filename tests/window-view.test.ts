import { describe, expect, it } from "vitest";
import { initialWindowView } from "../shared/window-view";

const device = { collapsed: ["device"], sort: "name", groupBy: "project" } as const;

describe("initialWindowView", () => {
  it("keeps the window's own view over the last one used anywhere", () => {
    expect(initialWindowView({ window: JSON.stringify({ collapsed: ["mine"], sort: "manual", groupBy: "groups" }),
      lastUsed: JSON.stringify({ collapsed: ["other"], sort: "name", groupBy: "none" }), device }))
      .toEqual({ collapsed: ["mine"], sort: "manual", groupBy: "groups" });
  });

  it("starts a new window from the last view used in any window", () => {
    expect(initialWindowView({ window: null, lastUsed: JSON.stringify({ collapsed: ["other"], sort: "name", groupBy: "none" }), device }))
      .toEqual({ collapsed: ["other"], sort: "name", groupBy: "none" });
  });

  it("starts from the device preferences saved before views were per window", () => {
    expect(initialWindowView({ window: null, lastUsed: null, device })).toEqual(device);
  });

  it("skips unreadable stored views and falls back field by field", () => {
    expect(initialWindowView({ window: "not json", lastUsed: JSON.stringify({ collapsed: "bad", sort: "bogus", groupBy: "none" }), device }))
      .toEqual({ collapsed: [], sort: "manual", groupBy: "none" });
    expect(initialWindowView({ window: null, lastUsed: null, device: null })).toEqual({ collapsed: [], sort: "manual", groupBy: "groups" });
  });
});
