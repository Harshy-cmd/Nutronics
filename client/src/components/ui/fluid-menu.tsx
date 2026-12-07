import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

interface MenuProps {
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: "left" | "right";
  showChevron?: boolean;
}

export function Menu({ trigger, children, align = "left", showChevron = true }: MenuProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative inline-block text-left">
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="cursor-pointer inline-flex items-center"
        role="button"
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        {trigger}
        {showChevron && (
          <ChevronDown className="ml-2 -mr-1 h-4 w-4 text-gray-500 dark:text-gray-400" aria-hidden="true" />
        )}
      </div>

      {isOpen && (
        <div
          className={`absolute ${
            align === "right" ? "right-0" : "left-0"
          } mt-2 w-56 rounded-md bg-white dark:bg-gray-800 shadow-lg ring-1 ring-black dark:ring-gray-700 ring-opacity-9 focus:outline-none z-50`}
          role="menu"
          aria-orientation="vertical"
          aria-labelledby="menu-button"
        >
          <div className="py-1" role="none">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

interface MenuItemProps {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  isActive?: boolean;
  label?: string;
  ariaLabel?: string;
  badge?: number | string;
  badgeClassName?: string;
  className?: string;
}

export function MenuItem({
  children,
  onClick,
  disabled = false,
  icon,
  isActive = false,
  label,
  ariaLabel,
  badge,
  badgeClassName = "doc-nav-badge",
  className = "",
}: MenuItemProps) {
  return (
    <button
      type="button"
      className={`relative flex items-center justify-center w-11 h-11 rounded-full border text-center group outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] transition-all duration-200 shadow-xs ${
        disabled
          ? "text-gray-400 dark:text-gray-500 cursor-not-allowed opacity-50"
          : isActive
            ? "text-[var(--nx-accent)] shadow-sm"
            : "text-[var(--nx-ink-muted)] hover:text-[var(--nx-accent)] hover:scale-105"
      } ${className}`}
      style={{
        backgroundColor: isActive ? "var(--nx-accent-soft)" : "var(--nx-surface)",
        borderColor: isActive ? "var(--nx-accent-border)" : "var(--nx-border)",
      }}
      role="menuitem"
      aria-label={ariaLabel || label}
      aria-current={isActive ? "page" : undefined}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <span className="flex items-center justify-center w-5 h-5">
        {icon && (
          <span className="flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
            {icon}
          </span>
        )}
        {children}
        {label ? <span className="sr-only">{label}</span> : null}
      </span>
      {badge !== undefined && badge !== null && badge !== 0 && badge !== "" ? (
        <span
          className={`${badgeClassName} absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center shadow-sm`}
          style={{
            backgroundColor: "var(--nx-wine-bright, #8F1A33)",
            color: "#FFFFFF",
          }}
        >
          {badge}
        </span>
      ) : null}
      {label ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold opacity-0 -translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-200 shadow-md border z-50"
          style={{
            backgroundColor: "var(--nx-surface)",
            borderColor: isActive ? "var(--nx-accent-border)" : "var(--nx-border)",
            color: isActive ? "var(--nx-accent)" : "var(--nx-ink)",
          }}
        >
          {label}
        </span>
      ) : null}
    </button>
  );
}

interface MenuContainerProps {
  children: React.ReactNode;
  defaultExpanded?: boolean;
  className?: string;
}

export function MenuContainer({
  children,
  defaultExpanded = false,
  className = "",
}: MenuContainerProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const childrenArray = React.Children.toArray(children);

  const handleToggle = () => {
    setIsExpanded((prev) => !prev);
  };

  return (
    <div className={`relative w-11 ${className}`} data-expanded={isExpanded}>
      {/* Container for all items */}
      <div className="relative">
        {/* First item - always visible */}
        <div
          className="relative w-11 h-11 rounded-full cursor-pointer group will-change-transform z-50"
          onClick={handleToggle}
        >
          {childrenArray[0]}
        </div>

        {/* Other items */}
        {childrenArray.slice(1).map((child, index) => {
          const itemCount = childrenArray.length - 1;
          const delayMs = isExpanded ? index * 45 : (itemCount - 1 - index) * 28;
          return (
            <div
              key={index}
              aria-hidden={!isExpanded}
              className="absolute top-0 left-0 w-11 h-11 will-change-transform"
              style={{
                transform: `translate3d(0, ${isExpanded ? (index + 1) * 56 : 0}px, 0) scale(${
                  isExpanded ? 1 : 0.82
                })`,
                opacity: isExpanded ? 1 : 0,
                pointerEvents: isExpanded ? "auto" : "none",
                zIndex: 40 - index,
                transitionProperty: "transform, opacity",
                transitionDuration: isExpanded ? "520ms, 420ms" : "380ms, 260ms",
                transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1), ease",
                transitionDelay: `${delayMs}ms`,
                backfaceVisibility: "hidden",
                WebkitFontSmoothing: "antialiased",
              }}
            >
              {child}
            </div>
          );
        })}
      </div>
    </div>
  );
}
