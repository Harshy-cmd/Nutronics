import * as React from "react"
import { cn } from "cn"

function TabsList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="tablist"
      data-slot="tabs-list"
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface-low)] p-1",
        className
      )}
      {...props}
    />
  )
}

function TabsTrigger({
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-slot="tabs-trigger"
      data-state={active ? "active" : "inactive"}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer",
        active
          ? "bg-[var(--nx-surface)] text-[var(--nx-ink)] shadow-xs"
          : "text-[var(--nx-ink-muted)] hover:text-[var(--nx-ink)]",
        className
      )}
      {...props}
    />
  )
}

export { TabsList, TabsTrigger }
