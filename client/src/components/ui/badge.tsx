import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[var(--nx-accent)] text-white",
        secondary:
          "border-[var(--nx-border)] bg-[var(--nx-surface-low)] text-[var(--nx-ink-muted)]",
        stable:
          "border-[color-mix(in_srgb,var(--nx-emerald)_28%,transparent)] bg-[color-mix(in_srgb,var(--nx-emerald)_12%,transparent)] text-[var(--nx-emerald)]",
        warning:
          "border-[color-mix(in_srgb,var(--nx-amber)_28%,transparent)] bg-[color-mix(in_srgb,var(--nx-amber)_12%,transparent)] text-[var(--nx-amber)]",
        critical:
          "border-[color-mix(in_srgb,var(--nx-coral)_35%,transparent)] bg-[color-mix(in_srgb,var(--nx-coral)_14%,transparent)] text-[var(--nx-coral)]",
        info:
          "border-[color-mix(in_srgb,var(--nx-blue)_28%,transparent)] bg-[color-mix(in_srgb,var(--nx-blue)_12%,transparent)] text-[var(--nx-blue)]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
)

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
