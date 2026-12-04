import React from 'react'

export function EmptyState({
  heading,
  supportingText
}: {
  heading: string
  supportingText: string
}): React.JSX.Element {
  return (
    <div className="px-2.5 py-2">
      <div className="mmp-bento-card px-4 py-5">
        <div className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
          {heading}
        </div>
        <div className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {supportingText}
        </div>
      </div>
    </div>
  )
}
