/**
 * Pure TypeScript helpers for persisting AI-generated project icons on target environments
 * so official mobile T3 Code clients can load them via `faviconPath`.
 * Zero T3 runtime imports to keep the chunk graph strictly acyclic.
 */

export const SYNC_DIR_NAME = "your-code-icons";
export const SYNC_TMP_DIR_NAME = ".yc-icon-tmp";
export const SYNC_FILE_PREFIX = "yc-icon-";
export const SYNC_TERMINAL_THREAD_ID = "__your_code_ai_icon__:sync";

const MANAGED_AI_ICON_PATH_RE =
  /(?:^|[\\/])your-code-icons[\\/]yc-icon-[a-z0-9-]+\.(?:png|webp|jpe?g)$/i;
const IMAGE_DATA_URL_RE = /^data:image\/(png|webp|jpeg|jpg);base64,([\s\S]+)$/i;
const BASE64_PAYLOAD_RE = /^[A-Za-z0-9+/=]+$/;
const SAFE_TOKEN_RE = /^[a-z0-9]{4,32}$/i;
const SAFE_SHELL_PATH_RE = /^[a-zA-Z0-9._/\\-]+$/;

export type SyncedIconExtension = "png" | "webp" | "jpg";

export interface ParsedImageDataUrl {
  readonly mimeType: string;
  readonly extension: SyncedIconExtension;
  readonly base64: string;
}

export interface SyncedIconPaths {
  readonly isWindows: boolean;
  readonly dirRelativeToScratch: string;
  readonly dirAbsolutePath: string;
  readonly fileName: string;
  readonly filePrefixForProject: string;
  readonly fileRelativeToScratch: string;
  readonly fileAbsolutePath: string;
}

export interface IconSyncScript {
  readonly scriptContents: string;
  readonly terminalCommand: string;
}

export function isManagedAiIconPath(faviconPath: string | null | undefined): boolean {
  if (typeof faviconPath !== "string") return false;
  const trimmed = faviconPath.trim();
  if (!trimmed || trimmed.includes("..")) return false;
  return MANAGED_AI_ICON_PATH_RE.test(trimmed);
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function hashStringHex(input: string, length = 12): string {
  const high = fnv1a32(input, 0x811c9dc5).toString(16).padStart(8, "0");
  const low = fnv1a32(input, 0x050c5d1f).toString(16).padStart(8, "0");
  const combined = `${high}${low}`;
  const targetLen = Math.max(1, Math.min(combined.length, Math.floor(length)));
  return combined.slice(0, targetLen);
}

export function parseImageDataUrl(dataUrl: string): ParsedImageDataUrl | null {
  if (typeof dataUrl !== "string") return null;
  const match = IMAGE_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) return null;
  const rawSubtype = match[1]!.toLowerCase();
  const base64 = match[2]!.replace(/\s+/g, "");
  if (!base64 || !BASE64_PAYLOAD_RE.test(base64)) return null;
  if (rawSubtype === "png") {
    return { mimeType: "image/png", extension: "png", base64 };
  }
  if (rawSubtype === "webp") {
    return { mimeType: "image/webp", extension: "webp", base64 };
  }
  return { mimeType: "image/jpeg", extension: "jpg", base64 };
}

export function wrapBase64Lines(base64: string, width = 76): string {
  const clean = base64.replace(/\s+/g, "");
  const lineWidth = Math.max(4, Math.floor(width));
  if (!clean) return "";
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += lineWidth) {
    lines.push(clean.slice(i, i + lineWidth));
  }
  return `${lines.join("\n")}\n`;
}

export function isWindowsHostPath(pathValue: string): boolean {
  return /^[a-zA-Z]:[\\/]|^\\\\/.test(pathValue);
}

function normalizeScratchRoot(scratchWorkspaceRoot: string): {
  readonly normalized: string;
  readonly isWindows: boolean;
} {
  const trimmed = scratchWorkspaceRoot.trim();
  const isWindows = isWindowsHostPath(trimmed);
  if (trimmed === "/") return { normalized: "/", isWindows: false };
  const winDrive = /^([a-zA-Z]:)[\\/]?$/.exec(trimmed);
  if (winDrive) return { normalized: `${winDrive[1]}\\`, isWindows: true };
  return {
    normalized: trimmed.replace(/[\\/]+$/, ""),
    isWindows,
  };
}

function getParentDirectory(normalizedPath: string, isWindows: boolean): string | null {
  if (!isWindows) {
    if (normalizedPath === "/") return null;
    const idx = normalizedPath.lastIndexOf("/");
    if (idx < 0) return null;
    if (idx === 0) return "/";
    return normalizedPath.slice(0, idx);
  }

  const winDriveRoot = /^([a-zA-Z]:)\\$/.exec(normalizedPath);
  if (winDriveRoot) return null;
  const idx = Math.max(normalizedPath.lastIndexOf("\\"), normalizedPath.lastIndexOf("/"));
  if (idx < 0) return null;
  const parent = normalizedPath.slice(0, idx);
  if (/^[a-zA-Z]:$/.test(parent)) return `${parent}\\`;
  if (/^\\\\[^\\]+\\[^\\]+$/.test(parent)) return parent;
  return parent || null;
}

export function computeSyncedIconPaths(input: {
  readonly scratchWorkspaceRoot: string;
  readonly projectKey: string;
  readonly contentBase64: string;
  readonly extension: SyncedIconExtension;
}): SyncedIconPaths {
  const { normalized, isWindows } = normalizeScratchRoot(input.scratchWorkspaceRoot);
  const sep = isWindows ? "\\" : "/";
  const parent = getParentDirectory(normalized, isWindows);

  const dirRelativeToScratch =
    parent !== null ? (isWindows ? `..\\${SYNC_DIR_NAME}` : `../${SYNC_DIR_NAME}`) : SYNC_DIR_NAME;
  const dirAbsolutePath =
    parent !== null
      ? `${parent}${parent.endsWith(sep) ? "" : sep}${SYNC_DIR_NAME}`
      : `${normalized}${normalized.endsWith(sep) ? "" : sep}${SYNC_DIR_NAME}`;

  const projHash = hashStringHex(input.projectKey, 12);
  const contentHash = hashStringHex(input.contentBase64, 8);
  const filePrefixForProject = `${SYNC_FILE_PREFIX}${projHash}-`;
  const fileName = `${filePrefixForProject}${contentHash}.${input.extension}`;
  const fileRelativeToScratch = `${dirRelativeToScratch}${sep}${fileName}`;
  const fileAbsolutePath = `${dirAbsolutePath}${sep}${fileName}`;

  return {
    isWindows,
    dirRelativeToScratch,
    dirAbsolutePath,
    fileName,
    filePrefixForProject,
    fileRelativeToScratch,
    fileAbsolutePath,
  };
}

function assertSafeShellToken(value: string, label: string): void {
  if (!SAFE_TOKEN_RE.test(value)) {
    throw new Error(`Invalid sync ${label}`);
  }
}

function assertSafeShellPath(value: string, label: string): void {
  if (!value || !SAFE_SHELL_PATH_RE.test(value)) {
    throw new Error(`Invalid sync ${label}`);
  }
}

export function buildIconSyncScript(input: {
  readonly isWindows: boolean;
  readonly token: string;
  readonly b64RelativePath: string;
  readonly scriptRelativePath: string;
  readonly dirRelativeToScratch: string;
  readonly fileName: string;
  readonly filePrefixForProject: string;
}): IconSyncScript {
  assertSafeShellToken(input.token, "token");
  assertSafeShellPath(input.b64RelativePath, "b64RelativePath");
  assertSafeShellPath(input.scriptRelativePath, "scriptRelativePath");
  assertSafeShellPath(input.dirRelativeToScratch, "dirRelativeToScratch");
  assertSafeShellPath(input.fileName, "fileName");
  assertSafeShellPath(input.filePrefixForProject, "filePrefixForProject");

  if (!input.isWindows) {
    const dir = input.dirRelativeToScratch.replace(/\\/g, "/");
    const src = input.b64RelativePath.replace(/\\/g, "/");
    const script = input.scriptRelativePath.replace(/\\/g, "/");
    const scriptContents = [
      "#!/bin/sh",
      "set -e",
      `DIR='${dir}'`,
      `SRC='${src}'`,
      `SCRIPT='${script}'`,
      `DST="$DIR/${input.fileName}"`,
      `TMP="$DST.${input.token}.tmp"`,
      'mkdir -p "$DIR"',
      'if base64 -d < "$SRC" > "$TMP" 2>/dev/null && [ -s "$TMP" ]; then',
      "  :",
      'elif base64 -D < "$SRC" > "$TMP" 2>/dev/null && [ -s "$TMP" ]; then',
      "  :",
      "elif command -v python3 >/dev/null 2>&1; then",
      `  python3 -c 'import base64,sys; open(sys.argv[2],"wb").write(base64.b64decode(open(sys.argv[1],"r").read()))' "$SRC" "$TMP"`,
      "elif command -v node >/dev/null 2>&1; then",
      `  node -e 'const fs=require("fs"); fs.writeFileSync(process.argv[2], Buffer.from(fs.readFileSync(process.argv[1],"utf8"),"base64"))' "$SRC" "$TMP"`,
      "else",
      '  rm -f "$TMP" "$SRC" "$SCRIPT"',
      "  exit 1",
      "fi",
      '[ -s "$TMP" ]',
      `for OLD in "$DIR"/${input.filePrefixForProject}*; do`,
      '  if [ -f "$OLD" ] && [ "$OLD" != "$TMP" ] && [ "$OLD" != "$DST" ]; then',
      '    rm -f "$OLD"',
      "  fi",
      "done",
      'mv -f "$TMP" "$DST"',
      'rm -f "$SRC" "$SCRIPT"',
      `rmdir '${SYNC_TMP_DIR_NAME}' 2>/dev/null || true`,
      "",
    ].join("\n");
    return {
      scriptContents,
      terminalCommand: ` sh ${script}; exit\r`,
    };
  }

  const winDir = input.dirRelativeToScratch.replace(/\//g, "\\");
  const winSrc = input.b64RelativePath.replace(/\//g, "\\");
  const winScript = input.scriptRelativePath.replace(/\//g, "\\");
  const scriptContents = [
    "$ErrorActionPreference = 'Stop'",
    `$dir = '${winDir}'`,
    `$src = '${winSrc}'`,
    `$script = '${winScript}'`,
    "New-Item -ItemType Directory -Force -Path $dir | Out-Null",
    "$resolvedDir = (Resolve-Path $dir).Path",
    `$dst = Join-Path $resolvedDir '${input.fileName}'`,
    `$tmp = "$dst.${input.token}.tmp"`,
    "$b64 = [System.IO.File]::ReadAllText((Resolve-Path $src).Path)",
    "$bytes = [System.Convert]::FromBase64String($b64)",
    "if ($bytes.Length -le 0) { throw 'Empty decoded icon' }",
    "[System.IO.File]::WriteAllBytes($tmp, $bytes)",
    `Get-ChildItem -Path $resolvedDir -Filter '${input.filePrefixForProject}*' -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $tmp -and $_.FullName -ne $dst } | Remove-Item -Force -ErrorAction SilentlyContinue`,
    "Move-Item -Force $tmp $dst",
    "Remove-Item -Force -ErrorAction SilentlyContinue $src, $script",
    "",
  ].join("\n");
  return {
    scriptContents,
    terminalCommand: `powershell -NoProfile -ExecutionPolicy Bypass -File ${winScript}\r`,
  };
}

export function isProjectIconSynced(
  record: { readonly syncedFaviconPath?: string | null | undefined } | null | undefined,
  project:
    | { readonly faviconPath?: string | null | undefined; readonly projectIcon?: unknown }
    | null
    | undefined,
): boolean {
  if (!record || !project || project.projectIcon) return false;
  if (typeof project.faviconPath !== "string" || !isManagedAiIconPath(project.faviconPath)) {
    return false;
  }
  return !record.syncedFaviconPath || record.syncedFaviconPath === project.faviconPath;
}
