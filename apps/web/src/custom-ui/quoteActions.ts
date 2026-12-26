import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import { createContext, useLayoutEffect, useState } from "react";
import { useGT } from "gt-react";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { composerTargetKey } from "~/composerDraftStore";
import { toastManager } from "~/components/ui/toast";
import { useStableCallback } from "~/hooks/useStableCallback";

type Insert = (citation: AssistantCitation) => boolean;
type Target = { threadId: ThreadId; insert: Insert };
export interface QuoteHost {
  register: (target: Target) => () => void;
  insert: Insert;
}
export interface QuoteActions {
  current: Insert | undefined;
  main: Insert | undefined;
  report: Insert | undefined;
  create: Insert | undefined;
}
export const QuoteContext = createContext<QuoteActions | null>(null);

// A host only receives a target while the side chat is actually mounted. The panel
// store can still point at a closing tab, an unloaded thread or a subagent.
export function useQuoteActions(input: {
  ref: ComposerHandleRef;
  thread: ScopedThreadRef;
  host: QuoteHost | undefined;
  isSideChat: boolean;
  activeTab: ThreadId | undefined;
  writable: boolean;
  sideQuotes: boolean;
  reportQuotes: boolean;
  create: Insert | undefined;
}) {
  const gt = useGT();
  const [target, setTarget] = useState<Target | null>(null);
  const register = useStableCallback((next: Target) => {
    setTarget(next);
    return () => setTarget((prev) => (prev === next ? null : prev));
  });
  const insert = useStableCallback((citation: AssistantCitation) => {
    const composer = input.ref.current;
    if (
      input.writable &&
      composer?.getAttachmentTargetKey() === composerTargetKey(input.thread) &&
      composer.citeAssistantText(citation, null)
    ) {
      return true;
    }
    toastManager.add({
      type: "warning",
      title: gt`The composer is not ready`,
      description: gt`Try citing the selection after the connection or pending input is resolved.`,
    });
    return false;
  });
  const connect = input.sideQuotes && input.isSideChat ? input.host?.register : undefined;
  const { threadId } = input.thread;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind the mounted side composer to its own host and release it when that tab unmounts
  useLayoutEffect(() => connect?.({ threadId, insert }), [connect, threadId, insert]);
  const actions: QuoteActions = {
    current:
      input.sideQuotes && target && target.threadId === input.activeTab ? target.insert : undefined,
    main: connect ? input.host?.insert : undefined,
    report: input.reportQuotes ? insert : undefined,
    create: input.create,
  };
  return { host: { register, insert }, actions };
}
