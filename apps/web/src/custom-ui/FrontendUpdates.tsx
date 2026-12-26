import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { toastManager } from "~/components/ui/toast";
import { ensureLocalApi } from "~/localApi";
import { UI_VERSION, useWorkspaceText } from "./preferences";
import { checkRelease, releaseLinks, releasesUrl, useLatestRelease } from "./releaseCheck";

export function FrontendUpdateWatcher({ enabled }: { enabled: boolean }) {
  const copy = useWorkspaceText();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribe to focus only while this device opts into GitHub checks
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const check = async () => {
      if (document.hidden || !navigator.onLine) return;
      try {
        const release = await checkRelease(true);
        if (!disposed && release && releaseLinks(UI_VERSION, release, true)?.newer) {
          toastManager.add({
            type: "info",
            title: copy.updateAvailable + " " + release.tag,
            description: copy.updatePath,
          });
        }
      } catch {
        // Background failures stay quiet. Manual checks offer the release page.
      }
    };
    void check();
    const timer = window.setInterval(check, 86400000);
    window.addEventListener("focus", check);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [enabled, copy]);
  return null;
}

export function FrontendUpdates({
  releaseOnly,
}: {
  releaseOnly?: { title: string; hint: string };
}) {
  const copy = useWorkspaceText();
  const latest = useLatestRelease();
  const links = releaseLinks(UI_VERSION, latest, !!releaseOnly);
  const [status, setStatus] = useState<"idle" | "checking" | "failed">("idle");
  const check = async () => {
    setStatus("checking");
    try {
      await checkRelease();
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };
  const failed = () => toastManager.add({ type: "error", title: copy.openFailed });
  const open = (url: string) => void ensureLocalApi().shell.openExternal(url).catch(failed);
  const choose = window.desktopBridge?.chooseCustomFrontend;
  const download = links?.download;
  const message =
    status === "failed"
      ? copy.checkFailed
      : status === "checking"
        ? copy.checking
        : links
          ? (links.newer ? copy.updateAvailable : copy.noNewRelease) + " " + latest.tag
          : copy.checkHint;
  return (
    <SettingsRow
      devicePreference
      title={releaseOnly?.title ?? copy.frontendUpdates}
      description={
        <span aria-live="polite">
          {message} {releaseOnly?.hint ?? copy.installHint}
        </span>
      }
      control={
        <div className="flex flex-wrap items-center justify-end gap-1">
          <Button
            variant="secondary"
            size="xs"
            disabled={status === "checking"}
            onClick={() => void check()}
          >
            {copy.checkUpdates}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => open(status === "failed" ? releasesUrl : (links?.notes ?? releasesUrl))}
          >
            {copy.releases}
          </Button>
          {status === "idle" && download && (
            <Button size="xs" onClick={() => open(download)}>
              {copy.downloadZip}
            </Button>
          )}
          {choose && (
            <Button variant="ghost" size="xs" onClick={() => void choose().catch(failed)}>
              {copy.loadFolder}
            </Button>
          )}
        </div>
      }
    />
  );
}
