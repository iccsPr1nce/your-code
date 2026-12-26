import { UsageEnvironmentMenu } from "./UsageSourceSettings";
import {
  applyUsageBarSelection,
  byAgentOrder,
  getPinnedUsageWindowId,
  hasCustomUsageBarSelection,
  isUsageChipHidden,
  selectUsageEnvironments,
  toggleHiddenUsageChip,
  togglePinnedUsageWindow,
  usageChipStorageKey,
} from "./usageSelection";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useAtomValue } from "@effect/atom-react";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { type EnvironmentId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { type ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { type ServerProvider } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  hubRoutes,
  instanceHubs,
  type LimitAccount,
  paceOf,
  providersWithLimits,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { useMessages } from "gt-react";
import { ArrowUpRight, ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { Button } from "~/components/ui/button";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "~/components/usage/usagePagePreferences";
import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { draftModelSelectionApplies, threadHasStarted } from "~/lib/chatThreadActions";
import { cn } from "~/lib/utils";
import {
  NO_PROVIDER_MODEL_SELECTION,
  type ProviderInstanceEntry,
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
  resolveSelectableProviderInstanceEntry,
} from "~/providerInstances";
import { useQuietThreadShell } from "~/state/entities";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useWorkspacePreferences, useWorkspaceText } from "./preferences";
import {
  UsageBar,
  averageReadings,
  displayReading,
  quotaPercent,
  type LimitChip,
} from "./UsageBar";

const isProviderDriverKind = Schema.is(ProviderDriverKind);
const noEnvironmentSettingsAtom = Atom.make<ServerSettings | null>(null);

function resolveActiveProviderEntry(input: {
  entries: ReadonlyArray<ProviderInstanceEntry>;
  providers: ReadonlyArray<ServerProvider>;
  candidateInstanceIds: ReadonlyArray<ServerProvider["instanceId"] | null | undefined>;
  started: boolean;
  runtimeProviderName: string | null;
  threadProviderId: string | null;
  selectedProviderId: string | null;
  lockedInstanceId: ServerProvider["instanceId"] | null | undefined;
}): ProviderInstanceEntry | null {
  let lockedProvider: ProviderDriverKind | null = null;
  if (input.started) {
    if (input.runtimeProviderName && isProviderDriverKind(input.runtimeProviderName)) {
      lockedProvider = input.runtimeProviderName;
    } else {
      const threadProvider =
        input.providers.find((p) => p.instanceId === input.threadProviderId)?.driver ??
        input.threadProviderId;
      const selectedProvider =
        input.providers.find((p) => p.instanceId === input.selectedProviderId)?.driver ??
        input.selectedProviderId;
      if (threadProvider && isProviderDriverKind(threadProvider)) {
        lockedProvider = threadProvider;
      } else if (selectedProvider && isProviderDriverKind(selectedProvider)) {
        lockedProvider = selectedProvider;
      }
    }
  }
  const requestedInstanceId = input.candidateInstanceIds.find(
    (candidate) => candidate != null && candidate !== NO_PROVIDER_MODEL_SELECTION.instanceId,
  );
  const requestedDriverKind =
    lockedProvider ??
    input.entries.find((entry) => entry.instanceId === requestedInstanceId)?.driverKind ??
    input.entries[0]?.driverKind ??
    ProviderDriverKind.make("unconfigured");
  const lockedContinuationGroupKey = lockedProvider
    ? (input.entries.find((entry) => entry.instanceId === input.lockedInstanceId)
        ?.continuationGroupKey ?? null)
    : null;
  const requiresExactInstance =
    lockedProvider === "antigravity" &&
    input.lockedInstanceId != null &&
    lockedContinuationGroupKey === null;
  const compatibleEntries = input.entries.filter(
    (entry) =>
      (!lockedProvider || entry.driverKind === lockedProvider) &&
      (!lockedContinuationGroupKey || entry.continuationGroupKey === lockedContinuationGroupKey) &&
      (!requiresExactInstance || entry.instanceId === input.lockedInstanceId),
  );
  return (
    input.candidateInstanceIds
      .map((candidate) =>
        compatibleEntries.find(
          (entry) => entry.instanceId === candidate && entry.enabled && entry.isAvailable,
        ),
      )
      .find((entry) => entry !== undefined) ??
    resolveSelectableProviderInstanceEntry(
      compatibleEntries.filter((entry) => entry.driverKind === requestedDriverKind),
      undefined,
    ) ??
    resolveSelectableProviderInstanceEntry(compatibleEntries, undefined) ??
    null
  );
}

type LimitsProps = {
  current: ScopedThreadRef | null;
  draftId?: DraftId | null;
  draftProjectId?: ProjectId | null;
  fallbackEnvironmentId: EnvironmentId | null;
  children: (usageBar: ReactNode) => ReactNode;
};

export function AccountLimits({
  current,
  draftId = null,
  draftProjectId = null,
  fallbackEnvironmentId,
  children,
}: LimitsProps) {
  const [prefs, setPrefs] = useWorkspacePreferences();
  if (!prefs.enabled || !(prefs.limits || prefs.limitsBar)) return children(null);
  return (
    <LimitsPanel
      current={current}
      draftId={draftId}
      draftProjectId={draftProjectId}
      fallbackEnvironmentId={fallbackEnvironmentId}
      prefs={prefs}
      setPrefs={setPrefs}
    >
      {children}
    </LimitsPanel>
  );
}

function LimitsPanel({
  current,
  draftId = null,
  draftProjectId = null,
  fallbackEnvironmentId,
  prefs,
  setPrefs,
  children,
}: LimitsProps & {
  prefs: ReturnType<typeof useWorkspacePreferences>[0];
  setPrefs: ReturnType<typeof useWorkspacePreferences>[1];
}) {
  const { averageLimits: average, limits: panel, limitsBar: bar, inlineBar: inline } = prefs;
  const [popup, setPopup] = useState(false);
  const copy = useWorkspaceText();
  const m = useMessages();
  const all = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const activeEnvironmentId = current?.environmentId ?? fallbackEnvironmentId;
  const presentations = selectUsageEnvironments(all, activeEnvironmentId, prefs);
  const shell = useQuietThreadShell(current);
  const activeEnvironmentSettings = useAtomValue(
    activeEnvironmentId
      ? serverEnvironment.settingsValueAtom(activeEnvironmentId)
      : noEnvironmentSettingsAtom,
  );
  const composerTarget = current ?? draftId ?? null;
  const composerDraft = useComposerDraftStore((store) =>
    composerTarget ? store.getComposerDraft(composerTarget) : null,
  );
  const stickyActiveProvider = useComposerDraftStore((store) => store.stickyActiveProvider);
  const stickyModelByProvider = useComposerDraftStore(
    (store) => store.stickyModelSelectionByProvider,
  );
  const showUsed = useClientSettings((s) => s.usageLimitsShowUsed);
  const now = Date.parse(useNowMinute() + ":00Z");
  const navigate = useNavigate();
  const [open, setOpen] = useLocalStorage("local:workspace-ui:limits-open", true, Schema.Boolean);
  const visible = bar || (panel && open);
  const refresh = useAtomCommand(serverEnvironment.refreshProviders);
  const quietRefresh = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const connected = [...presentations].filter(
    ([, p]) => p.connection.phase === "connected" && p.serverConfig,
  );
  const refreshAll = async () => {
    setBusy(true);
    try {
      await Promise.allSettled(
        connected.map(([environmentId]) =>
          refreshUsageLimits(environmentId, () =>
            refresh({ environmentId, input: { limitsOnly: true, fresh: true } }),
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  // Share the Usage page's five-minute cooldown in this window.
  const connectedKey = environmentIdsKey(connected.map(([id]) => id));
  const refreshVisible = useEffectEvent(() => {
    if (document.visibilityState !== "visible" || busy) return;
    for (const [environmentId] of connected) {
      void refreshUsageLimits(
        environmentId,
        () => quietRefresh({ environmentId, input: { limitsOnly: true, fresh: false } }),
        true,
      ).catch(() => {
        /* Keep the last server snapshot while disconnected. */
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh visible provider quotas through the same throttled calls as the Usage page
  useEffect(() => {
    if (!visible || !connectedKey) return;
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [connectedKey, visible]);
  const showDetails = () => {
    setPopup(false);
    saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
    void navigate({ to: "/usage" });
  };

  // Resolve the active composer provider and model on the active environment.
  const activePresentation = activeEnvironmentId ? (all.get(activeEnvironmentId) ?? null) : null;
  const activeConfig = activePresentation?.serverConfig ?? null;
  const activeSettings = activeEnvironmentSettings ?? DEFAULT_SERVER_SETTINGS;
  const activeProjectId = shell?.projectId ?? draftProjectId ?? null;
  const activeEntries = activeConfig
    ? providerInstanceEntriesFor(activeConfig.providers, activeSettings, activeProjectId)
    : [];
  const projectDefault = activeConfig
    ? resolveProjectDefaultProviderModelSelection(
        activeConfig.providers,
        activeSettings,
        activeProjectId,
      )
    : null;
  const started = threadHasStarted(shell);
  const composerApplies = draftModelSelectionApplies(composerDraft, started);
  const selectedByDraft = composerApplies
    ? (composerDraft?.activeProvider ?? (!started ? stickyActiveProvider : null))
    : null;
  const activeProviderEntry = activeConfig
    ? resolveActiveProviderEntry({
        entries: activeEntries,
        providers: activeConfig.providers,
        candidateInstanceIds: [
          selectedByDraft,
          shell?.runtime?.providerInstanceId,
          shell?.modelSelection.instanceId,
          shell?.providerInstanceId,
          projectDefault?.instanceId,
        ],
        started,
        runtimeProviderName: shell?.runtime?.providerName ?? null,
        threadProviderId: shell?.modelSelection.instanceId ?? projectDefault?.instanceId ?? null,
        selectedProviderId: selectedByDraft,
        lockedInstanceId: shell?.runtime?.providerInstanceId ?? shell?.modelSelection.instanceId,
      })
    : null;
  const activeProvider = activeProviderEntry?.snapshot ?? null;
  const activeInstanceId = activeProviderEntry?.instanceId ?? null;
  const activeModelRaw =
    (composerApplies && activeInstanceId
      ? composerDraft?.modelSelectionByProvider?.[activeInstanceId]?.model
      : undefined) ??
    (!started && activeInstanceId ? stickyModelByProvider[activeInstanceId]?.model : undefined) ??
    (shell?.modelSelection.instanceId === activeInstanceId
      ? shell.modelSelection.model
      : undefined) ??
    (projectDefault?.instanceId === activeInstanceId ? projectDefault.model : undefined) ??
    null;
  const activeModel = activeModelRaw
    ? (activeProviderEntry?.models.find(
        (model) => model.slug === activeModelRaw || model.aliases?.includes(activeModelRaw),
      )?.slug ?? activeModelRaw)
    : null;

  // Prefer the active environment's instance metadata when several hosts share a login.
  const ordered = new Map(
    [...presentations].sort(
      ([a], [b]) => Number(b === activeEnvironmentId) - Number(a === activeEnvironmentId),
    ),
  );
  const activeHubs =
    activeProvider && activeConfig?.usageLimitSources
      ? instanceHubs(activeProvider, activeConfig.usageLimitSources)
      : [];
  const activeHubRoutes =
    activeProvider && activeHubs.length > 0
      ? hubRoutes(activeHubs, activeProvider.driver, activeModel)
      : null;
  const activeHubMatchedAccounts =
    activeEnvironmentId && activeHubRoutes
      ? activeHubs.flatMap((source) =>
          source.accounts.filter(activeHubRoutes).map((hubAccount) => ({
            prefix: `${activeEnvironmentId}:${source.id}:${hubAccount.id}`,
            email: hubAccount.email?.trim().toLowerCase() ?? null,
          })),
        )
      : [];
  const activeEmail = activeProvider?.auth.email?.trim().toLowerCase() ?? null;
  const activeFingerprint = activeProvider?.usageLimits?.credentialFingerprint ?? null;
  const isCurrentAccount = (account: LimitAccount) => {
    if (!activeEnvironmentId || !activeProvider) return false;
    if (account.key === `${activeEnvironmentId}:${activeProvider.instanceId}`) return true;
    if (
      account.driver === activeProvider.driver &&
      account.environments.some((env) => env.environmentId === activeEnvironmentId)
    ) {
      if (activeEmail && account.email?.trim().toLowerCase() === activeEmail) return true;
      if (
        activeFingerprint &&
        account.limits.credentialFingerprint &&
        account.limits.credentialFingerprint === activeFingerprint
      ) {
        return true;
      }
    }
    if (activeHubMatchedAccounts.length > 0) {
      const accountEmail = account.email?.trim().toLowerCase() ?? null;
      return activeHubMatchedAccounts.some(
        (match) =>
          account.key === match.prefix ||
          account.key.startsWith(match.prefix + ":") ||
          (match.email !== null && accountEmail === match.email),
      );
    }
    return false;
  };

  const rank = byAgentOrder(prefs.usageOrder);
  const accounts = collectLimitAccounts(ordered);
  const currentAccountFlags = accounts.map(isCurrentAccount);
  const byDriver = new Map<string, number[]>();
  const indices = accounts.map((a, i) => {
    const group = byDriver.get(a.driver) ?? [];
    byDriver.set(a.driver, group);
    return group.push(i);
  });
  const missing: Array<{
    key: string;
    driver: LimitAccount["driver"];
    label: string;
    notice: string;
    access: boolean;
    isCurrent: boolean;
    accentColor?: string | undefined;
    acpRegistryAgentId?: string | undefined;
    acpRegistryIconUrl?: string | undefined;
  }> = [];
  const missingKeys = new Set<string>();
  for (const [id, p] of ordered) {
    for (const provider of providersWithLimits(p.serverConfig?.providers ?? [])) {
      const limits = provider.usageLimits;
      if (!limits) continue;
      const notice = limitsNotice(limits, m);
      if (!notice || !(limits.needsUsageAccess || limits.unavailable?.reason === "probeFailed")) {
        continue;
      }
      const key = id + ":" + provider.instanceId;
      missingKeys.add(key);
      missing.push({
        key,
        driver: provider.driver,
        label:
          provider.displayName || providerClients.get(provider.driver)?.label || provider.driver,
        notice,
        access: Boolean(limits.needsUsageAccess),
        isCurrent: Boolean(
          activeEnvironmentId &&
          activeProvider &&
          id === activeEnvironmentId &&
          provider.instanceId === activeProvider.instanceId,
        ),
        accentColor: provider.accentColor,
        acpRegistryIconUrl: provider.driver === "acpRegistry" ? provider.iconUrl : undefined,
      });
    }
  }

  // Collect HTTP quota sources while preserving per-environment scoping.
  const httpQuotaEnvs = new Map<string, Set<EnvironmentId>>();
  for (const [envId, presentation] of ordered) {
    for (const source of collectHttpQuotaSources(new Map([[envId, presentation]]))) {
      for (const qa of source.quotaAccounts ?? []) {
        const qaKey = `${source.key}:${qa.id}`;
        const envs = httpQuotaEnvs.get(qaKey) ?? new Set<EnvironmentId>();
        envs.add(envId);
        httpQuotaEnvs.set(qaKey, envs);
      }
    }
  }
  const httpQuotaEntries: Array<{
    chip: LimitChip;
    sourceLabel: string;
    displayLabel: string;
  }> = [];
  for (const source of collectHttpQuotaSources(ordered)) {
    for (const qa of source.quotaAccounts ?? []) {
      const qaKey = `${source.key}:${qa.id}`;
      const envIds = httpQuotaEnvs.get(qaKey) ?? new Set<EnvironmentId>();
      const ownerMatch = [...envIds]
        .sort((a, b) => Number(b === activeEnvironmentId) - Number(a === activeEnvironmentId))
        .map((envId) => ({
          envId,
          provider: qa.providerInstanceId
            ? (ordered
                .get(envId)
                ?.serverConfig?.providers.find((p) => p.instanceId === qa.providerInstanceId) ??
              null)
            : null,
        }))
        .find((entry) => entry.provider !== null);
      const isCurrent = Boolean(
        activeEnvironmentId &&
        activeProvider &&
        qa.providerInstanceId === activeProvider.instanceId &&
        envIds.has(activeEnvironmentId),
      );
      const driver =
        ownerMatch?.provider?.driver ??
        (isCurrent && activeProvider ? activeProvider.driver : null);
      if (!driver) continue;
      httpQuotaEntries.push({
        sourceLabel: source.label,
        displayLabel: qa.label,
        chip: {
          key: `http:${qaKey}`,
          driver,
          name: qa.label,
          isCurrent,
          activeModel: isCurrent ? activeModel : null,
          accentColor:
            ownerMatch?.provider?.accentColor ??
            (isCurrent ? activeProvider?.accentColor : undefined),
          acpRegistryAgentId: isCurrent ? activeProviderEntry?.acpRegistryAgentId : undefined,
          acpRegistryIconUrl:
            ownerMatch?.provider?.driver === "acpRegistry"
              ? ownerMatch.provider.iconUrl
              : isCurrent
                ? activeProviderEntry?.acpRegistryIconUrl
                : undefined,
          readings: qa.windows.map((w) => ({
            id: w.id,
            kind: w.kind,
            resetsAt: w.resetsAt,
            label: w.label,
            used: w.usedPercent,
            count: 1,
          })),
        },
      });
    }
  }

  const hasCurrentMatch =
    currentAccountFlags.some(Boolean) ||
    httpQuotaEntries.some((entry) => entry.chip.isCurrent) ||
    missing.some((entry) => entry.isCurrent);
  if (
    !hasCurrentMatch &&
    activeEnvironmentId &&
    activeProvider &&
    ordered.has(activeEnvironmentId)
  ) {
    const key = activeEnvironmentId + ":" + activeProvider.instanceId;
    if (!missingKeys.has(key)) {
      missingKeys.add(key);
      missing.push({
        key,
        driver: activeProvider.driver,
        label:
          activeProvider.displayName ||
          providerClients.get(activeProvider.driver)?.label ||
          activeProvider.driver,
        notice:
          (activeProvider.usageLimits && limitsNotice(activeProvider.usageLimits, m)) ??
          copy.unavailable,
        access: Boolean(activeProvider.usageLimits?.needsUsageAccess),
        isCurrent: true,
        accentColor: activeProvider.accentColor,
        acpRegistryAgentId: activeProviderEntry?.acpRegistryAgentId,
        acpRegistryIconUrl: activeProviderEntry?.acpRegistryIconUrl,
      });
    }
  }

  const summary = showUsed ? copy.used : copy.left;
  const refreshLabel = copy.refresh;
  const detailsLabel = copy.details;
  const togglePin = (storageKey: string, windowId: string) => {
    setPrefs((prev) => ({ ...prev, ...togglePinnedUsageWindow(prev, storageKey, windowId) }));
  };
  const toggleHide = (storageKey: string) => {
    setPrefs((prev) => ({ ...prev, ...toggleHiddenUsageChip(prev, storageKey) }));
  };
  const resetBarSelection = () => {
    setPrefs((prev) => ({ ...prev, usagePinnedWindows: {}, usageHiddenChips: [] }));
  };
  const windowRow = (w: ServerProviderUsageWindow, storageKey: string) => {
    const n = usageLimitDisplayPercent(remainingPercent(w), showUsed);
    const reset = formatResetsIn(w, now, m, "refill");
    const pinned = getPinnedUsageWindowId(storageKey, prefs) === w.id;
    return (
      <LimitMeter
        key={w.id}
        label={w.label}
        value={n}
        used={w.usedPercent}
        alerts={prefs.quotaAlerts}
        note={reset}
        pinned={pinned}
        selectTitle={pinned ? copy.unpinWindowHint : copy.pinWindowHint}
        onSelect={() => togglePin(storageKey, w.id)}
      />
    );
  };
  const accountRow = (account: LimitAccount, i: number) => {
    const provider = providerClients.get(account.driver)?.label ?? String(account.driver);
    const alias =
      account.displayName && account.displayName.toLowerCase() !== provider.toLowerCase()
        ? account.displayName
        : null;
    const identity =
      alias && !alias.includes("@")
        ? alias
        : account.email
          ? account.email.slice(0, 2) + "•••"
          : null;
    const name =
      provider + ((byDriver.get(account.driver)?.length ?? 0) > 1 ? " #" + indices[i] : "");
    const source = account.sourceLabel || account.environments.map((e) => e.label).join(", ");
    const currentAccount = currentAccountFlags[i] === true;
    const storageKey = usageChipStorageKey({ key: account.key, driver: account.driver });
    const hidden = isUsageChipHidden(storageKey, prefs);
    const hint = [
      name,
      identity,
      account.plan,
      source,
      new Date(account.limits.checkedAt).toLocaleString(),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <SharedTooltipTrigger
        side="right"
        key={account.key}
        label={
          <div className="grid gap-1">
            <span>{hint}</span>
            {account.limits.windows.map((w) => (
              <span key={w.id}>
                {w.label} ·{" "}
                {quotaPercent(
                  w.usedPercent,
                  usageLimitDisplayPercent(remainingPercent(w), showUsed),
                  prefs.quotaAlerts,
                )}{" "}
                {w.resetsAt && new Date(w.resetsAt).toLocaleString()}
              </span>
            ))}
          </div>
        }
        render={
          <div
            data-account-index={i}
            className={cn(
              "group/account block w-full rounded-md px-2 py-1.5 text-start",
              hidden && "opacity-55",
            )}
          />
        }
      >
        <div className="mb-0.5 flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={showDetails}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded text-start hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset"
          >
            <ProviderInstanceIcon
              driverKind={account.driver}
              displayName={provider}
              accentColor={account.accentColor}
              acpRegistryAgentId={
                currentAccount ? activeProviderEntry?.acpRegistryAgentId : undefined
              }
              acpRegistryIconUrl={
                currentAccount ? activeProviderEntry?.acpRegistryIconUrl : undefined
              }
              className="size-3.5"
              iconClassName="size-3.5"
            />
            <span className="shrink-0 font-medium">{name}</span>
            <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
              {[identity, account.plan].filter(Boolean).join(" · ")}
            </span>
          </button>
          {currentAccount && (
            <span className="rounded bg-sidebar-foreground/10 px-1 text-3xs">{copy.current}</span>
          )}
          <ChipVisibilityToggle
            hidden={hidden}
            label={hidden ? copy.hiddenInBar : copy.hideInBar}
            title={hidden ? copy.showInBarHint : copy.hideInBarHint}
            onToggle={() => toggleHide(storageKey)}
          />
        </div>
        {account.limits.windows.map((w) => windowRow(w, storageKey))}
      </SharedTooltipTrigger>
    );
  };

  const pools = average ? collectLimitPools(accounts, now) : [];
  const grouped = new Map<string, LimitChip>(
    pools
      .filter((pool) => pool.accounts.length > 1)
      .map((pool) => {
        const members = byDriver.get(pool.driver) ?? [];
        const isCurrentGroup = members.some((j) => currentAccountFlags[j]);
        return [
          pool.driver,
          {
            key: pool.driver,
            averaged: true,
            driver: pool.driver,
            name: providerClients.get(pool.driver)?.label ?? String(pool.driver),
            isCurrent: isCurrentGroup,
            activeModel: isCurrentGroup ? activeModel : null,
            accentColor: isCurrentGroup ? activeProvider?.accentColor : undefined,
            acpRegistryAgentId: isCurrentGroup
              ? activeProviderEntry?.acpRegistryAgentId
              : undefined,
            acpRegistryIconUrl: isCurrentGroup
              ? activeProviderEntry?.acpRegistryIconUrl
              : undefined,
            readings: averageReadings(pool, now),
          },
        ];
      }),
  );
  const chips: LimitChip[] = [];
  const rows: ReactNode[] = [];
  accounts.forEach((account, i) => {
    const group = grouped.get(account.driver);
    if (group) {
      if (indices[i] !== 1) return;
      const members = byDriver.get(account.driver)!;
      chips.push(group);
      const avgStorageKey = usageChipStorageKey(group);
      rows.push(
        <AverageLimits
          key={group.key}
          group={group}
          count={members.length}
          showUsed={showUsed}
          alerts={prefs.quotaAlerts}
          hidden={isUsageChipHidden(avgStorageKey, prefs)}
          pinnedWindowId={getPinnedUsageWindowId(avgStorageKey, prefs)}
          onToggleHide={() => toggleHide(avgStorageKey)}
          onSelectWindow={(windowId) => togglePin(avgStorageKey, windowId)}
        >
          {members.map((j) => accountRow(accounts[j]!, j))}
        </AverageLimits>,
      );
      return;
    }
    const driver = account.driver;
    const provider = providerClients.get(driver)?.label ?? String(driver);
    const name = provider + ((byDriver.get(driver)?.length ?? 0) > 1 ? " #" + indices[i] : "");
    const currentAccount = currentAccountFlags[i] === true;
    chips.push({
      key: account.key,
      driver,
      name,
      isCurrent: currentAccount,
      activeModel: currentAccount ? activeModel : null,
      accentColor: account.accentColor,
      acpRegistryAgentId: currentAccount ? activeProviderEntry?.acpRegistryAgentId : undefined,
      acpRegistryIconUrl: currentAccount ? activeProviderEntry?.acpRegistryIconUrl : undefined,
      readings: account.limits.windows.map((w) => ({
        id: w.id,
        kind: w.kind,
        resetsAt: w.resetsAt,
        duration: w.windowDurationMins,
        label: w.label,
        used: w.usedPercent,
        count: 1,
        pace: paceOf(w, now),
        modelIds: w.modelIds,
        providerIds: w.providerIds,
      })),
    });
    rows.push(accountRow(account, i));
  });
  for (const entry of httpQuotaEntries) {
    const { chip, sourceLabel, displayLabel } = entry;
    const storageKey = usageChipStorageKey(chip);
    const hidden = isUsageChipHidden(storageKey, prefs);
    chips.push(chip);
    rows.push(
      <div
        key={chip.key}
        className={cn(
          "group/account block w-full rounded-md px-2 py-1.5 text-start",
          hidden && "opacity-55",
        )}
      >
        <div className="mb-0.5 flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={showDetails}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded text-start hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset"
          >
            <ProviderInstanceIcon
              driverKind={chip.driver}
              displayName={displayLabel}
              accentColor={chip.accentColor}
              acpRegistryAgentId={chip.acpRegistryAgentId}
              acpRegistryIconUrl={chip.acpRegistryIconUrl}
              className="size-3.5"
              iconClassName="size-3.5"
            />
            <span className="shrink-0 font-medium">{displayLabel}</span>
            <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
              {sourceLabel}
            </span>
          </button>
          {chip.isCurrent && (
            <span className="rounded bg-sidebar-foreground/10 px-1 text-3xs">{copy.current}</span>
          )}
          <ChipVisibilityToggle
            hidden={hidden}
            label={hidden ? copy.hiddenInBar : copy.hideInBar}
            title={hidden ? copy.showInBarHint : copy.hideInBarHint}
            onToggle={() => toggleHide(storageKey)}
          />
        </div>
        {chip.readings.map((w) => {
          const n = usageLimitDisplayPercent(
            Math.round(100 - Math.max(0, Math.min(100, w.used))),
            showUsed,
          );
          const reset = w.resetsAt
            ? formatResetsIn(
                {
                  id: w.id,
                  kind: w.kind,
                  label: w.label,
                  usedPercent: w.used,
                  resetsAt: w.resetsAt,
                  windowDurationMins: w.duration,
                },
                now,
                m,
                "refill",
              )
            : null;
          const pinned = getPinnedUsageWindowId(storageKey, prefs) === w.id;
          return (
            <LimitMeter
              key={w.id}
              label={w.label}
              value={n}
              used={w.used}
              alerts={prefs.quotaAlerts}
              note={reset}
              pinned={pinned}
              selectTitle={pinned ? copy.unpinWindowHint : copy.pinWindowHint}
              onSelect={() => togglePin(storageKey, w.id)}
            />
          );
        })}
      </div>,
    );
  }
  for (const a of missing) {
    chips.push({
      key: a.key,
      driver: a.driver,
      name: a.label,
      isCurrent: a.isCurrent,
      accentColor: a.accentColor,
      acpRegistryAgentId: a.acpRegistryAgentId,
      acpRegistryIconUrl: a.acpRegistryIconUrl,
      readings: [],
    });
    rows.push(
      <SharedTooltipTrigger
        key={a.key}
        label={a.notice}
        side="right"
        render={
          <button
            type="button"
            onClick={showDetails}
            className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-2xs hover:bg-accent"
          />
        }
      >
        <ProviderInstanceIcon
          driverKind={a.driver}
          displayName={a.label}
          accentColor={a.accentColor}
          acpRegistryAgentId={a.acpRegistryAgentId}
          acpRegistryIconUrl={a.acpRegistryIconUrl}
          className="size-3.5"
          iconClassName="size-3.5"
        />
        <span className="truncate font-medium">{a.label}</span>
        {a.isCurrent && (
          <span className="shrink-0 rounded bg-sidebar-foreground/10 px-1 text-3xs">
            {copy.current}
          </span>
        )}
        <span className="ms-auto shrink-0 text-muted-foreground">
          {a.access ? copy.access : copy.unavailable}
        </span>
      </SharedTooltipTrigger>,
    );
  }
  const entries = chips
    .map((chip, i) => ({ chip, row: rows[i] }))
    .sort(
      (a, b) =>
        (prefs.activeAgentFirst &&
          Number(b.chip.isCurrent === true) - Number(a.chip.isCurrent === true)) ||
        rank(a.chip.driver, b.chip.driver),
    );
  const list = (
    <>
      {entries.map((entry) => entry.row)}
      {!accounts.length && !httpQuotaEntries.length && !missing.length && (
        <Button size="xs" variant="ghost" className="w-full justify-start" onClick={showDetails}>
          {copy.noData}
        </Button>
      )}
    </>
  );
  const detailsLink = (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={detailsLabel}
      title={detailsLabel}
      onClick={showDetails}
    >
      <ArrowUpRight className="size-3.5" />
    </Button>
  );
  const hasCustomSelection = hasCustomUsageBarSelection(prefs);
  const barChips = applyUsageBarSelection(
    entries.map((entry) => entry.chip),
    prefs,
    prefs.activeAgentFirst,
  );
  const usageBar = bar ? (
    <UsageBar
      now={now}
      inline={inline}
      chips={barChips}
      showUsed={showUsed}
      opened={popup}
      setOpened={setPopup}
    >
      <div className="mb-1 flex items-center justify-between gap-1 border-b border-border pb-1 ps-2 text-xs font-medium">
        <span className="shrink-0">{summary}</span>
        <UsageEnvironmentMenu compact />
        {hasCustomSelection && (
          <Button
            size="xs"
            variant="ghost"
            type="button"

            aria-label={copy.resetBarSelectionHint}
            onClick={(event) => {
              event.stopPropagation();
              resetBarSelection();
            }}
          >
            {copy.resetBarSelection}
          </Button>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          className="ms-auto"
          aria-label={refreshLabel}
          disabled={busy || !connected.length}
          onClick={() => void refreshAll()}
        >
          <RefreshCw className={cn("size-3", busy && "animate-spin")} />
        </Button>
        {detailsLink}
      </div>
      <div
        data-workspace-limit-details=""
        className="max-h-[55vh] overflow-y-auto overscroll-contain text-xs"
      >
        {list}
      </div>
    </UsageBar>
  ) : null;
  return (
    <>
      {panel && (
        <section
          aria-label={summary}
          data-workspace-limits=""
          className="mx-2 shrink-0 border-t border-sidebar-border pt-1 text-xs text-sidebar-foreground"
        >
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              className="min-w-0 flex-1 justify-start"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <ChevronRight className={cn("size-3", open && "rotate-90")} />
              {summary}
              <span className="text-muted-foreground">{accounts.length || null}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={refreshLabel}
              title={refreshLabel}
              disabled={busy || !connected.length}
              onClick={() => void refreshAll()}
            >
              <RefreshCw className={cn("size-3", busy && "animate-spin")} />
            </Button>
            {detailsLink}
          </div>
          {open && (
            <div className="max-h-[29vh] overflow-y-auto overscroll-contain py-0.5">{list}</div>
          )}
        </section>
      )}
      {!inline && prefs.barSide === "above" && usageBar}
      {children(inline ? usageBar : null)}
      {!inline && prefs.barSide === "below" && usageBar}
    </>
  );
}

function ChipVisibilityToggle({
  hidden,
  label,
  title,
  onToggle,
}: {
  hidden: boolean;
  label: string;
  title: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={hidden}
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onToggle();
      }}
      className={cn(
        "shrink-0 cursor-pointer rounded px-1 py-0.5 text-3xs leading-3 transition-opacity focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-inset",
        hidden
          ? "bg-muted text-muted-foreground opacity-100 hover:bg-accent hover:text-foreground"
          : "text-muted-foreground opacity-0 hover:bg-accent hover:text-foreground group-hover/account:opacity-100",
      )}
    >
      {label}
    </button>
  );
}

function LimitMeter({
  label,
  value,
  used,
  alerts,
  note,
  pinned = false,
  selectTitle,
  onSelect,
}: {
  label: string;
  value: number;
  used: number;
  alerts: boolean;
  note: string | null;
  pinned?: boolean;
  selectTitle?: string;
  onSelect?: () => void;
}) {
  const content = (
    <>
      {onSelect && (
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full transition-opacity",
            pinned
              ? "bg-primary opacity-100"
              : "bg-muted-foreground/45 opacity-0 group-hover/wrow:opacity-100",
          )}
        />
      )}
      <span className="min-w-9 flex-1 truncate">{label}</span>
      {note && (
        <span className="min-w-0 truncate">
          {note.replace(/\s+(?=[天小时分])|(?<=[天时分])\s+/gu, "")}
        </span>
      )}
      <span
        className="h-1 w-[18%] shrink-0 overflow-hidden rounded-full bg-sidebar-foreground/10"
        aria-hidden
      >
        <span
          className="block h-full rounded-full bg-sidebar-foreground/65"
          style={{ width: value + "%" }}
        />
      </span>
      <span className="min-w-8 shrink-0 text-end font-medium text-sidebar-foreground">
        {quotaPercent(used, value, alerts)}
      </span>
    </>
  );
  if (!onSelect) {
    return (
      <span className="flex items-center gap-1.5 text-2xs leading-4 text-muted-foreground tabular-nums">
        {content}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={pinned}
      data-usage-window-pinned={pinned ? "" : undefined}
      aria-label={selectTitle}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onSelect();
      }}
      className={cn(
        "group/wrow -mx-1 flex w-[calc(100%+0.5rem)] cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-start text-2xs leading-4 text-muted-foreground tabular-nums transition-colors focus-visible:ring-1 focus-visible:ring-inset",
        pinned ? "bg-accent/75 text-sidebar-foreground" : "hover:bg-accent/55",
      )}
    >
      {content}
    </button>
  );
}

function AverageLimits({
  group,
  count,
  alerts,
  showUsed,
  hidden,
  pinnedWindowId,
  onToggleHide,
  onSelectWindow,
  children,
}: {
  group: LimitChip;
  count: number;
  alerts: boolean;
  showUsed: boolean;
  hidden: boolean;
  pinnedWindowId: string | null;
  onToggleHide: () => void;
  onSelectWindow: (windowId: string) => void;
  children: ReactNode;
}) {
  const copy = useWorkspaceText();
  const name = group.name;
  return (
    <details
      className={cn("group/average group/account", hidden && "opacity-60")}
      data-workspace-average={group.driver}
    >
      <summary className="block w-full cursor-pointer list-none rounded-md px-2 py-1.5 hover:bg-accent/40 focus-visible:ring-1 focus-visible:ring-inset">
        <span className="mb-0.5 flex items-center gap-1.5 text-xs">
          <ProviderInstanceIcon
            driverKind={group.driver}
            displayName={name}
            accentColor={group.accentColor}
            acpRegistryAgentId={group.acpRegistryAgentId}
            acpRegistryIconUrl={group.acpRegistryIconUrl}
            className="size-3.5"
            iconClassName="size-3.5"
          />
          <span className="truncate font-medium">{name}</span>
          <span className="text-2xs text-muted-foreground">
            {copy.average} · {count}
          </span>
          <span className="ms-auto flex items-center gap-1">
            <ChipVisibilityToggle
              hidden={hidden}
              label={hidden ? copy.hiddenInBar : copy.hideInBar}
              title={hidden ? copy.showInBarHint : copy.hideInBarHint}
              onToggle={onToggleHide}
            />
            <ChevronRight className="size-3 shrink-0 text-muted-foreground group-open/average:rotate-90" />
          </span>
        </span>
        {group.readings.map((w) => {
          const pinned = pinnedWindowId === w.id;
          return (
            <LimitMeter
              key={w.id}
              label={w.label}
              used={w.used}
              alerts={alerts}
              value={displayReading(w.used, showUsed, true)}
              note={w.count === count ? null : w.count + "/" + count}
              pinned={pinned}
              selectTitle={pinned ? copy.unpinWindowHint : copy.pinWindowHint}
              onSelect={() => onSelectWindow(w.id)}
            />
          );
        })}
      </summary>
      <div className="ms-2 border-s border-sidebar-border ps-1">{children}</div>
    </details>
  );
}
