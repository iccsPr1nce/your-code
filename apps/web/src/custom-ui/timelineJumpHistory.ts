import type { LegendListRef } from "@legendapp/list/react";
import { resolveWorkGroupScrollAnchor } from "@t3tools/client-runtime/work-log/scroll-anchor";
import type { MouseEvent } from "react";
import { isElementOfAnyWindow } from "~/lib/ownerWindow";
import type { TimelineViewport } from "~/components/chat/timelineViewport";
import { startTimelinePositionRestore } from "~/components/chat/useTimelinePositionRestore";

type ReadingPoint = NonNullable<ReturnType<typeof resolveWorkGroupScrollAnchor>>;

function readPoint(list: LegendListRef, node: HTMLElement): ReadingPoint | undefined {
  const state = list.getState();
  if (!node.clientHeight || node.scrollHeight <= node.clientHeight) return;
  const point = resolveWorkGroupScrollAnchor({
    data: state.data,
    scroll: node.scrollTop,
    positionAtIndex: (i) => state.positionAtIndex(i),
  });
  if (!point) return;
  const index = state.indexByKey(point.rowId);
  const row = index === undefined ? undefined : state.elementAtIndex(index);
  // Use the rendered geometry, including the header and any partial first row.
  return row
    ? {
        ...point,
        offsetWithinRow: node.getBoundingClientRect().top - row.getBoundingClientRect().top,
      }
    : point;
}

// Keep only row IDs and offsets between visits, never the list, viewport or callbacks.
// Match the number of threads whose reading positions T3 remembers.
const MAX_THREADS = 100;
const saved = new Map<string, { back: ReadingPoint[]; forward: ReadingPoint[] }>();

export function createTimelineJumpHistory(threadKey: string) {
  const { back, forward } = saved.get(threadKey) ?? { back: [], forward: [] };
  saved.delete(threadKey);
  let cancelRestore: (() => void) | undefined;

  function remember(list: LegendListRef, viewport: TimelineViewport) {
    cancelRestore?.();
    cancelRestore = undefined;
    const point = readPoint(list, viewport.scrollNode);
    if (!point) return;
    forward.length = 0;
    push(back, point);
  }

  function push(points: ReadingPoint[], point: ReadingPoint) {
    const last = points.at(-1);
    if (last?.rowId === point.rowId && Math.abs(last.offsetWithinRow - point.offsetWithinRow) <= 1)
      return;
    points.push(point);
    if (points.length > 32) points.shift();
  }

  function handleThumb(
    event: MouseEvent<HTMLElement>,
    list: LegendListRef,
    viewport: TimelineViewport,
  ) {
    if (event.button !== 3 && event.button !== 4) return;
    const points = event.button === 3 ? back : forward;
    if (
      event.defaultPrevented ||
      !points.length ||
      !isElementOfAnyWindow(event.target) ||
      event.target.closest("[data-chat-column]") !== event.currentTarget ||
      event.target.closest('[role="dialog"],[role="menu"]')
    )
      return;
    const current = readPoint(list, viewport.scrollNode);
    if (!current) return;
    const state = list.getState();
    // A removed target or a jump that didn't move should not swallow native navigation.
    while (points.length) {
      const point = points.at(-1)!;
      if (
        state.indexByKey(point.rowId) === undefined ||
        (current.rowId === point.rowId &&
          Math.abs(current.offsetWithinRow - point.offsetWithinRow) <= 1)
      ) {
        points.pop();
        continue;
      }
      event.preventDefault();
      if (event.type === "mousedown") return;
      points.pop();
      // Capture where the reader actually stopped, including any intervening wheel movement.
      push(event.button === 3 ? forward : back, current);
      cancelRestore?.();
      list.cancelScroll();
      cancelRestore = startTimelinePositionRestore({
        list,
        viewport,
        listIdentityKey: threadKey,
        listOpenedOn: null,
        rememberedPosition: { ...point, atEnd: false },
        anchorLastUserMessage: false,
        citationPending: false,
        releaseForFind: false,
        onLeftEnd: () => {},
        onAnchored: () => {},
        onAligned: () => {},
        onPositioned: () => {
          cancelRestore = undefined;
        },
      });
      return;
    }
  }
  return {
    remember,
    handleThumb,
    dispose: () => {
      cancelRestore?.();
      cancelRestore = undefined;
      if (!back.length && !forward.length) return;
      saved.set(threadKey, { back, forward });
      if (saved.size > MAX_THREADS) {
        const oldest = saved.keys().next().value;
        if (oldest !== undefined) saved.delete(oldest);
      }
    },
  };
}
