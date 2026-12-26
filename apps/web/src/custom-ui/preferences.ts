import en from "./en.json";
import zh from "./zh.json";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { useLocale } from "gt-react";
import { createContext } from "react";
import { readLocalStorageValue, useLocalStorage } from "~/hooks/useLocalStorage";

export const UI_VERSION = "v0.5.1";
export const USAGE_LAYOUTS = ["auto", "minimal", "horizontal", "windows", "monitor"] as const;
export const SELECTION_TOOLBAR_POSITIONS = [
  "cursor-right",
  "above",
  "below",
  "cursor",
  "off",
] as const;
const on = Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true)));
const stringList = Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([])));
const stringMap = Schema.Record(Schema.String, Schema.String).pipe(
  Schema.withDecodingDefault(Effect.succeed({} as Readonly<Record<string, string>>)),
);
const Preferences = Schema.Struct({
  usageOrder: stringList,
  usagePinnedWindows: stringMap,
  usageHiddenChips: stringList,
  usageScope: Schema.Literals(["all", "current", "selected"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("all" as const)),
  ),
  usageEnvironments: stringList,
  enabled: Schema.Boolean,
  autoCheckFrontend: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  mouseBackToReading: on,
  notifications: on,
  recentScratch: on,
  notificationOrder: Schema.Literals(["original", "recent"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("original" as const)),
  ),
  autoHideCompletions: on,
  unreadSide: on,
  copySide: on,
  promoteSide: on,
  archivePromotedSide: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  sideQuotes: on,
  reportQuotes: on,
  selectionToolbarPosition: Schema.Literals(SELECTION_TOOLBAR_POSITIONS).pipe(
    Schema.withDecodingDefault(Effect.succeed("cursor-right" as const)),
  ),
  composerInside: on,
  usageLayout: Schema.Literals(USAGE_LAYOUTS).pipe(
    Schema.withDecodingDefault(Effect.succeed("auto" as const)),
  ),
  limits: Schema.Boolean,
  limitsBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  activeAgentFirst: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  paceAlerts: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  quotaAlerts: on,
  averageLimits: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  context: Schema.Boolean,
  sideChats: Schema.Boolean,
  agents: Schema.Boolean,
  inlineBar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  barSide: Schema.Literals(["above", "below"]).pipe(
    Schema.withDecodingDefault(Effect.succeed("below" as const)),
  ),
  barHeight: Schema.NullOr(Schema.Number).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
});
export const defaults: typeof Preferences.Type = {
  enabled: true,
  usageScope: "all",
  usageOrder: [],
  usagePinnedWindows: {},
  usageHiddenChips: [],
  usageEnvironments: [],
  autoCheckFrontend: false,
  mouseBackToReading: true,
  notifications: true,
  recentScratch: true,
  notificationOrder: "original",
  autoHideCompletions: true,
  unreadSide: true,
  copySide: true,
  promoteSide: true,
  archivePromotedSide: false,
  sideQuotes: true,
  reportQuotes: true,
  selectionToolbarPosition: "cursor-right",
  composerInside: true,
  usageLayout: "auto",
  limits: true,
  limitsBar: true,
  activeAgentFirst: false,
  paceAlerts: true,
  quotaAlerts: true,
  averageLimits: false,
  context: true,
  sideChats: true,
  agents: true,
  inlineBar: true,
  barSide: "below",
  barHeight: null,
};
const storageKey = "local:workspace-ui:v1";
export function useWorkspacePreferences() {
  return useLocalStorage(storageKey, defaults, Preferences);
}
export function shouldAutoHideCompletions() {
  const prefs = readLocalStorageValue(storageKey, defaults, Preferences);
  return prefs.enabled && prefs.autoHideCompletions;
}
export const TreeOptions = createContext<typeof Preferences.Type | null>(null);

// Local customization labels stay separate from the generated upstream catalogs.
export function useWorkspaceText(): typeof en {
  return useLocale().startsWith("zh") ? zh : en;
}
