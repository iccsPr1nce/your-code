import appCss from "../index.css?inline";
import { NodeId, ProviderThreadId, ProviderTurnId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  replaceFakeThread,
  threadWithHistory,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { openApp } from "../../test/openApp";
import { defaults, readWorkspacePreferences } from "./preferences";
import { APP_VERSION } from "~/branding";
import { claimCompaction } from "./IdleCompact";
import { lockKey, skipKey } from "./contextControls";
import "~/components/ChatView";
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- same socket fixture as ChatView, keeping real provider selection and command dispatch
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{
      readonly ConnectionDriver: import("effect/Context").Key<
        unknown,
        import("../../test/fakeEnvironment").FakeDriver
      >;
    }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const provider = { ...CODEX_PROVIDER, slashCommands: [{ name: "compact" }] };
function conversation(name: string, completed: number, running = false): FakeThread {
  const source = threadWithHistory(name, 1);
  const at = DateTime.makeUnsafe(completed);
  const id = ProviderThreadId.make("native-" + name);
  const driver = ProviderDriverKind.make("codex");
  return {
    ...source,
    activityAt: at,
    runs: source.runs.map((run) => ({
      ...run,
      providerThreadId: id,
      completedAt: running ? null : at,
      status: running ? "running" : "completed",
      startedAt: DateTime.makeUnsafe(completed - 2000),
    })),
    providerThreads: [
      {
        id,
        driver,
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerSessionId: null,
        appThreadId: source.id,
        ownerNodeId: null,
        nativeThreadRef: { driver, nativeId: "native", strength: "strong" },
        nativeConversationHeadRef: null,
        status: "idle",
        firstRunOrdinal: 1,
        lastRunOrdinal: 1,
        handoffIds: [],
        forkedFrom: null,
        pendingBackgroundTasks: [],
        nativeMetadata: null,
        goal: null,
        createdAt: at,
        updatedAt: at,
      },
    ],
    providerTurns: [
      {
        id: ProviderTurnId.make("turn-" + name),
        providerThreadId: id,
        nodeId: NodeId.make("node"),
        runAttemptId: null,
        nativeTurnRef: null,
        ordinal: 1,
        status: "completed",
        startedAt: at,
        completedAt: at,
        tokenUsage: {
          usedTokens: 493000,
          inputTokens: 492000,
          cachedInputTokens: 491000,
          maxTokens: 1000000,
          updatedAt: DateTime.formatIso(at),
        },
      },
    ],
  };
}
const now = Date.parse("2026-12-28T06:00:00Z");
const prefKey = "local:workspace-ui:v1";
function testPrefs() {
  vi.setSystemTime(now);
  localStorage.setItem(
    prefKey,
    JSON.stringify({ ...defaults, idleCompact: true, compactMinutes: 2 }),
  );
  return {
    [Symbol.dispose]() {
      localStorage.removeItem(prefKey);
      vi.useRealTimers();
    },
  };
}
const sends = () => dispatchedCommands().filter((c) => c.type === "message.dispatch");

function settingsStyles() {
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  return { [Symbol.dispose]: () => style.remove() };
}

it("alerts on newer backends without polling GitHub, and opens compatibility settings", async () => {
  using _prefs = testPrefs();
  const key = "local:your-code:compatibility-notices:v1";
  localStorage.removeItem(key);
  using cleanup = new DisposableStack();
  cleanup.defer(() => localStorage.removeItem(key));
  using _style = settingsStyles();
  const thread = threadWithHistory("compat", 1);
  using _env = installFakeEnvironment([thread], { providers: [provider], serverVersion: "0.9.99" });
  await page.viewport(1360, 900);
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + thread.id);
  await page.getByRole("button", { name: "View frontend updates" }).click();
  await expect.element(page.getByText("Built on T3 " + APP_VERSION, { exact: true })).toBeVisible();
  await expect.element(page.getByText(/Render scenarios · T3 0\.9\.99/)).toBeVisible();
  const alerts = page.getByRole("switch", { name: "Backend upgrade alerts" });
  await expect.element(alerts).toBeChecked();
  await expect
    .element(page.getByRole("switch", { name: "Automatically check for frontend updates" }))
    .not.toBeChecked();
  await alerts.click();
  await alerts.click();
  expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(1);
  await expect
    .element(page.getByRole("button", { name: "View frontend updates" }))
    .not.toBeInTheDocument();
});

it("keeps the warning and compaction independent and migrates old preferences", async () => {
  using _prefs = testPrefs();
  localStorage.setItem(
    prefKey,
    JSON.stringify({ enabled: true, context: true, sideChats: true, agents: true, limits: false }),
  );
  using _env = installFakeEnvironment([threadWithHistory("settings", 1)], {
    providers: [provider],
  });
  using _style = settingsStyles();
  await page.viewport(1360, 900);
  await using _app = await openApp("/settings/enhancements");
  const warning = page.getByRole("switch", { name: "Cache risk warning" });
  const compact = page.getByRole("switch", { name: "Compact idle conversations" });
  await expect.element(warning).toBeChecked();
  await expect.element(page.getByLabelText("Warning threshold")).toHaveTextContent("200K");
  await warning.click();
  if (!defaults.idleCompact) await compact.click();
  await expect.element(compact).toBeChecked();
  await page.getByLabelText("Compaction threshold").click();
  await page.getByRole("option", { name: "100K", exact: true }).click();
  expect(JSON.parse(localStorage.getItem(prefKey)!)).toMatchObject({
    cacheWarning: false,
    idleCompact: true,
    compactTokens: 100,
    limits: false,
  });
  await compact.click();
  await expect.element(warning).not.toBeChecked();
  await expect.element(compact).not.toBeChecked();
});

it("edits durations in minutes, retaining legacy countdowns and rejecting invalid drafts", async () => {
  using _prefs = testPrefs();
  localStorage.setItem(
    prefKey,
    JSON.stringify({ ...defaults, idleCompact: true, compactCountdown: 15, limits: false }),
  );
  using _env = installFakeEnvironment([threadWithHistory("minutes", 1)], { providers: [provider] });
  using _style = settingsStyles();
  await page.viewport(1360, 900);
  await using _app = await openApp("/settings/enhancements");
  const warning = page.getByRole("spinbutton", { name: "Warn after" });
  const wait = page.getByRole("spinbutton", { name: /Wait after reply/ });
  const countdown = page.getByRole("spinbutton", { name: "Countdown", exact: true });
  await expect.element(countdown).toHaveValue(0.25);
  await warning.fill("37");
  await userEvent.keyboard("{Enter}");
  await wait.fill("23");
  await countdown.click();
  await countdown.fill("1.5");
  await userEvent.keyboard("{Enter}");
  expect(readWorkspacePreferences()).toMatchObject({
    cacheMinutes: 37,
    compactMinutes: 23,
    compactCountdown: 90,
    limits: false,
  });
  for (const invalid of ["", "0", "2.5", "1441"]) {
    await wait.fill(invalid);
    await userEvent.keyboard("{Enter}");
    await expect.element(wait).toHaveValue(23);
  }
  await countdown.fill("24");
  await warning.click();
  await expect.element(countdown).toHaveValue(1.5);
  await warning.fill("17");
  await userEvent.keyboard("{Escape}");
  await expect.element(warning).toHaveValue(37);
  await wait.fill("1");
  await userEvent.keyboard("{Enter}");
  await expect.element(countdown).toHaveValue(1);
  expect(readWorkspacePreferences()).toMatchObject({ compactMinutes: 1, compactCountdown: 60 });
});

it("warns before a cold send and carries only the latest exchange into an unsent draft", async () => {
  using _prefs = testPrefs();
  await page.viewport(1360, 900);
  const thread = conversation("cold", now - 36000000);
  using _env = installFakeEnvironment([thread], { providers: [provider], acceptCommands: true });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + thread.id);
  await expect
    .element(page.getByText(/Context 493K.*Idle 10 h.*High cache miss risk/))
    .toBeVisible();
  await expect
    .element(page.getByText(/full miss may use|Sending may use significant quota/i))
    .not.toBeInTheDocument();
  await page.getByRole("button", { name: /Context used 49%/ }).click();
  await expect.element(page.getByText(/Last request cached 99.8%/).last()).toBeVisible();
  await page.getByRole("button", { name: "Never auto-compact this chat" }).click();
  await expect
    .element(page.getByRole("button", { name: "Allow auto-compaction here" }))
    .toBeVisible();
  await page.getByRole("button", { name: "Allow auto-compaction here" }).click();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "New chat with last exchange" }).click();
  const editor = page.getByTestId("composer-editor");
  await vi.waitFor(() =>
    expect(editor.element().textContent?.replaceAll("\u00a0", " ")).toContain("cold: question 0"),
  );
  expect(editor.element().textContent?.replaceAll("\u00a0", " ")).toContain("Answer 0 for cold.");
  expect(sends()).toEqual([]);
});

it("tracks completion away from the active thread and sends just one immediate compact to the original thread", async () => {
  using _prefs = testPrefs();
  localStorage.setItem(
    prefKey,
    JSON.stringify({ ...defaults, idleCompact: true, compactMinutes: 23, compactCountdown: 90 }),
  );
  const other = threadWithHistory("elsewhere", 1);
  const running = conversation("large", now, true);
  using _env = installFakeEnvironment([other, running], {
    providers: [provider],
    acceptCommands: true,
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + other.id);
  await expect.element(page.getByText("Answer 0 for elsewhere.")).toBeVisible();
  replaceFakeThread(conversation("large", now - (23 * 60000 - 89000)));
  await expect.element(page.getByText(/until compaction/)).toBeVisible();
  await page.getByRole("button", { name: "Compact now", exact: true }).click();
  await vi.waitFor(() => expect(sends()).toHaveLength(1));
  expect(sends()[0]).toMatchObject({
    threadId: running.id,
    text: "/compact",
    dispatchMode: { type: "start_immediately" },
  });
  await expect.element(page.getByText(/until compaction/)).not.toBeInTheDocument();
});

it("executes on expiry in the active composer, while a skipped turn stays untouched", async () => {
  using _prefs = testPrefs();
  const running = conversation("expiry", now, true);
  const skipped = conversation("skipped", now, true);
  using _env = installFakeEnvironment([running, skipped], {
    providers: [provider],
    acceptCommands: true,
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + running.id);
  await expect.element(page.getByText("Answer 0 for expiry.")).toBeVisible();
  replaceFakeThread(conversation("skipped", now - 61000));
  await page.getByRole("button", { name: "Skip once" }).click();
  replaceFakeThread(conversation("expiry", now - 61000));
  await expect.element(page.getByText(/until compaction/)).toBeVisible();
  vi.setSystemTime(now + 60000);
  await vi.waitFor(() => expect(sends()).toHaveLength(1), { timeout: 3500 });
  expect(sends()[0]).toMatchObject({ threadId: running.id, text: "/compact" });
});

it("never catches up a completed thread at startup and cancels on draft input", async () => {
  using _prefs = testPrefs();
  const running = conversation("editing", now, true);
  using _env = installFakeEnvironment([running, conversation("stale", now - 61000)], {
    providers: [provider],
    acceptCommands: true,
  });
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + running.id);
  await expect.element(page.getByText("Answer 0 for editing.")).toBeVisible();
  replaceFakeThread(conversation("editing", now - 61000));
  await expect.element(page.getByText(/until compaction/)).toBeVisible();
  await page.getByTestId("composer-editor").click();
  await userEvent.keyboard("draft input");
  await expect.element(page.getByText(/until compaction/)).not.toBeInTheDocument();
  expect(sends()).toHaveLength(0);
});

it("serializes claims and honors skip, lock and final checks", async () => {
  const key = "test-claim";
  try {
    localStorage.setItem(lockKey(key), "true");
    expect(await claimCompaction(key, "one", () => true)).toBe(false);
    localStorage.removeItem(lockKey(key));
    expect(await claimCompaction(key, "one", () => false)).toBe(false);
    const claims = await Promise.all([1, 2].map(() => claimCompaction(key, "one", () => true)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await claimCompaction(key, "one", () => true)).toBe(false);
    expect(await claimCompaction(key, "two", () => true)).toBe(true);
  } finally {
    localStorage.removeItem(lockKey(key));
    localStorage.removeItem(skipKey(key));
  }
});

it("keeps a working side chat visible and acknowledges only the failure that was viewed", async () => {
  using _prefs = testPrefs();
  using _style = settingsStyles();
  await page.viewport(1360, 900);
  const parent = threadWithHistory("alerts", 1);
  const first = DateTime.makeUnsafe(now - 5000);
  const seen = DateTime.makeUnsafe(now - 4987);
  const failed = (lastVisitedAt: DateTime.Utc | null, again = false): FakeThread => {
    const chat = threadWithHistory("audio", again ? 2 : 1);
    return {
      ...chat,
      sideChatOf: parent.id,
      lastVisitedAt,
      runs: chat.runs.map((run, i) => ({
        ...run,
        status: "failed",
        completedAt: i === 0 ? first : DateTime.makeUnsafe(now),
      })),
    };
  };
  const live = { ...threadWithHistory("live-side", 1), sideChatOf: parent.id };
  const done = { ...threadWithHistory("done-side", 1), sideChatOf: parent.id };
  using _env = installFakeEnvironment([
    parent,
    failed(null),
    done,
    { ...live, runs: live.runs.map((run) => ({ ...run, status: "running", completedAt: null })) },
  ]);
  await using _app = await openApp("/" + ENVIRONMENT_ID + "/" + parent.id);
  const chats = page.getByRole("button", { name: "Chats 3" });
  await expect.element(chats).toBeVisible();
  const dot = (color: string) => chats.element().querySelector(".bg-" + color);
  await expect.poll(() => dot("info")).toBeTruthy();
  expect(dot("destructive")).toBeTruthy();
  expect(dot("success")).toBeNull();
  await chats.click();
  const menu = () => document.querySelector('[data-task-menu="chat"]');
  await expect.poll(() => menu()?.textContent).toContain("1 failed");
  expect(dot("destructive")).toBeTruthy();
  replaceFakeThread(failed(seen));
  await expect.poll(() => dot("destructive")).toBeNull();
  expect(dot("info")).toBeTruthy();
  expect(menu()?.textContent).not.toContain("1 failed");
  expect(menu()?.textContent).toContain("Failed");
  expect(menu()?.querySelector(".text-destructive")).toBeNull();
  await userEvent.keyboard("{Escape}");
  replaceFakeThread(failed(seen, true));
  await expect.poll(() => dot("destructive")).toBeTruthy();
  replaceFakeThread({ ...live, lastVisitedAt: null });
  await expect.poll(() => dot("info")).toBeNull();
  expect(dot("success")).toBeTruthy();
  expect(dot("destructive")).toBeTruthy();
  replaceFakeThread(failed(DateTime.makeUnsafe(now), true));
  await expect.poll(() => dot("destructive")).toBeNull();
  expect(dot("success")).toBeTruthy();
});
