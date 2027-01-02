import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, SettingsAction, SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  activeLayout, cardFieldLabels, cardFields, cardModeLabels, cardModes, cards, defaultCardSettings, editCustom, labelLimits, titleLinesFor,
  fieldColors, titleLineOptions, toggleField, type CardField, type CardSettings,
} from "../shared/cards";
import { identityText, isDarkSurface } from "../shared/identity-colors";
import { Segmented } from "./segmented";
import { Button } from "./controls";
import { preferences } from "../shared/organization";
import { WorkspaceCardView } from "./card";
import { sampleCard } from "./card-sample";
import type { Theme } from "./controls";
import { font } from "./typography";
import { useQueuedSave } from "./queued-save";
import { useDevicePreferencesSync } from "./window-view";
import { useBracketShortcuts } from "./paseo-shortcuts";

// A settings row whose control sits beside the label on wide screens and below it on phones.
function Row({ theme, compact, title, hint, children }: { theme: Theme; compact: boolean; title: string; hint?: string; children: ReactNode }) {
  return <View style={{ flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", gap: 10, paddingVertical: 12 }}>
    <View style={{ flex: compact ? undefined : 1, gap: 3 }}>
      <Text style={{ color: theme.colors.foreground, fontSize: font.md }}>{title}</Text>
      {hint ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: font.sm }}>{hint}</Text> : null}
    </View>
    {children}
  </View>;
}

export function CardSettingsScreen({ theme, layout: surface }: Pick<PluginSurfaceProps, "theme" | "layout">) {
  const compact = surface.compact;
  const settings = useSettings(cards);
  const device = useSettings(preferences);
  const { values: prefs, update: updatePrefs } = useQueuedSave(device);
  useDevicePreferencesSync(device);
  const brackets = useBracketShortcuts();
  const [error, setError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  if (settings.status !== "ready") return <Text style={{ color: theme.colors.foregroundMuted, fontSize: font.md, padding: 16 }}>
    {settings.status === "loading" ? "Loading row settings…" : settings.error}</Text>;
  const values = settings.values;
  const chosenTitleLines = prefs ? prefs.titleLines : "2";
  const titleLines = titleLinesFor(values.mode, chosenTitleLines);
  const busy = settings.saving;
  const save = (next: CardSettings) => { setError(null); void settings.save(next, settings.revision).then((ok) => { if (!ok) setError(settings.saveError ?? "Couldn't save. Reload and try again."); }); };
  const layout = activeLayout(values);
  const fields = new Set(layout.fields);
  const dark = isDarkSurface(theme.colors.surface0);
  const fieldColor = (field: CardField) => fieldColors[field] ? identityText(fieldColors[field]!, dark) : theme.colors.foregroundMuted;
  return <View style={{ gap: 16 }}>
    <SettingsSection title="Rows">
      <SettingsCard>
        <View style={{ paddingHorizontal: 16 }}>
          <Row theme={theme} compact={compact} title="View">
            <Segmented theme={theme} label="View" disabled={busy} value={values.mode}
              options={cardModes.map((value) => ({ value, label: cardModeLabels[value] }))} onChange={(mode) => save({ ...values, mode })} />
          </Row>
          <View style={{ height: 1, backgroundColor: theme.colors.border }} />
          <View style={{ paddingVertical: 12, gap: 10 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: font.md }}>Fields</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {cardFields.map((field) => {
                const on = fields.has(field);
                return <Pressable key={field} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on}
                  accessibilityLabel={cardFieldLabels[field]} disabled={busy} onPress={() => save(toggleField(values, field))}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
                    borderColor: on ? theme.colors.accent : theme.colors.border, backgroundColor: on ? theme.colors.surface2 : "transparent" }}>
                  {/* The check takes the dot's place, so switching a field never moves the ones after it. */}
                  <View style={{ width: font.sm, height: font.sm, alignItems: "center", justifyContent: "center" }}>
                    {on ? <Icon name="Check" size={font.sm} color={fieldColor(field)} />
                      : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: fieldColor(field) }} />}
                  </View>
                  <Text style={{ color: on ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: font.sm }}>{cardFieldLabels[field]}</Text>
                </Pressable>;
              })}
            </View>
            <View accessibilityLabel="Row preview" style={{ padding: compact ? 10 : 20, borderRadius: 10, backgroundColor: theme.colors.surface0, alignItems: "center" }}>
              <View style={{ width: "100%", maxWidth: 380 }}>
                <WorkspaceCardView theme={theme} model={sampleCard(Date.now())} fields={fields} labelLimit={layout.labelLimit} titleLines={titleLines}
                  projectIcon={<View style={{ width: font.md, height: font.md, borderRadius: 3, backgroundColor: theme.colors.accent,
                    alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: theme.colors.accentForeground, fontSize: font.xs - 2, fontWeight: "700" }}>B</Text>
                  </View>} />
              </View>
            </View>
          </View>
          <View style={{ height: 1, backgroundColor: theme.colors.border }} />
          <Row theme={theme} compact={compact} title="Labels shown">
            <Segmented theme={theme} label="Labels shown" disabled={busy} value={layout.labelLimit}
              options={labelLimits.map((value) => ({ value, label: value === "all" ? "All" : value }))}
              onChange={(labelLimit) => save(editCustom(values, (current) => ({ ...current, labelLimit })))} />
          </Row>
          <View style={{ height: 1, backgroundColor: theme.colors.border }} />
          <Row theme={theme} compact={compact} title="Title lines"
            hint={values.mode === "simple" ? "Simple always shows one line." : undefined}>
            <Segmented theme={theme} label="Title lines" disabled={!prefs} value={chosenTitleLines}
              options={titleLineOptions.map((value) => ({ value, label: value === "all" ? "All" : value }))}
              onChange={(next) => updatePrefs((current) => ({ ...current, titleLines: next }))} />
          </Row>
        </View>
      </SettingsCard>
      <SettingsCard>
        <SettingsSwitch label="Use the Simple view on phones"
          value={values.minimalOnPhones} disabled={busy} onValueChange={(minimalOnPhones) => save({ ...values, minimalOnPhones })} />
      </SettingsCard>
      <SettingsCard>
        <SettingsAction label="Reset row settings" actionLabel="Reset rows"
          disabled={busy || confirmingReset} error={error} onPress={() => setConfirmingReset(true)} />
        {confirmingReset ? <View accessibilityRole="alert" style={{ gap: 10, paddingHorizontal: 16, paddingBottom: 16 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: font.md }}>Reset every row setting to its default? You can't undo this.</Text>
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
            <Button theme={theme} label="Cancel" accessibilityLabel="Cancel reset" onPress={() => setConfirmingReset(false)} />
            <Button theme={theme} label="Reset rows" accessibilityLabel="Confirm reset" primary disabled={busy} onPress={() => {
              setConfirmingReset(false);
              save(defaultCardSettings());
              updatePrefs((current) => ({ ...current, titleLines: "2" }));
            }} />
          </View>
        </View> : null}
      </SettingsCard>
    </SettingsSection>
    <SettingsSection title="Groups">
      <SettingsCard>
        <SettingsSwitch label="Keep group headers visible while scrolling"
          value={prefs ? prefs.stickyHeaders : true} disabled={!prefs}
          onValueChange={(stickyHeaders) => updatePrefs((current) => ({ ...current, stickyHeaders }))} />
        <View style={{ paddingHorizontal: 16 }}>
          <Row theme={theme} compact={compact} title="Group colors">
            <Segmented theme={theme} label="Group colors" disabled={!prefs} value={prefs ? prefs.groupColorFill : "group"}
              options={[{ value: "group" as const, label: "Header and workspaces" }, { value: "header" as const, label: "Header" }]}
              onChange={(groupColorFill) => updatePrefs((current) => ({ ...current, groupColorFill }))} />
          </Row>
        </View>
      </SettingsCard>
    </SettingsSection>
    <SettingsSection title="Links">
      <SettingsCard>
        <SettingsSwitch label="Open links in Paseo browser tabs"
          hint="Desktop app only."
          value={prefs ? prefs.linksInPaseo : true} disabled={!prefs}
          onValueChange={(linksInPaseo) => updatePrefs((current) => ({ ...current, linksInPaseo }))} />
      </SettingsCard>
    </SettingsSection>
    {brackets.available ? <SettingsSection title="Shortcuts">
      <SettingsCard>
        <SettingsSwitch label="Back and forward with ⌘[ and ⌘]"
          hint="Replaces Paseo's shortcuts for Previous and Next workspace."
          value={brackets.freed} onValueChange={brackets.setFreed} />
      </SettingsCard>
    </SettingsSection> : null}
  </View>;
}
