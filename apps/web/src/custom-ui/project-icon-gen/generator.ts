/**
 * Orchestration, concurrency queue, snapshot deduplication, and batch/manual icon generation.
 */

import type { NormalizedCodexProvider, RankedCodexCandidate } from "./codexExtract";
import {
  extractFolderName,
  getConfig,
  hasUsableConfig,
  renderPromptTemplate,
  type IconGenConfig,
} from "./config";
import { getIconGenCopy } from "./i18n";
import { generateIconImage, type FetchLike, type GeneratedIconResult } from "./imageProviders";
import { isProjectIconSynced } from "./serverSyncHelpers";
import {
  buildProjectIconKey,
  clearAllProjectIcons,
  collectProjectTargets,
  consumeProjectCreatedMark,
  deleteProjectIcon,
  getAllStoredIcons,
  getLatestProjects,
  hasRepoFavicon,
  isEnhancementsEnabled,
  isProjectSeen,
  lookupProjectIcon,
  markEnvironmentHydrated,
  markProjectIconSynced,
  markProjectsSeen,
  saveProjectIcon,
  setProjectStatus,
  type IconStoreSnapshot,
  type ProjectIconTarget,
  type ProjectLike,
  type StoredProjectIcon,
} from "./store";

export interface CodexStatusSummary {
  readonly available: boolean;
  readonly providers: readonly NormalizedCodexProvider[];
  readonly selected: RankedCodexCandidate | null;
  readonly candidates?: readonly RankedCodexCandidate[];
}

export interface IconGenToastPayload {
  readonly type: "success" | "error" | "warning" | "info";
  readonly title: string;
  readonly description?: string;
}

export type CodexImageGeneratorFn = (input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly projectOrGroup: ProjectLike | null;
}) => Promise<GeneratedIconResult>;

export type CodexStatusReaderFn = (
  config: IconGenConfig,
  preferredEnvironmentId?: string | null,
) => CodexStatusSummary;

export interface ServerIconSyncResult {
  readonly ok: boolean;
  readonly faviconPath?: string | undefined;
  readonly skipped?: boolean | undefined;
  readonly error?: string | undefined;
}

export type ServerIconSyncFn = (input: {
  readonly target: ProjectIconTarget;
  readonly dataUrl: string;
}) => Promise<ServerIconSyncResult>;

export type ServerIconClearFn = (target: ProjectIconTarget) => Promise<void>;

export interface GenerateIconOutcome {
  readonly ok: boolean;
  readonly reason?: string;
  readonly error?: string;
  readonly dataUrl?: string;
  readonly keys?: readonly string[];
  readonly syncedToServer?: boolean | undefined;
  readonly syncError?: string | undefined;
}

const MAX_HTTP_CONCURRENCY = 2;
const MAX_CODEX_CONCURRENCY = 1;
const FRESH_PROJECT_WINDOW_MS = 120_000;

interface LaneState {
  readonly limit: number;
  active: number;
  readonly queue: Array<() => void>;
}

const lanes: Record<"codex" | "http", LaneState> = {
  codex: { limit: MAX_CODEX_CONCURRENCY, active: 0, queue: [] },
  http: { limit: MAX_HTTP_CONCURRENCY, active: 0, queue: [] },
};

const inFlightByKey = new Map<string, Promise<GenerateIconOutcome>>();
let toastHandler: ((payload: IconGenToastPayload) => void) | null = null;
let codexImageGenerator: CodexImageGeneratorFn | null = null;
let codexStatusReader: CodexStatusReaderFn | null = null;
let serverIconSync: ServerIconSyncFn | null = null;
let serverIconClear: ServerIconClearFn | null = null;

export function registerToastHandler(fn: ((payload: IconGenToastPayload) => void) | null): void {
  toastHandler = typeof fn === "function" ? fn : null;
}

export function registerCodexImageGenerator(fn: CodexImageGeneratorFn | null): void {
  codexImageGenerator = typeof fn === "function" ? fn : null;
}

export function registerCodexStatusReader(fn: CodexStatusReaderFn | null): void {
  codexStatusReader = typeof fn === "function" ? fn : null;
}

export function registerServerIconSync(fn: ServerIconSyncFn | null): void {
  serverIconSync = typeof fn === "function" ? fn : null;
}

export function registerServerIconClear(fn: ServerIconClearFn | null): void {
  serverIconClear = typeof fn === "function" ? fn : null;
}

export function getCodexStatus(
  config: IconGenConfig = getConfig(),
  preferredEnvironmentId: string | null = null,
): CodexStatusSummary {
  if (!codexStatusReader) {
    return { available: false, providers: [], selected: null };
  }
  try {
    return (
      codexStatusReader(config, preferredEnvironmentId) ?? {
        available: false,
        providers: [],
        selected: null,
      }
    );
  } catch {
    return { available: false, providers: [], selected: null };
  }
}

function emitToast(payload: IconGenToastPayload): void {
  if (!toastHandler) return;
  try {
    toastHandler(payload);
  } catch {
    // Ignore toast errors.
  }
}

function enqueueTask<T>(laneName: "codex" | "http", run: () => Promise<T>): Promise<T> {
  const lane = lanes[laneName];
  return new Promise<T>((resolve, reject) => {
    const execute = async () => {
      lane.active += 1;
      try {
        resolve(await run());
      } catch (err) {
        reject(err);
      } finally {
        lane.active -= 1;
        const next = lane.queue.shift();
        if (next) next();
      }
    };

    if (lane.active < lane.limit) {
      void execute();
    } else {
      lane.queue.push(() => {
        void execute();
      });
    }
  });
}

function hasConfiguredCredentials(
  config: IconGenConfig,
  preferredEnvironmentId: string | null = null,
): boolean {
  if (config.protocol === "codex-openai") {
    return Boolean(codexImageGenerator && getCodexStatus(config, preferredEnvironmentId).available);
  }
  return Boolean(
    config.apiKey.trim().length > 0 &&
    config.baseUrl.trim().length > 0 &&
    config.model.trim().length > 0,
  );
}

export function isEligibleProject(project: ProjectLike | null | undefined): project is ProjectLike {
  if (!project || typeof project !== "object") return false;
  if (project.isScratch === true) return false;
  if (project.deletedAt != null) return false;
  if (project.archivedAt != null) return false;
  if (typeof project.environmentId !== "string" || !project.environmentId.trim()) return false;
  if (typeof project.workspaceRoot !== "string" || !project.workspaceRoot.trim()) return false;
  return true;
}

export function shouldAutoGenerateForProject(
  project: ProjectLike | null | undefined,
  config: IconGenConfig = getConfig(),
): boolean {
  if (!isEnhancementsEnabled()) return false;
  if (!config.enabled || !config.autoGenerateOnCreate) return false;
  if (!isEligibleProject(project)) return false;
  const codexAvailable =
    config.protocol === "codex-openai"
      ? Boolean(
          codexImageGenerator && getCodexStatus(config, project.environmentId ?? null).available,
        )
      : false;
  if (!hasUsableConfig(config, { codexAvailable })) return false;
  if (project.projectIcon) return false;
  if (lookupProjectIcon(project)) return false;
  if (!config.overwriteRepoFavicon && (project.faviconPath || hasRepoFavicon(project))) {
    return false;
  }
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runImageBackend(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly projectOrGroup: ProjectLike | null;
  readonly fetchImpl?: FetchLike | undefined;
}): Promise<GeneratedIconResult> {
  if (input.config.protocol === "codex-openai") {
    if (!codexImageGenerator) {
      throw new Error("Codex image generator bridge is not ready");
    }
    return codexImageGenerator({
      config: input.config,
      prompt: input.prompt,
      projectOrGroup: input.projectOrGroup,
    });
  }
  return generateIconImage({
    config: input.config,
    prompt: input.prompt,
    fetchImpl: input.fetchImpl,
  });
}

async function syncTargetsToServer(
  targets: readonly ProjectIconTarget[],
  dataUrl: string,
  options: { readonly source: "manual" | "auto"; readonly overwriteRepoFavicon: boolean },
): Promise<{
  readonly syncedCount: number;
  readonly attemptedCount: number;
  readonly errors: readonly string[];
}> {
  if (!serverIconSync) {
    return { syncedCount: 0, attemptedCount: 0, errors: [] };
  }
  let syncedCount = 0;
  let attemptedCount = 0;
  const errors: string[] = [];

  for (const target of targets) {
    const canSync =
      options.source === "manual" ||
      options.overwriteRepoFavicon ||
      !hasRepoFavicon(target.project);
    if (!canSync) continue;
    attemptedCount += 1;
    try {
      const res = await serverIconSync({ target, dataUrl });
      if (res.ok && res.faviconPath) {
        await markProjectIconSynced(target.key, res.faviconPath);
        syncedCount += 1;
      } else {
        errors.push(res.error || "Server sync failed");
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { syncedCount, attemptedCount, errors };
}

export async function generateProjectIcon(
  projectOrGroup: ProjectLike,
  options: {
    readonly source?: "manual" | "auto" | undefined;
    readonly locale?: string | undefined;
    readonly silent?: boolean | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly configOverride?: Partial<IconGenConfig> | undefined;
  } = {},
): Promise<GenerateIconOutcome> {
  const { source = "manual", locale = "en", silent = false, fetchImpl, configOverride } = options;
  const copy = getIconGenCopy(locale);
  const config: IconGenConfig = configOverride
    ? { ...getConfig(), ...configOverride }
    : getConfig();
  const targets = collectProjectTargets(projectOrGroup);
  if (targets.length === 0) {
    return { ok: false, reason: "no-target" };
  }

  const primaryTarget = targets[0]!;
  const preferredEnvId = primaryTarget.environmentId ?? projectOrGroup.environmentId ?? null;
  if (!hasConfiguredCredentials(config, preferredEnvId)) {
    if (source === "manual" && !silent) {
      const isCodex = config.protocol === "codex-openai";
      emitToast({
        type: "warning",
        title: isCodex ? copy.toastNoCodexTitle : copy.toastNoConfigTitle,
        description: isCodex ? copy.toastNoCodexDesc : copy.toastNoConfigDesc,
      });
    }
    return { ok: false, reason: "missing-config" };
  }

  const primaryKey = primaryTarget.key;
  const existingFlight = inFlightByKey.get(primaryKey);
  if (existingFlight) {
    return existingFlight;
  }

  const projectName =
    projectOrGroup.displayName ||
    projectOrGroup.title ||
    primaryTarget.title ||
    extractFolderName(primaryTarget.workspaceRoot) ||
    "project";
  const workspaceRoot = primaryTarget.workspaceRoot || projectOrGroup.workspaceRoot || "";
  const folderName = extractFolderName(workspaceRoot) || projectName;

  const laneName = config.protocol === "codex-openai" ? "codex" : "http";
  const promise = enqueueTask<GenerateIconOutcome>(laneName, async () => {
    setProjectStatus(targets, { state: "generating" });
    try {
      const prompt = renderPromptTemplate(config.promptTemplate, {
        name: projectName,
        folder: folderName,
        workspaceRoot,
      });
      const result = await runImageBackend({
        config,
        prompt,
        projectOrGroup,
        fetchImpl,
      });
      await saveProjectIcon(targets, {
        dataUrl: result.dataUrl,
        source,
        protocol: config.protocol,
        model: result.model || config.model,
        title: projectName,
      });

      let syncSummary: {
        readonly syncedCount: number;
        readonly attemptedCount: number;
        readonly errors: readonly string[];
      } = { syncedCount: 0, attemptedCount: 0, errors: [] };

      if (config.syncToServer && getConfig().syncToServer && serverIconSync) {
        syncSummary = await syncTargetsToServer(targets, result.dataUrl, {
          source,
          overwriteRepoFavicon: config.overwriteRepoFavicon,
        });
      }

      const syncedToServer = syncSummary.attemptedCount > 0 && syncSummary.errors.length === 0;
      const syncError = syncSummary.errors[0];

      if (!silent) {
        if (syncError) {
          emitToast({
            type: "warning",
            title: copy.toastSuccessTitle(projectName),
            description: copy.toastSyncWarnDesc(syncError),
          });
        } else {
          emitToast({
            type: "success",
            title: copy.toastSuccessTitle(projectName),
          });
        }
      }
      return {
        ok: true,
        dataUrl: result.dataUrl,
        keys: targets.map((t) => t.key),
        syncedToServer,
        ...(syncError ? { syncError } : {}),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[project-icon-gen] Icon generation failed", {
        projectName,
        protocol: config.protocol,
        error: message,
      });
      setProjectStatus(targets, { state: "error", error: message });
      if (!silent) {
        emitToast({
          type: "error",
          title: copy.toastErrorTitle(projectName),
          description: message,
        });
      }
      return { ok: false, reason: "error", error: message };
    } finally {
      for (const target of targets) {
        inFlightByKey.delete(target.key);
      }
    }
  });

  for (const target of targets) {
    inFlightByKey.set(target.key, promise);
  }
  return promise;
}

function parseTimestampMs(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  if (value && typeof value === "object" && "epochMillis" in value) {
    const ms = (value as { epochMillis?: unknown }).epochMillis;
    if (typeof ms === "number") return ms;
  }
  return Number.NaN;
}

export async function handleProjectsSnapshot(
  projects: ReadonlyArray<ProjectLike>,
  options: {
    readonly now?: number | undefined;
    readonly repoFaviconDelayMs?: number | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly locale?: string | undefined;
  } = {},
): Promise<GenerateIconOutcome[]> {
  if (!Array.isArray(projects) || projects.length === 0) {
    return [];
  }

  const { now = Date.now(), repoFaviconDelayMs = 1200, fetchImpl, locale = "en" } = options;
  const config = getConfig();
  const seenKeysToPersist: string[] = [];
  const candidates: Array<{ readonly project: ProjectLike; readonly key: string }> = [];
  const envIds = new Set<string>();

  for (const project of projects) {
    if (!isEligibleProject(project)) continue;
    if (project.environmentId) envIds.add(project.environmentId);
    const key = buildProjectIconKey(project);
    if (!key) continue;

    const wasMarkedCreated = consumeProjectCreatedMark(project, now);
    const createdAtMs = parseTimestampMs(project.createdAt);
    const isFresh =
      Number.isFinite(createdAtMs) &&
      now - createdAtMs <= FRESH_PROJECT_WINDOW_MS &&
      now - createdAtMs >= -30_000;
    const alreadySeen = isProjectSeen(key);

    if (!alreadySeen) {
      seenKeysToPersist.push(key);
    }

    if (wasMarkedCreated || (!alreadySeen && isFresh)) {
      candidates.push({ project, key });
    }
  }

  if (seenKeysToPersist.length > 0) {
    markProjectsSeen(seenKeysToPersist);
  }
  for (const envId of envIds) {
    markEnvironmentHydrated(envId);
  }

  const codexAvailable =
    config.protocol === "codex-openai"
      ? Boolean(codexImageGenerator && getCodexStatus(config).available)
      : false;

  if (
    candidates.length === 0 ||
    !isEnhancementsEnabled() ||
    !config.enabled ||
    !config.autoGenerateOnCreate ||
    !hasUsableConfig(config, { codexAvailable })
  ) {
    return [];
  }

  const jobs = candidates.map(async ({ project, key }): Promise<GenerateIconOutcome> => {
    const currentConfig = getConfig();
    if (!currentConfig.overwriteRepoFavicon && repoFaviconDelayMs > 0) {
      await sleep(repoFaviconDelayMs);
    }
    const latestMatch =
      getLatestProjects().find((item) => buildProjectIconKey(item) === key) ?? project;
    if (!shouldAutoGenerateForProject(latestMatch, getConfig())) {
      return { ok: false, reason: "skipped" };
    }
    return generateProjectIcon(latestMatch, {
      source: "auto",
      locale,
      silent: true,
      fetchImpl,
    });
  });

  return Promise.all(jobs);
}

export function getMissingIconProjects(
  projects: ReadonlyArray<ProjectLike>,
  config: IconGenConfig = getConfig(),
  snapshot?: IconStoreSnapshot,
): ProjectLike[] {
  if (!Array.isArray(projects)) return [];
  const uniqueByKey = new Map<string, ProjectLike>();
  for (const project of projects) {
    if (!isEligibleProject(project)) continue;
    if (project.projectIcon) continue;
    if (lookupProjectIcon(project, [], snapshot)) continue;
    if (!config.overwriteRepoFavicon && (project.faviconPath || hasRepoFavicon(project))) {
      continue;
    }
    const key = buildProjectIconKey(project);
    if (!key || uniqueByKey.has(key)) continue;
    uniqueByKey.set(key, project);
  }
  return Array.from(uniqueByKey.values());
}

export async function generateMissingProjectIcons(
  projects: ReadonlyArray<ProjectLike>,
  options: {
    readonly locale?: string | undefined;
    readonly onProgress?:
      | ((progress: {
          readonly completed: number;
          readonly total: number;
          readonly succeeded: number;
          readonly failed: number;
        }) => void)
      | undefined;
    readonly fetchImpl?: FetchLike | undefined;
  } = {},
): Promise<{
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly reason?: string;
  readonly failures?: ReadonlyArray<{ readonly name: string; readonly error: string }>;
}> {
  const { locale = "en", onProgress, fetchImpl } = options;
  const copy = getIconGenCopy(locale);
  const config = getConfig();
  if (!hasConfiguredCredentials(config)) {
    const isCodex = config.protocol === "codex-openai";
    emitToast({
      type: "warning",
      title: isCodex ? copy.toastNoCodexTitle : copy.toastNoConfigTitle,
      description: isCodex ? copy.toastNoCodexDesc : copy.toastNoConfigDesc,
    });
    return { total: 0, succeeded: 0, failed: 0, reason: "missing-config" };
  }

  const missing = getMissingIconProjects(projects, config);
  const total = missing.length;
  if (total === 0) {
    emitToast({
      type: "info",
      title: copy.batchNone,
    });
    return { total: 0, succeeded: 0, failed: 0 };
  }

  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  const failures: Array<{ readonly name: string; readonly error: string }> = [];
  onProgress?.({ completed, total, succeeded, failed });

  await Promise.all(
    missing.map(async (project) => {
      const res = await generateProjectIcon(project, {
        source: "manual",
        locale,
        silent: true,
        fetchImpl,
      });
      completed += 1;
      if (res.ok) {
        succeeded += 1;
      } else {
        failed += 1;
        const name = project.title || extractFolderName(project.workspaceRoot) || "project";
        failures.push({ name, error: res.error || res.reason || "unknown" });
      }
      onProgress?.({ completed, total, succeeded, failed });
    }),
  );

  emitToast({
    type: failed > 0 ? "warning" : "success",
    title: copy.batchDone(succeeded, failed),
    ...(failures.length > 0 ? { description: copy.batchErrorSummary(failures) } : {}),
  });
  return { total, succeeded, failed, failures };
}

export async function testGenerateIcon(
  sampleName = "your-code",
  options: {
    readonly configOverride?: Partial<IconGenConfig> | undefined;
    readonly fetchImpl?: FetchLike | undefined;
    readonly projectOrGroup?: ProjectLike | null | undefined;
  } = {},
): Promise<{ readonly dataUrl: string; readonly mimeType: string; readonly elapsedMs: number }> {
  const { configOverride, fetchImpl, projectOrGroup = null } = options;
  const config: IconGenConfig = configOverride
    ? { ...getConfig(), ...configOverride }
    : getConfig();
  const startedAt = Date.now();
  const prompt = renderPromptTemplate(config.promptTemplate, {
    name: sampleName,
    folder: sampleName,
  });
  const result = await runImageBackend({
    config,
    prompt,
    projectOrGroup,
    fetchImpl,
  });
  return {
    dataUrl: result.dataUrl,
    mimeType: result.mimeType,
    elapsedMs: Math.max(1, Date.now() - startedAt),
  };
}

export function getUnsyncedIconEntries(
  projects: ReadonlyArray<ProjectLike>,
  config: IconGenConfig = getConfig(),
  snapshot?: IconStoreSnapshot,
): Array<{ readonly project: ProjectLike; readonly record: StoredProjectIcon }> {
  if (!Array.isArray(projects)) return [];
  const uniqueByKey = new Map<
    string,
    { readonly project: ProjectLike; readonly record: StoredProjectIcon }
  >();
  for (const project of projects) {
    if (!isEligibleProject(project)) continue;
    if (project.projectIcon) continue;
    const record = lookupProjectIcon(project, [], snapshot);
    if (!record?.dataUrl) continue;
    if (record.source !== "manual" && !config.overwriteRepoFavicon && hasRepoFavicon(project)) {
      continue;
    }
    if (isProjectIconSynced(record, project)) continue;
    const key = buildProjectIconKey(project);
    if (!key || uniqueByKey.has(key)) continue;
    uniqueByKey.set(key, { project, record });
  }
  return Array.from(uniqueByKey.values());
}

export async function syncStoredProjectIcons(
  projects: ReadonlyArray<ProjectLike>,
  options: {
    readonly locale?: string | undefined;
    readonly onProgress?:
      | ((progress: {
          readonly completed: number;
          readonly total: number;
          readonly succeeded: number;
          readonly failed: number;
        }) => void)
      | undefined;
  } = {},
): Promise<{
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly reason?: string;
  readonly failures?: ReadonlyArray<{ readonly name: string; readonly error: string }>;
}> {
  const { locale = "en", onProgress } = options;
  const copy = getIconGenCopy(locale);
  if (!serverIconSync) {
    return { total: 0, succeeded: 0, failed: 0, reason: "bridge-unavailable" };
  }

  const entries = getUnsyncedIconEntries(projects, getConfig());
  const total = entries.length;
  if (total === 0) {
    emitToast({
      type: "info",
      title: copy.syncNone,
    });
    return { total: 0, succeeded: 0, failed: 0 };
  }

  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  const failures: Array<{ readonly name: string; readonly error: string }> = [];
  onProgress?.({ completed, total, succeeded, failed });

  for (const { project, record } of entries) {
    const targets = collectProjectTargets(project);
    const primaryTarget = targets[0];
    const name = project.title || extractFolderName(project.workspaceRoot) || "project";
    if (!primaryTarget) {
      completed += 1;
      failed += 1;
      failures.push({ name, error: "no-target" });
      onProgress?.({ completed, total, succeeded, failed });
      continue;
    }

    const summary = await syncTargetsToServer([primaryTarget], record.dataUrl, {
      source: "manual",
      overwriteRepoFavicon: true,
    });
    completed += 1;
    if (summary.errors.length === 0 && summary.syncedCount > 0) {
      succeeded += 1;
    } else {
      failed += 1;
      failures.push({ name, error: summary.errors[0] || "sync-failed" });
    }
    onProgress?.({ completed, total, succeeded, failed });
  }

  emitToast({
    type: failed > 0 ? "warning" : "success",
    title: copy.syncDone(succeeded, failed),
    ...(failures.length > 0 ? { description: copy.batchErrorSummary(failures) } : {}),
  });
  return { total, succeeded, failed, failures };
}

export async function syncSingleStoredIcon(
  item: StoredProjectIcon,
  projects: ReadonlyArray<ProjectLike>,
  options: { readonly locale?: string | undefined } = {},
): Promise<ServerIconSyncResult> {
  const { locale = "en" } = options;
  const copy = getIconGenCopy(locale);
  if (!serverIconSync) {
    return { ok: false, error: "Server sync bridge is not ready" };
  }

  const matched =
    projects.find(
      (p) =>
        (item.environmentId &&
          item.projectId &&
          p.environmentId === item.environmentId &&
          p.id === item.projectId) ||
        buildProjectIconKey(p) === item.key,
    ) ?? null;

  const target: ProjectIconTarget = matched
    ? (collectProjectTargets(matched)[0] ?? {
        key: item.key,
        projectId: item.projectId,
        environmentId: item.environmentId,
        workspaceRoot: item.workspaceRoot,
        title: item.title,
        project: matched,
      })
    : {
        key: item.key,
        projectId: item.projectId,
        environmentId: item.environmentId,
        workspaceRoot: item.workspaceRoot,
        title: item.title,
        project: {
          id: item.projectId,
          environmentId: item.environmentId,
          workspaceRoot: item.workspaceRoot,
          title: item.title,
        },
      };

  const name = target.title || extractFolderName(target.workspaceRoot) || item.key;
  const summary = await syncTargetsToServer([target], item.dataUrl, {
    source: "manual",
    overwriteRepoFavicon: true,
  });

  if (summary.errors.length === 0 && summary.syncedCount > 0) {
    emitToast({
      type: "success",
      title: copy.toastSyncSuccessTitle(name),
    });
    return { ok: true };
  }

  const error = summary.errors[0] || "Server sync failed";
  emitToast({
    type: "error",
    title: copy.toastSyncErrorTitle(name),
    description: error,
  });
  return { ok: false, error };
}

export async function removeProjectIcon(
  targets: ProjectLike | ReadonlyArray<string | ProjectIconTarget> | null | undefined,
  liveProjects: ReadonlyArray<ProjectLike> = [],
): Promise<void> {
  if (!targets) return;
  const storedByKey = new Map(getAllStoredIcons().map((item) => [item.key, item]));
  const rawList: Array<string | ProjectIconTarget> = Array.isArray(targets)
    ? [...targets]
    : collectProjectTargets(targets as ProjectLike);

  const resolvedTargets: ProjectIconTarget[] = [];
  for (const entry of rawList) {
    if (typeof entry !== "string") {
      resolvedTargets.push(entry);
      continue;
    }
    const stored = storedByKey.get(entry);
    const live = liveProjects.find((p) => buildProjectIconKey(p) === entry) ?? null;
    resolvedTargets.push({
      key: entry,
      projectId: live?.id ?? stored?.projectId ?? null,
      environmentId: live?.environmentId ?? stored?.environmentId ?? null,
      workspaceRoot: live?.workspaceRoot ?? stored?.workspaceRoot ?? null,
      title: live?.displayName || live?.title || stored?.title || "",
      project: live ?? {
        id: stored?.projectId ?? null,
        environmentId: stored?.environmentId ?? null,
        workspaceRoot: stored?.workspaceRoot ?? null,
        title: stored?.title ?? "",
      },
    });
  }

  await deleteProjectIcon(rawList);
  if (serverIconClear && resolvedTargets.length > 0) {
    await Promise.allSettled(resolvedTargets.map((target) => serverIconClear!(target)));
  }
}

export async function removeAllProjectIcons(
  liveProjects: ReadonlyArray<ProjectLike> = [],
): Promise<void> {
  const byKey = new Map<string, ProjectIconTarget>();
  for (const item of getAllStoredIcons()) {
    const live = liveProjects.find((p) => buildProjectIconKey(p) === item.key) ?? null;
    byKey.set(item.key, {
      key: item.key,
      projectId: live?.id ?? item.projectId,
      environmentId: live?.environmentId ?? item.environmentId,
      workspaceRoot: live?.workspaceRoot ?? item.workspaceRoot,
      title: live?.displayName || live?.title || item.title,
      project: live ?? {
        id: item.projectId,
        environmentId: item.environmentId,
        workspaceRoot: item.workspaceRoot,
        title: item.title,
      },
    });
  }
  for (const proj of liveProjects) {
    const key = buildProjectIconKey(proj);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      key,
      projectId: proj.id ?? null,
      environmentId: proj.environmentId ?? null,
      workspaceRoot: proj.workspaceRoot ?? null,
      title: proj.displayName || proj.title || "",
      project: proj,
    });
  }

  await clearAllProjectIcons();
  if (serverIconClear && byKey.size > 0) {
    await Promise.allSettled(Array.from(byKey.values(), (target) => serverIconClear!(target)));
  }
}

export function resetGeneratorForTests(): void {
  for (const lane of Object.values(lanes)) {
    lane.queue.length = 0;
    lane.active = 0;
  }
  inFlightByKey.clear();
  toastHandler = null;
  codexImageGenerator = null;
  codexStatusReader = null;
  serverIconSync = null;
  serverIconClear = null;
}
