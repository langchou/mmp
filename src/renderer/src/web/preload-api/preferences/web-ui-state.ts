import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { normalizeAgentActivityDisplayMode } from '../../../../../shared/agent-status/presentation/agent-activity-display-mode'
import {
  normalizeWorktreeCardProperties,
  getWorktreeCardModeProperties
} from '../../../../../shared/worktree/row-display/card-properties'
import {
  normalizeContextualTourIds,
  type ContextualTourId
} from '../../../../../shared/feature-education/contextual-tours/contextual-tours'

import {
  normalizeFeatureInteractions,
  type FeatureInteractionState
} from '../../../../../shared/feature-education/interactions/feature-interactions'
import type { FeatureInteractionId } from '../../../../../shared/feature-education/interactions/feature-interaction-catalog'
import type {
  PairedUiState,
  PairingLocalUiField
} from '../../../../../shared/remote-runtime/pairing/pairing-local-ui-fields'
import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { normalizeStatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { normalizeStatusBarUsageFormat } from '../../../../../shared/status-bar/status-bar-usage-format'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { mergeWorkspaceCleanupUIState } from '../../../../../shared/workspace-cleanup/workspace-cleanup-ui-state'
import { getDefaultUIState } from '../../../../../shared/orca-profiles/constants'
import { pinnedBotUiState } from './paired-bot-ui-state'
import { getStoredSettings } from './web-preferences-store'
import { SETTINGS_STORAGE_KEY, UI_STORAGE_KEY, readJson, writeJson } from '../web-storage'

const MOBILE_VIEWPORT_BREAKPOINT_PX = 768

function isNarrowMobileViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.innerWidth > 0 &&
    window.innerWidth < MOBILE_VIEWPORT_BREAKPOINT_PX
  )
}

function isSavedThemePreference(value: unknown): value is GlobalSettings['theme'] {
  return value === 'dark' || value === 'light' || value === 'system'
}

// Paint Server-First auth/bootstrap screens in Obsidian Dark before App mounts when no theme is saved yet.
function syncInitialWebDocumentTheme(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  const storedRaw = readJson<Partial<GlobalSettings>>(SETTINGS_STORAGE_KEY, {})
  const initialTheme = isSavedThemePreference(storedRaw.theme) ? storedRaw.theme : 'dark'
  applyDocumentTheme(initialTheme, { disableTransitions: false })
}

syncInitialWebDocumentTheme()

function readStoredSettingsWithDarkWebDefault(): GlobalSettings {
  const storedRaw = readJson<Partial<GlobalSettings>>(SETTINGS_STORAGE_KEY, {})
  const settings = getStoredSettings()
  if (isSavedThemePreference(storedRaw.theme)) {
    return settings
  }
  const darkDefaulted: GlobalSettings = { ...settings, theme: 'dark' }
  try {
    writeJson(SETTINGS_STORAGE_KEY, {
      ...readJson<Partial<GlobalSettings>>(SETTINGS_STORAGE_KEY, {}),
      theme: 'dark'
    })
  } catch {
    // Storage can be full or denied in restricted browsers.
  }
  if (typeof document !== 'undefined') {
    applyDocumentTheme('dark', { disableTransitions: false })
  }
  return darkDefaulted
}

export function mergeWebUIState(
  base: PersistedUIState,
  updates: Partial<PersistedUIState>
): PersistedUIState {
  const { featureInteractionTelemetryBuckets: _reserved, ...safeUpdates } =
    updates as Partial<PersistedUIState> & {
      featureInteractionTelemetryBuckets?: unknown
    }
  void _reserved
  return {
    ...base,
    ...safeUpdates,
    workspaceCleanup: mergeWorkspaceCleanupUIState(
      base.workspaceCleanup,
      safeUpdates.workspaceCleanup
    ),
    worktreeCardProperties: normalizeWorktreeCardProperties(
      safeUpdates.worktreeCardProperties ?? base.worktreeCardProperties
    ),
    _worktreeCardModeDefaulted:
      safeUpdates._worktreeCardModeDefaulted ?? base._worktreeCardModeDefaulted,
    agentActivityDisplayMode: normalizeAgentActivityDisplayMode(
      safeUpdates.agentActivityDisplayMode ?? base.agentActivityDisplayMode
    ),
    usagePercentageDisplay: normalizeUsagePercentageDisplay(
      safeUpdates.usagePercentageDisplay ?? base.usagePercentageDisplay
    ),
    statusBarUsageMode: normalizeStatusBarUsageMode(
      safeUpdates.statusBarUsageMode ?? base.statusBarUsageMode
    ),
    statusBarUsageFormat: normalizeStatusBarUsageFormat(
      safeUpdates.statusBarUsageFormat ?? base.statusBarUsageFormat
    )
  }
}

export function mergeHostWebUIState(
  local: PersistedUIState,
  incoming: PairedUiState
): PersistedUIState {
  // All PersistedUIState members are optional; satisfies Record catches newly omitted keys that Pick would accept.
  const pinned = {
    automationHostFilter: local.automationHostFilter,
    hideWorkspacesFromOtherDevices: local.hideWorkspacesFromOtherDevices === true,
    manualRepoOrder: local.manualRepoOrder,
    workspaceHostOrder: local.workspaceHostOrder,
    sidebarOpen: local.sidebarOpen,
    uiZoomLevel: local.uiZoomLevel,
    activityBarPosition: local.activityBarPosition,
    activityBarOrder: local.activityBarOrder,
    activityBarBotOrder: local.activityBarBotOrder,
    activityBarHidden: local.activityBarHidden,
    showAgentModels: local.showAgentModels === true,
    agentsVisibleHostIds: local.agentsVisibleHostIds,
    agentsFilterRepoIds: local.agentsFilterRepoIds,
    agentsHideWorkspacesFromOtherDevices: local.agentsHideWorkspacesFromOtherDevices === true,
    agentsHideAutomationGeneratedWorkspaces: local.agentsHideAutomationGeneratedWorkspaces === true,
    agentsHideCliCreatedWorkspaces: local.agentsHideCliCreatedWorkspaces === true,
    ...pinnedBotUiState(local),
    agentsShowChildAgents: local.agentsShowChildAgents,
    agentsCompactMode: local.agentsCompactMode,
    agentsShowSearch: local.agentsShowSearch,
    agentsReadFilter: local.agentsReadFilter,
    agentsGroupBy: local.agentsGroupBy,
    activityClearedAtByPaneKey: local.activityClearedAtByPaneKey,
    manuallyUnreadTurnsByPaneKey: local.manuallyUnreadTurnsByPaneKey,
    wslMovedSectionCollapsed: local.wslMovedSectionCollapsed,
    hiddenWslMovedProjectKeys: local.hiddenWslMovedProjectKeys
  } satisfies Record<PairingLocalUiField, unknown> & Partial<PersistedUIState>
  return {
    ...mergeWebUIState(local, incoming),
    ...pinned,
    // Keep narrow mobile viewports from inheriting the host's desktop right-sidebar default.
    ...(isNarrowMobileViewport() ? { rightSidebarOpen: local.rightSidebarOpen } : {}),
    // Old hosts omit this field; a cached arm must not make their strict ui.set reject mode changes.
    statusBarCompactChangeNoticeDismissed: incoming.statusBarCompactChangeNoticeDismissed !== false
  }
}

export function mergeFeatureInteractionState(
  current: PersistedUIState['featureInteractions'],
  incoming: PersistedUIState['featureInteractions']
): FeatureInteractionState {
  const currentNormalized = normalizeFeatureInteractions(current)
  const incomingNormalized = normalizeFeatureInteractions(incoming)
  const merged: FeatureInteractionState = { ...currentNormalized }
  for (const [id, incomingRecord] of Object.entries(incomingNormalized)) {
    const featureId = id as FeatureInteractionId
    const currentRecord = currentNormalized[featureId]
    merged[featureId] = currentRecord
      ? {
          firstInteractedAt: Math.min(
            currentRecord.firstInteractedAt,
            incomingRecord.firstInteractedAt
          ),
          interactionCount: Math.max(
            currentRecord.interactionCount,
            incomingRecord.interactionCount
          )
        }
      : incomingRecord
  }
  return merged
}

export function mergeContextualTourSeenIds(
  current: PersistedUIState['contextualToursSeenIds'],
  incoming: PersistedUIState['contextualToursSeenIds']
): ContextualTourId[] {
  const merged = new Set<ContextualTourId>(normalizeContextualTourIds(current))
  for (const id of normalizeContextualTourIds(incoming)) {
    merged.add(id)
  }
  return [...merged]
}

export function mergeOsc52ClipboardNoticePending(
  current: PersistedUIState,
  incoming: PairedUiState
): boolean {
  return (
    current.osc52ClipboardDefaultOnNoticePending === true ||
    incoming.osc52ClipboardDefaultOnNoticePending === true
  )
}

type ProjectLocalWebUIState = (stored: Partial<PersistedUIState>) => PersistedUIState

export function readLocalWebUIState(): PersistedUIState
export function readLocalWebUIState<T>(read: (project: ProjectLocalWebUIState) => T): T
export function readLocalWebUIState<T>(
  read?: (project: ProjectLocalWebUIState) => T
): PersistedUIState | T {
  const defaults = getDefaultUIState()
  // Settings migration runs before seeding the Web Obsidian Dark default so cohort detection stays intact.
  const storedSettings = readStoredSettingsWithDarkWebDefault()
  const base = {
    ...defaults,
    worktreeCardProperties: getWorktreeCardModeProperties(
      storedSettings.compactWorktreeCards ? 'Compact' : 'Default'
    )
  }
  const narrowViewport = isNarrowMobileViewport()
  const project: ProjectLocalWebUIState = (stored) =>
    mergeWebUIState(base, {
      ...stored,
      sidebarOpen:
        typeof stored.sidebarOpen === 'boolean'
          ? stored.sidebarOpen
          : narrowViewport
            ? false
            : defaults.sidebarOpen,
      rightSidebarOpen:
        typeof stored.rightSidebarOpen === 'boolean'
          ? stored.rightSidebarOpen
          : narrowViewport
            ? false
            : storedSettings.rightSidebarOpenByDefault
    })
  return read ? read(project) : project(readJson<Partial<PersistedUIState>>(UI_STORAGE_KEY, {}))
}
