export type DropIndicator = 'left' | 'right' | null

// Crisp capsule insertion cue between pills without changing layout.
export function getDropIndicatorClasses(dropIndicator: DropIndicator): string {
  if (dropIndicator === 'left') {
    return "before:pointer-events-none before:absolute before:inset-y-1 before:-left-0.5 before:w-0.5 before:rounded-full before:bg-primary before:z-20 before:content-['']"
  }
  if (dropIndicator === 'right') {
    return "after:pointer-events-none after:absolute after:inset-y-1 after:-right-0.5 after:w-0.5 after:rounded-full after:bg-primary after:z-20 after:content-['']"
  }
  return ''
}

// Capsule pills carry their own smoked border & surface; plugin themes retain their accent indicator bar.
export const ACTIVE_TAB_INDICATOR_CLASSES =
  'pointer-events-none hidden [[data-plugin-theme]_&]:block absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-tab-active-indicator z-20 group-data-[single-tab]/tab-strip:hidden [[data-split-group]_[data-single-tab]_&]:block [[data-unfocused-split-group]_&]:bg-tab-unfocused-active-foreground'

export function getTabRootStateClasses(isActive: boolean): string {
  return isActive
    ? 'rounded-full border border-border bg-accent text-foreground shadow-xs [[data-unfocused-split-group]_&]:bg-secondary/80 [[data-unfocused-split-group]_&]:text-muted-foreground'
    : 'rounded-full border border-transparent bg-transparent text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground'
}

export function getTabStripBorderClasses(
  _hasTabsToRight: boolean,
  _options?: { includeTopBorder?: boolean }
): string {
  return ''
}
