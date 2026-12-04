import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { MmpBrandMark } from '@/components/icons/MmpBrandMark'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { shouldShowWorktreeHistoryControls } from './titlebar-worktree-history-controls'
import {
  canGoBackWorktreeHistory,
  canGoForwardWorktreeHistory
} from '@/store/slices/ui/workspace-navigation-history'
import { useShortcutLabel } from '../../lib/keyboard/useShortcutLabel'
import { useAppStore } from '../../store/index'
import { showWorkspaceListThen } from '../../components/app-rail/app-rail-navigation'
import { selectAppRailVisible } from '../../components/app-rail/app-rail-layout'
import { hasCustomTitleBar, hasMacTrafficLights } from './app-window-chrome'
import type { AppChromeLayout } from './use-app-chrome-layout'
import {
  registerTitlebarSidebarToggle,
  unregisterTitlebarSidebarToggle
} from './titlebar-sidebar-toggle-ref'
import { useLatchedOpen } from '../root-surfaces/use-latched-open'

type TitlebarControlRole = 'menu' | 'toggle' | 'back' | 'forward'
type TitlebarControls = Record<TitlebarControlRole, HTMLButtonElement | null>
const TITLEBAR_CONTROL_ROLES: readonly TitlebarControlRole[] = ['menu', 'toggle', 'back', 'forward']

const liveTitlebarControls = new Set<TitlebarControls>()

function isFocusableControl(control: HTMLButtonElement | null): control is HTMLButtonElement {
  return control !== null && control.isConnected && !control.disabled
}

function restoreTitlebarFocus(role: TitlebarControlRole): void {
  const active = document.activeElement
  if (active !== null && active !== document.body) {
    return
  }
  for (const pick of [role, 'toggle'] as const) {
    for (const controls of liveTitlebarControls) {
      const control = controls[pick]
      if (isFocusableControl(control)) {
        control.focus({ preventScroll: true })
        return
      }
    }
  }
}

function useTitlebarControlFocusHandoff(controlsRef: React.RefObject<TitlebarControls>): void {
  useLayoutEffect(() => {
    const controls = controlsRef.current
    liveTitlebarControls.add(controls)
    return () => {
      liveTitlebarControls.delete(controls)
      if (!selectAppRailVisible(useAppStore.getState())) {
        return
      }
      const active = document.activeElement
      const role = TITLEBAR_CONTROL_ROLES.find(
        (candidate) => controls[candidate] !== null && controls[candidate] === active
      )
      if (role) {
        requestAnimationFrame(() => restoreTitlebarFocus(role))
      }
    }
  }, [controlsRef])
}

/** Reuse left chrome across full-width and sidebar-width headers so controls/popovers stay consistent. */
const MMP_BRAND_NAME = 'MMP'

export function TitlebarLeftControls({ layout }: { layout: AppChromeLayout }): React.JSX.Element {
  const t = useTranslate()
  const appBrandLabel =
    typeof window !== 'undefined' && '__ORCA_WEB_CLIENT__' in window
      ? MMP_BRAND_NAME
      : t('auto.App.5096cbbc86', 'Orca')
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const canGoBackWorktree = useAppStore(canGoBackWorktreeHistory)
  const canGoForwardWorktree = useAppStore(canGoForwardWorktreeHistory)
  const leftSidebarShortcutLabel = useShortcutLabel('sidebar.left.toggle')
  const historyBackShortcutLabel = useShortcutLabel('worktree.history.back')
  const historyForwardShortcutLabel = useShortcutLabel('worktree.history.forward')
  const [appNameMenuOpen, setAppNameMenuOpen] = useState(false)
  const hasOpenedAppNameMenu = useLatchedOpen(appNameMenuOpen)
  const registeredToggleRef = useRef<HTMLButtonElement | null>(null)
  const controlsRef = useRef<TitlebarControls>({
    menu: null,
    toggle: null,
    back: null,
    forward: null
  })
  const menuButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.menu = node
  }, [])
  const backButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.back = node
  }, [])
  const forwardButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.forward = node
  }, [])
  const sidebarToggleRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.toggle = node
    if (node) {
      registeredToggleRef.current = node
      registerTitlebarSidebarToggle(node)
    } else if (registeredToggleRef.current) {
      unregisterTitlebarSidebarToggle(registeredToggleRef.current)
      registeredToggleRef.current = null
    }
  }, [])
  useTitlebarControlFocusHandoff(controlsRef)
  const {
    titlebarLeftControlsRef,
    leftTitlebarChromeLayout,
    isFullScreen,
    showSidebar,
    showTitlebarAppName,
    activeView
  } = layout

  return (
    <div
      ref={titlebarLeftControlsRef}
      className={cn(
        'flex h-full shrink-0 items-center',
        leftTitlebarChromeLayout.isFloating ? 'w-max' : 'w-full'
      )}
    >
      <div className="flex h-full items-center gap-1.5">
        {hasMacTrafficLights && !isFullScreen ? (
          <div className="titlebar-traffic-light-pad" />
        ) : hasCustomTitleBar ? (
          <>
            <MmpBrandMark className="titlebar-logo size-4 text-foreground" />
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="titlebar-icon-button inline-flex size-6 items-center justify-center rounded-full border border-border/70 bg-secondary/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  ref={menuButtonRef}
                  aria-label={t('auto.App.8b0b8eb54f', 'Application menu')}
                  onClick={() => window.api.ui.popupMenu()}
                  {...keepPaneFocusPressProps}
                >
                  <MoreHorizontal size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('auto.App.8b0b8eb54f', 'Application menu')}
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <div className="pl-2" />
        )}
        {showSidebar && !hasCustomTitleBar && showTitlebarAppName ? (
          <ContextMenu onOpenChange={setAppNameMenuOpen}>
            <ContextMenuTrigger asChild>
              <div
                className="titlebar-app-name inline-flex items-center gap-1.5 rounded-full px-1.5"
                aria-label={appBrandLabel}
              >
                <span
                  aria-hidden="true"
                  className="mmp-silver-emblem inline-flex size-5 shrink-0 items-center justify-center rounded-md text-3xs font-bold tracking-tight"
                >
                  M
                </span>
                <span className="titlebar-app-name-main text-xs font-semibold tracking-tight text-foreground">
                  {appBrandLabel}
                </span>
              </div>
            </ContextMenuTrigger>
            {hasOpenedAppNameMenu ? (
              <ContextMenuContent>
                <ContextMenuItem
                  onSelect={() => {
                    void updateSettings({ showTitlebarAppName: false })
                  }}
                >
                  {t('auto.App.e81217c1b7', 'Hide App Name')}
                </ContextMenuItem>
              </ContextMenuContent>
            ) : null}
          </ContextMenu>
        ) : null}
        {showSidebar ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                ref={sidebarToggleRef}
                className="sidebar-toggle inline-flex size-6 items-center justify-center rounded-full border border-border/70 bg-secondary/65 !p-0 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => {
                  if (!showWorkspaceListThen(useAppStore)) {
                    toggleSidebar()
                  }
                }}
                {...keepPaneFocusPressProps}
                aria-label={t('auto.App.e4b9e7dff7', 'Toggle sidebar')}
              >
                <SidebarToggleIcon side="left" size={14} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.ce37cf5279', 'Toggle sidebar ({{value0}})', {
                value0: leftSidebarShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {shouldShowWorktreeHistoryControls(activeView) ? (
        <div className="ml-auto mr-2.5 flex items-center gap-0.5 rounded-full border border-border/60 bg-secondary/55 p-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="sidebar-toggle sidebar-toggle-compact inline-flex size-5 items-center justify-center rounded-full !p-0"
                onClick={() => useAppStore.getState().goBackWorktree()}
                disabled={!canGoBackWorktree}
                ref={backButtonRef}
                aria-label={t('auto.App.064bd07810', 'Go back')}
              >
                <ArrowLeft size={12} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.fe21e8f6f5', 'Go back ({{value0}})', {
                value0: historyBackShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="sidebar-toggle sidebar-toggle-compact inline-flex size-5 items-center justify-center rounded-full !p-0"
                onClick={() => useAppStore.getState().goForwardWorktree()}
                disabled={!canGoForwardWorktree}
                ref={forwardButtonRef}
                aria-label={t('auto.App.cf9099fe98', 'Go forward')}
              >
                <ArrowRight size={12} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.f7aa73e785', 'Go forward ({{value0}})', {
                value0: historyForwardShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}
    </div>
  )
}
