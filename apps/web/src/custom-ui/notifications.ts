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
export function unreadResult(
  t: EnvironmentThreadShell,
  visits: Visits,
  status: "completed" | "failed" = "completed",
) {
  if (
    t.latestRun?.status !== status ||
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

type Completion = { parent: string; source: string; runId: string; at: number };

function completionFor(thread: EnvironmentThreadShell, parent: string, held: Completion | null) {
  const source = key(thread);
  const runId = thread.latestRun!.runId;
  if (held?.parent === parent && held.source === source && held.runId === runId) return held;
  return { parent, source, runId, at: activityTime(thread) };
}

// Only parents have sidebar rows. Resolve each child's own visit watermark before
// partitioning so reading the parent cannot acknowledge a side chat.
function sideChatActivity(
  shells: readonly EnvironmentThreadShell[],
  visits: Visits,
  showUnread: boolean,
  held: Completion | null,
) {
  const running = new Map<string, number>();
  const unread = new Map<string, Completion>();
  const completed = new Map<string, number>();
  let retained: Completion | null = null;
  for (const chat of shells) {
    const { sideChat, parentThreadId } = chat.lineage;
    if (!sideChat || !parentThreadId || chat.archivedAt || chat.deletedAt) continue;
    const parent = scopedThreadKey(scopeThreadRef(chat.environmentId, parentThreadId));
    if (hasRunningWork(chat)) {
      running.set(parent, Math.max(running.get(parent) ?? 0, activityTime(chat)));
    }
    if (chat.latestRun?.status !== "completed" || threadRuntimeIsActive(chat.runtime)) continue;
    // Visits acknowledge a result but never change when it arrived. Ignore agent children.
    const at = Date.parse(chat.latestRun.completedAt ?? "");
    if (at > (completed.get(parent) ?? 0)) completed.set(parent, at);
    if (!showUnread) continue;
    if (held?.parent === parent && held.runId === chat.latestRun.runId && held.source === key(chat))
      retained = held;
    if (!unreadResult(chat, visits)) continue;
    const result = completionFor(chat, parent, held);
    if (result.at > (unread.get(parent)?.at ?? -1)) unread.set(parent, result);
  }
  return { running, unread, retained, completed };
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

// Merge parents back into the native order without reordering unrelated rows.
// A manual move made after the most recent reply still takes precedence.
export function placeCompletedSideChats(
  threads: readonly EnvironmentThreadShell[],
  completed: ReadonlyMap<string, number> | undefined,
  folders: boolean,
) {
  if (!completed?.size || threads.length < 2) return threads;
  const groups = new Map<string | null, number[]>();
  const times = new Map<EnvironmentThreadShell, number>();
  for (const [index, thread] of threads.entries()) {
    const group = folders ? null : (thread.group?.id ?? null);
    const slots = groups.get(group);
    if (slots) slots.push(index);
    else groups.set(group, [index]);
    const sideAt = completed.get(key(thread));
    if (!sideAt) continue;
    const at = Math.max(activityTime(thread), sideAt);
    if (at > (Date.parse(thread.activeOrderAt ?? "") || 0)) times.set(thread, at);
  }
  if (!times.size) return threads;
  const result = [...threads];
  for (const slots of groups.values()) {
    const parents = slots.map((i) => threads[i]!).filter((t) => times.has(t));
    if (!parents.length) continue;
    parents.sort((a, b) => times.get(b)! - times.get(a)!);
    let next = 0;
    let slot = 0;
    for (const index of slots) {
      const thread = threads[index]!;
      if (times.has(thread)) continue;
      const at = Math.max(activityTime(thread), Date.parse(thread.activeOrderAt ?? "") || 0);
      while (next < parents.length && times.get(parents[next]!)! > at) {
        result[slots[slot++]!] = parents[next++]!;
      }
      result[slots[slot++]!] = thread;
    }
    while (next < parents.length) result[slots[slot++]!] = parents[next++]!;
  }
  return result;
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
  completed?: ReadonlyMap<string, number>,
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
      at: Math.max(lastMessageTime(threads[index]!), completed?.get(key(threads[index]!)) ?? 0),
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
  showUnreadSide: boolean,
) {
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const [held, setHeld] = useState<Completion | null>(null);
  const current = enabled && held?.parent === shownKey ? held : null;
  const side = enabled ? sideChatActivity(shells, visits, showUnreadSide, current) : undefined;
  let nextHeld: Completion | null = null;
  let unread = 0;
  const pending: EnvironmentThreadShell[] = [];
  const pendingTimes = new Map<string, number>();
  const running: EnvironmentThreadShell[] = [];
  for (const t of [...pinned, ...active, ...working]) {
    const parent = key(t);
    const child = side?.unread.get(parent);
    const unreadCompletion = unreadResult(t, visits);
    const needsAttention =
      unreadCompletion ||
      child ||
      t.hasPendingApprovals ||
      t.hasPendingUserInput ||
      t.pendingSubagentRequest;
    if (needsAttention) unread++;
    // Keep a viewed result in place until navigation, but release it if the
    // source disappears or starts another run. Count only genuinely unread rows.
    if (enabled && parent === shownKey) {
      if (
        current &&
        (side?.retained === current ||
          (current.source === parent &&
            t.latestRun?.status === "completed" &&
            current.runId === t.latestRun.runId &&
            !threadRuntimeIsActive(t.runtime)))
      ) {
        nextHeld = current;
      }
      if (unreadCompletion && (!nextHeld || activityTime(t) > nextHeld.at))
        nextHeld = completionFor(t, parent, current);
      if (child && (!nextHeld || child.at > nextHeld.at)) nextHeld = child;
    }
    const kept = nextHeld?.parent === parent ? nextHeld : null;
    if (needsAttention || kept) {
      pending.push(t);
      if (child || kept) pendingTimes.set(parent, Math.max(child?.at ?? 0, kept?.at ?? 0));
    } else if (hasRunningWork(t) || side?.running.has(parent)) running.push(t);
  }
  if (nextHeld !== held) setHeld(nextHeld);
  const threads = enabled
    ? [...byRecentActivity(pending, pendingTimes), ...byRecentActivity(running, side?.running)]
    : [];
  return { threads, keys: new Set(threads.map(key)), unread, completed: side?.completed };
}
