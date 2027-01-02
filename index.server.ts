import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerArchiveGit } from "./server/archive-git";
import { registerLabelColors } from "./server/label-colors";
import { registerIndex } from "./server/workspace-index";
import { cards } from "./shared/cards";
import { contributeServer as contributeCelebration } from "./server/celebration/contribute";
import { registerLinkResolver } from "./server/link-resolve";

export default function contribute(server: PluginServerContext) {
  const disposeIndex = registerIndex(server);
  registerArchiveGit(server);
  registerLabelColors(server);
  registerLinkResolver(server);
  // Host-scoped settings are stored by the daemon, so each one must be registered here.
  server.registerSettings(cards);
  // Merge celebrations register their own settings and calls.
  const disposeCelebration = contributeCelebration(server);
  return () => { disposeCelebration(); return disposeIndex(); };
}
