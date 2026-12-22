/**
 * Settings section for AI project icon generation inside Settings -> Frontend enhancements.
 */

import { useLocale } from "gt-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { useProjects } from "~/state/entities";
import { useWorkspacePreferences } from "../preferences";
import { getCodexStatus } from "./codexBridge";
import type { NormalizedCodexProvider } from "./codexExtract";
import {
  DEFAULT_PROMPT_TEMPLATE,
  PROTOCOLS,
  PROTOCOL_PRESETS,
  applyProtocolPreset,
  extractFolderName,
  getConfig,
  hasUsableConfig,
  resetConfig,
  subscribeConfig,
  updateConfig,
  type IconGenProtocol,
} from "./config";
import {
  generateMissingProjectIcons,
  generateProjectIcon,
  getMissingIconProjects,
  getUnsyncedIconEntries,
  removeAllProjectIcons,
  removeProjectIcon,
  syncSingleStoredIcon,
  syncStoredProjectIcons,
  testGenerateIcon,
} from "./generator";
import { getIconGenCopy } from "./i18n";
import { isProjectIconSynced } from "./serverSyncHelpers";
import {
  buildProjectIconKey,
  getStoreSnapshot,
  subscribeStore,
  type StoredProjectIcon,
} from "./store";

export function ProjectIconGenSettingsSection() {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const config = useSyncExternalStore(subscribeConfig, getConfig, getConfig);
  const [enhancements] = useWorkspacePreferences();
  const projects = useProjects();
  const locale = useLocale();

  const [showKey, setShowKey] = useState(false);
  const [testState, setTestState] = useState<{
    readonly loading: boolean;
    readonly dataUrl: string | null;
    readonly elapsedMs: number | null;
    readonly error: string | null;
  }>({
    loading: false,
    dataUrl: null,
    elapsedMs: null,
    error: null,
  });
  const [batchState, setBatchState] = useState({
    running: false,
    completed: 0,
    total: 0,
  });
  const [syncState, setSyncState] = useState({
    running: false,
    completed: 0,
    total: 0,
  });
  const [syncingKeys, setSyncingKeys] = useState<ReadonlySet<string>>(() => new Set());

  const copy = getIconGenCopy(locale);
  const masterEnabled = Boolean(enhancements.enabled);
  const controlsDisabled = !masterEnabled || !config.enabled;
  const isCodexMode = config.protocol === "codex-openai";
  const codexStatus = getCodexStatus(config, null, snapshot.version);
  const usable = hasUsableConfig(config, { codexAvailable: codexStatus.available });

  const codexTargets = codexStatus.providers;
  const distinctEnvCount = useMemo(
    () => new Set(codexTargets.map((p) => p.environmentId)).size,
    [codexTargets],
  );
  const formatTargetLabel = (target: NormalizedCodexProvider | null | undefined): string => {
    if (!target) return "";
    const base = target.displayName || target.instanceId;
    return distinctEnvCount > 1 && target.environmentLabel
      ? `${base} · ${target.environmentLabel}`
      : base;
  };
  const matchedCodexTarget =
    codexTargets.find((p) => p.targetKey === config.codexInstanceId) ??
    codexTargets.find((p) => p.instanceId === config.codexInstanceId) ??
    null;

  const missingProjects = useMemo(
    () => getMissingIconProjects(projects, config, snapshot),
    [projects, config, snapshot],
  );
  const unsyncedEntries = useMemo(
    () => getUnsyncedIconEntries(projects, config, snapshot),
    [projects, config, snapshot],
  );
  const storedIcons = snapshot.allIcons;

  const statusText =
    !masterEnabled || !config.enabled
      ? copy.statusDisabled
      : isCodexMode
        ? codexStatus.available
          ? copy.statusCodexReady
          : copy.statusCodexMissing
        : usable
          ? copy.statusReady
          : copy.statusNeedKey;

  const handleTestGenerate = async () => {
    setTestState({ loading: true, dataUrl: null, elapsedMs: null, error: null });
    try {
      const sampleProject = missingProjects[0] ?? projects[0] ?? null;
      const sampleName = sampleProject?.title || "your-code";
      const res = await testGenerateIcon(sampleName, { configOverride: config });
      setTestState({
        loading: false,
        dataUrl: res.dataUrl,
        elapsedMs: res.elapsedMs,
        error: null,
      });
    } catch (err) {
      setTestState({
        loading: false,
        dataUrl: null,
        elapsedMs: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleBatchGenerate = async () => {
    setBatchState({ running: true, completed: 0, total: missingProjects.length });
    try {
      await generateMissingProjectIcons(projects, {
        locale,
        onProgress: ({ completed, total }) => {
          setBatchState({ running: true, completed, total });
        },
      });
    } finally {
      setBatchState({ running: false, completed: 0, total: 0 });
    }
  };

  const handleBatchSync = async () => {
    setSyncState({ running: true, completed: 0, total: unsyncedEntries.length });
    try {
      await syncStoredProjectIcons(projects, {
        locale,
        onProgress: ({ completed, total }) => {
          setSyncState({ running: true, completed, total });
        },
      });
    } finally {
      setSyncState({ running: false, completed: 0, total: 0 });
    }
  };

  const handleSyncSingle = async (item: StoredProjectIcon) => {
    setSyncingKeys((prev) => {
      const next = new Set(prev);
      next.add(item.key);
      return next;
    });
    try {
      await syncSingleStoredIcon(item, projects, { locale });
    } finally {
      setSyncingKeys((prev) => {
        const next = new Set(prev);
        next.delete(item.key);
        return next;
      });
    }
  };

  const handleRegenerateStored = (item: StoredProjectIcon) => {
    const matched = projects.find(
      (p) =>
        (item.projectId && p.id === item.projectId) ||
        (item.workspaceRoot &&
          p.workspaceRoot === item.workspaceRoot &&
          p.environmentId === item.environmentId),
    ) ?? {
      id: item.projectId ?? item.key,
      environmentId: item.environmentId ?? "local",
      workspaceRoot: item.workspaceRoot ?? item.title ?? "project",
      title: item.title || extractFolderName(item.workspaceRoot) || "project",
    };
    void generateProjectIcon(matched, { source: "manual", locale });
  };

  return (
    <SettingsSection
      id="project-icon-generation"
      title={copy.sectionTitle}
      titleAction={<Badge variant="secondary">{statusText}</Badge>}
      description={copy.sectionDescription}
      headerAction={
        <Button
          size="xs"
          variant="ghost"
          disabled={!masterEnabled}
          onClick={() => {
            resetConfig();
          }}
        >
          {copy.resetConfig}
        </Button>
      }
    >
      <SettingsRow
        devicePreference
        title={copy.enabled}
        description={copy.enabledDesc}
        control={
          <Switch
            aria-label={copy.enabled}
            checked={config.enabled}
            disabled={!masterEnabled}
            onCheckedChange={(checked) => updateConfig({ enabled: Boolean(checked) })}
          />
        }
      />
      <SettingsRow
        devicePreference
        title={copy.autoGenerateOnCreate}
        description={copy.autoGenerateDesc}
        control={
          <Switch
            aria-label={copy.autoGenerateOnCreate}
            checked={config.autoGenerateOnCreate}
            disabled={controlsDisabled}
            onCheckedChange={(checked) => updateConfig({ autoGenerateOnCreate: Boolean(checked) })}
          />
        }
      />
      <SettingsRow
        devicePreference
        title={copy.overwriteRepoFavicon}
        description={copy.overwriteRepoDesc}
        control={
          <Switch
            aria-label={copy.overwriteRepoFavicon}
            checked={config.overwriteRepoFavicon}
            disabled={controlsDisabled}
            onCheckedChange={(checked) => updateConfig({ overwriteRepoFavicon: Boolean(checked) })}
          />
        }
      />
      <SettingsRow
        devicePreference
        title={copy.syncToServer}
        description={copy.syncToServerDesc}
        control={
          <Switch
            aria-label={copy.syncToServer}
            checked={config.syncToServer}
            disabled={controlsDisabled}
            onCheckedChange={(checked) => updateConfig({ syncToServer: Boolean(checked) })}
          />
        }
      />
      <SettingsRow
        devicePreference
        title={copy.protocol}
        description={copy.protocolDesc}
        control={
          <Select
            value={config.protocol}
            disabled={controlsDisabled}
            onValueChange={(next) => {
              if (next && (PROTOCOLS as readonly string[]).includes(next)) {
                updateConfig((prev) => applyProtocolPreset(prev, next as IconGenProtocol));
              }
            }}
          >
            <SelectTrigger size="sm" aria-label={copy.protocol} className="w-full sm:w-64">
              <SelectValue>{copy.protocols[config.protocol] ?? config.protocol}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {PROTOCOLS.map((proto) => (
                <SelectItem key={proto} value={proto}>
                  {copy.protocols[proto]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {isCodexMode ? (
        <SettingsRow
          devicePreference
          title={copy.codexConnection}
          description={copy.codexConnectionDesc}
          control={
            <Badge variant={codexStatus.available ? "secondary" : "outline"}>
              {codexStatus.selected
                ? copy.codexConnectedSummary(
                    formatTargetLabel(codexStatus.selected.provider),
                    codexStatus.selected.model,
                  )
                : copy.statusCodexMissing}
            </Badge>
          }
        >
          {!codexStatus.available ? (
            <p className="pb-2 text-xs text-muted-foreground">{copy.codexMissingHint}</p>
          ) : null}
        </SettingsRow>
      ) : null}
      {isCodexMode &&
      (codexTargets.length > 1 || distinctEnvCount > 1 || config.codexInstanceId !== "auto") ? (
        <SettingsRow
          devicePreference
          title={copy.codexInstance}
          description={copy.codexInstanceDesc}
          control={
            <Select
              value={config.codexInstanceId}
              disabled={controlsDisabled}
              onValueChange={(next) => {
                if (next) {
                  updateConfig({ codexInstanceId: next });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={copy.codexInstance} className="w-full sm:w-64">
                <SelectValue>
                  {config.codexInstanceId === "auto"
                    ? copy.codexAuto
                    : formatTargetLabel(matchedCodexTarget) || config.codexInstanceId}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="auto">{copy.codexAuto}</SelectItem>
                {codexTargets.map((p) => (
                  <SelectItem key={p.targetKey} value={p.targetKey}>
                    {formatTargetLabel(p)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      ) : null}
      {!isCodexMode ? (
        <SettingsRow
          devicePreference
          title={copy.baseUrl}
          description={copy.baseUrlDesc}
          control={
            <Input
              size="sm"
              className="w-full font-mono text-xs sm:w-72"
              aria-label={copy.baseUrl}
              placeholder={PROTOCOL_PRESETS[config.protocol].baseUrl}
              disabled={controlsDisabled}
              value={config.baseUrl}
              onChange={(event) => updateConfig({ baseUrl: event.currentTarget.value })}
              onBlur={() => updateConfig((prev) => ({ ...prev, baseUrl: prev.baseUrl.trim() }))}
            />
          }
        />
      ) : null}
      {!isCodexMode ? (
        <SettingsRow
          devicePreference
          title={copy.apiKey}
          description={copy.apiKeyDesc}
          control={
            <div className="flex w-full items-center gap-1.5 sm:w-72">
              <Input
                size="sm"
                type={showKey ? "text" : "password"}
                className="min-w-0 flex-1 font-mono text-xs"
                aria-label={copy.apiKey}
                placeholder="sk-... / AIza..."
                disabled={controlsDisabled}
                value={config.apiKey}
                onChange={(event) => updateConfig({ apiKey: event.currentTarget.value })}
              />
              <Button
                size="sm"
                variant="outline"
                type="button"
                disabled={controlsDisabled}
                onClick={() => setShowKey((prev) => !prev)}
              >
                {showKey ? copy.hideKey : copy.showKey}
              </Button>
            </div>
          }
        />
      ) : null}
      <SettingsRow
        devicePreference
        title={copy.model}
        description={copy.modelDesc}
        control={
          <Input
            size="sm"
            className="w-full font-mono text-xs sm:w-72"
            aria-label={copy.model}
            placeholder={
              isCodexMode ? copy.modelAutoPlaceholder : PROTOCOL_PRESETS[config.protocol].model
            }
            disabled={controlsDisabled}
            value={config.model}
            onChange={(event) => updateConfig({ model: event.currentTarget.value })}
            onBlur={() => updateConfig((prev) => ({ ...prev, model: prev.model.trim() }))}
          />
        }
      />
      <SettingsRow
        devicePreference
        title={copy.promptTemplate}
        description={copy.promptTemplateDesc}
        resetAction={
          config.promptTemplate !== DEFAULT_PROMPT_TEMPLATE ? (
            <Button
              size="xs"
              variant="ghost"
              type="button"
              disabled={controlsDisabled}
              onClick={() => updateConfig({ promptTemplate: DEFAULT_PROMPT_TEMPLATE })}
            >
              {copy.restorePrompt}
            </Button>
          ) : null
        }
      >
        <div className="pb-2">
          <Textarea
            size="sm"
            rows={3}
            aria-label={copy.promptTemplate}
            disabled={controlsDisabled}
            value={config.promptTemplate}
            onChange={(event) => updateConfig({ promptTemplate: event.currentTarget.value })}
          />
        </div>
      </SettingsRow>
      <SettingsRow
        devicePreference
        title={copy.actionsLabel}
        description={copy.actionsDesc}
        control={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              type="button"
              disabled={controlsDisabled || !usable || testState.loading}
              onClick={() => {
                void handleTestGenerate();
              }}
            >
              {testState.loading ? copy.testing : copy.testGenerate}
            </Button>
            <Button
              size="sm"
              variant="outline"
              type="button"
              disabled={
                controlsDisabled || !usable || batchState.running || missingProjects.length === 0
              }
              onClick={() => {
                void handleBatchGenerate();
              }}
            >
              {batchState.running
                ? copy.batchRunning(batchState.completed, batchState.total)
                : copy.batchGenerate(missingProjects.length)}
            </Button>
            <Button
              size="sm"
              variant="outline"
              type="button"
              disabled={controlsDisabled || syncState.running || unsyncedEntries.length === 0}
              onClick={() => {
                void handleBatchSync();
              }}
            >
              {syncState.running
                ? copy.syncRunning(syncState.completed, syncState.total)
                : copy.syncStoredButton(unsyncedEntries.length)}
            </Button>
          </div>
        }
      >
        {testState.dataUrl || testState.error ? (
          <div className="flex items-center gap-3 pb-2 text-xs">
            {testState.dataUrl ? (
              <img
                src={testState.dataUrl}
                alt=""
                className="size-8 shrink-0 rounded-[25%] border border-border/60 object-cover"
              />
            ) : null}
            {testState.dataUrl && testState.elapsedMs != null ? (
              <span className="text-muted-foreground">{copy.testOk(testState.elapsedMs)}</span>
            ) : null}
            {testState.error ? (
              <span className="break-all text-destructive">{testState.error}</span>
            ) : null}
          </div>
        ) : null}
      </SettingsRow>
      {storedIcons.length > 0 ? (
        <SettingsRow
          devicePreference
          title={copy.generatedGallery}
          description={copy.generatedGalleryDesc(storedIcons.length)}
          control={
            <Button
              size="xs"
              variant="ghost"
              type="button"
              disabled={!masterEnabled}
              onClick={() => {
                void removeAllProjectIcons(projects);
              }}
            >
              {copy.clearAll}
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-2 pb-2 sm:grid-cols-2">
            {storedIcons.map((item) => {
              const matchedProject =
                projects.find(
                  (p) =>
                    (item.environmentId &&
                      item.projectId &&
                      p.environmentId === item.environmentId &&
                      p.id === item.projectId) ||
                    buildProjectIconKey(p) === item.key,
                ) ?? null;
              const isSynced = isProjectIconSynced(item, matchedProject);
              const isSyncing = syncingKeys.has(item.key);
              const canSync = Boolean(matchedProject && !isSynced && !matchedProject.projectIcon);

              return (
                <div
                  key={item.key}
                  className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-background/60 px-2.5 py-2"
                >
                  <img
                    src={item.dataUrl}
                    alt=""
                    className="size-8 shrink-0 rounded-[25%] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {item.title || extractFolderName(item.workspaceRoot) || item.key}
                      </span>
                      {matchedProject ? (
                        <Badge variant={isSynced ? "secondary" : "outline"} className="shrink-0">
                          {isSynced ? copy.syncedBadge : copy.localOnlyBadge}
                        </Badge>
                      ) : null}
                    </div>
                    {item.workspaceRoot ? (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {item.workspaceRoot}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {canSync ? (
                      <Button
                        size="xs"
                        variant="outline"
                        type="button"
                        disabled={controlsDisabled || isSyncing || syncState.running}
                        onClick={() => {
                          void handleSyncSingle(item);
                        }}
                      >
                        {isSyncing ? copy.syncOneLoading : copy.syncOneButton}
                      </Button>
                    ) : null}
                    <Button
                      size="xs"
                      variant="outline"
                      type="button"
                      disabled={controlsDisabled || !usable}
                      onClick={() => handleRegenerateStored(item)}
                    >
                      {copy.regenerateButton}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      type="button"
                      disabled={!masterEnabled}
                      onClick={() => {
                        void removeProjectIcon([item.key], projects);
                      }}
                    >
                      {copy.deleteOne}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsRow>
      ) : null}
    </SettingsSection>
  );
}
