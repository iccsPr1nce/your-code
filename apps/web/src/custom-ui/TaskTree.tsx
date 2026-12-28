import { unreadResult } from "./notifications";
import { useUiStateStore } from "~/uiStateStore";
import {
  Popover,
  PopoverClose,
  PopoverTrigger,
  PopoverPopup,
  PopoverTitle,
} from "~/components/ui/popover";
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  threadKey,
  parseThreadKey,
  arrayElementsEqual,
} from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  deriveThreadSubagentsOverview,
  normalizeSubagentStatus,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { Bot, Pin, MessagesSquare } from "lucide-react";
import { use, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  useDescendantSubagentShells,
  useHiddenThreadKeys,
  useQuietThreadProjection,
  useReopenedRemoteTasks,
} from "~/state/entities";
import { environmentThreadShells } from "~/state/threads";
import { TreeOptions, useWorkspaceText } from "./preferences";

// The built-in list tracks membership and requests, but not run transitions.
// Read the quiet shells of just these children, without subscribing to transcripts.
const empty: readonly EnvironmentThreadShell[] = [];
const noChats = Atom.make(empty);
const chatsFor = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  let previous = empty;
  return Atom.make((get) => {
    const children = get(environmentThreadShells.sideChatsAtom(ref));
    if (!children.length) return empty;
    const hidden = get(environmentThreadShells.hiddenThreadKeysAtom);
    const next = children.flatMap((child) => {
      const target = scopeThreadRef(ref.environmentId, child.id);
      if (hidden.has(threadKey(target))) return [];
      const shell = get(environmentThreadShells.quietThreadShellAtom(target));
      return shell && !shell.archivedAt ? [shell] : [];
    });
    next.sort(
      (a, b) =>
        Date.parse(resolveThreadActivityTimestamp(b) ?? b.createdAt) -
          Date.parse(resolveThreadActivityTimestamp(a) ?? a.createdAt) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    if (!arrayElementsEqual(previous, next)) previous = next;
    return previous;
  });
});

type Kind = "chat" | "agent";
export type TaskMenuState = { kind: Kind; pinned: boolean } | null;
interface Props {
  menu: TaskMenuState;
  setMenu: Dispatch<SetStateAction<TaskMenuState>>;
  parent: ScopedThreadRef;
  current: boolean;
  running: number;
  navigate: (ref: ScopedThreadRef) => void;
}

type Status = keyof ReturnType<typeof useWorkspaceText>["status"];
type Row = {
  key: string;
  id: ThreadId | null;
  name: string;
  state: Status;
  depth: number;
  chat: boolean;
  unread?: boolean;
  unreadFailure?: boolean;
};
// Acknowledging a failed side chat clears the alert, not the actual run status.
const needsFailureAlert = (row: Row) => row.state === "failed" && (!row.chat || row.unreadFailure);
const needsUser = (s: Status) => s === "approval" || s === "user_input";
const working = (s: Status) => s === "pending" || s === "running";

export function TaskTree(props: Props) {
  const prefs = use(TreeOptions);
  if (!prefs?.enabled || (!prefs.sideChats && !prefs.agents)) return null;
  return (
    <Tasks
      {...props}
      unreadSide={prefs.unreadSide}
      sideChats={prefs.sideChats}
      agents={prefs.agents}
    />
  );
}

function Tasks({
  parent,
  current,
  running,
  navigate,
  sideChats,
  unreadSide,
  agents,
  menu,
  setMenu,
}: Props & { sideChats: boolean; agents: boolean; unreadSide: boolean }) {
  const copy = useWorkspaceText();
  const visits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const m = useMessages();
  const chats = useAtomValue(sideChats ? chatsFor(threadKey(parent)) : noChats);
  const agentRef = agents ? parent : null;
  const descendants = useDescendantSubagentShells(agentRef);
  const projection = useQuietThreadProjection(agentRef)?.projection;
  const hidden = useHiddenThreadKeys();
  const reopened = useReopenedRemoteTasks(agentRef);
  // A click-open popover can ignore hover during its exit transition. Schedule
  // previews from pointer entry instead, sharing one timer between both menus.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelTimer = useStableCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- discard pending pointer timers when the task controls unmount
  useEffect(() => cancelTimer, [cancelTimer]);
  const preview = (kind: Kind, trigger: HTMLElement) => {
    cancelTimer();
    if (menu?.pinned || menu?.kind === kind) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!trigger.isConnected || !trigger.matches(":hover")) return;
      setMenu((current) => (current?.pinned ? current : { kind, pinned: false }));
    }, 160);
  };
  const leave = () => {
    cancelTimer();
    if (!menu || menu.pinned) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setMenu((current) => (current === menu ? null : current));
    }, 140);
  };
  if (!chats.length && !(agents && (running || descendants.length || projection?.subagents.length)))
    return null;
  const rows: Row[] = chats.map((chat) => ({
    key: "chat:" + chat.id,
    id: chat.id,
    depth: 0,
    chat: true,
    unread: unreadSide && unreadResult(chat, visits),
    unreadFailure: unreadResult(chat, visits, "failed"),
    name: chat.title || copy.side,
    state: chat.hasPendingApprovals
      ? "approval"
      : chat.hasPendingUserInput
        ? "user_input"
        : (chat.pendingSubagentRequest ??
          normalizeSubagentStatus(
            chat.runtime?.status === "idle"
              ? chat.latestRun?.status
              : (chat.runtime?.status ?? chat.latestRun?.status),
          )),
  }));
  const openAgents = () => {
    useRightPanelStore.getState().open(parent, "subagents");
    if (!current) navigate(parent);
  };
  if (agents) {
    const overview = deriveThreadSubagentsOverview({
      currentThreadId: parent.threadId,
      order: "recent-first",
      projection,
      shells: descendants,
      reopenedRemoteTaskIds: reopened,
      isThreadHidden: (id) => hidden.has(threadKey(scopeThreadRef(parent.environmentId, id))),
      resolve: m,
    });
    for (const row of overview.rows) {
      const request = row.childShell && subagentRequest(row.childShell);
      rows.push({
        key: "agent:" + row.key,
        id: row.subagent?.remoteChild ? null : row.childThreadId,
        name: formatSubagentDisplayTitle(
          row.workflowGroup?.workflow.workflowName ||
            row.childShell?.title ||
            row.subagent?.title ||
            row.subagent?.prompt?.trim().split("\n")[0] ||
            copy.agent,
        ),
        depth: row.depth,
        chat: false,
        state: request ?? row.status,
      });
    }
  }
  // Some native providers only publish a running count until their thread is opened.
  const unlisted = agents
    ? Math.max(
        0,
        running -
          rows.filter(
            (r) => !r.chat && (working(r.state) || needsUser(r.state) || r.state === "waiting"),
          ).length,
      )
    : 0;
  const total = rows.length + unlisted;
  if (!total) return null;
  const open = (id: ThreadId | null) => {
    if (id === null) {
      openAgents();
      return;
    }
    const target = openSideThread({
      threadRef: scopeThreadRef(parent.environmentId, id),
      panelRef: parent,
      intent: "primary",
      navigate,
    });
    if (target === "panel" && !current) navigate(parent);
  };

  const both = chats.length > 0 && total > chats.length;
  const picker = (kind: Kind, label: string, items: Row[], extra = 0) => {
    const count = items.length + extra;
    if (!count) return null;
    const active = items.filter((r) => working(r.state)).length + extra;
    const unread = items.filter((row) => row.unread).length;
    const waiting = items.filter((r) => needsUser(r.state)).length;
    const failed = items.filter(needsFailureAlert).length;
    const indicators = [
      unread && [unread, copy.unread, "bg-success"],
      active && [active, copy.active, "bg-info"],
      waiting && [waiting, copy.needsUser, "bg-warning"],
      failed && [failed, copy.failed, "bg-destructive"],
    ] as const;
    const visible = indicators.filter((item) => item !== 0);
    const expanded = menu?.kind === kind;
    const pinned = expanded && menu.pinned;
    const Icon = kind === "chat" ? MessagesSquare : Bot;
    return (
      <Popover
        open={expanded}
        modal={false}
        onOpenChange={(next, event) => {
          if (event.reason === "trigger-press") {
            cancelTimer();
            if (expanded && !pinned && !next) event.cancel();
            setMenu(pinned ? null : { kind, pinned: true });
            return;
          }
          if (!next && expanded) {
            cancelTimer();
            setMenu((current) => (current?.kind === kind ? null : current));
          }
        }}
      >
        <PopoverTrigger
          onPointerEnter={(event) => {
            if (event.pointerType !== "touch" && event.buttons === 0)
              preview(kind, event.currentTarget);
          }}
          onPointerLeave={leave}
          render={
            <button
              type="button"
              data-task-trigger={kind}
              data-unread={unread || undefined}
              aria-label={label + " " + count}
              aria-description={
                visible.map(([n, title]) => n + " " + title).join(" · ") || undefined
              }
              className={cn(
                "inline-flex h-4 min-w-0 cursor-pointer items-center justify-center gap-0.5 rounded-sm px-1 text-2xs leading-none whitespace-nowrap text-secondary-label tabular-nums hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset",
                expanded && "bg-sidebar-foreground/10 text-sidebar-foreground",
              )}
            />
          }
        >
          {visible.length > 0 && (
            <span
              aria-hidden
              className={cn("grid shrink-0 gap-0.5", visible.length > 2 && "grid-cols-2")}
            >
              {visible.map(([, , color]) => (
                <span key={color} className={cn("size-1.5 rounded-full", color)} />
              ))}
            </span>
          )}
          <span
            className={
              both ? "hidden @min-[6.75rem]/tasks:inline" : "hidden @min-[3.25rem]/tasks:inline"
            }
          >
            {label}
          </span>
          <Icon
            className={cn(
              "size-3 shrink-0",
              both ? "@min-[6.75rem]/tasks:hidden" : "@min-[3.25rem]/tasks:hidden",
            )}
            aria-hidden
          />
          {count}
        </PopoverTrigger>
        <PopoverPopup
          side="bottom"
          align="start"
          padding="compact"
          width="md"
          sideOffset={4}
          initialFocus={false}
          finalFocus={false}
          onPointerEnter={expanded ? cancelTimer : undefined}
          onPointerLeave={expanded ? leave : undefined}
          data-task-menu={kind}
          data-pinned={pinned ? "true" : "false"}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 pb-1.5 text-2xs text-muted-foreground">
            <PopoverTitle>
              {label} {count}
            </PopoverTitle>
            {active > 0 && (
              <span>
                {active} {copy.active}
              </span>
            )}
            {unread > 0 && (
              <span className="text-success">
                {unread} {copy.unread}
              </span>
            )}
            {waiting > 0 && (
              <span className="text-info">
                {waiting} {copy.needsUser}
              </span>
            )}
            {failed > 0 && (
              <span className="text-destructive">
                {failed} {copy.failed}
              </span>
            )}
            <span className="ms-auto inline-flex items-center gap-1">
              {pinned && <Pin className="size-3" />}
              {pinned ? copy.pinned : copy.pinHint}
            </span>
          </div>
          <div className="max-h-[min(45vh,22rem)] overflow-y-auto overscroll-contain border-t border-border pt-1">
            {items.map((row) => (
              <PopoverClose
                key={row.key}
                onClick={() => open(row.id)}
                render={
                  <button
                    type="button"
                    style={{ paddingInlineStart: 5 + Math.min(row.depth, 3) * 10 }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md py-1.5 pe-1 text-start text-xs hover:bg-accent focus-visible:bg-accent"
                  />
                }
              >
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 line-clamp-2 wrap-anywhere">{row.name}</span>
                <span
                  className={cn(
                    "shrink-0 text-2xs text-muted-foreground",
                    row.unread && "text-success",
                    working(row.state) && "text-info",
                    needsUser(row.state) && "text-warning",
                    needsFailureAlert(row) && "text-destructive",
                  )}
                >
                  {row.unread ? copy.unread : copy.status[row.state]}
                </span>
              </PopoverClose>
            ))}
            {extra > 0 && (
              <PopoverClose
                render={
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-1.5 rounded-md p-1 text-xs hover:bg-accent"
                  />
                }
                onClick={() => open(null)}
              >
                <Bot className="size-3.5" />
                {copy.more} · {extra}
              </PopoverClose>
            )}
          </div>
        </PopoverPopup>
      </Popover>
    );
  };
  return (
    <span
      data-workspace-tasks=""
      className={cn(
        "@container/tasks inline-flex h-4 min-w-0 shrink-[0.01] items-center justify-evenly",
        both ? "w-28" : "w-14",
      )}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      {picker(
        "chat",
        copy.chats,
        rows.filter((row) => row.chat),
      )}
      {picker(
        "agent",
        copy.tasks,
        rows.filter((row) => !row.chat),
        unlisted,
      )}
    </span>
  );
}
