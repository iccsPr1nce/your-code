import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { defaults } from "./preferences";

export interface UsageSelectionReading {
  readonly id: string;
  readonly kind: "session" | "weekly" | "monthly" | "other";
  readonly label?: string | undefined;
  readonly used: number;
  readonly modelIds?: readonly string[] | undefined;
  readonly providerIds?: readonly string[] | undefined;
}

export interface UsageSelectionChip<
  TReading extends UsageSelectionReading = UsageSelectionReading,
> {
  readonly key: string;
  readonly driver: string;
  readonly averaged?: boolean;
  readonly isCurrent?: boolean | undefined;
  readonly activeModel?: string | null | undefined;
  readonly pinnedWindowId?: string | undefined;
  readonly readings: readonly TReading[];
}

export type UsageBarSelectionPrefs = Pick<
  typeof defaults,
  "usagePinnedWindows" | "usageHiddenChips"
>;

export function selectUsageEnvironments<T>(
  all: ReadonlyMap<EnvironmentId, T>,
  current: EnvironmentId | null,
  prefs: Pick<typeof defaults, "usageScope" | "usageEnvironments">,
) {
  if (prefs.usageScope === "all") return all;
  const selected = new Set(prefs.usageEnvironments);
  return new Map(
    [...all].filter(([id]) => (prefs.usageScope === "current" ? id === current : selected.has(id))),
  );
}

// Unranked agents keep discovery order. Store driver ids, never logins or account keys.
export function byAgentOrder(order: readonly string[]) {
  const ranks = new Map(order.map((driver, index) => [driver, index]));
  return (a: string, b: string) => (ranks.get(a) ?? order.length) - (ranks.get(b) ?? order.length);
}

// Hash raw account keys (which may contain emails or credential fingerprints)
// before persisting bottom-bar selections to localStorage.
export function usageChipStorageKey(chip: {
  readonly key: string;
  readonly driver: string;
  readonly averaged?: boolean;
}): string {
  if (chip.averaged) return `avg:${chip.driver}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < chip.key.length; i += 1) {
    const code = chip.key.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  const hash = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  return `${chip.driver}:${hash}`;
}

export function getPinnedUsageWindowId(
  storageKey: string,
  prefs: UsageBarSelectionPrefs,
): string | null {
  const value = prefs.usagePinnedWindows[storageKey];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function isUsageChipHidden(storageKey: string, prefs: UsageBarSelectionPrefs): boolean {
  return prefs.usageHiddenChips.includes(storageKey);
}

export function hasCustomUsageBarSelection(prefs: UsageBarSelectionPrefs): boolean {
  return Object.keys(prefs.usagePinnedWindows).length > 0 || prefs.usageHiddenChips.length > 0;
}

export function togglePinnedUsageWindow(
  prefs: UsageBarSelectionPrefs,
  storageKey: string,
  windowId: string,
): UsageBarSelectionPrefs {
  if (!storageKey || !windowId) return prefs;
  const nextWindows: Record<string, string> = { ...prefs.usagePinnedWindows };
  let nextHidden = [...prefs.usageHiddenChips];
  if (nextWindows[storageKey] === windowId) {
    delete nextWindows[storageKey];
  } else {
    nextWindows[storageKey] = windowId;
    nextHidden = nextHidden.filter((key) => key !== storageKey);
  }
  return {
    usagePinnedWindows: nextWindows,
    usageHiddenChips: nextHidden,
  };
}

export function toggleHiddenUsageChip(
  prefs: UsageBarSelectionPrefs,
  storageKey: string,
): UsageBarSelectionPrefs {
  if (!storageKey) return prefs;
  const hidden = prefs.usageHiddenChips.includes(storageKey);
  return {
    usagePinnedWindows: prefs.usagePinnedWindows,
    usageHiddenChips: hidden
      ? prefs.usageHiddenChips.filter((key) => key !== storageKey)
      : [...prefs.usageHiddenChips, storageKey],
  };
}

export function applyUsageBarSelection<TChip extends UsageSelectionChip>(
  chips: readonly TChip[],
  prefs: UsageBarSelectionPrefs,
  activeAgentFirst = false,
): TChip[] {
  const hidden = new Set(prefs.usageHiddenChips);
  const result: TChip[] = [];
  for (const chip of chips) {
    const storageKey = usageChipStorageKey(chip);
    if (hidden.has(storageKey)) continue;
    const pinnedWindowId = getPinnedUsageWindowId(storageKey, prefs);
    result.push(pinnedWindowId ? { ...chip, pinnedWindowId } : chip);
  }
  return activeAgentFirst
    ? result.sort((a, b) => Number(b.isCurrent === true) - Number(a.isCurrent === true))
    : result;
}

export function filterReadingsForActiveModel<TReading extends UsageSelectionReading>(
  driver: string,
  readings: readonly TReading[],
  model: string | null | undefined,
): readonly TReading[] {
  if (!model || readings.length <= 1) return readings;
  const normalized = model.trim().toLowerCase();
  if (!normalized) return readings;
  const providerPrefix = normalized.split("/")[0] ?? "";
  let filtered = readings.filter((reading) => {
    if (
      reading.modelIds !== undefined &&
      !reading.modelIds.some((id) => id.toLowerCase() === normalized)
    ) {
      return false;
    }
    if (
      reading.providerIds !== undefined &&
      !reading.providerIds.some((id) => id.toLowerCase() === providerPrefix)
    ) {
      return false;
    }
    return true;
  });
  if (!filtered.length) filtered = [...readings];

  if (driver === "antigravity") {
    const family = /gemini/i.test(normalized)
      ? "gemini"
      : /^(claude|gpt|o[134])-|opus|sonnet|haiku/i.test(normalized)
        ? "3p"
        : null;
    if (family) {
      const bucketed = filtered.filter((reading) => {
        const label = reading.label ?? "";
        const bucket =
          /^gemini[-_]/i.test(reading.id) || /^gemini\b/i.test(label)
            ? "gemini"
            : /^3p[-_]/i.test(reading.id) || /\b(claude|gpt)\b/i.test(label)
              ? "3p"
              : null;
        return bucket === null || bucket === family;
      });
      if (bucketed.length) filtered = bucketed;
    }
  } else if (driver === "cursor") {
    const isAutoFamily = /^(auto|default|grok|composer)/i.test(normalized);
    const exact = filtered.filter((reading) =>
      isAutoFamily ? reading.id === "autoPercentUsed" : reading.id === "apiPercentUsed",
    );
    if (exact.length) {
      filtered = exact;
    } else {
      const fallback = filtered.filter((reading) =>
        isAutoFamily ? reading.id !== "apiPercentUsed" : reading.id !== "autoPercentUsed",
      );
      if (fallback.length) filtered = fallback;
    }
  } else if (driver === "opencode") {
    const scoped = filtered.filter(
      (reading) => !reading.id.startsWith("go_") || normalized.startsWith("opencode-go/"),
    );
    if (scoped.length) filtered = scoped;
  } else if (driver === "codex") {
    if (filtered.some((reading) => reading.id === "primary" || reading.id === "secondary")) {
      const planWindows = filtered.filter((reading) => reading.id !== "individual");
      if (planWindows.length) filtered = planWindows;
    }
  }

  return filtered.length ? filtered : readings;
}

function peakReading<TReading extends UsageSelectionReading>(
  readings: readonly TReading[],
): TReading | null {
  return readings.reduce<TReading | null>(
    (highest, current) => (!highest || current.used > highest.used ? current : highest),
    null,
  );
}

export function resolveUsageChipReadings<TChip extends UsageSelectionChip>(
  chip: TChip,
): {
  readonly chip: TChip;
  readonly highest: TChip["readings"][number] | null;
  readonly selected: TChip["readings"][number][];
} {
  type TReading = TChip["readings"][number];
  const readings = chip.readings as readonly TReading[];
  if (chip.pinnedWindowId) {
    const pinned = readings.find((reading) => reading.id === chip.pinnedWindowId) ?? null;
    if (pinned) {
      return { chip, highest: pinned, selected: [pinned] };
    }
  }
  const relevant = filterReadingsForActiveModel(
    chip.driver,
    readings,
    chip.activeModel,
  ) as readonly TReading[];
  const highest = peakReading(relevant);
  const session = peakReading(relevant.filter((reading) => reading.kind === "session"));
  const weekly = peakReading(relevant.filter((reading) => reading.kind === "weekly"));
  const selected = [session, weekly].filter((reading): reading is TReading => reading !== null);
  if (!selected.length && highest) selected.push(highest);
  return { chip, highest, selected };
}
