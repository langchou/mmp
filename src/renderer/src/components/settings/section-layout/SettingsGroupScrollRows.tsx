import type React from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/class-names'

const SETTINGS_GROUP_BLEED_CLASS = '-mx-5'

// Past this many rows a per-item list scrolls inside its card instead of growing the page.
export const SETTINGS_GROUP_SCROLL_ROW_LIMIT = 5

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

/**
 * Rows of a list that grows with every item (one per agent, say). Up to the limit they render
 * as plain rows; past it the list scrolls with the first five rows and the top half of the sixth
 * in view, so the cut-off row shows there is more.
 */
export function SettingsGroupScrollRows({
  rowCount,
  label,
  children
}: {
  rowCount: number
  /** Names the list for a keyboard that scrolls it; include the visible heading text. */
  label: string
  children?: React.ReactNode
}): React.JSX.Element {
  if (rowCount <= SETTINGS_GROUP_SCROLL_ROW_LIMIT) {
    return <>{children}</>
  }
  return <CappedSettingsRows label={label}>{children}</CappedSettingsRows>
}

function CappedSettingsRows({
  label,
  children
}: {
  label: string
  children?: React.ReactNode
}): React.JSX.Element {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  const [scrollerFocusable, setScrollerFocusable] = useState(false)

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- track() re-observes rows on the one ResizeObserver; cleanup disconnects it and both mutation observers.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const rows = rowsRef.current
    if (!scroller || !rows) {
      return
    }
    const listRows = (): HTMLElement[] => [
      ...rows.querySelectorAll<HTMLElement>(':scope > [data-settings-row]')
    ]
    const fit = (): void => {
      const next = listRows()[SETTINGS_GROUP_SCROLL_ROW_LIMIT]
      const box = next?.getBoundingClientRect()
      const height = box ? box.top + box.height / 2 - rows.getBoundingClientRect().top : 0
      scroller.style.maxHeight = height > 0 ? `${height}px` : ''
    }
    const readFocusable = (): void =>
      setScrollerFocusable(rows.querySelector(FOCUSABLE_SELECTOR) === null)
    if (typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') {
      fit()
      readFocusable()
      return
    }
    const resize = new ResizeObserver(fit)
    let watched: HTMLElement[] = []
    const track = (): void => {
      const leading = listRows().slice(0, SETTINGS_GROUP_SCROLL_ROW_LIMIT + 1)
      for (const row of watched) {
        if (!leading.includes(row)) {
          resize.unobserve(row)
        }
      }
      for (const row of leading) {
        if (!watched.includes(row)) {
          resize.observe(row)
        }
      }
      watched = leading
      fit()
    }
    const children = new MutationObserver(track)
    children.observe(rows, { childList: true })
    track()
    const controls = new MutationObserver(readFocusable)
    controls.observe(rows, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'tabindex', 'href', 'contenteditable']
    })
    readFocusable()
    return () => {
      children.disconnect()
      controls.disconnect()
      resize.disconnect()
    }
  }, [])

  return (
    <div
      data-settings-scroll-rows=""
      className={cn(SETTINGS_GROUP_BLEED_CLASS, 'relative @container')}
    >
      <div
        ref={scrollerRef}
        data-settings-scroller=""
        {...(scrollerFocusable ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}
        className="peer scroll-py-3 overflow-y-auto overscroll-contain outline-none scrollbar-sleek scrollbar-sleek-persistent"
      >
        <div ref={rowsRef} className="ps-5 pe-[max(0px,calc(1.25rem_-_100cqi_+_100%))]">
          {children}
        </div>
      </div>
      {scrollerFocusable ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-1 start-3 end-3 rounded-xl peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring"
        />
      ) : null}
    </div>
  )
}
