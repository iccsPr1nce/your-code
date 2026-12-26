import { MessageId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { ASSISTANT_CITATION_MAX_TEXT_LENGTH } from "@t3tools/contracts/assistantCitations";
import { useServerConfigs } from "~/state/entities";
import { createAssistantTextSelector } from "@t3tools/shared/assistantCitations";
import { useGT } from "gt-react";
import { QuoteIcon } from "lucide-react";
import { use, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { HtmlRenderDocument } from "~/components/files/BrowserDocumentFrame";
import { Button } from "~/components/ui/button";
import { QuoteContext, type QuoteActions } from "./quoteActions";
import { QuoteDestinations } from "./QuoteDestinations";
import { useWorkspacePreferences, useWorkspaceText } from "./preferences";

const method = "workspace-extras/report-selection";
// Only the selection leaves the sandbox. The host supplies IDs, chooses destinations
// and owns the buttons. Never accept a draft edit or navigation request here.
const selectionScript = `<script>(function(){
  function report(text,top,bottom){
    parent.postMessage({method:"${method}",text,top,bottom},"*");
  }
  function selected(e){
    if(!e.isTrusted || (e.type==="mouseup" && e.button!==0))return;
    const s=getSelection();
    if(!s || s.isCollapsed || !s.rangeCount || e.key==="Escape" ||
      e.target.closest?.("input,textarea,select,[contenteditable]"))return report("",0,0);
    const r=s.getRangeAt(0).getBoundingClientRect();
    report(s.toString().slice(0,${ASSISTANT_CITATION_MAX_TEXT_LENGTH + 1}),r.top,r.bottom);
  }
  addEventListener("mouseup",selected,true);
  addEventListener("keyup",selected,true);
  addEventListener("pointerdown",()=>report("",0,0),true);
  addEventListener("scroll",()=>report("",0,0),true);
})();</script>`;

type Props = ComponentProps<typeof HtmlRenderDocument> & {
  itemId: string | undefined;
};
type Picked = { text: string; top: number; bottom: number };

export function SelectableReport({ itemId, ...props }: Props) {
  const actions = use(QuoteContext);
  const configs = useServerConfigs();
  const version =
    props.threadRef && configs.get(props.threadRef.environmentId)?.environment.serverVersion;
  // Older hosts return reports without the native selection bridge.
  const legacy = version?.match(/^v?0\.1\.(\d+)/);
  if (!actions?.report || !props.threadRef || !itemId || !legacy || Number(legacy[1]) >= 18)
    return <HtmlRenderDocument {...props} itemId={itemId} />;
  return (
    <ReportWithSelection
      key={props.src}
      {...props}
      threadRef={props.threadRef}
      itemId={itemId}
      actions={actions}
      onCite={undefined}
      onAskInSideChat={undefined}
      onQuoted={props.onSelectionHandled}
    />
  );
}

function ReportWithSelection({
  itemId,
  actions,
  onQuoted,
  ...props
}: ComponentProps<typeof HtmlRenderDocument> & {
  itemId: string;
  threadRef: ScopedThreadRef;
  actions: QuoteActions;
  onQuoted: (() => void) | undefined;
}) {
  const copy = useWorkspaceText();
  const [prefs] = useWorkspacePreferences();
  const toolbarPosition = prefs.enabled ? prefs.selectionToolbarPosition : "cursor";
  const gt = useGT();
  const localRef = useRef<HTMLIFrameElement>(null);
  const frameRef = props.frameRef ?? localRef;
  const toolbar = useRef<HTMLDivElement>(null);
  const [markup, setMarkup] = useState<string | null>();
  const [picked, setPicked] = useState<Picked | null>(null);
  const { src } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load this signed report once, keeping the original frame if the asset cannot be read
  useEffect(() => {
    const controller = new AbortController();
    const read = async () => {
      const response = await fetch(src, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        credentials: "omit",
        redirect: "error",
      });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("text/html"))
        return null;
      const html = await response.text();
      const marker = '<style id="t3-theme">';
      // srcdoc inherits the host's CSP. Leave pages with external scripts on the
      // original URL rather than breaking their dependencies.
      if (!html.includes(marker) || /<script\b[^>]*\bsrc\s*=/i.test(html)) return null;
      return html.replace(marker, () => '<base href="about:blank">' + selectionScript + marker);
    };
    void read()
      .catch(() => null)
      .then((value) => {
        if (!controller.signal.aborted) setMarkup(value);
      });
    return () => controller.abort();
  }, [src]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- receive selection coordinates from this mounted opaque-origin report only
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || !markup) return;
    const doc = frame.ownerDocument;
    const view = doc.defaultView!;
    const clear = () => setPicked(null);
    const receive = (event: MessageEvent) => {
      if (
        !event.isTrusted ||
        event.source !== frame.contentWindow ||
        event.origin !== "null" ||
        event.data?.method !== method
      )
        return;
      const { text, top, bottom } = event.data;
      if (
        doc.activeElement !== frame ||
        typeof text !== "string" ||
        text.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH + 1 ||
        !text.trim() ||
        !Number.isFinite(top) ||
        !Number.isFinite(bottom) ||
        bottom <= top ||
        top >= frame.clientHeight ||
        bottom <= 0
      ) {
        clear();
        return;
      }
      setPicked({ text, top, bottom });
    };
    const outside = (e: Event) => {
      if (!toolbar.current?.contains(e.target as Node)) clear();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") clear();
    };
    view.addEventListener("message", receive);
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("scroll", outside, true);
    doc.addEventListener("keydown", escape, true);
    view.addEventListener("resize", clear);
    return () => {
      view.removeEventListener("message", receive);
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("scroll", outside, true);
      doc.removeEventListener("keydown", escape, true);
      view.removeEventListener("resize", clear);
    };
  }, [frameRef, markup]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measure the wrapped buttons before painting above or below the selection
  useLayoutEffect(() => {
    const node = toolbar.current;
    const frame = frameRef.current;
    if (!node || !picked || !frame) return;
    const box = frame.getBoundingClientRect();
    const scale = box.height / frame.clientHeight;
    const clip = frame
      .closest("[data-assistant-citation-viewport], [data-report-scroll]")
      ?.getBoundingClientRect();
    const top = Math.max(0, ((clip?.top ?? 0) - box.top) / scale);
    const bottom = Math.min(
      frame.clientHeight,
      ((clip?.bottom ?? frame.ownerDocument.documentElement.clientHeight) - box.top) / scale,
    );
    const above = picked.top - node.offsetHeight - 6;
    const below = picked.bottom + 6;
    const y =
      toolbarPosition === "below"
        ? below + node.offsetHeight <= bottom
          ? below
          : above
        : above >= top
          ? above
          : below;
    node.style.top = Math.max(top, Math.min(y, bottom - node.offsetHeight)) + "px";
  });

  if (markup === undefined) return null;
  if (markup === null) return <HtmlRenderDocument {...props} />;
  const tooLong = !!picked && picked.text.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH;
  const insert = (target: QuoteActions["create"]) => {
    if (!picked || !target || tooLong) return;
    const selector = createAssistantTextSelector(picked.text, 0, picked.text.length);
    if (
      !selector ||
      !target({ version: 1, ...props.threadRef, messageId: MessageId.make(itemId), ...selector })
    )
      return;
    setPicked(null);
    onQuoted?.();
  };
  return (
    <>
      <HtmlRenderDocument {...props} frameRef={frameRef} srcDoc={markup} />
      {picked && toolbarPosition !== "off" && (
        <div
          ref={toolbar}
          role="toolbar"
          aria-label={copy.reportSelection}
          onPointerDown={(e) => e.preventDefault()}
          className="absolute start-1 z-20 flex max-w-[min(28rem,calc(100%-0.5rem))] flex-wrap gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={tooLong}
            onClick={() => insert(actions.report)}
          >
            <QuoteIcon aria-hidden="true" />
            {tooLong ? gt`Shorten selection` : copy.reportCite}
          </Button>
          <QuoteDestinations create={actions.create} tooLong={tooLong} sendToDraft={insert} />
        </div>
      )}
    </>
  );
}
