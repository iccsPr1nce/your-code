import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { AssistantSelectionToolbar } from "~/components/chat/AssistantSelectionToolbar";
import { defaults } from "./preferences";
import { act, render } from "../../test/render";

const STORAGE_KEY = "local:workspace-ui:v1";

function selectMessageText(message: HTMLElement, release: { x: number; y: number }) {
  const textNode = message.firstChild;
  if (!textNode) throw new Error("Missing text node");
  const range = document.createRange();
  range.setStart(textNode, 0);
  range.setEnd(textNode, textNode.textContent?.length ?? 0);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  message.dispatchEvent(
    new PointerEvent("pointerdown", {
      isPrimary: true,
      button: 0,
      bubbles: true,
      clientX: release.x - 40,
      clientY: release.y,
    }),
  );
  message.dispatchEvent(
    new PointerEvent("pointerup", {
      isPrimary: true,
      button: 0,
      bubbles: true,
      clientX: release.x,
      clientY: release.y,
    }),
  );
  window.dispatchEvent(
    new MouseEvent("mouseup", {
      button: 0,
      detail: 1,
      bubbles: true,
      clientX: release.x,
      clientY: release.y,
    }),
  );
}

async function mountAndSelect(patch: Partial<typeof defaults>) {
  const stack = new AsyncDisposableStack();
  const previous = localStorage.getItem(STORAGE_KEY);
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...defaults, ...patch }));
  stack.defer(() => {
    window.getSelection()?.removeAllRanges();
    if (previous === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, previous);
  });

  const onCite = vi.fn(() => true);
  const threadRef = {
    environmentId: EnvironmentId.make("env-1"),
    threadId: ThreadId.make("thread-1"),
  };
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "80px";
  host.style.top = "60px";
  host.style.width = "600px";
  host.style.height = "500px";
  host.style.overflow = "auto";
  document.body.appendChild(host);
  stack.defer(() => host.remove());

  const message = document.createElement("p");
  message.dataset.assistantCitationSource = "msg-1";
  message.style.marginTop = "180px";
  message.style.marginLeft = "20px";
  message.textContent = "Selectable assistant reply text for toolbar placement testing.";
  host.appendChild(message);

  const screen = await render(
    <AssistantSelectionToolbar
      viewport={host}
      isWorking={false}
      threadRef={threadRef}
      onCite={onCite}
    />,
  );
  stack.defer(() => screen.unmount());

  const rect = message.getBoundingClientRect();
  const release = { x: rect.left + 140, y: rect.top + rect.height / 2 };
  await act(() => {
    selectMessageText(message, release);
  });

  return {
    rect,
    release,
    onCite,
    [Symbol.asyncDispose]: () => stack.disposeAsync(),
  };
}

describe("AssistantSelectionToolbar position preference", () => {
  it("follows the mouse shifted to the right by default without sitting under the cursor", async () => {
    await using ctx = await mountAndSelect({ selectionToolbarPosition: "cursor-right" });
    await expect
      .poll(() => document.querySelector<HTMLElement>('[role="toolbar"]')?.getBoundingClientRect())
      .toBeTruthy();
    const box = document.querySelector<HTMLElement>('[role="toolbar"]')!.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(ctx.release.x + 12);
    expect(ctx.release.y).toBeGreaterThanOrEqual(box.top);
    expect(ctx.release.y).toBeLessThanOrEqual(box.bottom);
  });

  it("places toolbar above the selection when configured to above", async () => {
    await using ctx = await mountAndSelect({ selectionToolbarPosition: "above" });
    await expect
      .poll(() => document.querySelector<HTMLElement>('[role="toolbar"]')?.getBoundingClientRect())
      .toBeTruthy();
    const box = document.querySelector<HTMLElement>('[role="toolbar"]')!.getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(ctx.rect.top);
  });

  it("places toolbar below the selection when configured to below", async () => {
    await using ctx = await mountAndSelect({ selectionToolbarPosition: "below" });
    await expect
      .poll(() => document.querySelector<HTMLElement>('[role="toolbar"]')?.getBoundingClientRect())
      .toBeTruthy();
    const box = document.querySelector<HTMLElement>('[role="toolbar"]')!.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(ctx.rect.bottom);
  });

  it("places toolbar under the mouse cursor when configured to cursor or enhancements off", async () => {
    for (const patch of [
      { selectionToolbarPosition: "cursor" as const },
      { enabled: false, selectionToolbarPosition: "below" as const },
    ]) {
      await using ctx = await mountAndSelect(patch);
      await expect
        .poll(() =>
          document.querySelector<HTMLElement>('[role="toolbar"]')?.getBoundingClientRect(),
        )
        .toBeTruthy();
      const box = document.querySelector<HTMLElement>('[role="toolbar"]')!.getBoundingClientRect();
      expect(ctx.release.x).toBeGreaterThanOrEqual(box.left);
      expect(ctx.release.x).toBeLessThanOrEqual(box.right);
      expect(ctx.release.y).toBeGreaterThanOrEqual(box.top);
      expect(ctx.release.y).toBeLessThanOrEqual(box.bottom);
    }
  });

  it("hides the toolbar when set to off while keeping the cite action marker for shortcuts", async () => {
    await using _ctx = await mountAndSelect({ selectionToolbarPosition: "off" });
    await expect
      .poll(() => document.querySelector('[data-assistant-cite-action="enabled"]'))
      .not.toBeNull();
    expect(document.querySelector('[role="toolbar"]')).toBeNull();
  });
});
