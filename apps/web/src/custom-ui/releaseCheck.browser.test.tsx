import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render, stubGlobal } from "../../test/render";
import { FrontendUpdates, FrontendUpdateWatcher } from "./FrontendUpdates";
import { checkRelease, parseRelease, releaseLinks } from "./releaseCheck";

const stable = {
  tag_name: "v0.5.0",
  draft: false,
  prerelease: false,
  assets: [{ name: "Your-Code-v0.5.0.zip", state: "uploaded" }],
};

describe("Your Code updates", () => {
  it("orders stable versions above their own test builds and never downgrades", () => {
    const result = parseRelease(stable);
    expect(releaseLinks("v0.5.0-test.1", result, false)?.download).toBe(
      "https://github.com/iccsPr1nce/your-code/releases/download/v0.5.0/Your-Code-v0.5.0.zip",
    );
    expect(releaseLinks("v0.5.0", result, false)?.newer).toBe(false);
    expect(releaseLinks("v0.10.0", result, false)?.download).toBeNull();
    expect(releaseLinks("v0.4.4", result, true)?.download).toBeNull();
    expect(
      releaseLinks("v0.4.4", parseRelease({ ...stable, assets: [] }), false)?.download,
    ).toBeNull();
  });
  it("rejects untrusted tags, drafts and previews", () => {
    for (const override of [
      { tag_name: "v0.6.0/../x" },
      { draft: true },
      { prerelease: true },
      { tag_name: "v0.6.0-beta" },
    ]) {
      expect(() => parseRelease({ ...stable, ...override })).toThrow();
    }
    expect(releaseLinks("v0.4.4", { tag: "https://example.invalid", zip: true }, false)).toBeNull();
  });
  it("checks only on request by default and hides ZIP links for managed builds", async () => {
    const fetchRelease = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({
        ...stable,
        tag_name: "v99.0.0",
        assets: [{ name: "Your-Code-v99.0.0.zip", state: "uploaded" }],
      }),
    );
    const originalFetch = window.fetch;
    using _fetch = stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
      String(url).startsWith("https://api.github.com/")
        ? fetchRelease(url, init)
        : originalFetch(url, init),
    );
    await using screen = await render(
      <>
        <FrontendUpdateWatcher enabled={false} />
        <FrontendUpdates
          releaseOnly={{ title: "Managed updates", hint: "Contact your administrator." }}
        />
      </>,
    );
    expect(fetchRelease).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Check for updates" }).click();
    await expect.element(screen.getByText(/v99\.0\.0/)).toBeVisible();
    expect(fetchRelease).toHaveBeenCalledWith(
      "https://api.github.com/repos/iccsPr1nce/your-code/releases/latest",
      expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer" }),
    );
    await expect
      .element(screen.getByRole("button", { name: "Download ZIP" }))
      .not.toBeInTheDocument();
    expect(checkRelease(true)).toBeUndefined();
    expect(fetchRelease).toHaveBeenCalledTimes(1);
  });
  it("keeps the release page available if GitHub rate limits a check", async () => {
    using _fetch = stubGlobal("fetch", async () => new Response(null, { status: 403 }));
    await using screen = await render(<FrontendUpdates />);
    await screen.getByRole("button", { name: "Check for updates" }).click();
    await expect.element(screen.getByText(/Check failed/)).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Releases" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Download ZIP" }))
      .not.toBeInTheDocument();
  });
});
