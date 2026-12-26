import appCss from "../index.css?inline";
import { collectAssistantCitations } from "@t3tools/shared/assistantCitations";
import { injectHtmlRenderBootstrap } from "@t3tools/shared/htmlRender";
import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { readComposerDraftPrompt } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  ENVIRONMENT_ID,
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { getRouter } from "~/router";
import { act, render } from "../../test/render";

// Keep the older host's initial connection separate from the current-version scenarios.
// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// Selection bounds and the fullscreen dialog require the actual application layout.
function quoteLayout() {
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  const container = document.createElement("div");
  container.id = "root";
  container.style.height = "100vh";
  return { container, [Symbol.dispose]: () => style.remove() };
}

it("quotes a selected HTML report in a side chat, including fullscreen", async () => {
  using _styles = quoteLayout();
  await page.viewport(1512, 918);
  const parent = threadWithHistory("report-parent", 1);
  const side = threadWithHistory("report-side", 1);
  const mainRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  const sideRef = scopeThreadRef(ENVIRONMENT_ID, side.id);
  const htmlRender = { attachmentId: "render-thread-chart.html", title: "Chart", height: 240 };
  const answer = side.items[1]!;
  if (answer.type !== "assistant_message") throw new Error("Missing assistant item");
  const report = {
    ...answer,
    id: TurnItemId.make("report-tool"),
    ordinal: 2,
    type: "dynamic_tool" as const,
    toolName: "html_render",
    input: {},
    output: { htmlRender },
  };
  using _environment = installFakeEnvironment(
    [parent, { ...side, sideChatOf: parent.id, items: [...side.items, report] }],
    { acceptCommands: true, serverVersion: "0.1.17" },
  );
  using _asset = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/test-report.html", expiresAt: 4102444800000 }),
  );
  const html = injectHtmlRenderBootstrap(
    `<!doctype html><html><body><div style="height:220px;padding-top:90px"><span>Performance</span><button onclick="this.textContent='Done'">Toggle</button></div></body></html>`,
  );
  const originalFetch = window.fetch;
  using _fetch = vi
    .spyOn(window, "fetch")
    .mockImplementation((url, options) =>
      String(url).includes("/test-report.html")
        ? Promise.resolve(new Response(html, { headers: { "Content-Type": "text/html" } }))
        : originalFetch(url, options),
    );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${parent.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    router: false,
    container: _styles.container,
  });
  await expect.element(page.getByText("Answer 0 for report-parent.")).toBeVisible();
  await act(() => {
    useRightPanelStore.getState().openThread(mainRef, side.id);
  });
  const frame = page.getByTitle("Chart", { exact: true });
  await expect.element(frame).toBeVisible();
  expect(frame.element().getAttribute("sandbox")).toBe("allow-scripts allow-forms");
  const doc = page.frameLocator(frame);
  await doc.getByText("Toggle").click();
  await doc.getByText("Done").click();
  await doc.getByText("Performance").dblClick();

  const toolbar = page.getByRole("toolbar", { name: "Quote report text" });
  await expect.element(toolbar).toBeVisible();
  await expect.element(toolbar).not.toHaveTextContent("Performance");
  const comment = page.getByLabelText("Comment on selected text");
  expect(readComposerDraftPrompt(mainRef) ?? "").toBe("");
  await toolbar.getByRole("button", { name: "Quote in main chat" }).click();
  await expect.element(comment).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(comment).not.toBeInTheDocument();
  const quote = collectAssistantCitations(readComposerDraftPrompt(mainRef) ?? "")[0]!.citation;
  expect(quote).toMatchObject({ text: "Performance", threadId: side.id, messageId: report.id });
  await page.getByRole("button", { name: "Open full screen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Expanded Chart preview" });
  await page.frameLocator(dialog.getByTitle("Chart")).getByText("Performance").dblClick();
  await toolbar.getByRole("button", { name: "Cite", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(comment).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(comment).not.toBeInTheDocument();
  expect(collectAssistantCitations(readComposerDraftPrompt(sideRef) ?? "")[0]?.citation).toEqual(
    quote,
  );
  const pane = page.elementLocator(
    document.querySelector<HTMLElement>('[data-side-chat-pane="report-side"]')!,
  );
  await pane.getByRole("link", { name: /View cited assistant text/ }).click();
  await expect
    .poll(
      () =>
        document.querySelector('[data-assistant-citation-source="report-tool"] blockquote')
          ?.textContent,
    )
    .toBe("Performance");
  const editor = pane.getByTestId("composer-editor");
  await editor.click();
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
  await expect.poll(() => readComposerDraftPrompt(sideRef)).toBe("");
  await expect
    .poll(() => document.querySelector('[data-assistant-citation-source="report-tool"] blockquote'))
    .toBeNull();
  expect(collectAssistantCitations(readComposerDraftPrompt(mainRef) ?? "")).toHaveLength(1);
});
