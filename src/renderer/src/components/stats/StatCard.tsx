type StatCardProps = {
  label: string
  value: string
  icon: React.ReactNode
}

export function StatCard({ label, value, icon }: StatCardProps): React.JSX.Element {
  return (
    <div className="mmp-bento-card flex items-center gap-3.5 rounded-2xl border border-border bg-card px-4 py-3.5">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-secondary/80 text-muted-foreground">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-words text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground">
          {value}
        </p>
      </div>
    </div>
  )
}
