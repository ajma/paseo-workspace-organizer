import { useEffect, useRef, useState } from "react";
import { deviceWindowView, storedWindowView, type WindowView } from "../shared/window-view";
import { DEVICE_PREFERENCES_KEY, onStorageKeyChange, windowViewStorage } from "./web";

type Change = (view: WindowView) => WindowView;

/**
 * This window's collapsed groups, sort and grouping. On the desktop and web each window keeps its own (see
 * windowViewStorage), so two windows never save over each other; before a window has one, the device preferences
 * carry over. On phones, with one window, they stay in the device preferences. Null until there's a view to show.
 */
export function useWindowView<Prefs extends WindowView>(prefs: Prefs | null, updatePrefs: (change: (values: Prefs) => Prefs) => void) {
  const [storage] = useState(windowViewStorage);
  const [own, setOwn] = useState<WindowView | null>(() => (storage ? storedWindowView(storage.read()) : null));
  const view = own ?? (prefs ? deviceWindowView(prefs) : null);
  // Quick successive changes, made before a redraw, each build on the one before.
  const latest = useRef(view);
  latest.current = view;
  const update = (change: Change) => {
    if (!storage) { updatePrefs((values) => ({ ...values, ...change(deviceWindowView(values)) })); return; }
    if (!latest.current) return;
    const next = change(latest.current);
    latest.current = next;
    storage.write(JSON.stringify(next));
    setOwn(next);
  };
  return { view, update };
}

// Paseo doesn't tell this window when another one saves the device preferences, so it re-reads them itself;
// otherwise its next save would be refused as stale ("Settings changed. Reload before saving.").
export function useDevicePreferencesSync(device: { reload(): Promise<unknown> }) {
  const reload = useRef(device.reload);
  reload.current = device.reload;
  useEffect(() => onStorageKeyChange(DEVICE_PREFERENCES_KEY, () => void reload.current()), []);
}
