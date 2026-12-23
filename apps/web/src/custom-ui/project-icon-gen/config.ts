/**
 * Persistent configuration store for AI project icon generation.
 * Pure TypeScript with zero T3 runtime imports so it stays chunk-acyclic and unit-testable.
 */

export const CONFIG_STORAGE_KEY = "local:your-code:project-icon-gen:v1";

export const PROTOCOLS = ["codex-openai", "openai-images", "openai-chat", "gemini-native"] as const;
export type IconGenProtocol = (typeof PROTOCOLS)[number];

export interface ProtocolPreset {
  readonly baseUrl: string;
  readonly model: string;
}

export const PROTOCOL_PRESETS: Readonly<Record<IconGenProtocol, ProtocolPreset>> = {
  "codex-openai": {
    baseUrl: "",
    model: "auto",
  },
  "openai-images": {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-image-1",
  },
  "openai-chat": {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-image-1",
  },
  "gemini-native": {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash-image",
  },
};

export const DEFAULT_PROMPT_TEMPLATE =
  'Design a minimalist, crisp square app icon representing a software project named "{{name}}" (folder: "{{folder}}"). Use one clear geometric or symbolic emblem centered on a rich, cohesive modern gradient background filling the full square edge-to-edge. Flat or subtle soft-3D Apple/Linear icon style, high contrast so it stays recognizable at 16x16px. Strictly NO text, NO letters, NO numbers, NO borders, NO watermarks.';

export interface IconGenConfig {
  readonly enabled: boolean;
  readonly autoGenerateOnCreate: boolean;
  readonly overwriteRepoFavicon: boolean;
  readonly syncToServer: boolean;
  readonly protocol: IconGenProtocol;
  readonly codexInstanceId: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly promptTemplate: string;
  readonly iconSize: number;
}

export const DEFAULT_CONFIG: IconGenConfig = Object.freeze({
  enabled: true,
  autoGenerateOnCreate: false,
  overwriteRepoFavicon: false,
  syncToServer: false,
  protocol: "codex-openai",
  codexInstanceId: "auto",
  baseUrl: PROTOCOL_PRESETS["codex-openai"].baseUrl,
  apiKey: "",
  model: PROTOCOL_PRESETS["codex-openai"].model,
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  iconSize: 256,
});

function isIconGenProtocol(value: unknown): value is IconGenProtocol {
  return typeof value === "string" && (PROTOCOLS as readonly string[]).includes(value);
}

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage environments.
  }
  return null;
}

function sanitizeConfig(raw: unknown): IconGenConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const protocol: IconGenProtocol = isIconGenProtocol(src.protocol)
    ? src.protocol
    : DEFAULT_CONFIG.protocol;
  const preset = PROTOCOL_PRESETS[protocol];
  const iconSizeNum = Number(src.iconSize);
  const iconSize =
    Number.isFinite(iconSizeNum) && iconSizeNum >= 64 && iconSizeNum <= 1024
      ? Math.round(iconSizeNum)
      : DEFAULT_CONFIG.iconSize;
  const codexInstanceId =
    typeof src.codexInstanceId === "string" && src.codexInstanceId.trim()
      ? src.codexInstanceId.trim()
      : DEFAULT_CONFIG.codexInstanceId;

  return Object.freeze({
    enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_CONFIG.enabled,
    autoGenerateOnCreate:
      typeof src.autoGenerateOnCreate === "boolean"
        ? src.autoGenerateOnCreate
        : DEFAULT_CONFIG.autoGenerateOnCreate,
    overwriteRepoFavicon:
      typeof src.overwriteRepoFavicon === "boolean"
        ? src.overwriteRepoFavicon
        : DEFAULT_CONFIG.overwriteRepoFavicon,
    syncToServer:
      typeof src.syncToServer === "boolean" ? src.syncToServer : DEFAULT_CONFIG.syncToServer,
    protocol,
    codexInstanceId,
    baseUrl: typeof src.baseUrl === "string" ? src.baseUrl : preset.baseUrl,
    apiKey: typeof src.apiKey === "string" ? src.apiKey : DEFAULT_CONFIG.apiKey,
    model: typeof src.model === "string" ? src.model : preset.model,
    promptTemplate:
      typeof src.promptTemplate === "string" ? src.promptTemplate : DEFAULT_PROMPT_TEMPLATE,
    iconSize,
  });
}

function loadInitialConfig(): IconGenConfig {
  const storage = getLocalStorageSafe();
  if (!storage) return DEFAULT_CONFIG;
  try {
    const raw = storage.getItem(CONFIG_STORAGE_KEY);
    return raw ? sanitizeConfig(JSON.parse(raw)) : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG;
  }
}

let currentConfig: IconGenConfig = loadInitialConfig();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Keep notifying remaining listeners.
    }
  }
}

export function getConfig(): IconGenConfig {
  return currentConfig;
}

export function updateConfig(
  patchOrUpdater: Partial<IconGenConfig> | ((prev: IconGenConfig) => Partial<IconGenConfig>),
): IconGenConfig {
  const prev = currentConfig;
  const nextRaw =
    typeof patchOrUpdater === "function" ? patchOrUpdater(prev) : { ...prev, ...patchOrUpdater };
  const next = sanitizeConfig(nextRaw);
  currentConfig = next;
  const storage = getLocalStorageSafe();
  if (storage) {
    try {
      storage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
  }
  notifyListeners();
  return next;
}

export function resetConfig(): IconGenConfig {
  return updateConfig(DEFAULT_CONFIG);
}

export function subscribeConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function applyProtocolPreset(
  config: IconGenConfig,
  nextProtocol: IconGenProtocol,
): IconGenConfig {
  const protocol = isIconGenProtocol(nextProtocol) ? nextProtocol : DEFAULT_CONFIG.protocol;
  const prevPreset = PROTOCOL_PRESETS[config.protocol] ?? PROTOCOL_PRESETS[DEFAULT_CONFIG.protocol];
  const nextPreset = PROTOCOL_PRESETS[protocol];
  const currentBase = config.baseUrl.trim();
  const currentModel = config.model.trim();

  const baseMatchesAnyPreset =
    !currentBase ||
    currentBase === prevPreset.baseUrl ||
    Object.values(PROTOCOL_PRESETS).some((preset) => preset.baseUrl === currentBase);
  const modelMatchesAnyPreset =
    !currentModel ||
    currentModel.toLowerCase() === "auto" ||
    currentModel === prevPreset.model ||
    Object.values(PROTOCOL_PRESETS).some((preset) => preset.model === currentModel);

  return sanitizeConfig({
    ...config,
    protocol,
    baseUrl: baseMatchesAnyPreset ? nextPreset.baseUrl : currentBase,
    model: modelMatchesAnyPreset ? nextPreset.model : currentModel,
  });
}

export function extractFolderName(workspaceRoot: string | null | undefined): string {
  if (typeof workspaceRoot !== "string") return "";
  const trimmed = workspaceRoot.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

export function renderPromptTemplate(
  template: string | null | undefined,
  vars: {
    readonly name?: string | null;
    readonly folder?: string | null;
    readonly workspaceRoot?: string | null;
  } = {},
): string {
  const resolvedFolder =
    (typeof vars.folder === "string" && vars.folder.trim()) ||
    extractFolderName(vars.workspaceRoot) ||
    "";
  const resolvedName =
    (typeof vars.name === "string" && vars.name.trim()) || resolvedFolder || "project";
  const resolvedTemplate =
    typeof template === "string" && template.trim() ? template : DEFAULT_PROMPT_TEMPLATE;

  return resolvedTemplate
    .replace(/\{\{\s*name\s*\}\}/gi, resolvedName)
    .replace(/\{\{\s*folder\s*\}\}/gi, resolvedFolder || resolvedName);
}

export function hasUsableConfig(
  config: IconGenConfig = currentConfig,
  options: { readonly codexAvailable?: boolean } = {},
): boolean {
  if (!config.enabled) return false;
  if (config.protocol === "codex-openai") {
    return Boolean(options.codexAvailable);
  }
  return Boolean(
    config.apiKey.trim().length > 0 &&
    config.baseUrl.trim().length > 0 &&
    config.model.trim().length > 0,
  );
}

export function reloadConfigForTests(): IconGenConfig {
  currentConfig = loadInitialConfig();
  notifyListeners();
  return currentConfig;
}

export function resetConfigForTests(): void {
  currentConfig = DEFAULT_CONFIG;
  const storage = getLocalStorageSafe();
  if (storage) {
    try {
      storage.removeItem(CONFIG_STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }
  notifyListeners();
}
