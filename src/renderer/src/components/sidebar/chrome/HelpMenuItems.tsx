import React from 'react'
import { Keyboard, LogOut, RotateCw, School, Server } from 'lucide-react'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { useAppStore } from '@/store/index'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { showOnboardingFromRenderer } from '../../onboarding/show-onboarding-event'
import { SetupGuideProgressRing } from '../../setup-guide/SetupGuideProgressRing'
import { useTranslate } from '@/i18n/use-translate'
import { isServerFirstWebClient } from '@/web/server-first/cluster-client'
import { getMmpServerAuthHandle } from '@/web/server-first/server-bootstrap'
import type { HelpMenuDividers, SetupMilestones } from './help-menu-controller'

/** Help's Milestones row (opens the setup guide). `badge` shows done/total as text (the rail's account menu). */
export function MilestonesMenuItemContent({
  milestones,
  progress = 'ring'
}: {
  milestones: SetupMilestones
  progress?: 'ring' | 'badge'
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuItem
      onSelect={() =>
        useAppStore.getState().openModal('setup-guide', { telemetrySource: 'help_menu' })
      }
    >
      <MmpBrandMark className="size-3.5 text-muted-foreground" />
      {t('auto.components.sidebar.SidebarSettingsHelpMenu.f8a2c91d4e', 'Milestones')}
      {progress === 'badge' ? (
        <span className="ml-auto rounded-full bg-muted px-1.5 text-[10px] leading-4 text-muted-foreground tabular-nums">
          {milestones.done}/{milestones.total}
        </span>
      ) : (
        <SetupGuideProgressRing
          done={milestones.done}
          total={milestones.total}
          sizeClassName="size-4"
          className="ml-auto"
        />
      )}
    </DropdownMenuItem>
  )
}

export function HelpMenuItems({
  milestones,
  dividers,
  isRestartingOrca,
  onRestartOrca,
  lastShowOnboardingAtRef
}: {
  milestones: SetupMilestones | null
  dividers: HelpMenuDividers
  isRestartingOrca: boolean
  onRestartOrca: () => void
  onOpenFeedback: () => void
  lastShowOnboardingAtRef: React.RefObject<number>
}): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openClusterPage = useAppStore((s) => s.openClusterPage)
  const serverFirstWeb = isServerFirstWebClient()

  const handleShowOnboarding = (): void => {
    const now = Date.now()
    if (now - lastShowOnboardingAtRef.current < 500) {
      return
    }
    lastShowOnboardingAtRef.current = now
    void showOnboardingFromRenderer()
  }

  const openShortcutsSettings = (): void => {
    openSettingsTarget({ pane: 'shortcuts', repoId: null })
    openSettingsPage()
  }

  const handleLogout = (): void => {
    void getMmpServerAuthHandle()?.logout()
  }

  const innerSeparator = dividers === 'default' ? <DropdownMenuSeparator /> : null

  return (
    <>
      <DropdownMenuItem onSelect={openShortcutsSettings}>
        <Keyboard className="size-3.5" />
        {t('auto.components.sidebar.SidebarSettingsHelpMenu.e565171a7c', 'Keyboard Shortcuts')}
      </DropdownMenuItem>
      {serverFirstWeb ? (
        <DropdownMenuItem onSelect={openClusterPage}>
          <Server className="size-3.5" />
          {t('mmp.sidebar.helpMenu.clusterNodes', 'Cluster Nodes')}
        </DropdownMenuItem>
      ) : null}
      {innerSeparator}
      {milestones ? <MilestonesMenuItemContent milestones={milestones} /> : null}
      <DropdownMenuItem
        className="whitespace-nowrap"
        onClick={handleShowOnboarding}
        onSelect={handleShowOnboarding}
      >
        <School className="size-3.5" />
        {t('auto.components.sidebar.SidebarSettingsHelpMenu.b7e4d2a19c', 'Onboarding')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {serverFirstWeb ? (
        <DropdownMenuItem onSelect={handleLogout}>
          <LogOut className="size-3.5" />
          {t('mmp.sidebar.helpMenu.signOut', 'Sign Out')}
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem onSelect={onRestartOrca} disabled={isRestartingOrca}>
          <RotateCw className="size-3.5" />
          {t('mmp.sidebar.helpMenu.restartMmp', 'Restart MMP')}
        </DropdownMenuItem>
      )}
    </>
  )
}
