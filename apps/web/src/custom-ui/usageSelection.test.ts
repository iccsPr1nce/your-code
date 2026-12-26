import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import {
  applyUsageBarSelection,
  byAgentOrder,
  getPinnedUsageWindowId,
  hasCustomUsageBarSelection,
  isUsageChipHidden,
  resolveUsageChipReadings,
  selectUsageEnvironments,
  toggleHiddenUsageChip,
  togglePinnedUsageWindow,
  usageChipStorageKey,
} from "./usageSelection";

it("limits usage to the selected machines, never falling back to all on disconnect", () => {
  const home = EnvironmentId.make("home");
  const lab = EnvironmentId.make("lab");
  const other = EnvironmentId.make("other");
  const sources = new Map([
    [home, 1],
    [lab, 2],
    [other, 3],
  ]);
  const selected = { usageScope: "selected", usageEnvironments: [home, lab] } as const;
  expect([...selectUsageEnvironments(sources, other, selected).keys()]).toEqual([home, lab]);
  expect(selectUsageEnvironments(new Map([[other, 3]]), other, selected).size).toBe(0);
  expect([
    ...selectUsageEnvironments(sources, other, { ...selected, usageScope: "current" }).keys(),
  ]).toEqual([other]);
  expect(selectUsageEnvironments(sources, null, { ...selected, usageScope: "all" })).toBe(sources);
});

it("keeps each agent's accounts in order and leaves newly discovered agents after ranked ones", () => {
  const accounts = ["new", "claude", "codex", "other", "codex"];
  expect(accounts.sort(byAgentOrder(["codex", "claude"]))).toEqual([
    "codex",
    "codex",
    "claude",
    "new",
    "other",
  ]);
});

it("hashes account keys before persistence so raw logins are never stored", () => {
  const first = usageChipStorageKey({ key: "codex:alice@example.invalid", driver: "codex" });
  const second = usageChipStorageKey({ key: "codex:bob@example.invalid", driver: "codex" });
  const averaged = usageChipStorageKey({ key: "codex", driver: "codex", averaged: true });
  expect(first).toMatch(/^codex:[0-9a-f]{16}$/);
  expect(first).not.toContain("alice");
  expect(first).not.toContain("@example.invalid");
  expect(first).not.toBe(second);
  expect(averaged).toBe("avg:codex");
});

it("pins a specific window, reveals hidden chips on pin, and falls back when a pinned window disappears", () => {
  const empty = { usagePinnedWindows: {}, usageHiddenChips: [] };
  const chipA = {
    key: "antigravity:user@example.invalid",
    driver: "antigravity",
    readings: [
      { id: "gemini-5h", kind: "session" as const, used: 6 },
      { id: "3p-weekly", kind: "weekly" as const, used: 100 },
    ],
  };
  const chipB = {
    key: "codex:user@example.invalid",
    driver: "codex",
    readings: [{ id: "session", kind: "session" as const, used: 35 }],
  };
  const keyA = usageChipStorageKey(chipA);
  const keyB = usageChipStorageKey(chipB);

  expect(hasCustomUsageBarSelection(empty)).toBe(false);
  expect(resolveUsageChipReadings(chipA).highest?.id).toBe("3p-weekly");

  // Hide chip A, then pin a window on chip A -> automatically reveals chip A and pins gemini-5h.
  const hiddenA = toggleHiddenUsageChip(empty, keyA);
  expect(isUsageChipHidden(keyA, hiddenA)).toBe(true);
  expect(applyUsageBarSelection([chipA, chipB], hiddenA).map((c) => c.key)).toEqual([chipB.key]);

  const pinnedA = togglePinnedUsageWindow(hiddenA, keyA, "gemini-5h");
  expect(isUsageChipHidden(keyA, pinnedA)).toBe(false);
  expect(getPinnedUsageWindowId(keyA, pinnedA)).toBe("gemini-5h");
  expect(hasCustomUsageBarSelection(pinnedA)).toBe(true);

  const selectedChips = applyUsageBarSelection([chipA, chipB], pinnedA);
  expect(selectedChips).toHaveLength(2);
  const resolvedA = resolveUsageChipReadings(selectedChips[0]!);
  expect(resolvedA.highest?.id).toBe("gemini-5h");
  expect(resolvedA.selected.map((r) => r.id)).toEqual(["gemini-5h"]);

  // Clicking the same pinned window unpins it back to automatic mode.
  const unpinnedA = togglePinnedUsageWindow(pinnedA, keyA, "gemini-5h");
  expect(getPinnedUsageWindowId(keyA, unpinnedA)).toBeNull();
  expect(hasCustomUsageBarSelection(unpinnedA)).toBe(false);

  // Hiding chip B removes only chip B; a stale pinned window id safely falls back to peak usage.
  const hiddenB = toggleHiddenUsageChip(empty, keyB);
  expect(applyUsageBarSelection([chipA, chipB], hiddenB).map((c) => c.key)).toEqual([chipA.key]);
  const stalePinned = resolveUsageChipReadings({ ...chipA, pinnedWindowId: "removed-window" });
  expect(stalePinned.highest?.id).toBe("3p-weekly");
  expect(stalePinned.selected.map((r) => r.id)).toEqual(["gemini-5h", "3p-weekly"]);
});

it("prioritizes current agent chips first while respecting hidden chips and relative order", () => {
  const empty = { usagePinnedWindows: {}, usageHiddenChips: [] };
  const chipA = {
    key: "codex:host-a",
    driver: "codex",
    readings: [{ id: "primary", kind: "session" as const, used: 20 }],
  };
  const chipB = {
    key: "claudeAgent:host-b",
    driver: "claudeAgent",
    isCurrent: true,
    readings: [{ id: "five_hour", kind: "session" as const, used: 10 }],
  };
  const chipC = {
    key: "antigravity:host-a",
    driver: "antigravity",
    readings: [{ id: "gemini-5h", kind: "session" as const, used: 50 }],
  };
  const chipD = {
    key: "claudeAgent:host-c",
    driver: "claudeAgent",
    isCurrent: true,
    readings: [{ id: "five_hour", kind: "session" as const, used: 30 }],
  };

  const original = [chipA, chipB, chipC, chipD];
  expect(applyUsageBarSelection(original, empty)).toEqual(original);
  expect(applyUsageBarSelection(original, empty, true).map((c) => c.key)).toEqual([
    chipB.key,
    chipD.key,
    chipA.key,
    chipC.key,
  ]);

  const hiddenB = toggleHiddenUsageChip(empty, usageChipStorageKey(chipB));
  expect(applyUsageBarSelection(original, hiddenB, true).map((c) => c.key)).toEqual([
    chipD.key,
    chipA.key,
    chipC.key,
  ]);
});

it("matches readings to the active model bucket while letting pinnedWindowId override", () => {
  const antigravity = {
    key: "antigravity:acct",
    driver: "antigravity",
    readings: [
      { id: "gemini-5h", kind: "session" as const, label: "Gemini · 5h", used: 12 },
      { id: "gemini-weekly", kind: "weekly" as const, label: "Gemini · Weekly", used: 40 },
      { id: "3p-5h", kind: "session" as const, label: "Claude/GPT · 5h", used: 5 },
      { id: "3p-weekly", kind: "weekly" as const, label: "Claude/GPT · Weekly", used: 95 },
    ],
  };
  expect(
    resolveUsageChipReadings({ ...antigravity, activeModel: "gemini-2.5-pro" }).highest?.id,
  ).toBe("gemini-weekly");
  expect(
    resolveUsageChipReadings({ ...antigravity, activeModel: "claude-opus-4-6" }).highest?.id,
  ).toBe("3p-weekly");
  expect(
    resolveUsageChipReadings({
      ...antigravity,
      activeModel: "claude-opus-4-6",
      pinnedWindowId: "gemini-5h",
    }).highest?.id,
  ).toBe("gemini-5h");

  const cursor = {
    key: "cursor:acct",
    driver: "cursor",
    readings: [
      { id: "totalPercentUsed", kind: "monthly" as const, used: 70 },
      { id: "autoPercentUsed", kind: "monthly" as const, used: 15 },
      { id: "apiPercentUsed", kind: "monthly" as const, used: 88 },
    ],
  };
  expect(resolveUsageChipReadings({ ...cursor, activeModel: "auto" }).highest?.id).toBe(
    "autoPercentUsed",
  );
  expect(resolveUsageChipReadings({ ...cursor, activeModel: "claude-sonnet-4" }).highest?.id).toBe(
    "apiPercentUsed",
  );
});
