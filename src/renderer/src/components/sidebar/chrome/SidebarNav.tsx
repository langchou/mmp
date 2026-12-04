import React from 'react'
import { BookOpen, Files, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { SetupGuideSidebarEntry } from '../../setup-guide/SetupGuideSidebarEntry'
import { SidebarClusterNavButton } from '../../cluster/SidebarClusterNavButton'
import { HideSidebarMenu, SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from './sidebar-nav-controls'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { selectAppRailVisible } from '../../app-rail/app-rail-layout'

export function shouldShowMobileButton(
  _settings: Partial<Pick<GlobalSettings, 'showMobileButton'>> | null | undefined
): boolean {
  return false
}

export function shouldShowAutomationsButton(
  _settings: Partial<Pick<GlobalSettings, 'showAutomationsButton'>> | null | undefined
): boolean {
  return false
}

export function shouldShowArtifactsButton(
  settings: Partial<Pick<GlobalSettings, 'showArtifactsButton'>> | null | undefined
): boolean {
  return settings?.showArtifactsButton === true
}

export function shouldShowSkillsButton(
  settings: Partial<Pick<GlobalSettings, 'showSkillsButton'>> | null | undefined
): boolean {
  return settings?.showSkillsButton === true
}

export function shouldShowAgentDashboardButton(
  settings: Partial<Pick<GlobalSettings, 'experimentalAgentDashboardPopout'>> | null | undefined
): boolean {
  return settings?.experimentalAgentDashboardPopout === true
}

const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('../../dashboard/sidebar/AgentDashboardSidebarEntry')
)
const LazySidebarTaskNavButton = lazyWithRetry(
  () =>
    import('./SidebarTaskNavButton').then((module) => ({
      default: module.SidebarTaskNavButton
    })),
  { reloadKey: 'sidebar-task-nav-button' }
)

const SidebarNav = React.memo(function SidebarNav() {
  const t = useTranslate()
  const botsEnabled = useBotsEnabled()
  // Subscribe across this memo boundary; translate still handles pseudo-localization.
  useTranslation()
  const worktreePaletteShortcutCombos = useShortcutKeyComboDetails('worktree.palette')
  const openArtifactsPage = useAppStore((s) => s.openArtifactsPage)
  const openSkillsPage = useAppStore((s) => s.openSkillsPage)
  const openModal = useAppStore((s) => s.openModal)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const activeView = useAppStore((s) => s.activeView)
  const showAgentDashboardButton = useAppStore((s) => shouldShowAgentDashboardButton(s.settings))
  const showArtifactsButton = useAppStore((s) => shouldShowArtifactsButton(s.settings))
  const showSkillsButton = useAppStore((s) => shouldShowSkillsButton(s.settings))
  // With the experimental rail on, Tasks, Artifacts, and Skills live on the rail instead.
  const appRailVisible = useAppStore(selectAppRailVisible)
  const artifactsActive = activeView === 'artifacts'
  const skillsActive = activeView === 'skills'
  const hideArtifactsButton = React.useCallback(() => {
    void updateSettings({ showArtifactsButton: false })
  }, [updateSettings])
  const hideSkillsButton = React.useCallback(() => {
    void updateSettings({ showSkillsButton: false })
  }, [updateSettings])

  return (
    <div
      className="flex flex-col gap-1 px-2.5 pt-2 pb-1.5"
      data-contextual-tour-target="sidebar-navigation"
    >
      <button
        type="button"
        onClick={() => openModal('worktree-palette')}
        aria-label={
          botsEnabled
            ? t('bots.palette.sidebarSearchLabel', 'Search bots, workspaces, and browser tabs')
            : t(
                'auto.components.sidebar.SidebarNav.0c3395fd32',
                'Search worktrees and browser tabs'
              )
        }
        className="group flex h-8 w-full cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-secondary/70 px-3 text-left text-[13px] font-medium tracking-tight text-muted-foreground transition-colors hover:border-border hover:bg-secondary hover:text-foreground"
      >
        <Search className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="flex-1">
          {t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
        </span>
        <span className="pointer-events-none hidden shrink-0 items-center gap-1 group-hover:flex group-focus-within:flex">
          {worktreePaletteShortcutCombos.map((combo) => (
            <ShortcutKeyCombo
              key={combo.keys.join('-')}
              keys={combo.keys}
              doubleTap={combo.doubleTap}
              size="compact"
            />
          ))}
        </span>
      </button>
      <div className="[&>button]:rounded-full [&>button]:border [&>button]:border-transparent [&>button]:px-3 [&>button[aria-current=page]]:border-border [&>button[aria-current=page]]:bg-accent [&>button[aria-current=page]]:shadow-xs">
        <SidebarClusterNavButton />
      </div>
      {isWebClientLocation() ? null : <SetupGuideSidebarEntry />}
      {appRailVisible ? null : (
        <React.Suspense fallback={null}>
          <LazySidebarTaskNavButton />
        </React.Suspense>
      )}
      {showArtifactsButton && !appRailVisible ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              onClick={openArtifactsPage}
              aria-current={artifactsActive ? 'page' : undefined}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
                artifactsActive
                  ? 'border-border bg-accent text-foreground shadow-xs'
                  : 'border-transparent text-muted-foreground hover:border-border/60 hover:bg-secondary/65 hover:text-foreground'
              )}
            >
              <Files
                className={cn(
                  'size-4 shrink-0',
                  !artifactsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                )}
                strokeWidth={artifactsActive ? 2.25 : 1.75}
              />
              <span className="flex-1">
                {t('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')}
              </span>
              {artifactsActive ? (
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full border-[1.5px] border-status-success"
                />
              ) : null}
            </button>
          </ContextMenuTrigger>
          <HideSidebarMenu onHide={hideArtifactsButton} />
        </ContextMenu>
      ) : null}
      {showSkillsButton && !appRailVisible ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              onClick={openSkillsPage}
              aria-current={skillsActive ? 'page' : undefined}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
                skillsActive
                  ? 'border-border bg-accent text-foreground shadow-xs'
                  : 'border-transparent text-muted-foreground hover:border-border/60 hover:bg-secondary/65 hover:text-foreground'
              )}
            >
              <BookOpen
                className={cn(
                  'size-4 shrink-0',
                  !skillsActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME
                )}
                strokeWidth={skillsActive ? 2.25 : 1.75}
              />
              <span className="flex-1">
                {t('auto.components.sidebar.SidebarNav.skills', 'Skills')}
              </span>
              {skillsActive ? (
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full border-[1.5px] border-status-success"
                />
              ) : null}
            </button>
          </ContextMenuTrigger>
          <HideSidebarMenu onHide={hideSkillsButton} />
        </ContextMenu>
      ) : null}
      {showAgentDashboardButton ? (
        <React.Suspense fallback={null}>
          <AgentDashboardSidebarEntry />
        </React.Suspense>
      ) : null}
    </div>
  )
})

export default SidebarNav
