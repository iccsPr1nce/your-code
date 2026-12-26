/**
 * Bridge integrating authenticated Codex providers across local and linked environments
 * for zero-key OpenAI image generation, single-worker session reuse, early image harvesting,
 * first-activity stall watchdog, resilient cleanup, and orphan sweeping.
 */

import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import { turnItemOutputImages } from "@t3tools/client-runtime/work-log/item-detail";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ModelSelection } from "@t3tools/contracts/modelSelection";
import { type OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { type AssetResource } from "@t3tools/contracts/assets";
import * as Option from "effect/Option";

import { newMessageId, newThreadId } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { assetEnvironment } from "~/state/assets";
import { orchestrationEnvironment } from "~/state/orchestration";
import { environmentPresentations } from "~/state/presentation";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentProjects, projectEnvironment } from "~/state/projects";
import { environmentSession } from "~/state/session";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "~/state/threads";
import {
  buildCodexIconPrompt,
  extractImageCandidatesFromProjection,
  findOmittedToolItemIds,
  findOrphanedInternalThreads,
  hasCompletedImageToolItem,
  hasModelActivityInRun,
  isHardProviderFailoverError,
  isProjectionTerminal,
  normalizeCodexProviders,
  rankCodexCandidates,
  resolveCodexModelOptions,
  runThreadCleanupWithRetry,
  type CodexModelOption,
  type ImageCandidate,
  type NormalizedCodexProvider,
} from "./codexExtract";
import { getConfig, type IconGenConfig } from "./config";
import type { CodexStatusSummary } from "./generator";
import {
  fetchRemoteImageAsDataUrl,
  normalizeIconDataUrl,
  uint8ArrayToBase64,
  type GeneratedIconResult,
} from "./imageProviders";
import {
  INTERNAL_THREAD_TITLE_PREFIX,
  registerInternalThreadId,
  unregisterInternalThreadId,
  type ProjectLike,
} from "./store";

interface SharedWorkerState {
  readonly environmentId: EnvironmentId;
  readonly instanceId: string;
  readonly model: string;
  readonly threadId: ThreadId;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const inFlightCodexThreadIds = new Set<string>();
const sweepingThreadIds = new Set<string>();
const sweepAttemptsByThreadId = new Map<string, number>();

const MAX_SWEEP_ATTEMPTS_PER_THREAD = 2;
const TRANSIENT_ERROR_GRACE_MS = 20_000;
const FIRST_ACTIVITY_TIMEOUT_MS = 40_000;
const HARVEST_FINISH_GRACE_MS = 3_000;
const MAX_PRIMARY_ATTEMPTS = 4;
const SINGLE_CANDIDATE_RETRY_DELAY_MS = 1_500;
const WORKER_IDLE_CLEANUP_MS = 12_000;
const WORKER_THREAD_TITLE = `${INTERNAL_THREAD_TITLE_PREFIX}worker`;

let sharedWorker: SharedWorkerState | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCommandFailure(cause: unknown): string {
  if (!cause) return "Codex thread command failed";
  if (typeof cause === "string") return cause;
  const obj = cause && typeof cause === "object" ? (cause as Record<string, unknown>) : null;
  const errObj =
    obj?.error && typeof obj.error === "object" ? (obj.error as Record<string, unknown>) : null;
  const defectObj =
    obj?.defect && typeof obj.defect === "object" ? (obj.defect as Record<string, unknown>) : null;
  const candidate =
    errObj?.message ??
    defectObj?.message ??
    obj?.message ??
    (typeof obj?.error === "string" ? obj.error : null);
  return typeof candidate === "string" && candidate.trim()
    ? candidate.trim()
    : "Codex thread command failed";
}

function extractToolOutputImagesSafe(item: unknown): readonly unknown[] {
  return turnItemOutputImages(item as OrchestrationV2TurnItem);
}

/**
 * Resolves a target project on `environmentId`, strongly preferring the environment's
 * isolated scratch project so temporary icon threads never touch user git/project state.
 */
async function resolveTargetProjectId(
  environmentId: EnvironmentId,
  projectOrGroup: ProjectLike | null,
): Promise<ProjectId | null> {
  const findScratch = () => {
    const all = appAtomRegistry.get(environmentProjects.projectsAtom);
    return all.find((p) => p.environmentId === environmentId && p.isScratch === true);
  };

  const existingScratch = findScratch();
  if (existingScratch?.id) return existingScratch.id;

  try {
    const scratchRes = await runAtomCommand(
      appAtomRegistry,
      projectEnvironment.openScratch,
      { environmentId, input: {} },
      {
        label: "ai-icon-codex-scratch",
        reportFailure: false,
        reportDefect: false,
      },
    );
    if (scratchRes._tag === "Success" && scratchRes.value.id) {
      return scratchRes.value.id;
    }
    const createdScratch = findScratch();
    if (createdScratch?.id) return createdScratch.id;
  } catch {
    // Fall back to an active project on the target environment below.
  }

  if (
    projectOrGroup &&
    projectOrGroup.environmentId === environmentId &&
    typeof projectOrGroup.id === "string" &&
    projectOrGroup.id.trim()
  ) {
    return ProjectId.make(projectOrGroup.id.trim());
  }

  const allProjects = appAtomRegistry.get(environmentProjects.projectsAtom);
  const onEnv = allProjects.filter((p) => p.environmentId === environmentId);
  const firstActive = onEnv.find((p) => p.archivedAt == null) ?? onEnv[0];
  return firstActive?.id ?? null;
}

export function getCodexStatus(
  config: IconGenConfig = getConfig(),
  preferredEnvironmentId: string | null = null,
  _revision = 0,
): CodexStatusSummary {
  const presentations = appAtomRegistry.get(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const primaryEnvironmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  const providers = normalizeCodexProviders(presentations);
  const candidates = rankCodexCandidates(providers, {
    preferredEnvironmentId,
    primaryEnvironmentId,
    codexInstanceId: config.codexInstanceId,
    modelOverride: config.model,
  });
  return {
    available: candidates.length > 0,
    providers,
    selected: candidates[0] ?? null,
    candidates,
  };
}

export function subscribeCodexProviders(onChange: () => void): () => void {
  const unsubProviders = appAtomRegistry.subscribe(
    environmentPresentations.presentationsWithProvidersAtom,
    () => {
      try {
        onChange();
      } catch {
        // Ignore subscriber errors.
      }
    },
  );
  const unsubPrimary = appAtomRegistry.subscribe(primaryEnvironmentIdAtom, () => {
    try {
      onChange();
    } catch {
      // Ignore subscriber errors.
    }
  });
  return () => {
    unsubProviders();
    unsubPrimary();
  };
}

async function fetchAssetResourceAsDataUrl(
  environmentId: EnvironmentId,
  resource: AssetResource,
  signal: AbortSignal,
): Promise<string> {
  const urlRes = await executeAtomQuery(
    appAtomRegistry,
    assetEnvironment.createUrl({ environmentId, input: { resource } }),
    {
      label: "ai-icon-codex-asset-url",
      reportFailure: false,
      refresh: true,
      signal,
    },
  );
  const conn = appAtomRegistry.get(environmentSession.preparedConnectionValueAtom(environmentId));
  if (urlRes._tag !== "Success" || Option.isNone(conn)) {
    throw new Error("Could not resolve asset URL for Codex image");
  }
  const fullUrl = resolveAssetUrl(conn.value.httpBaseUrl, urlRes.value.relativeUrl);
  if (!fullUrl) {
    throw new Error("Resolved asset URL is empty");
  }
  const response = await fetch(fullUrl, { signal });
  if (!response.ok) {
    throw new Error(`Failed to fetch Codex generated image (HTTP ${response.status})`);
  }
  const contentType = response.headers.get("content-type") || "image/png";
  const mimeType = contentType.split(";")[0]?.trim() || "image/png";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error("Codex generated image asset is empty");
  }
  return `data:${mimeType};base64,${uint8ArrayToBase64(bytes)}`;
}

async function resolveCandidateToDataUrl(
  candidate: ImageCandidate,
  context: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly signal: AbortSignal;
  },
): Promise<string> {
  const { environmentId, threadId, signal } = context;
  if (candidate.kind === "data-url") {
    return candidate.dataUrl;
  }
  if (candidate.kind === "tool-output-image" || candidate.kind === "attachment") {
    return fetchAssetResourceAsDataUrl(
      environmentId,
      candidate.resource as unknown as AssetResource,
      signal,
    );
  }
  if (candidate.kind === "media-file") {
    return fetchAssetResourceAsDataUrl(
      environmentId,
      { _tag: "media-file", threadId, path: candidate.path },
      signal,
    );
  }
  if (candidate.kind === "workspace-file") {
    return fetchAssetResourceAsDataUrl(
      environmentId,
      { _tag: "workspace-file", threadId, path: candidate.path },
      signal,
    );
  }
  return fetchRemoteImageAsDataUrl(candidate.url, globalThis.fetch, signal);
}

async function hydrateOmittedToolItems(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  projection: unknown,
  runId: string | null,
  signal: AbortSignal,
): Promise<unknown[]> {
  const itemIds = findOmittedToolItemIds(projection, { runId });
  if (itemIds.length === 0) return [];

  const hydrated = await Promise.all(
    itemIds.map(async (itemId) => {
      try {
        const res = await executeAtomQuery(
          appAtomRegistry,
          orchestrationEnvironment.turnItem({
            environmentId,
            input: { threadId, itemId: TurnItemId.make(itemId) },
          }),
          {
            label: "ai-icon-codex-turn-item",
            reportFailure: false,
            refresh: true,
            signal,
          },
        );
        return res._tag === "Success" ? (res.value.item ?? null) : null;
      } catch {
        return null;
      }
    }),
  );

  return hydrated.filter((item) => item !== null);
}

async function cleanupInternalThread(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  options: { readonly interrupt?: boolean } = {},
) {
  const result = await runThreadCleanupWithRetry({
    interrupt: options.interrupt ?? false,
    interruptTurn: () =>
      runAtomCommand(
        appAtomRegistry,
        threadEnvironment.interruptTurn,
        { environmentId, input: { threadId } },
        {
          label: "ai-icon-codex-interrupt",
          reportFailure: false,
          reportDefect: false,
        },
      ),
    forceStopThread: () =>
      runAtomCommand(
        appAtomRegistry,
        orchestrationEnvironment.forceStopThread,
        { environmentId, input: { threadId } },
        {
          label: "ai-icon-codex-force-stop",
          reportFailure: false,
          reportDefect: false,
        },
      ),
    stopSession: () =>
      runAtomCommand(
        appAtomRegistry,
        threadEnvironment.stopSession,
        { environmentId, input: { threadId } },
        {
          label: "ai-icon-codex-stop-session",
          reportFailure: false,
          reportDefect: false,
        },
      ),
    deleteThread: () =>
      runAtomCommand(
        appAtomRegistry,
        threadEnvironment.delete,
        { environmentId, input: { threadId } },
        {
          label: "ai-icon-codex-delete",
          reportFailure: false,
          reportDefect: false,
        },
      ),
    archiveThread: () =>
      runAtomCommand(
        appAtomRegistry,
        threadEnvironment.archive,
        { environmentId, input: { threadId } },
        {
          label: "ai-icon-codex-archive",
          reportFailure: false,
          reportDefect: false,
        },
      ),
    sleep,
  });

  if (result.deleted) {
    setTimeout(() => unregisterInternalThreadId(threadId), 2000);
  } else {
    console.warn("[project-icon-gen] failed to delete internal Codex thread", {
      environmentId,
      threadId,
      ...result,
    });
  }
  return result;
}

async function releaseSharedWorker(options: { readonly interrupt?: boolean } = {}): Promise<void> {
  const worker = sharedWorker;
  if (!worker) return;
  sharedWorker = null;
  if (worker.idleTimer) {
    clearTimeout(worker.idleTimer);
    worker.idleTimer = null;
  }
  inFlightCodexThreadIds.delete(worker.threadId);
  await cleanupInternalThread(worker.environmentId, worker.threadId, options);
}

function scheduleWorkerIdleCleanup(worker: SharedWorkerState): void {
  if (sharedWorker !== worker) return;
  if (worker.idleTimer) {
    clearTimeout(worker.idleTimer);
  }
  worker.idleTimer = setTimeout(() => {
    if (sharedWorker === worker) {
      void releaseSharedWorker({ interrupt: false });
    }
  }, WORKER_IDLE_CLEANUP_MS);
}

export function disposeCodexBridge(): void {
  void releaseSharedWorker({ interrupt: false });
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    if (sharedWorker) {
      void releaseSharedWorker({ interrupt: false });
    }
  });
}

async function generateSingleCodexAttempt(input: {
  readonly provider: NormalizedCodexProvider;
  readonly model: string;
  readonly options: readonly CodexModelOption[];
  readonly prompt: string;
  readonly projectOrGroup: ProjectLike | null;
  readonly config: IconGenConfig;
  readonly timeoutMs: number;
}): Promise<GeneratedIconResult> {
  const { provider, model, options, prompt, projectOrGroup, config, timeoutMs } = input;
  const targetEnvId = EnvironmentId.make(provider.environmentId);
  const modelOptions = options.length > 0 ? options : resolveCodexModelOptions(provider, model);
  const modelSelection: ModelSelection = {
    instanceId: ProviderInstanceId.make(provider.instanceId),
    model,
    options: modelOptions.map((opt) => ({ id: opt.id, value: opt.value })),
  };

  if (
    sharedWorker &&
    (sharedWorker.environmentId !== targetEnvId ||
      sharedWorker.instanceId !== provider.instanceId ||
      sharedWorker.model !== model)
  ) {
    await releaseSharedWorker({ interrupt: false });
  }

  const messageId = newMessageId();
  const nowIso = new Date().toISOString();
  const controller = new AbortController();

  let worker: SharedWorkerState | null = null;
  let threadId: ThreadId | null = null;
  let previousRunIds = new Set<string>();
  let previousMessageIds = new Set<string>();
  let unsubscribe: (() => void) | null = null;
  let overallTimer: ReturnType<typeof setTimeout> | null = null;
  let firstActivityTimer: ReturnType<typeof setTimeout> | null = null;
  let errorGraceTimer: ReturnType<typeof setTimeout> | null = null;
  let harvestGraceTimer: ReturnType<typeof setTimeout> | null = null;
  let completedNormally = false;
  let keepWorkerAlive = false;

  try {
    if (sharedWorker) {
      worker = sharedWorker;
      if (worker.idleTimer) {
        clearTimeout(worker.idleTimer);
        worker.idleTimer = null;
      }
      threadId = worker.threadId;
      const existingStateAtom = environmentThreadDetails.stateAtom({
        environmentId: targetEnvId,
        threadId,
      });
      const existingState = appAtomRegistry.get(existingStateAtom);
      const existingProjection = Option.getOrNull(existingState.data);
      if (existingState.status === "deleted") {
        await releaseSharedWorker({ interrupt: false });
        worker = null;
        threadId = null;
      } else {
        for (const run of existingProjection?.runs ?? []) {
          if (run.id) previousRunIds.add(run.id);
        }
        for (const msg of existingProjection?.messages ?? []) {
          if (msg.id) previousMessageIds.add(msg.id);
        }

        const followUpRes = await runAtomCommand(
          appAtomRegistry,
          threadEnvironment.startTurn,
          {
            environmentId: targetEnvId,
            input: {
              threadId,
              dispatchMode: "start",
              message: {
                messageId,
                role: "user",
                text: buildCodexIconPrompt(prompt),
                attachments: [],
              },
              modelSelection,
              runtimeMode: "full-access",
              interactionMode: "default",
              createdAt: nowIso,
            },
          },
          {
            label: "ai-icon-codex-turn",
            reportFailure: false,
            reportDefect: false,
          },
        );

        if (followUpRes._tag === "Failure") {
          await releaseSharedWorker({ interrupt: true });
          worker = null;
          threadId = null;
          previousRunIds = new Set();
          previousMessageIds = new Set();
        }
      }
    }

    if (!worker || !threadId) {
      const targetProjectId = await resolveTargetProjectId(targetEnvId, projectOrGroup);
      if (!targetProjectId) {
        throw new Error(
          `No active project available on environment "${provider.environmentLabel || targetEnvId}"`,
        );
      }

      threadId = newThreadId();
      registerInternalThreadId(threadId);
      inFlightCodexThreadIds.add(threadId);

      const startRes = await runAtomCommand(
        appAtomRegistry,
        threadEnvironment.startTurn,
        {
          environmentId: targetEnvId,
          input: {
            threadId,
            message: {
              messageId,
              role: "user",
              text: buildCodexIconPrompt(prompt),
              attachments: [],
            },
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            bootstrap: {
              createThread: {
                projectId: targetProjectId,
                title: WORKER_THREAD_TITLE,
                modelSelection,
                runtimeMode: "full-access",
                interactionMode: "default",
                branch: null,
                worktreePath: null,
                createdAt: nowIso,
              },
            },
            createdAt: nowIso,
          },
        },
        {
          label: "ai-icon-codex-start",
          reportFailure: false,
          reportDefect: false,
        },
      );

      if (startRes._tag === "Failure") {
        inFlightCodexThreadIds.delete(threadId);
        unregisterInternalThreadId(threadId);
        throw new Error(formatCommandFailure(startRes.cause));
      }

      worker = {
        environmentId: targetEnvId,
        instanceId: provider.instanceId,
        model,
        threadId,
        idleTimer: null,
      };
      sharedWorker = worker;
    }

    const activeThreadId = threadId;
    const stateAtom = environmentThreadDetails.stateAtom({
      environmentId: targetEnvId,
      threadId: activeThreadId,
    });

    const extractDataUrlFromProjection = async (proj: unknown, targetRunId: string | null) => {
      const hydratedItems = await hydrateOmittedToolItems(
        targetEnvId,
        activeThreadId,
        proj,
        targetRunId,
        controller.signal,
      );
      const candidates = extractImageCandidatesFromProjection(proj, {
        extractToolOutputImages: extractToolOutputImagesSafe,
        hydratedItems,
        runId: targetRunId,
        excludeMessageIds: previousMessageIds,
      });
      let lastErr: unknown = null;
      for (const candidate of candidates) {
        try {
          const url = await resolveCandidateToDataUrl(candidate, {
            environmentId: targetEnvId,
            threadId: activeThreadId,
            signal: controller.signal,
          });
          if (url) return { dataUrl: url, candidateCount: candidates.length, lastError: null };
        } catch (err) {
          lastErr = err;
        }
      }
      return { dataUrl: null, candidateCount: candidates.length, lastError: lastErr };
    };

    const { projection, runId, harvestedDataUrl } = await new Promise<{
      readonly projection: unknown;
      readonly runId: string | null;
      readonly harvestedDataUrl: string | null;
    }>((resolve, reject) => {
      let settled = false;
      let earlyDataUrl: string | null = null;
      let harvestInFlight = false;
      let latestProjection: unknown = null;
      let latestRunId: string | null = null;

      const clearTimers = () => {
        if (overallTimer) {
          clearTimeout(overallTimer);
          overallTimer = null;
        }
        if (firstActivityTimer) {
          clearTimeout(firstActivityTimer);
          firstActivityTimer = null;
        }
        if (errorGraceTimer) {
          clearTimeout(errorGraceTimer);
          errorGraceTimer = null;
        }
        if (harvestGraceTimer) {
          clearTimeout(harvestGraceTimer);
          harvestGraceTimer = null;
        }
      };

      const finish = (
        err: Error | null,
        resolved?: {
          readonly projection: unknown;
          readonly runId: string | null;
          readonly harvestedDataUrl: string | null;
        },
      ) => {
        if (settled) return;
        settled = true;
        clearTimers();
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        if (err) reject(err);
        else resolve(resolved!);
      };

      overallTimer = setTimeout(() => {
        if (earlyDataUrl) {
          finish(null, {
            projection: latestProjection,
            runId: latestRunId,
            harvestedDataUrl: earlyDataUrl,
          });
          return;
        }
        controller.abort();
        finish(
          new Error(`Codex image generation timed out after ${Math.round(timeoutMs / 1000)}s`),
        );
      }, timeoutMs);

      if (timeoutMs > FIRST_ACTIVITY_TIMEOUT_MS) {
        firstActivityTimer = setTimeout(() => {
          firstActivityTimer = null;
          if (settled || earlyDataUrl) return;
          controller.abort();
          finish(
            new Error(
              `Codex stream stalled before first response (${Math.round(FIRST_ACTIVITY_TIMEOUT_MS / 1000)}s)`,
            ),
          );
        }, FIRST_ACTIVITY_TIMEOUT_MS);
      }

      const inspectState = (state: EnvironmentThreadState) => {
        if (settled) return;
        if (state.status === "deleted") {
          if (earlyDataUrl) {
            finish(null, {
              projection: latestProjection,
              runId: latestRunId,
              harvestedDataUrl: earlyDataUrl,
            });
            return;
          }
          finish(new Error("Codex icon generation thread was deleted unexpectedly"));
          return;
        }

        const currProjection = Option.getOrNull(state.data);
        if (currProjection) {
          latestProjection = currProjection;
        }
        const terminal = isProjectionTerminal(currProjection, {
          expectedUserMessageId: messageId,
          previousRunIds,
          excludeMessageIds: previousMessageIds,
        });
        if (terminal.runId) {
          latestRunId = terminal.runId;
        }
        if (
          firstActivityTimer &&
          currProjection &&
          hasModelActivityInRun(currProjection, {
            runId: terminal.runId,
            previousRunIds,
            excludeMessageIds: previousMessageIds,
          })
        ) {
          clearTimeout(firstActivityTimer);
          firstActivityTimer = null;
        }
        if (terminal.done) {
          if (terminal.failed) {
            if (earlyDataUrl) {
              finish(null, {
                projection: currProjection,
                runId: terminal.runId,
                harvestedDataUrl: earlyDataUrl,
              });
            } else {
              finish(new Error(terminal.errorMessage || "Codex image generation failed"));
            }
          } else {
            completedNormally = true;
            finish(null, {
              projection: currProjection,
              runId: terminal.runId,
              harvestedDataUrl: earlyDataUrl,
            });
          }
          return;
        }

        if (
          !earlyDataUrl &&
          !harvestInFlight &&
          currProjection &&
          hasCompletedImageToolItem(currProjection, {
            runId: terminal.runId,
            extractToolOutputImages: extractToolOutputImagesSafe,
          })
        ) {
          harvestInFlight = true;
          const snapProj = currProjection;
          const snapRunId = terminal.runId;
          void extractDataUrlFromProjection(snapProj, snapRunId)
            .then((res) => {
              if (settled || !res.dataUrl) return;
              earlyDataUrl = res.dataUrl;
              if (!harvestGraceTimer) {
                harvestGraceTimer = setTimeout(() => {
                  finish(null, {
                    projection: latestProjection ?? snapProj,
                    runId: latestRunId ?? snapRunId,
                    harvestedDataUrl: earlyDataUrl,
                  });
                }, HARVEST_FINISH_GRACE_MS);
              }
            })
            .catch(() => {
              // Fall through to terminal extraction.
            })
            .finally(() => {
              harvestInFlight = false;
            });
        }

        const atomErr = Option.getOrNull(state.error);
        if (atomErr) {
          if (!errorGraceTimer) {
            errorGraceTimer = setTimeout(() => {
              if (earlyDataUrl) {
                finish(null, {
                  projection: latestProjection,
                  runId: latestRunId,
                  harvestedDataUrl: earlyDataUrl,
                });
                return;
              }
              finish(new Error(String(atomErr)));
            }, TRANSIENT_ERROR_GRACE_MS);
          }
        } else if (errorGraceTimer) {
          clearTimeout(errorGraceTimer);
          errorGraceTimer = null;
        }
      };

      unsubscribe = appAtomRegistry.subscribe(stateAtom, inspectState, { immediate: true });
    });

    let rawDataUrl = harvestedDataUrl;
    if (!rawDataUrl) {
      const extracted = await extractDataUrlFromProjection(projection, runId);
      if (extracted.candidateCount === 0) {
        throw new Error("Codex completed without returning a generated image");
      }
      if (!extracted.dataUrl) {
        throw extracted.lastError instanceof Error
          ? extracted.lastError
          : new Error("Failed to read generated image from Codex");
      }
      rawDataUrl = extracted.dataUrl;
    }

    const normalized = await normalizeIconDataUrl(rawDataUrl, config.iconSize || 256);
    const mimeMatch = /^data:([^;,]+)[;,]/i.exec(normalized);
    keepWorkerAlive = completedNormally;
    return {
      dataUrl: normalized,
      mimeType: mimeMatch?.[1] ?? "image/png",
      model,
      environmentId: targetEnvId,
    };
  } finally {
    controller.abort();
    if (overallTimer) clearTimeout(overallTimer);
    if (firstActivityTimer) clearTimeout(firstActivityTimer);
    if (errorGraceTimer) clearTimeout(errorGraceTimer);
    if (harvestGraceTimer) clearTimeout(harvestGraceTimer);
    if (unsubscribe) unsubscribe();
    if (worker) {
      if (keepWorkerAlive && sharedWorker === worker) {
        scheduleWorkerIdleCleanup(worker);
      } else if (sharedWorker === worker) {
        await releaseSharedWorker({ interrupt: !completedNormally });
      }
    }
  }
}

export async function generateIconViaCodex(input: {
  readonly prompt: string;
  readonly projectOrGroup?: ProjectLike | null;
  readonly config?: IconGenConfig;
  readonly timeoutMs?: number;
}): Promise<GeneratedIconResult> {
  const { prompt, projectOrGroup = null, config = getConfig(), timeoutMs = 120_000 } = input;
  const status = getCodexStatus(config, projectOrGroup?.environmentId ?? null);
  const candidates = status.candidates ?? [];
  if (candidates.length === 0) {
    throw new Error("No ready Codex provider available");
  }

  const primaryCandidate = candidates[0]!;
  const fallbackCandidates = candidates.slice(1, 3);
  const primaryLabel =
    primaryCandidate.provider.environmentLabel || primaryCandidate.provider.environmentId;
  const errors: string[] = [];
  let shouldFailover = false;

  for (let attempt = 1; attempt <= MAX_PRIMARY_ATTEMPTS; attempt += 1) {
    if (attempt > 1) {
      await sleep(SINGLE_CANDIDATE_RETRY_DELAY_MS);
    }
    try {
      return await generateSingleCodexAttempt({
        provider: primaryCandidate.provider,
        model: primaryCandidate.model,
        options: primaryCandidate.options,
        prompt,
        projectOrGroup,
        config,
        timeoutMs,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const suffix = attempt > 1 ? ` (attempt ${attempt})` : "";
      errors.push(`${primaryLabel}${suffix}: ${msg}`);

      if (isHardProviderFailoverError(msg)) {
        shouldFailover = true;
        break;
      }
    }
  }

  const rescueCandidates = shouldFailover ? fallbackCandidates : fallbackCandidates.slice(0, 1);
  for (const fallback of rescueCandidates) {
    try {
      return await generateSingleCodexAttempt({
        provider: fallback.provider,
        model: fallback.model,
        options: fallback.options,
        prompt,
        projectOrGroup,
        config,
        timeoutMs,
      });
    } catch (fallbackErr) {
      const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      const fbLabel = fallback.provider.environmentLabel || fallback.provider.environmentId;
      errors.push(`${fbLabel}: ${fbMsg}`);
    }
  }

  throw new Error(errors.join(" | "));
}

/**
 * Sweeps and deletes leftover internal icon-generation threads from previous crashes or reloads.
 */
export async function sweepOrphanedInternalThreads(
  options: { readonly staleRunningMs?: number } = {},
): Promise<number> {
  const { staleRunningMs = 180_000 } = options;
  const shells = appAtomRegistry.get(environmentThreadShells.threadShellsAtom);
  const orphans = findOrphanedInternalThreads(shells, {
    prefix: INTERNAL_THREAD_TITLE_PREFIX,
    isActiveThreadId: (id) => inFlightCodexThreadIds.has(id),
    staleRunningMs,
  });

  let sweptCount = 0;
  const presentations = appAtomRegistry.get(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  for (const orphan of orphans) {
    if (sweepingThreadIds.has(orphan.threadId)) continue;
    const envId = EnvironmentId.make(orphan.environmentId);
    const phase = presentations.get(envId)?.connection.phase;
    if (phase && phase !== "connected") continue;
    const prevAttempts = sweepAttemptsByThreadId.get(orphan.threadId) ?? 0;
    if (prevAttempts >= MAX_SWEEP_ATTEMPTS_PER_THREAD) continue;

    sweepingThreadIds.add(orphan.threadId);
    sweepAttemptsByThreadId.set(orphan.threadId, prevAttempts + 1);
    try {
      const res = await cleanupInternalThread(envId, ThreadId.make(orphan.threadId), {
        interrupt: orphan.needsInterrupt,
      });
      if (res.deleted || res.archived) {
        sweptCount += 1;
      }
    } finally {
      sweepingThreadIds.delete(orphan.threadId);
    }
  }
  return sweptCount;
}

export function subscribeThreadShellsForSweep(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timer = null;
    void sweepOrphanedInternalThreads();
  }, 1200);

  const scheduleSweep = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void sweepOrphanedInternalThreads();
    }, 1500);
  };

  const unsub = appAtomRegistry.subscribe(environmentThreadShells.threadShellsAtom, scheduleSweep);
  return () => {
    unsub();
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}
