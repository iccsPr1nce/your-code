import { paceOf, type LimitAccount, type LimitPool } from "@t3tools/shared/usageLimits";
import { ChevronUp, Gauge } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { useWorkspaceText, useWorkspacePreferences } from "./preferences";
import { resolveUsageChipReadings } from "./usageSelection";

export interface Reading {
  id: string;
  kind: "session" | "weekly" | "monthly" | "other";
  resetsAt?: string | undefined;
  duration?: number | undefined;
  label: string;
  used: number;
  count: number;
  modelIds?: readonly string[] | undefined;
  providerIds?: readonly string[] | undefined;
  pace?: "ahead" | "on" | "under" | null | undefined;
}

export interface LimitChip {
  key: string;
  driver: LimitAccount["driver"];
  name: string;
  averaged?: boolean;
  isCurrent?: boolean | undefined;
  activeModel?: string | null | undefined;
  accentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  pinnedWindowId?: string | undefined;
  readings: readonly Reading[];
}

export function averageReadings(pool: LimitPool, now: number): Reading[] {
  return pool.windows.map((w) => {
    // Match the native groups, but average raw reports without plan weights or weekly cap masking.
    const sum = w.members.reduce((total, { account, window }) => {
      const raw = account.limits.windows.find(
        (item) => item.id === window.id && item.kind === window.kind,
      )!;
      return total + raw.usedPercent;
    }, 0);
    const resets = w.members
      .flatMap(({ account, window }) => {
        const at = account.limits.windows.find(
          (r) => r.id === window.id && r.kind === window.kind,
        )?.resetsAt;
        return at && Date.parse(at) > now ? [at] : [];
      })
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return {
      kind: w.kind,
      duration: w.members[0]?.window.windowDurationMins,
      resetsAt: resets[0],
      id: w.kind + ":" + w.id,
      label: w.label,
      used: sum / w.members.length,
      count: w.members.length,
      pace: w.members[0]?.window ? paceOf(w.members[0].window, now) : null,
    };
  });
}

export function displayReading(used: number, showUsed: boolean, averaged: boolean) {
  if (!averaged) {
    const left = Math.round(100 - used);
    return showUsed ? 100 - left : left;
  }
  return Math.round((showUsed ? used : 100 - used) * 10) / 10;
}

// Compare unrounded usage, independent of the selected display direction.
export function quotaPercent(used: number, value: number, enabled: boolean) {
  const level =
    enabled && Number.isFinite(used) && used >= 80
      ? used >= 90
        ? "critical"
        : "warning"
      : undefined;
  return <span data-quota-alert={level}>{value}%</span>;
}

function countdown(at: string | undefined, now: number) {
  if (!at || !Number.isFinite(Date.parse(at))) return "--";
  const minutes = Math.max(0, Math.ceil((Date.parse(at) - now) / 60000));
  if (minutes >= 1440)
    return Math.floor(minutes / 1440) + "d " + Math.floor((minutes % 1440) / 60) + "h";
  if (minutes >= 60)
    return Math.floor(minutes / 60) + "h " + String(minutes % 60).padStart(2, "0") + "m";
  return minutes + "m";
}

// Store heights in sixteenths of a rem so they follow the interface font size.
function useBarHeight(
  min: number,
  automatic: number,
  saved: number | null,
  save: (height: number | null) => void,
  label: string,
) {
  const [preview, setPreview] = useState<number | null>(null);
  const drag = useRef<{ id: number; y: number; start: number; scale: number } | null>(null);
  const max = 64;
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const height = clamp(preview ?? saved ?? automatic);
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };
  const handle = (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={height}
      tabIndex={0}
      className="absolute inset-x-1 -top-1 z-10 flex h-2 cursor-row-resize touch-none items-center justify-center outline-none select-none [-webkit-app-region:no-drag] after:h-0.5 after:w-8 after:rounded-full after:bg-sidebar-foreground/20 hover:after:bg-sidebar-foreground/60 focus-visible:after:bg-sidebar-foreground active:after:bg-sidebar-foreground"
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const root = event.currentTarget.ownerDocument.documentElement;
        const scale = 16 / parseFloat(getComputedStyle(root).fontSize);
        drag.current = { id: event.pointerId, y: event.clientY, start: height, scale };
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (d?.id === event.pointerId) setPreview(clamp(d.start + (d.y - event.clientY) * d.scale));
      }}
      onPointerUp={(event) => {
        const d = drag.current;
        if (d?.id !== event.pointerId) return;
        const next = clamp(d.start + (d.y - event.clientY) * d.scale);
        cancel();
        if (next !== d.start) save(next);
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onDoubleClick={() => save(null)}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp") save(clamp(height + 2));
        else if (event.key === "ArrowDown") save(clamp(height - 2));
        else if (event.key === "Home" || event.key === "Enter") save(null);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  );
  return { height, handle };
}

export function UsageBar({
  now,
  chips,
  inline,
  showUsed,
  children,
  opened,
  setOpened,
}: {
  now: number;
  inline: boolean;
  chips: readonly LimitChip[];
  showUsed: boolean;
  children: ReactNode;
  opened: boolean;
  setOpened: (open: boolean) => void;
}) {
  const copy = useWorkspaceText();

  const [prefs, set] = useWorkspacePreferences();

  const unit = showUsed ? copy.barUsed : copy.barLeft;
  const wanted = prefs.usageLayout;
  const advanced = wanted === "monitor" || wanted === "windows";
  const value = (chip: LimitChip, r: Reading | null, dense = false) =>
    r ? (
      <span className="inline-flex items-center gap-0.5">
        {quotaPercent(
          r.used,
          dense
            ? Math.round(showUsed ? r.used : 100 - r.used)
            : displayReading(r.used, showUsed, chip.averaged === true),
          prefs.quotaAlerts,
        )}
        {prefs.paceAlerts && r.pace === "ahead" ? (
          <span data-quota-pace aria-label={copy.paceAlerts}>
            ↗
          </span>
        ) : null}
      </span>
    ) : (
      "--"
    );
  const short = (r: Reading, dense: boolean) => {
    if (r.kind === "session") {
      if (r.duration && r.duration % 60 === 0) return r.duration / 60 + "h";
      return /5\s*(h|灏忔椂)/i.test(r.label) ? "5h" : copy.session;
    }
    if (r.kind === "weekly") return dense && copy.week === "Week" ? "7d" : copy.week;
    if (r.kind === "monthly") return copy.month;
    return r.label;
  };

  const readings = chips.map((chip) => resolveUsageChipReadings(chip));
  const windowValues = (chip: LimitChip, selected: Reading[], dense: boolean) => (
    <span
      className={cn(
        "grid items-center gap-x-1.5 text-start text-3xs leading-3.5",
        wanted === "monitor" && "grid-flow-col",
        dense && "gap-x-0.5",
      )}
    >
      {selected.map((r) => (
        <span
          key={r.id}
          className={cn(
            "block max-w-16 overflow-clip whitespace-nowrap [overflow-clip-margin:1px]",
            dense && "max-w-10",
          )}
        >
          <span className="text-muted-foreground">{short(r, dense)} </span>
          {value(chip, r, dense)}
          {wanted === "monitor" && (
            <span className="block text-muted-foreground">
              {countdown(r.resetsAt, now).replace(" ", "")}
            </span>
          )}
        </span>
      ))}
    </span>
  );
  // Measure the real labels and percentages independently of the current fit.
  // This also gives flexbox the preferred width before it allocates toolbar gaps.
  const [sizes, setSizes] = useState({ available: 0, preferred: 0 });
  const observe = (node: HTMLDivElement | null) => {
    if (!node) return;
    const probe = node.querySelector<HTMLElement>("[data-usage-measure]")!;
    return observeResize([node, probe], () => {
      const rem = parseFloat(getComputedStyle(node.ownerDocument.documentElement).fontSize);
      const available = node.getBoundingClientRect().width / rem - (inline ? 0 : 1);
      const preferred = probe.getBoundingClientRect().width / rem;
      setSizes((old) =>
        old.available === available && old.preferred === preferred ? old : { available, preferred },
      );
    });
  };
  const available = sizes.available > 0 ? sizes.available : 15;
  const extra = available - sizes.preferred;
  const showUnit =
    (!inline || wanted === "horizontal") &&
    !advanced &&
    wanted !== "minimal" &&
    available >= 6.5 &&
    extra >= 4.25;
  const space = available - (showUnit ? 2.25 : 0) - 0.25;
  const full = sizes.preferred <= space + 0.25;
  const layout = wanted === "auto" ? (full ? "horizontal" : "stack") : wanted;
  const dense = wanted === "monitor" && !full;
  const compact = advanced && !full && (!dense || space < 5.95 * chips.length);
  const stacked = layout === "stack" || compact;
  const slots = stacked ? Math.floor(space / 3.5) * 2 : Math.floor(space / 3.6);
  const capacity =
    space < 2.85 ? 0 : full || (dense && !compact) ? chips.length : Math.max(1, slots);
  const overflow = chips.length > capacity;
  const visibleCount = overflow && capacity > 1 ? capacity - 1 : capacity;
  const visible = readings.slice(0, visibleCount);
  // Both gaps grow continuously from 2px at the default font size.
  const slack = Math.max(0, space + 0.25 - sizes.preferred);
  const gapBudget = 0.125 * chips.length + 0.25 * Math.max(0, chips.length - 1);
  const spread = full && gapBudget > 0 ? Math.min(1, slack / gapBudget) : 0;
  const iconGap = 0.125 + 0.125 * spread + "rem";
  const providerGap = 0.125 + 0.25 * spread + "rem";
  const automatic = advanced || stacked ? 36 : 24;
  const { height, handle } = useBarHeight(
    stacked ? 34 : advanced ? 30 : 22,
    automatic,
    prefs.barHeight,
    (barHeight) => set((prev) => ({ ...prev, barHeight })),
    copy.resizeBar,
  );
  // Enlarge the readings only with spare space. Keep the width probe at its original
  // size so changing height cannot push another account out of the bar.
  const preferred = sizes.preferred + spread * gapBudget + (showUnit ? 2.25 : 0);
  const zoom =
    !inline && full && sizes.preferred > 0 && chips.length > 0
      ? Math.max(1, Math.min(1.25, height / automatic, (available - 1.5) / preferred))
      : 1;
  const renderChip = ({ chip, highest, selected }: (typeof readings)[number]) => {
    const hint = (
      <div className="grid gap-1">
        <strong>
          {chip.name} 路 {unit}
        </strong>
        {chip.readings.length === 0
          ? copy.unavailable
          : chip.readings.map((r) => (
              <span key={r.id}>
                {r.label} 路 {value(chip, r)}{" "}
                {r.resetsAt && copy.nextReset + " " + countdown(r.resetsAt, now)}
              </span>
            ))}
      </div>
    );
    return (
      <SharedTooltipTrigger
        key={chip.key}
        label={hint}
        render={
          <span
            data-usage-driver={chip.driver}
            aria-label={[
              chip.name,
              highest?.label,
              unit,
              highest ? displayReading(highest.used, showUsed, chip.averaged === true) + "%" : "--",
            ]
              .filter(Boolean)
              .join(" 路 ")}
            className="inline-flex shrink-0 items-center text-sidebar-foreground"
            style={{ columnGap: iconGap }}
          />
        }
      >
        <ProviderInstanceIcon
          driverKind={chip.driver}
          displayName={chip.name}
          accentColor={chip.accentColor}
          acpRegistryAgentId={chip.acpRegistryAgentId}
          acpRegistryIconUrl={chip.acpRegistryIconUrl}
          className={dense ? "size-3" : "size-3.5"}
          iconClassName={dense ? "size-3" : "size-3.5"}
        />
        {advanced && !compact && selected.length ? (
          windowValues(chip, selected, dense)
        ) : compact && wanted === "monitor" && capacity === 1 && highest ? (
          <span className="grid text-start text-3xs leading-3.5">
            <span>{value(chip, highest)}</span>
            <span className="text-muted-foreground">
              {countdown(highest.resetsAt, now).replace(" ", "")}
            </span>
          </span>
        ) : (
          value(chip, highest)
        )}
      </SharedTooltipTrigger>
    );
  };
  return (
    <div
      ref={observe}
      data-workspace-usage-bar=""
      data-inline={inline}
      data-usage-layout={layout}
      data-visible-count={visible.length}
      style={inline ? undefined : { height: height / 16 + "rem" }}
      className={cn(
        "flex min-w-0 items-center text-2xs text-muted-foreground tabular-nums",
        inline
          ? "relative h-8 overflow-hidden"
          : "relative shrink-0 border-t border-sidebar-border bg-sidebar px-2",
      )}
    >
      {!inline && handle}
      <div
        aria-hidden="true"
        inert
        className={cn(
          "invisible pointer-events-none h-0 overflow-hidden",
          !inline && "absolute w-0",
        )}
      >
        <span
          data-usage-measure=""
          className="flex w-max items-center gap-0.5 whitespace-nowrap px-0.5"
        >
          {readings.map(({ chip, highest, selected }) => (
            <span key={chip.key} className="inline-flex items-center gap-0.5">
              <span className="size-3.5" />
              {advanced && selected.length
                ? windowValues(chip, selected, false)
                : value(chip, highest)}
            </span>
          ))}
        </span>
      </div>
      <div className={cn("flex min-w-0 items-center", inline && "absolute inset-0 justify-center")}>
        <Popover open={opened} onOpenChange={setOpened}>
          <PopoverTrigger
            render={
              <button
                type="button"
                style={{ columnGap: providerGap, zoom }}
                className={cn(
                  "min-w-0 cursor-pointer items-center overflow-hidden rounded-sm hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset",
                  stacked
                    ? "grid max-h-8 grid-flow-col auto-cols-max gap-x-1 px-0.5 leading-4"
                    : "flex max-h-8 items-center gap-1.5 px-0.5 whitespace-nowrap",
                  stacked &&
                    capacity > 1 &&
                    visible.length + (overflow ? 1 : 0) > 1 &&
                    "grid-rows-2",
                )}
              />
            }
          >
            <span className="sr-only">{copy.barDetails}</span>
            {showUnit && !stacked ? (
              <span>{chips.length ? unit : copy.barEmpty}</span>
            ) : (
              <span className="sr-only">{unit}</span>
            )}
            {!visible.length && <Gauge className="size-4" />}
            {visible.map(renderChip)}
            {overflow && visible.length > 0 && capacity > 1 && (
              <span>+{chips.length - visible.length}</span>
            )}
            {!inline && !chips.length && <ChevronUp className="size-3" />}
          </PopoverTrigger>
          <PopoverPopup side="top" align="start" width="md" padding="compact">
            <PopoverTitle className="sr-only">{copy.barDetails}</PopoverTitle>
            {children}
          </PopoverPopup>
        </Popover>
      </div>
    </div>
  );
}
