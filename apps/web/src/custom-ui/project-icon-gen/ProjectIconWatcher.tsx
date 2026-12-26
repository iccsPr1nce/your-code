/**
 * Root watcher, Codex bridge registration, and sidebar context-menu action bridge.
 * Mounted inside WorkspaceSidebar so it runs whenever the main workspace shell is active.
 */

import { useLocale } from "gt-react";
import { useEffect } from "react";
import { toastManager } from "~/components/ui/toast";
import { useProjects } from "~/state/entities";
import { useWorkspacePreferences } from "../preferences";
import {
  disposeCodexBridge,
  generateIconViaCodex,
  getCodexStatus,
  subscribeCodexProviders,
  subscribeThreadShellsForSweep,
} from "./codexBridge";
import {
  generateProjectIcon,
  handleProjectsSnapshot,
  registerCodexImageGenerator,
  registerCodexStatusReader,
  registerServerIconClear,
  registerServerIconSync,
  registerToastHandler,
} from "./generator";
import { getIconGenCopy } from "./i18n";
import { clearSyncedProjectIconFromServer, syncProjectIconToServer } from "./serverSyncBridge";
import {
  notifyCodexStatusChanged,
  setEnhancementsEnabled,
  setLatestProjects,
  type ProjectLike,
} from "./store";

let activeLocale =
  typeof navigator !== "undefined" && typeof navigator.language === "string"
    ? navigator.language
    : "en";

export function ProjectIconWatcher() {
  const projects = useProjects();
  const [enhancements] = useWorkspacePreferences();
  const locale = useLocale();
  const masterEnabled = Boolean(enhancements.enabled);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register external image and toast providers for this window until it unmounts
  useEffect(() => {
    registerToastHandler((payload) => {
      toastManager.add(payload);
    });
    registerCodexImageGenerator(generateIconViaCodex);
    registerCodexStatusReader(getCodexStatus);
    registerServerIconSync(syncProjectIconToServer);
    registerServerIconClear(clearSyncedProjectIconFromServer);
    const unsubCodex = subscribeCodexProviders(() => {
      notifyCodexStatusChanged();
    });
    const unsubSweep = subscribeThreadShellsForSweep();
    return () => {
      unsubCodex();
      unsubSweep();
      disposeCodexBridge();
      registerToastHandler(null);
      registerCodexImageGenerator(null);
      registerCodexStatusReader(null);
      registerServerIconSync(null);
      registerServerIconClear(null);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the menu and background generator read the last committed project list and locale
  useEffect(() => {
    if (locale) activeLocale = locale;
    setEnhancementsEnabled(masterEnabled);
    setLatestProjects(projects);
    void handleProjectsSnapshot(projects, { locale: activeLocale });
  }, [projects, masterEnabled, locale]);

  return null;
}

export function getContextMenuGenerateLabel(): string {
  return getIconGenCopy(activeLocale).contextMenuGenerate;
}

export function triggerProjectAiIconGeneration(projectGroup: ProjectLike) {
  return generateProjectIcon(projectGroup, {
    source: "manual",
    locale: activeLocale,
  });
}
