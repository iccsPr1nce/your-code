/**
 * T3 runtime bridge for persisting AI-generated project icons on local and remote
 * environments (`<dirname(scratchWorkspaceRoot)>/your-code-icons/yc-icon-*.png`) and
 * updating server `faviconPath` so official mobile T3 Code clients render the same icons.
 * Imported ONLY by `ProjectIconWatcher.tsx` to keep the chunk graph strictly acyclic.
 */

import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { refreshProjectFaviconUrl } from "~/state/assets";
import { filesystemEnvironment } from "~/state/filesystem";
import { environmentProjects, projectEnvironment } from "~/state/projects";
import { terminalEnvironment } from "~/state/terminal";
import type { ServerIconSyncResult } from "./generator";
import {
  SYNC_TMP_DIR_NAME,
  SYNC_TERMINAL_THREAD_ID,
  buildIconSyncScript,
  computeSyncedIconPaths,
  isManagedAiIconPath,
  parseImageDataUrl,
  wrapBase64Lines,
} from "./serverSyncHelpers";
import { normalizeWorkspaceRoot, type ProjectIconTarget } from "./store";

const MAX_SYNC_ICON_SIZE = 256;
const POLL_INTERVAL_MS = 300;
const POLL_TIMEOUT_MS = 15_000;
const FIRST_RETRY_SEND_MS = 3_000;
const SECOND_RETRY_SEND_MS = 7_500;
const INITIAL_TERMINAL_SETTLE_MS = 200;

const envQueues = new Map<string, Promise<void>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomToken(length = 10): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    let out = "";
    for (let i = 0; i < length; i += 1) {
      out += chars[bytes[i]! % chars.length];
    }
    return out;
  }
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function formatCommandError(cause: unknown, fallback: string): string {
  if (!cause) return fallback;
  if (typeof cause === "string") return cause;
  const obj = typeof cause === "object" ? (cause as Record<string, unknown>) : null;
  const errObj =
    obj?.error && typeof obj.error === "object" ? (obj.error as Record<string, unknown>) : null;
  const defectObj =
    obj?.defect && typeof obj.defect === "object" ? (obj.defect as Record<string, unknown>) : null;
  const candidate =
    errObj?.message ??
    defectObj?.message ??
    obj?.message ??
    (typeof obj?.error === "string" ? obj.error : null);
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : fallback;
}

function enqueuePerEnvironment<T>(environmentId: string, task: () => Promise<T>): Promise<T> {
  const previous = envQueues.get(environmentId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  envQueues.set(environmentId, chained);

  return previous.then(task).finally(() => {
    release();
    if (envQueues.get(environmentId) === chained) {
      envQueues.delete(environmentId);
    }
  });
}

async function convertDataUrlToPng(dataUrl: string): Promise<string> {
  const trimmed = dataUrl.trim();
  if (
    trimmed.startsWith("data:image/png;base64,") ||
    typeof document === "undefined" ||
    typeof Image === "undefined"
  ) {
    return trimmed;
  }

  return new Promise<string>((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const nw = img.naturalWidth || img.width;
          const nh = img.naturalHeight || img.height;
          if (!nw || !nh) {
            resolve(trimmed);
            return;
          }
          const scale = Math.min(1, MAX_SYNC_ICON_SIZE / Math.max(nw, nh));
          const w = Math.max(1, Math.round(nw * scale));
          const h = Math.max(1, Math.round(nh * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(trimmed);
            return;
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, w, h);
          const png = canvas.toDataURL("image/png");
          resolve(png.startsWith("data:image/png;base64,") ? png : trimmed);
        } catch {
          resolve(trimmed);
        }
      };
      img.onerror = () => resolve(trimmed);
      img.src = trimmed;
    } catch {
      resolve(trimmed);
    }
  });
}

function resolveLiveProject(target: ProjectIconTarget) {
  const projects = appAtomRegistry.get(environmentProjects.projectsAtom);
  const targetEnvId = target.environmentId?.trim() || "";
  const targetProjectId = target.projectId?.trim() || "";
  const targetRoot = normalizeWorkspaceRoot(target.workspaceRoot);

  if (targetEnvId && targetProjectId) {
    const byId = projects.find((p) => p.environmentId === targetEnvId && p.id === targetProjectId);
    if (byId) return byId;
  }
  if (targetEnvId && targetRoot) {
    const byRoot = projects.find(
      (p) =>
        p.environmentId === targetEnvId && normalizeWorkspaceRoot(p.workspaceRoot) === targetRoot,
    );
    if (byRoot) return byRoot;
  }
  // Never fall back to a different machine when the original host is unavailable.
  if (targetEnvId) return null;
  if (targetProjectId) {
    const byAnyId = projects.find((p) => p.id === targetProjectId);
    if (byAnyId) return byAnyId;
  }
  if (targetRoot) {
    return projects.find((p) => normalizeWorkspaceRoot(p.workspaceRoot) === targetRoot) ?? null;
  }
  return null;
}

async function ensureScratchWorkspaceRoot(environmentId: EnvironmentId): Promise<string> {
  const findScratch = () => {
    const all = appAtomRegistry.get(environmentProjects.projectsAtom);
    return all.find((p) => p.environmentId === environmentId && p.isScratch === true);
  };

  const existing = findScratch();
  if (existing?.workspaceRoot) return existing.workspaceRoot;

  const openRes = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.openScratch,
    { environmentId, input: {} },
    {
      label: "ai-icon-sync-scratch",
      reportFailure: false,
      reportDefect: false,
    },
  );
  if (openRes._tag === "Success" && openRes.value.workspaceRoot) {
    return openRes.value.workspaceRoot;
  }
  const created = findScratch();
  if (created?.workspaceRoot) return created.workspaceRoot;
  throw new Error(
    openRes._tag === "Failure"
      ? formatCommandError(openRes.cause, "Scratch project is unavailable on environment")
      : "Scratch project is unavailable on environment",
  );
}

async function checkFileExists(
  environmentId: EnvironmentId,
  absolutePath: string,
): Promise<boolean> {
  try {
    const res = await executeAtomQuery(
      appAtomRegistry,
      filesystemEnvironment.getMetadata({
        environmentId,
        input: { paths: [absolutePath] },
      }),
      {
        label: "ai-icon-sync-stat",
        reportFailure: false,
        refresh: true,
      },
    );
    if (res._tag !== "Success") return false;
    const entry = res.value.entries[0];
    return entry?.kind === "file" && (entry.byteLength ?? 0) > 0;
  } catch {
    return false;
  }
}

async function writeScratchTextFile(
  environmentId: EnvironmentId,
  scratchWorkspaceRoot: string,
  relativePath: string,
  contents: string,
): Promise<void> {
  const res = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.writeFile,
    {
      environmentId,
      input: {
        cwd: scratchWorkspaceRoot,
        relativePath,
        contents,
      },
    },
    {
      label: "ai-icon-sync-write",
      reportFailure: false,
      reportDefect: false,
    },
  );
  if (res._tag === "Failure") {
    throw new Error(formatCommandError(res.cause, `Failed to write ${relativePath}`));
  }
}

export async function syncProjectIconToServer(input: {
  readonly target: ProjectIconTarget;
  readonly dataUrl: string;
}): Promise<ServerIconSyncResult> {
  const liveProject = resolveLiveProject(input.target);
  if (!liveProject || !liveProject.id || !liveProject.environmentId || !liveProject.workspaceRoot) {
    return { ok: false, error: "Project not found on connected environment" };
  }

  const envId = EnvironmentId.make(liveProject.environmentId);
  const projectId = ProjectId.make(liveProject.id);

  try {
    return await enqueuePerEnvironment(envId, async () => {
      const normalizedDataUrl = await convertDataUrlToPng(input.dataUrl);
      const parsed = parseImageDataUrl(normalizedDataUrl);
      if (!parsed) {
        return { ok: false, error: "Unsupported icon image format for server sync" };
      }

      const scratchWorkspaceRoot = await ensureScratchWorkspaceRoot(envId);
      const paths = computeSyncedIconPaths({
        scratchWorkspaceRoot,
        projectKey: input.target.key,
        contentBase64: parsed.base64,
        extension: parsed.extension,
      });

      const alreadyExists = await checkFileExists(envId, paths.fileAbsolutePath);
      if (
        alreadyExists &&
        liveProject.faviconPath === paths.fileAbsolutePath &&
        !liveProject.projectIcon
      ) {
        return { ok: true, faviconPath: paths.fileAbsolutePath, skipped: true };
      }

      if (!alreadyExists) {
        const tok = randomToken(10);
        const b64RelativePath = `${SYNC_TMP_DIR_NAME}/${tok}.b64`;
        const scriptExt = paths.isWindows ? ".ps1" : ".sh";
        const scriptRelativePath = `${SYNC_TMP_DIR_NAME}/${tok}${scriptExt}`;
        const sep = paths.isWindows ? "\\" : "/";
        const trimmedScratch = scratchWorkspaceRoot.replace(/[\\/]+$/, "");
        const scriptAbsolutePath = `${trimmedScratch}${sep}${SYNC_TMP_DIR_NAME}${sep}${tok}${scriptExt}`;

        const script = buildIconSyncScript({
          isWindows: paths.isWindows,
          token: tok,
          b64RelativePath,
          scriptRelativePath,
          dirRelativeToScratch: paths.dirRelativeToScratch,
          fileName: paths.fileName,
          filePrefixForProject: paths.filePrefixForProject,
        });

        await writeScratchTextFile(
          envId,
          scratchWorkspaceRoot,
          b64RelativePath,
          wrapBase64Lines(parsed.base64),
        );
        await writeScratchTextFile(
          envId,
          scratchWorkspaceRoot,
          scriptRelativePath,
          script.scriptContents,
        );

        const terminalId = `yc-sync-${tok}`;
        const openRes = await runAtomCommand(
          appAtomRegistry,
          terminalEnvironment.open,
          {
            environmentId: envId,
            input: {
              threadId: SYNC_TERMINAL_THREAD_ID,
              terminalId,
              cwd: scratchWorkspaceRoot,
              cols: 80,
              rows: 24,
              ...(paths.isWindows
                ? {}
                : { env: { HISTFILE: "/dev/null", HISTSIZE: "0", SAVEHIST: "0" } }),
            },
          },
          {
            label: "ai-icon-sync-term-open",
            reportFailure: false,
            reportDefect: false,
          },
        );
        if (openRes._tag === "Failure") {
          throw new Error(formatCommandError(openRes.cause, "Failed to open sync terminal"));
        }

        const sendCommand = async () => {
          await runAtomCommand(
            appAtomRegistry,
            terminalEnvironment.write,
            {
              environmentId: envId,
              input: {
                threadId: SYNC_TERMINAL_THREAD_ID,
                terminalId,
                data: script.terminalCommand,
              },
            },
            {
              label: "ai-icon-sync-term-write",
              reportFailure: false,
              reportDefect: false,
            },
          );
        };

        try {
          await sleep(INITIAL_TERMINAL_SETTLE_MS);
          await sendCommand();

          const startedAt = Date.now();
          let retriedFirst = false;
          let retriedSecond = false;
          let created = false;

          while (Date.now() - startedAt < POLL_TIMEOUT_MS) {
            if (await checkFileExists(envId, paths.fileAbsolutePath)) {
              created = true;
              break;
            }
            const elapsed = Date.now() - startedAt;
            if (!retriedFirst && elapsed >= FIRST_RETRY_SEND_MS) {
              retriedFirst = true;
              if (await checkFileExists(envId, scriptAbsolutePath)) {
                await sendCommand();
              }
            } else if (!retriedSecond && elapsed >= SECOND_RETRY_SEND_MS) {
              retriedSecond = true;
              if (await checkFileExists(envId, scriptAbsolutePath)) {
                await sendCommand();
              }
            }
            await sleep(POLL_INTERVAL_MS);
          }

          if (!created) {
            throw new Error("Timed out writing icon file on environment");
          }
        } finally {
          await runAtomCommand(
            appAtomRegistry,
            terminalEnvironment.close,
            {
              environmentId: envId,
              input: {
                threadId: SYNC_TERMINAL_THREAD_ID,
                terminalId,
                deleteHistory: true,
              },
            },
            {
              label: "ai-icon-sync-term-close",
              reportFailure: false,
              reportDefect: false,
            },
          ).catch(() => undefined);
        }
      }

      const updateRes = await runAtomCommand(
        appAtomRegistry,
        projectEnvironment.update,
        {
          environmentId: envId,
          input: {
            projectId,
            faviconPath: paths.fileAbsolutePath,
            projectIcon: null,
          },
        },
        {
          label: "ai-icon-sync-project",
          reportFailure: false,
          reportDefect: false,
        },
      );
      if (updateRes._tag === "Failure") {
        throw new Error(formatCommandError(updateRes.cause, "Failed to update project icon path"));
      }

      refreshProjectFaviconUrl({
        environmentId: envId,
        cwd: liveProject.workspaceRoot,
        faviconPath: paths.fileAbsolutePath,
      });

      return { ok: true, faviconPath: paths.fileAbsolutePath };
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function clearSyncedProjectIconFromServer(target: ProjectIconTarget): Promise<void> {
  const liveProject = resolveLiveProject(target);
  if (!liveProject || !isManagedAiIconPath(liveProject.faviconPath)) {
    return;
  }

  const envId = EnvironmentId.make(liveProject.environmentId);
  const projectId = ProjectId.make(liveProject.id);

  try {
    await enqueuePerEnvironment(envId, async () => {
      const updateRes = await runAtomCommand(
        appAtomRegistry,
        projectEnvironment.update,
        {
          environmentId: envId,
          input: {
            projectId,
            faviconPath: null,
          },
        },
        {
          label: "ai-icon-sync-clear",
          reportFailure: false,
          reportDefect: false,
        },
      );
      if (updateRes._tag === "Success") {
        refreshProjectFaviconUrl({
          environmentId: envId,
          cwd: liveProject.workspaceRoot,
          faviconPath: null,
        });
      }
    });
  } catch {
    // Best-effort cleanup; ignore errors if the environment is offline.
  }
}
