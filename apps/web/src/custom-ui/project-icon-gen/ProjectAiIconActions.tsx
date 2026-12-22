/**
 * Inline AI icon action buttons rendered in Settings -> Projects.
 */

import { useLocale } from "gt-react";
import { useSyncExternalStore } from "react";
import { Button } from "~/components/ui/button";
import { useWorkspacePreferences } from "../preferences";
import { generateProjectIcon, removeProjectIcon } from "./generator";
import { getIconGenCopy } from "./i18n";
import {
  getStoreSnapshot,
  lookupProjectIcon,
  lookupProjectStatus,
  subscribeStore,
  type ProjectLike,
} from "./store";

export function ProjectAiIconActions({
  projectGroup,
  disabled,
  onClearBuiltInIcon,
}: {
  readonly projectGroup: ProjectLike | null | undefined;
  readonly disabled?: boolean;
  readonly onClearBuiltInIcon?: () => Promise<void> | void;
}) {
  const snapshot = useSyncExternalStore(subscribeStore, getStoreSnapshot, getStoreSnapshot);
  const [enhancements] = useWorkspacePreferences();
  const locale = useLocale();

  if (!enhancements.enabled || !projectGroup) {
    return null;
  }

  const copy = getIconGenCopy(locale);
  const record = lookupProjectIcon(projectGroup, [], snapshot);
  const status = lookupProjectStatus(projectGroup, [], snapshot);
  const isGenerating = status?.state === "generating";

  const handleGenerate = async () => {
    const result = await generateProjectIcon(projectGroup, {
      source: "manual",
      locale,
    });
    if (result.ok && projectGroup.projectIcon && !result.syncedToServer) {
      await onClearBuiltInIcon?.();
    }
  };

  const handleDelete = async () => {
    await removeProjectIcon(projectGroup);
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        type="button"
        disabled={Boolean(disabled) || isGenerating}
        onClick={() => {
          void handleGenerate();
        }}
      >
        {isGenerating
          ? copy.generatingButton
          : record
            ? copy.regenerateButton
            : copy.generateButton}
      </Button>
      {record ? (
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={Boolean(disabled) || isGenerating}
          onClick={() => {
            void handleDelete();
          }}
        >
          {copy.clearAiIconButton}
        </Button>
      ) : null}
    </>
  );
}
