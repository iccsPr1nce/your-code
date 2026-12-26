import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "~/hooks/useLocalStorage";

const repo = "iccsPr1nce/your-code";
export const releasesUrl = `https://github.com/${repo}/releases`;
const api = `https://api.github.com/repos/${repo}/releases/latest`;
const stable = /^v(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const cacheKey = "local:your-code:release:v1";
const Release = Schema.Struct({ tag: Schema.String, zip: Schema.Boolean, checked: Schema.Number });
const empty = { tag: "", zip: false, checked: 0 };
const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  prerelease: Schema.Boolean,
  draft: Schema.Boolean,
  assets: Schema.Array(Schema.Struct({ name: Schema.String, state: Schema.String })),
});

const decodeRelease = Schema.decodeUnknownSync(GitHubRelease);

export function parseRelease(input: unknown) {
  const data = decodeRelease(input);
  const tag = data.tag_name;
  if (!stable.test(tag) || data.draft || data.prerelease) throw new Error("Invalid stable release");
  const zip = data.assets.some((a) => a.state === "uploaded" && a.name === `Your-Code-${tag}.zip`);
  return { tag, zip };
}

export function releaseLinks(
  current: string,
  release: ReturnType<typeof parseRelease>,
  releaseOnly: boolean,
) {
  const { tag, zip } = release;
  if (!stable.test(tag)) return null;
  const newer = compareSemverVersions(tag, current) > 0;
  return {
    newer,
    notes: `${releasesUrl}/tag/${tag}`,
    download:
      newer && zip && !releaseOnly ? `${releasesUrl}/download/${tag}/Your-Code-${tag}.zip` : null,
  };
}

export function useLatestRelease() {
  return useLocalStorage(cacheKey, empty, Release)[0];
}

async function requestRelease() {
  const response = await fetch(api, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-cache",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("GitHub " + response.status);
  const release = parseRelease(await response.json());
  writeLocalStorageValue(cacheKey, { ...release, checked: Date.now() }, empty, Release);
  return release;
}

let inFlight: ReturnType<typeof requestRelease> | undefined;
let retryAfter = 0;
export function checkRelease(automatic = false) {
  if (automatic) {
    const { checked } = readLocalStorageValue(cacheKey, empty, Release);
    const now = Date.now();
    if (inFlight || now < retryAfter || (checked <= now && now - checked < 86400000)) return;
  }
  if (!inFlight) {
    retryAfter = Date.now() + 86400000;
    inFlight = requestRelease().finally(() => {
      inFlight = undefined;
    });
  }
  return inFlight;
}
