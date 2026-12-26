import { APP_VERSION } from "~/branding";
import { useAtomValue } from "@effect/atom-react";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { FrontendUpdates } from "./FrontendUpdates";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { useState } from "react";
import { environmentPresentations } from "~/state/presentation";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { ProjectIconGenSettingsSection } from "./project-icon-gen/ProjectIconGenSettingsSection";
import { UsageSourceSettings } from "./UsageSourceSettings";
import {
  SettingsPageContainer,
  SettingsSection,
  SettingsRow,
} from "~/components/settings/settingsLayout";
import { SidebarNavigationSettings } from "~/components/settings/SidebarNavigationSettings";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectPopup,
  SelectItem,
} from "~/components/ui/select";
import { Button } from "~/components/ui/button";
import { Badge } from "~/components/ui/badge";
import { Switch } from "~/components/ui/switch";
import { isWindowsPlatform } from "~/lib/utils";
import {
  defaults,
  SELECTION_TOOLBAR_POSITIONS,
  UI_VERSION,
  USAGE_LAYOUTS,
  useWorkspaceText,
  useWorkspacePreferences,
} from "./preferences";
export function WorkspaceSettings() {
  const [prefs, set] = useWorkspacePreferences();
  const copy = useWorkspaceText();
  const position = prefs.inlineBar ? "inline" : prefs.barSide;
  const restore = window.desktopBridge?.isCustomFrontend?.()
    ? window.desktopBridge.restoreBundledFrontend
    : undefined;
  const toggle = (
    key: {
      [K in keyof typeof defaults]: (typeof defaults)[K] extends boolean ? K : never;
    }[keyof typeof defaults] &
      keyof typeof copy,
    description?: string,
    off = false,
  ) => (
    <SettingsRow
      devicePreference
      title={copy[key]}
      description={description}
      control={
        <Switch
          aria-label={copy[key]}
          checked={prefs[key]}
          disabled={(key !== "enabled" && !prefs.enabled) || off}
          onCheckedChange={(value) => set((prev) => ({ ...prev, [key]: value }))}
        />
      }
    />
  );
  return (
    <SettingsPageContainer>
      <SettingsSection
        id="workspace-enhancements"
        title={copy.heading}
        titleAction={<Badge variant="secondary">{UI_VERSION}</Badge>}
        description={copy.description.replace("{version}", APP_VERSION)}
        headerAction={
          <Button size="xs" variant="ghost" onClick={() => set(defaults)}>
            {copy.reset}
          </Button>
        }
      >
        {toggle("enabled")}
        <FrontendUpdates />
        {toggle("autoCheckFrontend", copy.autoCheckHint)}
      </SettingsSection>
      <SettingsSection title={copy.threads}>
        {toggle("notifications", copy.notificationsHint)}
        <SettingsRow
          title={copy.notificationOrder}
          description={copy.notificationOrderHints[prefs.notificationOrder]}
          devicePreference
          control={
            <Select<keyof typeof copy.notificationOrders>
              value={prefs.notificationOrder}
              disabled={!prefs.enabled || !prefs.notifications}
              onValueChange={(notificationOrder) => {
                if (notificationOrder) set((prev) => ({ ...prev, notificationOrder }));
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={copy.notificationOrder}
                className="w-full sm:w-52"
              >
                <SelectValue>{copy.notificationOrders[prefs.notificationOrder]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {(["original", "recent"] as const).map((order) => (
                  <SelectItem key={order} value={order}>
                    {copy.notificationOrders[order]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        {toggle("mouseBackToReading", copy.mouseBackToReadingHint)}
        {toggle("recentScratch", copy.recentScratchHint)}
        {isWindowsPlatform(navigator.platform) &&
          toggle("autoHideCompletions", copy.autoHideCompletionsHint)}
        {toggle("sideChats", copy.taskHint)}
        {toggle("unreadSide", undefined, !prefs.sideChats)}
        {toggle("agents")}
        {toggle("copySide", copy.copyHint)}
        {toggle("promoteSide", copy.promoteHint)}
        {toggle("archivePromotedSide", copy.archivePromotedHint, !prefs.promoteSide)}
        {toggle("sideQuotes", copy.sideQuotesHint)}
        {toggle("reportQuotes", copy.reportQuotesHint)}
        <SettingsRow
          title={copy.selectionToolbarPosition}
          description={copy.selectionToolbarPositionHints[prefs.selectionToolbarPosition]}
          devicePreference
          control={
            <Select<(typeof SELECTION_TOOLBAR_POSITIONS)[number]>
              value={prefs.selectionToolbarPosition}
              disabled={!prefs.enabled}
              onValueChange={(selectionToolbarPosition) => {
                if (selectionToolbarPosition) {
                  set((prev) => ({ ...prev, selectionToolbarPosition }));
                }
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={copy.selectionToolbarPosition}
                className="w-full sm:w-52"
              >
                <SelectValue>
                  {copy.selectionToolbarPositions[prefs.selectionToolbarPosition]}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {SELECTION_TOOLBAR_POSITIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {copy.selectionToolbarPositions[option]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
      <SettingsSection title={copy.composer}>
        {toggle("composerInside", copy.composerHint)}
        {toggle("context")}
      </SettingsSection>
      {prefs.enabled && <UsageRetentionSettings />}
      <SettingsSection title={copy.quota}>
        <UsageSourceSettings />
        {toggle("limits")}
        {toggle("limitsBar", copy.barHint)}
        {toggle("paceAlerts", copy.paceAlertsHint, !prefs.limits && !prefs.limitsBar)}
        <SettingsRow
          title={copy.barPosition}
          description={copy.positionHint}
          devicePreference
          control={
            <Select<keyof typeof copy.positions>
              value={position}
              disabled={!prefs.enabled || !prefs.limitsBar}
              onValueChange={(value) => {
                if (!value) return;
                set((prev) => ({
                  ...prev,
                  inlineBar: value === "inline",
                  barSide: value === "inline" ? prev.barSide : value,
                }));
              }}
            >
              <SelectTrigger size="sm" aria-label={copy.barPosition} className="w-full sm:w-52">
                <SelectValue>{copy.positions[position]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {(["inline", "above", "below"] as const).map((side) => (
                  <SelectItem key={side} value={side}>
                    {copy.positions[side]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          title={copy.usageLayout}
          description={copy.layoutHint}
          devicePreference
          control={
            <Select
              value={prefs.usageLayout}
              disabled={!prefs.enabled || !prefs.limitsBar}
              onValueChange={(usageLayout) => {
                if (usageLayout) set((prev) => ({ ...prev, usageLayout }));
              }}
            >
              <SelectTrigger size="sm" aria-label={copy.usageLayout} className="w-full sm:w-52">
                <SelectValue>{copy.layouts[prefs.usageLayout]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {USAGE_LAYOUTS.map((layout) => (
                  <SelectItem key={layout} value={layout}>
                    {copy.layouts[layout]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        {toggle("activeAgentFirst", copy.activeAgentFirstHint, !prefs.limits && !prefs.limitsBar)}
        {toggle("quotaAlerts", copy.quotaAlertsHint, !prefs.limits && !prefs.limitsBar)}
        {toggle("averageLimits", copy.averageHint, !prefs.limits && !prefs.limitsBar)}
      </SettingsSection>
      <SettingsSection title={copy.nav} description={copy.navHint}>
        <SidebarNavigationSettings />
      </SettingsSection>
      <ProjectIconGenSettingsSection />
      {restore && (
        <SettingsSection title={copy.restore}>
          <SettingsRow
            devicePreference
            title={copy.restore}
            description={copy.warning}
            control={
              <Button size="sm" variant="outline" onClick={() => void restore()}>
                {copy.reload}
              </Button>
            }
          />
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function UsageRetentionSettings() {
  const copy = useWorkspaceText();
  const environments = useAtomValue(environmentPresentations.presentationsAtom);
  return (
    <SettingsSection title={copy.usageHistory} description={copy.historyHint}>
      {[...environments].map(([id, env]) => (
        <RetentionRow
          key={id}
          id={id}
          label={env.entry.target.label}
          connected={env.connection.phase === "connected"}
        />
      ))}
    </SettingsSection>
  );
}

function RetentionRow({
  id,
  label,
  connected,
}: {
  id: EnvironmentId;
  label: string;
  connected: boolean;
}) {
  const copy = useWorkspaceText();
  const allowed = useEnvironmentScope(id, AuthSettingsWriteScope);
  const days = useAtomValue(serverEnvironment.settingsValueAtom(id))?.usageHistoryRetentionDays;
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const [status, setStatus] = useState<"idle" | "saving" | "failed">("idle");
  const options = [
    [92, copy.retain92],
    [180, copy.retain180],
    [365, copy.retain365],
    ["unlimited", copy.retainForever],
  ] as const;
  const readonly = !connected || !allowed || days === undefined;
  const save = async (key: string | null) => {
    const value = options.find(([d]) => String(d) === key)?.[0];
    if (readonly || status === "saving" || value === undefined || value === days) return;
    setStatus("saving");
    const result = await update({
      environmentId: id,
      input: { patch: { usageHistoryRetentionDays: value } },
    });
    setStatus(result._tag === "Success" ? "idle" : "failed");
  };
  return (
    <SettingsRow
      title={label}
      description={
        readonly
          ? copy.historyReadonly
          : status === "failed"
            ? copy.historyFailed
            : status === "saving"
              ? copy.historySaving
              : undefined
      }
      control={
        <Select<string>
          value={days === undefined ? null : String(days)}
          disabled={readonly || status === "saving"}
          onValueChange={(key) => void save(key)}
        >
          <SelectTrigger
            size="sm"
            aria-label={label + " · " + copy.usageHistory}
            className="w-full sm:w-52"
          >
            <SelectValue>
              {options.find(([d]) => days === d)?.[1] ??
                (days === undefined
                  ? copy.historyUnavailable
                  : String(days) + " " + copy.historyDays)}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {options.map(([d, title]) => (
              <SelectItem key={d} value={String(d)}>
                {title}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
