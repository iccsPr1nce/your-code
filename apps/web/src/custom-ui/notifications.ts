import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useState } from "react";
import * as DateTime from "effect/DateTime";
import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { useUiStateStore } from "~/uiStateStore";

function key(t: EnvironmentThreadShell) {
  return scopedThreadKey(scopeThreadRef(t.environmentId, t.id));
}
type Visits = Readonly<Record<string, string | undefined>>;
export function unreadResult(t: EnvironmentThreadShell, visits: Visits) {
  if (
    t.latestRun?.status !== "completed" ||
    !t.latestRun.completedAt ||
    threadRuntimeIsActive(t.runtime)
  )
    return false;
  const lastVisitedAt = resolveThreadLastVisitedAt(t.lastVisitedAt, visits[key(t)]);
  // null is an explicit never-visited watermark. Undefined belongs to legacy environments.
  return t.lastVisitedAt === null || hasUnseenCompletion({ latestRun: t.latestRun, lastVisitedAt });
}
function activityTime(thread: EnvironmentThreadShell) {
  return Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt) || 0;
}

function hasRunningWork(thread: EnvironmentThreadShell) {
  return (
    threadRuntimeIsActive(thread.runtime) ||
    (thread.runtime?.status === "idle" && thread.pendingBackgroundTasks.length > 0) ||
    thread.remoteWorking ||
    (thread.runningSubagentCount ?? 0) > 0
  );
}

// Sidebar partitions omit side chats. Capture their activity before partitioning,
// keeping each parent in its own environment and leaving its read state alone.
function workingSideChats(shells: readonly EnvironmentThreadShell[]) {
  const latest = new Map<string, number>();
  for (const chat of shells) {
    const { sideChat, parentThreadId } = chat.lineage;
    if (!sideChat || !parentThreadId || chat.archivedAt || !hasRunningWork(chat)) continue;
    const parent = scopedThreadKey(scopeThreadRef(chat.environmentId, parentThreadId));
    latest.set(parent, Math.max(latest.get(parent) ?? 0, activityTime(chat)));
  }
  return latest;
}

// Resolve activity once per row. Reading a thread does not change its activity.
export function byRecentActivity(
  threads: readonly EnvironmentThreadShell[],
  sideActivity?: ReadonlyMap<string, number>,
) {
  return threads
    .map((thread) => ({
      thread,
      at: Math.max(activityTime(thread), sideActivity?.get(key(thread)) ?? 0),
    }))
    .sort((a, b) => b.at - a.at)
    .map(({ thread }) => thread);
}

function lastMessageTime(thread: EnvironmentThreadShell) {
  // Compact shells omit the message preview. Use the last completed reply in
  // that case, never the thread's updatedAt (visits and renames can change it).
  const visible = thread.source.latestVisibleMessage;
  const reply = visible
    ? DateTime.toEpochMillis(visible.updatedAt)
    : thread.latestRun?.status === "completed" && thread.source.latestRunCompletedAt
      ? DateTime.toEpochMillis(thread.source.latestRunCompletedAt)
      : 0;
  return (
    Math.max(
      reply,
      Date.parse(thread.latestUserMessageAt ?? "") || 0,
      Date.parse(thread.latestUserAuthoredMessageAt ?? "") || 0,
    ) ||
    Date.parse(thread.createdAt) ||
    0
  );
}

// Sort only the slots belonging to No project. Folder mode combines scratch
// projects across machines. In the card list each named group stays together.
export function sortScratchMessages(
  threads: readonly EnvironmentThreadShell[],
  scratchKeys: ReadonlySet<string>,
  folders: boolean,
) {
  const slots = new Map<string | null, number[]>();
  threads.forEach((thread, index) => {
    if (!scratchKeys.has(`${thread.environmentId}:${thread.projectId}`)) return;
    const group = folders ? null : (thread.group?.id ?? null);
    const indices = slots.get(group);
    if (indices) indices.push(index);
    else slots.set(group, [index]);
  });
  let sorted: EnvironmentThreadShell[] | undefined;
  for (const indices of slots.values()) {
    if (indices.length < 2) continue;
    const rows = indices.map((index) => ({
      thread: threads[index]!,
      at: lastMessageTime(threads[index]!),
    }));
    rows.sort((a, b) => b.at - a.at);
    sorted ??= [...threads];
    for (const [i, index] of indices.entries()) sorted[index] = rows[i]!.thread;
  }
  return sorted ?? threads;
}

export function usePriorityThreads(
  pinned: readonly EnvironmentThreadShell[],
  active: readonly EnvironmentThreadShell[],
  working: readonly EnvironmentThreadShell[],
  enabled: boolean,
  shownKey: string | null,
  shells: readonly EnvironmentThreadShell[],
) {
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const sideActivity = enabled ? workingSideChats(shells) : undefined;
  // Hold only a completion that was unread while shown. Opening old history
  // must not promote it, and a new run must use its own status.
  const [held, setHeld] = useState<{ key: string; runId: string } | null>(null);
  let nextHeld: typeof held = null;
  let unread = 0;
  const pending: EnvironmentThreadShell[] = [];
  const running: EnvironmentThreadShell[] = [];
  for (const t of [...pinned, ...active, ...working]) {
    const unreadCompletion = unreadResult(t, visits);
    const needsAttention =
      unreadCompletion ||
      t.hasPendingApprovals ||
      t.hasPendingUserInput ||
      t.pendingSubagentRequest;
    if (needsAttention) unread++;
    const keepShown =
      enabled &&
      shownKey !== null &&
      t.latestRun?.status === "completed" &&
      held?.key === shownKey &&
      held.runId === t.latestRun.runId &&
      !threadRuntimeIsActive(t.runtime) &&
      key(t) === shownKey;
    if (keepShown) nextHeld = held;
    else if (
      enabled &&
      shownKey !== null &&
      unreadCompletion &&
      t.latestRun &&
      key(t) === shownKey
    ) {
      nextHeld = { key: shownKey, runId: t.latestRun.runId };
    }
    if (needsAttention || keepShown) pending.push(t);
    else if (hasRunningWork(t) || sideActivity?.has(key(t))) running.push(t);
  }
  if (nextHeld !== held) setHeld(nextHeld);
  const threads = enabled
    ? [...byRecentActivity(pending), ...byRecentActivity(running, sideActivity)]
    : [];
  return { threads, keys: new Set(threads.map(key)), unread };
}
