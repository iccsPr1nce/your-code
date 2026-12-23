/**
 * IndexedDB + in-memory reactive store for AI-generated project icons.
 * Pure TypeScript with zero T3 runtime imports so state modules and UI can both import it cleanly.
 */

import { isManagedAiIconPath } from "./serverSyncHelpers";

export const ICON_DB_NAME = "your-code:ai-project-icons";
export const ICON_DB_VERSION = 1;
export const ICON_STORE_NAME = "icons";
export const SEEN_PROJECTS_STORAGE_KEY = "local:your-code:seen-projects:v1";
export const INTERNAL_THREAD_TITLE_PREFIX = "__your_code_ai_icon__:";

const MAX_SEEN_PROJECTS = 2000;
const CREATED_MARK_TTL_MS = 5 * 60 * 1000;

export interface ProjectLike {
  readonly id?: string | null | undefined;
  readonly environmentId?: string | null | undefined;
  readonly workspaceRoot?: string | null | undefined;
  readonly title?: string | null | undefined;
  readonly displayName?: string | null | undefined;
  readonly faviconPath?: string | null | undefined;
  readonly projectIcon?: unknown;
  readonly isScratch?: boolean | null | undefined;
  readonly deletedAt?: unknown;
  readonly archivedAt?: unknown;
  readonly createdAt?: unknown;
  readonly memberProjects?: ReadonlyArray<ProjectLike> | null | undefined;
  readonly representative?: ProjectLike | null | undefined;
}

export interface ProjectIconTarget {
  readonly key: string;
  readonly projectId: string | null;
  readonly environmentId: string | null;
  readonly workspaceRoot: string | null;
  readonly title: string;
  readonly project: ProjectLike;
}

export interface StoredProjectIcon {
  readonly key: string;
  readonly projectId: string | null;
  readonly environmentId: string | null;
  readonly workspaceRoot: string | null;
  readonly title: string;
  readonly dataUrl: string;
  readonly source: "manual" | "auto";
  readonly protocol: string;
  readonly model: string;
  readonly createdAt: number;
  readonly syncedFaviconPath?: string | null | undefined;
}

export interface ProjectIconStatus {
  readonly state: "generating" | "error";
  readonly error?: string | undefined;
  readonly updatedAt: number;
}

export interface IconStoreSnapshot {
  readonly version: number;
  readonly enhancementsEnabled: boolean;
  readonly icons: ReadonlyMap<string, StoredProjectIcon>;
  readonly statuses: ReadonlyMap<string, ProjectIconStatus>;
  readonly allIcons: readonly StoredProjectIcon[];
}

export function normalizeWorkspaceRoot(workspaceRoot: string | null | undefined): string {
  if (typeof workspaceRoot !== "string") return "";
  const trimmed = workspaceRoot.trim();
  if (!trimmed) return "";
  if (trimmed === "/") return "/";
  const winDrive = /^([a-zA-Z]:)[\\/]?$/.exec(trimmed);
  if (winDrive) return `${winDrive[1]}\\`;
  return trimmed.replace(/[\\/]+$/, "");
}

export function buildProjectIconKey(project: ProjectLike | null | undefined): string {
  if (!project || typeof project !== "object") return "";
  const envId = typeof project.environmentId === "string" ? project.environmentId.trim() : "";
  const root = normalizeWorkspaceRoot(project.workspaceRoot);
  if (envId && root) return `${envId}:${root}`;
  const projectId = typeof project.id === "string" ? project.id.trim() : "";
  if (envId && projectId) return `${envId}:id:${projectId}`;
  if (root) return `local:${root}`;
  if (projectId) return `id:${projectId}`;
  return "";
}

export function collectProjectTargets(
  projectOrGroup: ProjectLike | ReadonlyArray<ProjectLike> | null | undefined,
  fallbackProjects: ReadonlyArray<ProjectLike> = [],
): ProjectIconTarget[] {
  const rawList: ProjectLike[] = [];
  const pushItem = (item: ProjectLike | ReadonlyArray<ProjectLike> | null | undefined) => {
    if (!item || typeof item !== "object") return;
    if (Array.isArray(item)) {
      for (const nested of item) pushItem(nested);
      return;
    }
    const proj = item as ProjectLike;
    rawList.push(proj);
    if (Array.isArray(proj.memberProjects)) {
      for (const member of proj.memberProjects) {
        if (member && typeof member === "object") rawList.push(member);
      }
    }
    if (proj.representative && typeof proj.representative === "object") {
      rawList.push(proj.representative);
    }
  };

  pushItem(projectOrGroup);
  pushItem(fallbackProjects);

  const byKey = new Map<string, ProjectIconTarget>();
  for (const candidate of rawList) {
    const key = buildProjectIconKey(candidate);
    if (!key) continue;
    const existing = byKey.get(key);
    const title = candidate.displayName || candidate.title || "";
    if (!existing) {
      byKey.set(key, {
        key,
        projectId: candidate.id ?? null,
        environmentId: candidate.environmentId ?? null,
        workspaceRoot: normalizeWorkspaceRoot(candidate.workspaceRoot) || null,
        title,
        project: candidate,
      });
    } else if (!existing.title && title) {
      byKey.set(key, { ...existing, title });
    }
  }
  return Array.from(byKey.values());
}

const iconsMap = new Map<string, StoredProjectIcon>();
const statusMap = new Map<string, ProjectIconStatus>();
const listeners = new Set<() => void>();
const pendingCreatedById = new Map<string, number>();
const pendingCreatedByRoot = new Map<string, number>();
const hydratedEnvironments = new Set<string>();
const activeInternalThreadIds = new Set<string>();

let seenProjects: Set<string> = loadSeenProjects();
let storeVersion = 0;
let enhancementsEnabled = true;
let latestProjects: ReadonlyArray<ProjectLike> = [];
let repoFaviconChecker: ((project: ProjectLike) => boolean) | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;
let dbHydrated = false;

function buildStoreSnapshot(): IconStoreSnapshot {
  const allIcons = Object.freeze(
    Array.from(iconsMap.values()).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
  );
  return Object.freeze({
    version: storeVersion,
    enhancementsEnabled,
    icons: iconsMap,
    statuses: statusMap,
    allIcons,
  });
}

let currentSnapshot: IconStoreSnapshot = buildStoreSnapshot();

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage.
  }
  return null;
}

function loadSeenProjects(): Set<string> {
  const storage = getLocalStorageSafe();
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(SEEN_PROJECTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string" && item.length > 0),
    );
  } catch {
    return new Set();
  }
}

function persistSeenProjects(): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    const items = Array.from(seenProjects);
    const trimmed =
      items.length > MAX_SEEN_PROJECTS ? items.slice(items.length - MAX_SEEN_PROJECTS) : items;
    if (trimmed.length !== items.length) {
      seenProjects = new Set(trimmed);
    }
    storage.setItem(SEEN_PROJECTS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors.
  }
}

function bumpStore(): void {
  storeVersion += 1;
  currentSnapshot = buildStoreSnapshot();
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors.
    }
  }
}

function openIconDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(ICON_DB_NAME, ICON_DB_VERSION);
      req.addEventListener("upgradeneeded", () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ICON_STORE_NAME)) {
          db.createObjectStore(ICON_STORE_NAME, { keyPath: "key" });
        }
      });
      req.addEventListener("success", () => {
        const db = req.result;
        db.addEventListener("close", () => {
          dbPromise = null;
        });
        db.addEventListener("versionchange", () => {
          db.close();
          dbPromise = null;
        });
        resolve(db);
      });
      req.addEventListener("error", () => {
        dbPromise = null;
        resolve(null);
      });
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function hydrateFromDb(): Promise<void> {
  if (dbHydrated) return;
  dbHydrated = true;
  const db = await openIconDb();
  if (!db) return;
  try {
    const records = await new Promise<unknown[]>((resolve) => {
      const tx = db.transaction(ICON_STORE_NAME, "readonly");
      const store = tx.objectStore(ICON_STORE_NAME);
      const req = store.getAll();
      req.addEventListener("success", () => resolve(Array.isArray(req.result) ? req.result : []));
      req.addEventListener("error", () => resolve([]));
    });
    let changed = false;
    for (const raw of records) {
      const rec = raw as Partial<StoredProjectIcon> | null;
      if (
        rec &&
        typeof rec.key === "string" &&
        typeof rec.dataUrl === "string" &&
        !iconsMap.has(rec.key)
      ) {
        iconsMap.set(rec.key, {
          key: rec.key,
          projectId: rec.projectId ?? null,
          environmentId: rec.environmentId ?? null,
          workspaceRoot: rec.workspaceRoot ?? null,
          title: rec.title ?? "",
          dataUrl: rec.dataUrl,
          source: rec.source === "manual" ? "manual" : "auto",
          protocol: rec.protocol ?? "",
          model: rec.model ?? "",
          createdAt: typeof rec.createdAt === "number" ? rec.createdAt : 0,
          syncedFaviconPath:
            typeof rec.syncedFaviconPath === "string" ? rec.syncedFaviconPath : null,
        });
        changed = true;
      }
    }
    if (changed) bumpStore();
  } catch {
    // Ignore IDB read failures.
  }
}

async function idbPutRecords(records: readonly StoredProjectIcon[]): Promise<void> {
  const db = await openIconDb();
  if (!db || records.length === 0) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ICON_STORE_NAME, "readwrite");
      const store = tx.objectStore(ICON_STORE_NAME);
      for (const rec of records) {
        store.put(rec);
      }
      tx.addEventListener("complete", () => resolve());
      tx.addEventListener("error", () => resolve());
      tx.addEventListener("abort", () => resolve());
    });
  } catch {
    // Ignore IDB write failures.
  }
}

async function idbDeleteKeys(keys: readonly string[]): Promise<void> {
  const db = await openIconDb();
  if (!db || keys.length === 0) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ICON_STORE_NAME, "readwrite");
      const store = tx.objectStore(ICON_STORE_NAME);
      for (const key of keys) {
        store.delete(key);
      }
      tx.addEventListener("complete", () => resolve());
      tx.addEventListener("error", () => resolve());
      tx.addEventListener("abort", () => resolve());
    });
  } catch {
    // Ignore IDB delete failures.
  }
}

async function idbClearAll(): Promise<void> {
  const db = await openIconDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ICON_STORE_NAME, "readwrite");
      const store = tx.objectStore(ICON_STORE_NAME);
      store.clear();
      tx.addEventListener("complete", () => resolve());
      tx.addEventListener("error", () => resolve());
      tx.addEventListener("abort", () => resolve());
    });
  } catch {
    // Ignore IDB clear failures.
  }
}

if (typeof indexedDB !== "undefined") {
  void hydrateFromDb();
}

export function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStoreVersion(): number {
  return storeVersion;
}

export function getStoreSnapshot(): IconStoreSnapshot {
  return currentSnapshot;
}

export function notifyCodexStatusChanged(): void {
  bumpStore();
}

export function registerInternalThreadId(threadId: string): void {
  if (threadId.trim()) {
    activeInternalThreadIds.add(threadId.trim());
  }
}

export function unregisterInternalThreadId(threadId: string): void {
  if (threadId.trim()) {
    activeInternalThreadIds.delete(threadId.trim());
  }
}

export function isActiveInternalThreadId(threadId: string | null | undefined): boolean {
  return typeof threadId === "string" && activeInternalThreadIds.has(threadId.trim());
}

export function isInternalIconGenThread(
  thread: { readonly id?: string | null; readonly title?: string | null } | null | undefined,
): boolean {
  if (!thread || typeof thread !== "object") return false;
  if (typeof thread.id === "string" && activeInternalThreadIds.has(thread.id)) {
    return true;
  }
  return typeof thread.title === "string" && thread.title.startsWith(INTERNAL_THREAD_TITLE_PREFIX);
}

export function setEnhancementsEnabled(next: boolean): void {
  const normalized = Boolean(next);
  if (enhancementsEnabled !== normalized) {
    enhancementsEnabled = normalized;
    bumpStore();
  }
}

export function isEnhancementsEnabled(): boolean {
  return enhancementsEnabled;
}

export function registerRepoFaviconChecker(fn: ((project: ProjectLike) => boolean) | null): void {
  repoFaviconChecker = typeof fn === "function" ? fn : null;
}

export function hasRepoFavicon(project: ProjectLike | null | undefined): boolean {
  if (!project || typeof project !== "object") return false;
  if (isManagedAiIconPath(project.faviconPath)) {
    return false;
  }
  if (typeof project.faviconPath === "string" && project.faviconPath.trim().length > 0) {
    return true;
  }
  if (!repoFaviconChecker) return false;
  try {
    return Boolean(repoFaviconChecker(project));
  } catch {
    return false;
  }
}

export function setLatestProjects(projects: ReadonlyArray<ProjectLike>): void {
  latestProjects = Array.isArray(projects) ? projects : [];
}

export function getLatestProjects(): ReadonlyArray<ProjectLike> {
  return latestProjects;
}

export function lookupProjectIcon(
  project: ProjectLike | null | undefined,
  fallbackProjects: ReadonlyArray<ProjectLike> = [],
  snapshot: IconStoreSnapshot = currentSnapshot,
): StoredProjectIcon | null {
  const targets = collectProjectTargets(project, fallbackProjects);
  for (const target of targets) {
    const rec = snapshot.icons.get(target.key);
    if (rec) return rec;
  }
  return null;
}

export function lookupProjectStatus(
  project: ProjectLike | null | undefined,
  fallbackProjects: ReadonlyArray<ProjectLike> = [],
  snapshot: IconStoreSnapshot = currentSnapshot,
): ProjectIconStatus | null {
  const targets = collectProjectTargets(project, fallbackProjects);
  for (const target of targets) {
    const status = snapshot.statuses.get(target.key);
    if (status) return status;
  }
  return null;
}

type TargetInput = ProjectLike | ReadonlyArray<string | ProjectIconTarget> | null | undefined;

function normalizeTargetList(targets: TargetInput): Array<string | ProjectIconTarget> {
  if (Array.isArray(targets)) return [...targets];
  return collectProjectTargets(targets as ProjectLike | null | undefined);
}

export function setProjectStatus(
  targets: TargetInput,
  status: {
    readonly state: "generating" | "error";
    readonly error?: string;
    readonly updatedAt?: number;
  } | null,
): void {
  const list = normalizeTargetList(targets);
  let changed = false;
  for (const target of list) {
    const key = typeof target === "string" ? target : target.key;
    if (!key) continue;
    if (!status) {
      if (statusMap.delete(key)) changed = true;
    } else {
      statusMap.set(key, {
        state: status.state,
        error: status.error,
        updatedAt: status.updatedAt ?? Date.now(),
      });
      changed = true;
    }
  }
  if (changed) bumpStore();
}

export async function saveProjectIcon(
  targets: TargetInput,
  recordData: {
    readonly dataUrl: string;
    readonly source?: "manual" | "auto";
    readonly protocol?: string;
    readonly model?: string;
    readonly title?: string;
    readonly projectId?: string | null;
    readonly environmentId?: string | null;
    readonly workspaceRoot?: string | null;
    readonly createdAt?: number;
    readonly syncedFaviconPath?: string | null;
  },
): Promise<StoredProjectIcon[]> {
  const list = normalizeTargetList(targets);
  const now = recordData.createdAt ?? Date.now();
  const recordsToPut: StoredProjectIcon[] = [];

  for (const target of list) {
    const isString = typeof target === "string";
    const key = isString ? target : target.key;
    if (!key) continue;
    const record: StoredProjectIcon = {
      key,
      projectId: (!isString ? target.projectId : null) ?? recordData.projectId ?? null,
      environmentId: (!isString ? target.environmentId : null) ?? recordData.environmentId ?? null,
      workspaceRoot: (!isString ? target.workspaceRoot : null) ?? recordData.workspaceRoot ?? null,
      title: (!isString ? target.title : "") || recordData.title || "",
      dataUrl: recordData.dataUrl,
      source: recordData.source === "manual" ? "manual" : "auto",
      protocol: recordData.protocol ?? "",
      model: recordData.model ?? "",
      createdAt: now,
      syncedFaviconPath: recordData.syncedFaviconPath ?? null,
    };
    iconsMap.set(key, record);
    statusMap.delete(key);
    recordsToPut.push(record);
  }

  if (recordsToPut.length > 0) {
    bumpStore();
    await idbPutRecords(recordsToPut);
  }
  return recordsToPut;
}

export async function deleteProjectIcon(targets: TargetInput): Promise<void> {
  const list = normalizeTargetList(targets);
  const keys: string[] = [];
  let changed = false;
  for (const target of list) {
    const key = typeof target === "string" ? target : target.key;
    if (!key) continue;
    keys.push(key);
    if (iconsMap.delete(key)) changed = true;
    if (statusMap.delete(key)) changed = true;
  }
  if (changed) bumpStore();
  if (keys.length > 0) {
    await idbDeleteKeys(keys);
  }
}

export async function markProjectIconSynced(
  key: string,
  faviconPath: string | null,
): Promise<void> {
  if (!key) return;
  const existing = iconsMap.get(key);
  if (!existing) return;
  const updated: StoredProjectIcon = {
    ...existing,
    syncedFaviconPath: faviconPath,
  };
  iconsMap.set(key, updated);
  bumpStore();
  await idbPutRecords([updated]);
}

export async function clearAllProjectIcons(): Promise<void> {
  const hadData = iconsMap.size > 0 || statusMap.size > 0;
  iconsMap.clear();
  statusMap.clear();
  if (hadData) bumpStore();
  await idbClearAll();
}

export function getAllStoredIcons(
  snapshot: IconStoreSnapshot = currentSnapshot,
): readonly StoredProjectIcon[] {
  return snapshot.allIcons;
}

export function isProjectSeen(key: string): boolean {
  return Boolean(key && seenProjects.has(key));
}

export function markProjectsSeen(keys: readonly string[]): void {
  let added = false;
  for (const key of keys) {
    if (key && !seenProjects.has(key)) {
      seenProjects.add(key);
      added = true;
    }
  }
  if (added) persistSeenProjects();
}

export function hasEnvironmentHydrated(environmentId: string): boolean {
  return Boolean(environmentId && hydratedEnvironments.has(environmentId));
}

export function markEnvironmentHydrated(environmentId: string): void {
  if (environmentId) {
    hydratedEnvironments.add(environmentId);
  }
}

function pruneExpiredMarks(now = Date.now()): void {
  for (const [k, ts] of pendingCreatedById.entries()) {
    if (now - ts > CREATED_MARK_TTL_MS) pendingCreatedById.delete(k);
  }
  for (const [k, ts] of pendingCreatedByRoot.entries()) {
    if (now - ts > CREATED_MARK_TTL_MS) pendingCreatedByRoot.delete(k);
  }
}

export function markProjectCreated(
  info: {
    readonly projectId?: string | null;
    readonly title?: string | null;
    readonly workspaceRoot?: string | null;
  },
  now = Date.now(),
): void {
  pruneExpiredMarks(now);
  if (typeof info.projectId === "string" && info.projectId.trim()) {
    pendingCreatedById.set(info.projectId.trim(), now);
  }
  const normalizedRoot = normalizeWorkspaceRoot(info.workspaceRoot);
  if (normalizedRoot) {
    pendingCreatedByRoot.set(normalizedRoot, now);
  }
}

export function consumeProjectCreatedMark(
  project: ProjectLike | null | undefined,
  now = Date.now(),
): boolean {
  if (!project || typeof project !== "object") return false;
  pruneExpiredMarks(now);
  let matched = false;
  if (typeof project.id === "string" && pendingCreatedById.has(project.id.trim())) {
    pendingCreatedById.delete(project.id.trim());
    matched = true;
  }
  const normalizedRoot = normalizeWorkspaceRoot(project.workspaceRoot);
  if (normalizedRoot && pendingCreatedByRoot.has(normalizedRoot)) {
    pendingCreatedByRoot.delete(normalizedRoot);
    matched = true;
  }
  return matched;
}

export function resetStoreForTests(): void {
  iconsMap.clear();
  statusMap.clear();
  pendingCreatedById.clear();
  pendingCreatedByRoot.clear();
  hydratedEnvironments.clear();
  activeInternalThreadIds.clear();
  seenProjects = new Set();
  enhancementsEnabled = true;
  latestProjects = [];
  repoFaviconChecker = null;
  dbHydrated = false;
  const storage = getLocalStorageSafe();
  if (storage) {
    try {
      storage.removeItem(SEEN_PROJECTS_STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }
  bumpStore();
}
