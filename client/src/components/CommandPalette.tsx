import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  BookOpen,
  CalendarCheck,
  FileText,
  Home,
  LogOut,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  User as UserIcon,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { AnimatedList } from "@/components/motion";

interface CommandItem {
  id: string;
  label: string;
  group: "Navigate" | "Actions";
  keywords: string;
  shortcut?: string;
  icon: typeof Home;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onOpenSos,
  onToggleTheme,
  onLogout,
  theme,
  role = "PATIENT",
}: {
  open: boolean;
  onClose: () => void;
  onOpenSos?: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
  theme: "light" | "dark";
  role?: string;
}) {
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items: CommandItem[] = useMemo(() => {
    const isDoctor = role === "DOCTOR";
    const isAdmin = role === "ADMIN";
    const navItems: CommandItem[] = isDoctor
      ? [
          {
            id: "doc-overview",
            label: "Overview — Patient Roster",
            group: "Navigate",
            keywords: "overview dashboard patients roster home",
            shortcut: "G O",
            icon: Home,
            run: () => navigate("/doctor/dashboard"),
          },
          {
            id: "doc-queue",
            label: "Review Queue — AI Guidance",
            group: "Navigate",
            keywords: "review queue verification pending ai answers",
            shortcut: "G Q",
            icon: ShieldCheck,
            run: () => navigate("/doctor/verification"),
          },
          {
            id: "doc-guidelines",
            label: "Care Guidelines — Clinical Protocols",
            group: "Navigate",
            keywords: "guidelines protocols limits sodium sugar rules",
            shortcut: "G G",
            icon: BookOpen,
            run: () => navigate("/doctor/guidelines"),
          },
        ]
      : isAdmin
        ? [
            {
              id: "adm-overview",
              label: "Overview — Platform Operations",
              group: "Navigate",
              keywords: "overview dashboard admin analytics kpis care activity",
              shortcut: "G O",
              icon: Home,
              run: () => navigate("/admin/dashboard"),
            },
            {
              id: "adm-users",
              label: "User Management — Staff & Patients",
              group: "Navigate",
              keywords: "users staff doctors patients assign provision",
              shortcut: "G U",
              icon: Users,
              run: () => navigate("/admin/users"),
            },
            {
              id: "adm-config",
              label: "System Settings — AI & Audit",
              group: "Navigate",
              keywords: "settings config ai engine audit banner reset",
              shortcut: "G S",
              icon: Settings,
              run: () => navigate("/admin/config"),
            },
          ]
        : [
          {
            id: "nav-home",
            label: "Overview — Daily Rhythm",
            group: "Navigate",
            keywords: "home overview dashboard today",
            shortcut: "G H",
            icon: Home,
            run: () => navigate("/patient/home"),
          },
          {
            id: "nav-diet",
            label: "My Diet Plan",
            group: "Navigate",
            keywords: "diet meal food nutrition icmr",
            shortcut: "G D",
            icon: Utensils,
            run: () => navigate("/patient/diet"),
          },
          {
            id: "nav-reminders",
            label: "Reminders",
            group: "Navigate",
            keywords: "reminders medicine water schedule",
            shortcut: "G R",
            icon: CalendarCheck,
            run: () => navigate("/patient/reminders"),
          },
          {
            id: "nav-progress",
            label: "My Progress & Vitals",
            group: "Navigate",
            keywords: "progress weight bp glucose water trends",
            shortcut: "G P",
            icon: TrendingUp,
            run: () => navigate("/patient/progress"),
          },
          {
            id: "nav-assistant",
            label: "Nutrition Assistant (AI)",
            group: "Navigate",
            keywords: "ai assistant chat doctor review",
            shortcut: "G A",
            icon: Sparkles,
            run: () => navigate("/patient/assistant"),
          },
          {
            id: "nav-records",
            label: "Health Records Vault",
            group: "Navigate",
            keywords: "records labs prescriptions upload pdf",
            shortcut: "G L",
            icon: FileText,
            run: () => navigate("/patient/records"),
          },
          {
            id: "nav-profile",
            label: "Profile & Settings",
            group: "Navigate",
            keywords: "profile settings accessibility contacts",
            shortcut: "G S",
            icon: UserIcon,
            run: () => navigate("/patient/profile"),
          },
        ];

    const actionItems: CommandItem[] = [
      ...(!isDoctor && !isAdmin && onOpenSos
        ? [
            {
              id: "act-sos",
              label: "Record SOS Emergency",
              group: "Actions" as const,
              keywords: "sos emergency alert clinic help",
              icon: AlertTriangle,
              run: onOpenSos,
            },
          ]
        : []),
      {
        id: "act-theme",
        label: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
        group: "Actions",
        keywords: "theme dark light mode",
        icon: theme === "dark" ? Sun : Moon,
        run: onToggleTheme,
      },
      {
        id: "act-logout",
        label: "Sign out",
        group: "Actions",
        keywords: "logout sign out",
        icon: LogOut,
        run: onLogout,
      },
    ];

    return [...navItems, ...actionItems];
  }, [navigate, onLogout, onOpenSos, onToggleTheme, role, theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && document.activeElement === inputRef.current && filtered[0]) {
        e.preventDefault();
        filtered[0].run();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtered, onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-start justify-center pt-[14vh] px-4"
          style={{ backgroundColor: "rgba(10, 8, 9, 0.62)", backdropFilter: "blur(6px)" }}
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? undefined : { opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            className="w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl"
            style={{
              backgroundColor: "var(--nx-surface)",
              borderColor: "var(--nx-border)",
              color: "var(--nx-ink)",
            }}
            initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center gap-3 px-4 py-3 border-b"
              style={{ borderColor: "var(--nx-border)" }}
            >
              <Search size={17} style={{ color: "var(--nx-pink)" }} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to page or action…"
                aria-label="Search commands"
                className="flex-1 bg-transparent text-sm outline-none"
                style={{ color: "var(--nx-ink)" }}
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                className="p-1 rounded-lg hover:opacity-80"
                style={{ color: "var(--nx-ink-muted)" }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-2">
              {filtered.length === 0 ? (
                <div className="py-8 text-center text-sm" style={{ color: "var(--nx-ink-muted)" }}>
                  No matching pages or actions.
                </div>
              ) : (
                <AnimatedList
                  key={query}
                  theme={theme}
                  animation={prefersReduced ? "none" : "pop"}
                  stagger={0.05}
                  showGradients
                  fadeSize={56}
                  displayScrollbar
                  frame={false}
                  selectOnHover
                  enableArrowNavigation
                  loop
                  initialSelectedIndex={0}
                  accentColor="#D75D68"
                  radius={14}
                  gap={8}
                  width="100%"
                  maxHeight={340}
                  items={filtered.map((item) => {
                    const Icon = item.icon;
                    return {
                      id: item.id,
                      icon: (
                        <Icon
                          size={17}
                          style={{ color: item.id === "act-sos" ? "var(--nx-coral)" : "var(--nx-pink)" }}
                          aria-hidden="true"
                        />
                      ),
                      title: item.label,
                      meta: item.shortcut ?? item.group,
                    };
                  })}
                  onItemSelect={(_, index) => {
                    const chosen = filtered[index];
                    if (chosen) {
                      chosen.run();
                      onClose();
                    }
                  }}
                  style={
                    theme === "dark"
                      ? ({
                          "--al-tile": "linear-gradient(180deg, #1E191A 0%, #161314 100%)",
                          "--al-tile-edge": "rgba(215, 93, 104, 0.14)",
                          "--al-tile-highlight": "rgba(255, 255, 255, 0.05)",
                          "--al-well": "rgba(143, 26, 51, 0.24)",
                          "--al-ink": "#F3ECEE",
                          "--al-muted": "#D5BFC1",
                        } as React.CSSProperties)
                      : ({
                          "--al-tile": "linear-gradient(180deg, #FFFFFF 0%, #F9F2F3 100%)",
                          "--al-tile-edge": "rgba(143, 26, 51, 0.14)",
                          "--al-well": "rgba(143, 26, 51, 0.10)",
                          "--al-ink": "#1D1B1C",
                          "--al-muted": "#574143",
                        } as React.CSSProperties)
                  }
                />
              )}
            </div>

            <div
              className="px-4 py-2 border-t flex items-center justify-between text-[11px]"
              style={{
                borderColor: "var(--nx-border)",
                backgroundColor: "var(--nx-surface-low)",
                color: "var(--nx-ink-muted)",
              }}
            >
              <span>↑↓ Navigate · ↵ Select · Esc Close</span>
              <span>⌘K</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
