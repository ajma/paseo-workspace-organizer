import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { resetWorkspaceHistory } from "../client/history";
import { resetCopies } from "../client/sidebar-placement";
// Each test starts as a fresh window with nothing stored.
afterEach(() => { cleanup(); resetWorkspaceHistory(); resetCopies(); globalThis.sessionStorage?.clear(); globalThis.localStorage?.clear(); });
