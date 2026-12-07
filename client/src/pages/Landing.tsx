import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  EyeOff,
  FileText,
  FolderOpen,
  Link2,
  Lock,
  Menu,
  Moon,
  Shield,
  ShieldCheck,
  Stethoscope,
  Sun,
  User as UserIcon,
  Utensils,
  X,
} from "lucide-react";

import type { User } from "../types";
import { DEMO_ACCOUNTS } from "../demoAccounts";
import { DISCLAIMER } from "../constants";
import { useTheme } from "../hooks/useTheme";

type HeroTab = "reminders" | "ai";
type DemoRole = "patient" | "doctor" | "admin";
type MealFilterKey = "low-sodium" | "high-protein" | "7-day" | "swap";

interface DemoConfig {
  portal: string;
  title: string;
  reviewer: string;
  metricLabel: string;
  metricVal: string;
  metricTarget: string;
  pct: string;
  vitals: string;
}

const DEMO_CONFIGS: Record<DemoRole, DemoConfig> = {
  patient: {
    portal: "LIVE PREVIEW · PATIENT PORTAL",
    title: "Aarav Sharma · Care rhythm",
    reviewer: "Reviewed by Dr. Mehta",
    metricLabel: "TODAY'S CALORIES",
    metricVal: "830",
    metricTarget: "/ 1,800 kcal",
    pct: "46%",
    vitals: "BP 128/82 · steady",
  },
  doctor: {
    portal: "LIVE PREVIEW · DOCTOR TRIAGE",
    title: "Dr. Kavita Mehta · 18 active patients",
    reviewer: "3 AI replies awaiting review",
    metricLabel: "ROSTER ADHERENCE",
    metricVal: "88%",
    metricTarget: "7-day average",
    pct: "88%",
    vitals: "2 flagged glucose spikes",
  },
  admin: {
    portal: "LIVE PREVIEW · ADMIN CONSOLE",
    title: "Apollo Care Clinic · Telemetry",
    reviewer: "Audit stream active",
    metricLabel: "AUTO-VERIFY RATE",
    metricVal: "94%",
    metricTarget: "ICMR-NIN grounded",
    pct: "94%",
    vitals: "Zero PII leaks · 100% consent",
  },
};

const MARQUEE_DISHES = [
  "Chole",
  "Moong dal",
  "Palak paneer",
  "Khichdi",
  "Ragi dosa",
  "Rajma",
  "Bajra roti",
  "Curd rice",
  "Methi thepla",
  "Sambar",
  "Poha",
  "Lauki sabzi",
];

const HEATMAP_PATTERNS: Record<MealFilterKey, number[]> = {
  "low-sodium": [2, 2, 1, 2, 2, 1, 2, 2, 1, 2, 2, 2, 1, 2, 1, 2, 2, 1, 2, 2, 2],
  "high-protein": [1, 2, 2, 1, 2, 2, 2, 2, 2, 1, 2, 1, 2, 2, 2, 1, 2, 2, 1, 2, 1],
  "7-day": [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2],
  swap: [1, 1, 2, 2, 1, 2, 1, 2, 1, 2, 1, 2, 2, 1, 2, 2, 1, 1, 2, 1, 2],
};

const HEATMAP_LABELS: Record<MealFilterKey, string> = {
  "low-sodium": "Low-sodium",
  "high-protein": "High protein",
  "7-day": "7-day grid",
  swap: "Dish swap",
};

const MEAL_FILTERS: { key: MealFilterKey; label: string }[] = [
  { key: "low-sodium", label: "Low-sodium filter" },
  { key: "high-protein", label: "High protein" },
  { key: "7-day", label: "7-day grid" },
  { key: "swap", label: "Dish swap" },
];

const TIMELINE_STEPS = [
  {
    num: "01",
    title: "Set your health profile",
    desc: "Add your conditions, food preferences and emergency contacts, with explicit consent.",
  },
  {
    num: "02",
    title: "Follow your daily rhythm",
    desc: "Check off medicines, water and meals, and log weight, BP and glucose in under a minute.",
  },
  {
    num: "03",
    title: "Ask with transparent trust",
    desc: "Get plain-language answers. Sensitive questions go to your clinician automatically.",
  },
  {
    num: "04",
    title: "Share clinic-ready insight",
    desc: "Your care team sees adherence, sodium trends and SOS notices on one chart.",
  },
];

const FAQS = [
  {
    q: "Is Nutronics a medical diagnosis or emergency service?",
    a: "No. Nutronics provides structured nutrition tracking, ICMR-NIN meal planning, and clinician-reviewed guidance. SOS recording notifies your assigned clinic in-app and displays your saved emergency contacts rather than dialing emergency services.",
  },
  {
    q: "How does doctor review of AI nutrition answers work?",
    a: "Every AI response displays a clear trust label. Routine food-swap questions are grounded in the ICMR-NIN dataset, while medication, lab-value, or symptom questions automatically route to your assigned doctor's review queue for approval or annotation.",
  },
  {
    q: "What happens if I delete a health record?",
    a: "Deleted lab reports and prescriptions enter a 30-day recovery window so an accidental tap never loses important history. After 30 days, or upon immediate permanent purge, they are removed.",
  },
  {
    q: "How do reminders work?",
    a: "Medicines, meals and water sit on one daily timeline. Tick them off as you go, undo with a single tap, and watch your weekly streak build.",
  },
];

const NAV_ITEMS = [
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How it works" },
  { id: "workspaces", label: "Workspaces" },
  { id: "safety", label: "Safety" },
  { id: "faq", label: "FAQ" },
];

const LANDING_STYLES = `
  .nx-stitch {
    --st-gold: #C9A66B;
    --st-burgundy: #2A0507;
    --st-on-burgundy: #F5F0E8;
    --st-live: #2E8B57;
    --st-sos: #D9434E;

    --st-primary: #6E1423;
    --st-on-primary: #FFFFFF;
    --st-primary-container: #F5E2E5;
    --st-on-primary-container: #4D0011;
    --st-secondary: #765A26;
    --st-bg: #F7F3EA;
    --st-surface: #F7F3EA;
    --st-surface-low: #EFEAE0;
    --st-surface-mid: #EBE5D9;
    --st-surface-high: #E4DDD0;
    --st-ink: #1C1917;
    --st-ink-muted: #5C534E;
    --st-outline: #8C827A;
    --st-outline-variant: #DDD5C7;

    --st-font-display: "Newsreader", Georgia, serif;
    --st-font-body: "Inter", system-ui, -apple-system, sans-serif;
    --st-font-mono: "JetBrains Mono", ui-monospace, monospace;

    min-height: 100vh;
    background-color: var(--st-bg);
    color: var(--st-ink);
    font-family: var(--st-font-body);
    -webkit-font-smoothing: antialiased;
    transition: background-color 400ms ease-in-out, color 400ms ease-in-out;
    animation: stPageFadeIn 500ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }

  [data-theme="dark"] .nx-stitch {
    --st-primary: #D9606A;
    --st-on-primary: #1A0507;
    --st-primary-container: #3B1216;
    --st-on-primary-container: #FFDADA;
    --st-secondary: #E6C184;
    --st-bg: #0D0B0B;
    --st-surface: #0D0B0B;
    --st-surface-low: #161313;
    --st-surface-mid: #1E1919;
    --st-surface-high: #272121;
    --st-ink: #F5F0E8;
    --st-ink-muted: #B8AEA6;
    --st-outline: #7D736D;
    --st-outline-variant: #2C2525;
  }

  .nx-stitch ::selection {
    background: var(--st-primary);
    color: var(--st-on-primary);
  }

  .st-font-display { font-family: var(--st-font-display); }
  .st-font-body { font-family: var(--st-font-body); }
  .st-font-mono { font-family: var(--st-font-mono); }

  .st-eyebrow {
    font-family: var(--st-font-body);
    font-size: 11px;
    line-height: 16px;
    letter-spacing: 1.8px;
    font-weight: 600;
    text-transform: uppercase;
  }

  .st-display-lg {
    font-family: var(--st-font-display);
    font-size: 36px;
    line-height: 40px;
    letter-spacing: -0.6px;
    font-weight: 500;
  }
  @media (min-width: 1024px) {
    .st-display-lg {
      font-size: 60px;
      line-height: 64px;
      letter-spacing: -1.2px;
    }
  }

  .st-headline-lg {
    font-family: var(--st-font-display);
    font-size: 30px;
    line-height: 36px;
    letter-spacing: -0.5px;
    font-weight: 500;
  }
  @media (min-width: 1024px) {
    .st-headline-lg {
      font-size: 44px;
      line-height: 50px;
      letter-spacing: -0.8px;
    }
  }

  .st-headline-md {
    font-family: var(--st-font-display);
    font-size: 32px;
    line-height: 38px;
    letter-spacing: -0.4px;
    font-weight: 500;
  }

  .st-title-lg {
    font-family: var(--st-font-display);
    font-size: 24px;
    line-height: 30px;
    letter-spacing: -0.2px;
    font-weight: 500;
  }

  @keyframes stPageFadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .st-reveal-line-wrap {
    overflow: hidden;
    display: block;
  }
  @keyframes stLineSlideUp {
    from { transform: translateY(105%); opacity: 0; }
    to { transform: translateY(0); opacity: 1; }
  }
  .st-reveal-line {
    display: inline-block;
    transform: translateY(105%);
    opacity: 0;
    animation: stLineSlideUp 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  .st-reveal-line-1 { animation-delay: 120ms; }
  .st-reveal-line-2 { animation-delay: 240ms; }
  .st-reveal-line-3 { animation-delay: 360ms; }

  @keyframes stHeroFadeUp {
    from { transform: translateY(18px); opacity: 0; }
    to { transform: translateY(0); opacity: 1; }
  }
  .st-hero-stagger {
    opacity: 0;
    animation: stHeroFadeUp 650ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }

  @keyframes stDrawUnderline {
    from { stroke-dashoffset: 240; }
    to { stroke-dashoffset: 0; }
  }
  .st-gold-underline-path {
    stroke-dasharray: 240;
    stroke-dashoffset: 240;
    animation: stDrawUnderline 850ms cubic-bezier(0.22, 1, 0.36, 1) 700ms forwards;
  }

  .st-sr-item {
    opacity: 0;
    transform: translateY(24px);
    transition: opacity 650ms cubic-bezier(0.16, 1, 0.3, 1), transform 650ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .st-sr-item.is-visible {
    opacity: 1;
    transform: translateY(0);
  }

  .st-hero-grid-bg {
    background-image:
      linear-gradient(to right, rgba(110, 20, 35, 0.045) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(110, 20, 35, 0.045) 1px, transparent 1px);
    background-size: 48px 48px;
  }
  [data-theme="dark"] .nx-stitch .st-hero-grid-bg {
    background-image:
      linear-gradient(to right, rgba(217, 96, 106, 0.06) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(217, 96, 106, 0.06) 1px, transparent 1px);
  }

  .st-burgundy-lines-bg {
    background-image: repeating-linear-gradient(
      to right,
      rgba(201, 166, 107, 0.06) 0px,
      rgba(201, 166, 107, 0.06) 1px,
      transparent 1px,
      transparent 44px
    );
    background-position: var(--lines-offset, 0px) 0px;
  }

  @keyframes stGentleFloat {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-8px); }
  }
  @keyframes stGentleBob {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-5px); }
  }
  .st-float-card { animation: stGentleFloat 6s ease-in-out infinite; }
  .st-bob-chip-1 { animation: stGentleBob 4.6s ease-in-out infinite; }
  .st-bob-chip-2 { animation: stGentleBob 5.4s ease-in-out 1.2s infinite; }

  @keyframes stShimmerSlide {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(200%); }
  }
  .st-card-shimmer::after {
    content: "";
    position: absolute;
    inset: 0;
    width: 50%;
    background: linear-gradient(90deg, transparent, rgba(201, 166, 107, 0.7), transparent);
    animation: stShimmerSlide 3.2s ease-in-out infinite;
  }

  @keyframes stBreathingGlow {
    0%, 100% { box-shadow: 0 12px 36px -12px rgba(110, 20, 35, 0.14); }
    50% { box-shadow: 0 18px 48px -10px rgba(201, 166, 107, 0.28); }
  }
  @keyframes stBreathingGlowDark {
    0%, 100% { box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 0 28px -8px rgba(217, 96, 106, 0.16); }
    50% { box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 0 42px -4px rgba(201, 166, 107, 0.28); }
  }
  .st-breathing-glow { animation: stBreathingGlow 5s ease-in-out infinite; }
  [data-theme="dark"] .nx-stitch .st-breathing-glow { animation: stBreathingGlowDark 5s ease-in-out infinite; }

  @keyframes stMarqueeScroll {
    0% { transform: translateX(0); }
    100% { transform: translateX(-50%); }
  }
  .st-marquee-track {
    display: flex;
    width: max-content;
    animation: stMarqueeScroll var(--marquee-duration, 32s) linear infinite;
  }
  .st-marquee-wrap:hover .st-marquee-track {
    animation-play-state: paused;
  }
  .st-marquee-mask {
    -webkit-mask-image: linear-gradient(to right, transparent, black 8%, black 92%, transparent);
    mask-image: linear-gradient(to right, transparent, black 8%, black 92%, transparent);
  }

  .st-btn-tactile {
    transition: transform 180ms cubic-bezier(0.2, 0, 0, 1), box-shadow 220ms ease, background-color 250ms ease, border-color 250ms ease, color 250ms ease;
  }
  .st-btn-tactile:hover { transform: translateY(-2px); }
  .st-btn-tactile:active { transform: scale(0.97); }
  .st-btn-tactile .st-arrow-slide {
    transition: transform 200ms cubic-bezier(0.2, 0, 0, 1);
  }
  .st-btn-tactile:hover .st-arrow-slide { transform: translateX(4px); }

  .st-chip-tactile {
    transition: transform 180ms cubic-bezier(0.2, 0, 0, 1), background-color 200ms ease, border-color 200ms ease;
  }
  .st-chip-tactile:hover { transform: scale(1.04); }
  .st-chip-tactile:active { transform: scale(0.97); }

  .st-bento-card {
    position: relative;
    overflow: hidden;
    transition: transform 240ms cubic-bezier(0.2, 0, 0, 1), border-color 240ms ease, box-shadow 240ms ease, background-color 400ms ease;
  }
  .st-bento-card:hover { transform: translateY(-3px); }
  .st-bento-spotlight {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 250ms ease;
    background: radial-gradient(320px circle at var(--mx, 50%) var(--my, 50%), rgba(201, 166, 107, 0.14), transparent 70%);
  }
  .st-bento-card:hover .st-bento-spotlight { opacity: 1; }

  @keyframes stEcgDraw {
    0% { stroke-dashoffset: 1200; }
    100% { stroke-dashoffset: 0; }
  }
  .st-ecg-path {
    stroke-dasharray: 1200;
    stroke-dashoffset: 1200;
    animation: stEcgDraw 4.5s linear infinite;
  }

  .st-faq-panel {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 300ms cubic-bezier(0.2, 0, 0, 1);
  }
  .st-faq-item[data-open="true"] .st-faq-panel { grid-template-rows: 1fr; }
  .st-faq-panel-inner { overflow: hidden; }
  .st-faq-chevron { transition: transform 280ms cubic-bezier(0.2, 0, 0, 1); }
  .st-faq-item[data-open="true"] .st-faq-chevron { transform: rotate(180deg); }
  .st-faq-underline {
    transform: scaleX(0);
    transform-origin: left;
    transition: transform 320ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .st-faq-item[data-open="true"] .st-faq-underline { transform: scaleX(1); }

  @keyframes stConfettiPop {
    0% { transform: translate(0, 0) scale(1); opacity: 1; }
    100% { transform: translate(var(--tx), var(--ty)) scale(0.3); opacity: 0; }
  }
  .st-confetti-dot {
    position: absolute;
    width: 6px;
    height: 6px;
    border-radius: 9999px;
    pointer-events: none;
    animation: stConfettiPop 650ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }

  @media (prefers-reduced-motion: reduce) {
    .nx-stitch *, .nx-stitch *::before, .nx-stitch *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
    .st-sr-item, .st-reveal-line, .st-hero-stagger {
      opacity: 1 !important;
      transform: none !important;
    }
    .st-gold-underline-path { stroke-dashoffset: 0 !important; }
  }
`;

function portalPathForUser(user?: User | null): string {
  if (!user) return "/auth";
  if (user.role === "DOCTOR") return "/doctor/dashboard";
  if (user.role === "ADMIN") return "/admin/dashboard";
  return "/patient/home";
}

export function Landing({
  login,
  user,
}: {
  login: (email: string) => Promise<void>;
  user?: User | null;
}) {
  const { theme, toggleTheme } = useTheme();
  const prefersReduced = useReducedMotion();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<string>("");
  const [scrolledPast40, setScrolledPast40] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  const [heroTab, setHeroTab] = useState<HeroTab>("reminders");
  const [activeDemo, setActiveDemo] = useState<DemoRole>("patient");
  const [lunchEaten, setLunchEaten] = useState(false);
  const [displayCalories, setDisplayCalories] = useState(830);
  const [confettiParticles, setConfettiParticles] = useState<
    { id: number; tx: string; ty: string; color: string }[]
  >([]);

  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const [activeMealFilter, setActiveMealFilter] = useState<MealFilterKey>("low-sodium");
  const [hoveredWorkspace, setHoveredWorkspace] = useState<DemoRole | null>(null);
  const [openFaq, setOpenFaq] = useState<number>(3);

  const [heroTilt, setHeroTilt] = useState({ rx: 0, ry: 0 });
  const [safetyTilt, setSafetyTilt] = useState({ rx: 0, ry: 0 });
  const [ctaGlowPos, setCtaGlowPos] = useState({ x: "50%", y: "40%", active: false });

  const [timelinePct, setTimelinePct] = useState(0);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(-1);
  const [marqueeDuration, setMarqueeDuration] = useState(32);

  const [statsCounted, setStatsCounted] = useState(false);
  const [statCounts, setStatCounts] = useState({ foods: 542, portals: 3, days: 30 });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroGridRef = useRef<HTMLDivElement | null>(null);
  const heroGlow1Ref = useRef<HTMLDivElement | null>(null);
  const heroGlow2Ref = useRef<HTMLDivElement | null>(null);
  const howSectionRef = useRef<HTMLElement | null>(null);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);
  const statsSectionRef = useRef<HTMLElement | null>(null);
  const lastScrollYRef = useRef(0);

  const demoCfg = DEMO_CONFIGS[activeDemo];
  const highlightedWorkspace = hoveredWorkspace ?? "doctor";

  const heatmapCells = useMemo(
    () => HEATMAP_PATTERNS[activeMealFilter] ?? HEATMAP_PATTERNS["low-sodium"],
    [activeMealFilter]
  );

  // Scroll progress, navbar shrink, parallax, timeline draw, marquee velocity
  useEffect(() => {
    const onScroll = () => {
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollY / docHeight)) : 0;
      setScrollProgress(progress);
      setScrolledPast40(scrollY > 40);
      setShowBackToTop(scrollY > 600);

      if (!prefersReduced) {
        if (heroGridRef.current) heroGridRef.current.style.transform = `translateY(${scrollY * 0.14}px)`;
        if (heroGlow1Ref.current) heroGlow1Ref.current.style.transform = `translateY(${scrollY * 0.22}px)`;
        if (heroGlow2Ref.current) heroGlow2Ref.current.style.transform = `translateY(${scrollY * -0.1}px)`;
      }

      if (howSectionRef.current) {
        const rect = howSectionRef.current.getBoundingClientRect();
        howSectionRef.current.style.setProperty("--lines-offset", `${scrollY * 0.06}px`);
        const viewMid = window.innerHeight * 0.55;
        const total = rect.height * 0.72;
        const passed = Math.min(total, Math.max(0, viewMid - rect.top));
        const pct = total > 0 ? Math.round((passed / total) * 100) : 0;
        setTimelinePct(pct);

        let closestIdx = -1;
        let minDist = Infinity;
        stepRefs.current.forEach((stepEl, idx) => {
          if (!stepEl) return;
          const sRect = stepEl.getBoundingClientRect();
          const dist = Math.abs(sRect.top + sRect.height / 2 - window.innerHeight * 0.5);
          if (dist < minDist) {
            minDist = dist;
            closestIdx = idx;
          }
        });
        if (rect.top < window.innerHeight * 0.7 && rect.bottom > 100) {
          setActiveStepIdx(closestIdx);
        } else {
          setActiveStepIdx(-1);
        }
      }

      const velocity = Math.abs(scrollY - lastScrollYRef.current);
      lastScrollYRef.current = scrollY;
      const dur = Math.max(18, 32 - Math.min(14, velocity * 0.35));
      setMarqueeDuration(Number(dur.toFixed(1)));
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [prefersReduced]);

  // Active nav section observer
  useEffect(() => {
    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (!sections.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveNav(entry.target.id);
        });
      },
      { rootMargin: "-35% 0px -55% 0px" }
    );
    sections.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, []);

  // Scroll-triggered reveal for .st-sr-item
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>(".st-sr-item"));
    if (prefersReduced) {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const obs = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 }
    );
    items.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [prefersReduced]);

  // Stats count-up when stats strip enters view
  useEffect(() => {
    const el = statsSectionRef.current;
    if (!el || statsCounted || prefersReduced) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setStatsCounted(true);
          const start = performance.now();
          const duration = 1100;
          const frame = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            setStatCounts({
              foods: Math.round(eased * 542),
              portals: Math.round(eased * 3),
              days: Math.round(eased * 30),
            });
            if (t < 1) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
          obs.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [statsCounted, prefersReduced]);

  const handleMarkEaten = () => {
    if (lunchEaten) return;
    setLunchEaten(true);

    if (!prefersReduced) {
      const colors = ["#C9A66B", "#2E8B57", "#D9606A", "#6E1423"];
      const burst = Array.from({ length: 12 }, (_, i) => {
        const angle = (Math.PI * 2 * i) / 12;
        const dist = 28 + Math.random() * 24;
        return {
          id: Date.now() + i,
          tx: `${Math.cos(angle) * dist}px`,
          ty: `${Math.sin(angle) * dist}px`,
          color: colors[i % colors.length],
        };
      });
      setConfettiParticles(burst);
      window.setTimeout(() => setConfettiParticles([]), 700);
    }

    const startVal = displayCalories;
    const targetVal = 1240;
    if (prefersReduced) {
      setDisplayCalories(targetVal);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      setDisplayCalories(Math.round(startVal + (targetVal - startVal) * t));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  const handleSelectDemo = (role: DemoRole) => {
    setActiveDemo(role);
    setDemoError(null);
    if (role === "patient") {
      setDisplayCalories(lunchEaten ? 1240 : 830);
    }
  };

  const startDemoSession = async (role: DemoRole) => {
    const email = DEMO_ACCOUNTS[role];
    setDemoError(null);
    setDemoBusy(role);
    try {
      await login(email);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : "Could not launch demo session.");
    } finally {
      setDemoBusy(null);
    }
  };

  const handleBentoMove = (e: ReactMouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const handleHeroMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setHeroTilt({ rx: -y * 7, ry: x * 7 });
  };

  const handleSafetyMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setSafetyTilt({ rx: -y * 6, ry: x * 6 });
  };

  const handleFinalCtaMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setCtaGlowPos({
      x: `${e.clientX - rect.left}px`,
      y: `${e.clientY - rect.top}px`,
      active: true,
    });
  };

  const calorieDisplayText =
    activeDemo === "patient" ? displayCalories.toLocaleString() : demoCfg.metricVal;
  const calorieProgressWidth =
    activeDemo === "patient" ? (lunchEaten ? "69%" : "46%") : demoCfg.pct;

  return (
    <div ref={rootRef} className="nx-stitch">
      <style>{LANDING_STYLES}</style>

      {/* STICKY NAVBAR */}
      <header
        className="sticky top-0 z-50 w-full backdrop-blur-md border-b transition-all duration-200"
        style={{
          backgroundColor: theme === "dark" ? "rgba(13,11,11,0.85)" : "rgba(247,243,234,0.85)",
          borderColor: "var(--st-outline-variant)",
        }}
      >
        <div
          className={`max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-4 transition-all duration-200 ${
            scrolledPast40 ? "py-2.5" : "py-4"
          }`}
        >
          {/* Left: Logo */}
          <Link
            to="/"
            className="group inline-flex items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 rounded-full"
          >
            <span
              className="w-9 h-9 rounded-full inline-flex items-center justify-center st-font-display text-lg font-medium transition-transform duration-300 group-hover:rotate-12 group-hover:scale-105"
              style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
            >
              N
            </span>
            <span className="st-title-lg tracking-tight" style={{ color: "var(--st-ink)" }}>
              Nutronics
            </span>
          </Link>

          {/* Center: Nav Links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8">
            {NAV_ITEMS.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="relative py-1 text-sm font-medium transition-colors"
                  style={{ color: isActive ? "var(--st-ink)" : "var(--st-ink-muted)" }}
                >
                  <span>{item.label}</span>
                  <span
                    className={`absolute left-0 right-0 -bottom-0.5 h-0.5 origin-left transition-transform duration-200 rounded-full ${
                      isActive ? "scale-x-100" : "scale-x-0"
                    }`}
                    style={{ backgroundColor: "var(--st-primary)" }}
                  />
                </a>
              );
            })}
          </nav>

          {/* Right: Theme Toggle + Auth */}
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              className="relative w-10 h-10 rounded-full border inline-flex items-center justify-center st-btn-tactile focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              style={{
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
                color: "var(--st-ink)",
              }}
            >
              {theme === "dark" ? (
                <Sun size={18} style={{ color: "var(--st-gold)" }} aria-hidden="true" />
              ) : (
                <Moon size={18} aria-hidden="true" />
              )}
            </button>

            <Link
              to={portalPathForUser(user)}
              className="hidden sm:inline-flex items-center px-4 py-2 rounded-full text-sm font-medium transition-colors hover:opacity-80"
              style={{ color: "var(--st-ink)" }}
            >
              {user ? "Open portal" : "Sign in"}
            </Link>

            <Link
              to="/auth/register"
              className="hidden sm:inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-sm font-medium shadow-sm hover:shadow-md st-btn-tactile"
              style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
            >
              <span>Get started</span>
            </Link>

            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-menu"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden w-10 h-10 rounded-full border inline-flex items-center justify-center"
              style={{ borderColor: "var(--st-outline-variant)", color: "var(--st-ink)" }}
            >
              {mobileMenuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Thin gold scroll-progress bar */}
        <div className="w-full h-0.5 bg-transparent overflow-hidden">
          <div
            className="h-full origin-left"
            style={{
              backgroundColor: "var(--st-gold)",
              transform: `scaleX(${scrollProgress})`,
            }}
          />
        </div>

        {/* Mobile slide-down menu */}
        {mobileMenuOpen && (
          <div
            id="mobile-menu"
            className="md:hidden border-t px-6 py-6"
            style={{
              borderColor: "var(--st-outline-variant)",
              backgroundColor: "var(--st-surface)",
            }}
          >
            <div className="flex flex-col gap-4">
              {NAV_ITEMS.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-base py-1"
                  style={{ color: "var(--st-ink)" }}
                >
                  {item.label}
                </a>
              ))}
              <div
                className="pt-3 border-t flex items-center gap-3"
                style={{ borderColor: "var(--st-outline-variant)" }}
              >
                <Link
                  to={portalPathForUser(user)}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 text-center py-2.5 rounded-full border text-sm font-medium"
                  style={{ borderColor: "var(--st-outline-variant)", color: "var(--st-ink)" }}
                >
                  {user ? "Open portal" : "Sign in"}
                </Link>
                <Link
                  to="/auth/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 text-center py-2.5 rounded-full text-sm font-medium"
                  style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
                >
                  Get started
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* HERO SECTION */}
        <section className="relative overflow-hidden pt-12 pb-20 lg:pt-20 lg:pb-28">
          <div ref={heroGridRef} className="st-hero-grid-bg absolute inset-0 pointer-events-none" />
          <div
            ref={heroGlow1Ref}
            className="absolute -top-24 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
            style={{ backgroundColor: "var(--st-primary)", opacity: theme === "dark" ? 0.14 : 0.08 }}
          />
          <div
            ref={heroGlow2Ref}
            className="absolute bottom-0 left-1/4 w-80 h-80 rounded-full blur-3xl pointer-events-none"
            style={{ backgroundColor: "var(--st-gold)", opacity: theme === "dark" ? 0.1 : 0.14 }}
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* Left Column */}
            <div className="lg:col-span-6 flex flex-col items-start gap-6">
              <div className="st-hero-stagger inline-flex items-center gap-3" style={{ animationDelay: "60ms" }}>
                <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
                <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                  CLINICAL NUTRITION FOR CHRONIC CARE
                </span>
              </div>

              <h1 className="st-display-lg text-balance" style={{ color: "var(--st-ink)" }}>
                <span className="st-reveal-line-wrap">
                  <span className="st-reveal-line st-reveal-line-1">Nutrition guidance</span>
                </span>{" "}
                <span className="st-reveal-line-wrap">
                  <span className="st-reveal-line st-reveal-line-2">
                    your doctor{" "}
                    <span className="relative inline-block italic" style={{ color: "var(--st-primary)" }}>
                      stands
                      <svg
                        className="absolute -bottom-1.5 left-0 w-full h-3 overflow-visible"
                        viewBox="0 0 180 14"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          className="st-gold-underline-path"
                          d="M2 10C48 3 125 2 178 9"
                          stroke="#C9A66B"
                          strokeWidth="2.75"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </span>
                </span>{" "}
                <span className="st-reveal-line-wrap">
                  <span className="st-reveal-line st-reveal-line-3">behind.</span>
                </span>
              </h1>

              <p
                className="st-hero-stagger text-[17px] leading-[28px] max-w-xl text-pretty"
                style={{ color: "var(--st-ink-muted)", animationDelay: "420ms" }}
              >
                Indian meal plans, daily check-ins and AI answers reviewed by physicians — built for people managing
                diabetes, hypertension, kidney and heart conditions.
              </p>

              {/* Primary CTA Buttons */}
              <div className="st-hero-stagger flex flex-wrap items-center gap-4 pt-1" style={{ animationDelay: "500ms" }}>
                <div className="relative group">
                  <Link
                    to="/auth/register"
                    className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full text-sm font-medium shadow-md hover:shadow-lg st-btn-tactile"
                    style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
                  >
                    <span>Create your account</span>
                    <ArrowRight size={16} className="st-arrow-slide" aria-hidden="true" />
                  </Link>
                  <span
                    className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-200 absolute left-1/2 -translate-x-1/2 -bottom-8 px-2.5 py-0.5 rounded-full st-font-mono text-xs whitespace-nowrap shadow-sm"
                    style={{
                      backgroundColor: theme === "dark" ? "var(--st-surface-high)" : "var(--st-ink)",
                      color: theme === "dark" ? "var(--st-ink)" : "var(--st-surface)",
                    }}
                  >
                    /auth/register
                  </span>
                </div>

                <div className="relative group">
                  <Link
                    to={portalPathForUser(user)}
                    className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full border text-sm font-medium st-btn-tactile"
                    style={{
                      borderColor: "var(--st-outline-variant)",
                      backgroundColor: "var(--st-surface-low)",
                      color: "var(--st-ink)",
                    }}
                  >
                    <span>{user ? "Open portal" : "Sign in"}</span>
                  </Link>
                  <span
                    className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-200 absolute left-1/2 -translate-x-1/2 -bottom-8 px-2.5 py-0.5 rounded-full st-font-mono text-xs whitespace-nowrap shadow-sm"
                    style={{
                      backgroundColor: theme === "dark" ? "var(--st-surface-high)" : "var(--st-ink)",
                      color: theme === "dark" ? "var(--st-ink)" : "var(--st-surface)",
                    }}
                  >
                    {portalPathForUser(user)}
                  </span>
                </div>
              </div>

              {/* Trust chips row */}
              <div className="st-hero-stagger flex flex-wrap items-center gap-2.5 pt-2" style={{ animationDelay: "580ms" }}>
                {["Physician-reviewed AI", "ICMR-NIN food data", "Consent-gated personalization"].map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium"
                    style={{
                      borderColor: "var(--st-outline-variant)",
                      backgroundColor: "var(--st-surface-low)",
                      color: "var(--st-ink-muted)",
                    }}
                  >
                    <CheckCircle2 size={13} style={{ color: "var(--st-live)" }} aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                ))}
              </div>

              {/* Care team links + Demo chips */}
              <div
                className="st-hero-stagger flex flex-col gap-3 pt-3 border-t w-full max-w-lg"
                style={{ borderColor: "var(--st-outline-variant)", animationDelay: "660ms" }}
              >
                <div className="flex flex-wrap items-center gap-4 text-[13px]" style={{ color: "var(--st-ink-muted)" }}>
                  <span className="font-medium" style={{ color: "var(--st-ink)" }}>
                    Care team:
                  </span>
                  <Link to="/doctor/login" className="inline-flex items-center gap-1 hover:opacity-80 transition-opacity">
                    <span>Doctor sign in</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                  <Link to="/admin/login" className="inline-flex items-center gap-1 hover:opacity-80 transition-opacity">
                    <span>Admin sign in</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] mr-1" style={{ color: "var(--st-ink-muted)" }}>
                    Explore a demo:
                  </span>
                  {(["patient", "doctor", "admin"] as DemoRole[]).map((role) => {
                    const isSelected = activeDemo === role;
                    const label =
                      role === "patient" ? "Patient demo" : role === "doctor" ? "Doctor demo" : "Admin demo";
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => handleSelectDemo(role)}
                        className="st-chip-tactile px-3 py-1 rounded-full text-xs font-medium border"
                        style={
                          isSelected
                            ? {
                                borderColor: "var(--st-primary)",
                                backgroundColor: "var(--st-primary)",
                                color: "var(--st-on-primary)",
                              }
                            : {
                                borderColor: "var(--st-outline-variant)",
                                backgroundColor: "var(--st-surface-low)",
                                color: "var(--st-ink)",
                              }
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={demoBusy !== null}
                    onClick={() => void startDemoSession(activeDemo)}
                    className="st-chip-tactile inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border"
                    style={{
                      borderColor: "var(--st-gold)",
                      color: "var(--st-secondary)",
                      backgroundColor: "transparent",
                    }}
                  >
                    <span>{demoBusy === activeDemo ? "Opening…" : `Launch ${activeDemo}`}</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </button>
                </div>
                {demoError && (
                  <span role="alert" className="text-xs" style={{ color: "var(--st-sos)" }}>
                    {demoError}
                  </span>
                )}
              </div>
            </div>

            {/* Right Column: Floating 3D Tilt Live Preview Card */}
            <div className="lg:col-span-6 relative flex justify-center lg:justify-end" style={{ perspective: "1100px" }}>
              <div
                className="absolute inset-4 rounded-xl blur-3xl pointer-events-none"
                style={{ backgroundColor: "var(--st-primary)", opacity: theme === "dark" ? 0.2 : 0.14 }}
              />

              <div
                onMouseMove={handleHeroMove}
                onMouseLeave={() => setHeroTilt({ rx: 0, ry: 0 })}
                className="relative w-full max-w-lg st-float-card"
                style={{
                  transformStyle: "preserve-3d",
                  transform: `rotateY(${heroTilt.ry}deg) rotateX(${heroTilt.rx}deg)`,
                  transition: "transform 180ms ease-out",
                }}
              >
                {/* Floating top-right Doctor badge */}
                <div
                  className="st-bob-chip-1 hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-md absolute -top-4 right-5 z-20 text-xs font-medium"
                  style={{
                    backgroundColor: theme === "dark" ? "var(--st-surface-high)" : "var(--st-surface)",
                    borderColor: "var(--st-outline-variant)",
                    color: "var(--st-ink)",
                  }}
                >
                  <Shield size={14} style={{ color: "var(--st-live)" }} aria-hidden="true" />
                  <span>{demoCfg.reviewer}</span>
                </div>

                {/* Main Dashboard Preview Card */}
                <div
                  className="relative overflow-hidden rounded-2xl border backdrop-blur-md p-5 sm:p-6"
                  style={{
                    borderColor: "var(--st-outline-variant)",
                    backgroundColor: "var(--st-surface-low)",
                    boxShadow: theme === "dark" ? "none" : "0 20px 45px -18px rgba(28, 25, 23, 0.16)",
                  }}
                >
                  {/* Card Header */}
                  <div
                    className="flex items-start justify-between gap-3 pb-4 border-b"
                    style={{ borderColor: "var(--st-outline-variant)" }}
                  >
                    <div>
                      <div className="inline-flex items-center gap-2 mb-1">
                        <span className="relative flex h-2 w-2">
                          <span
                            className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                            style={{ backgroundColor: "var(--st-live)" }}
                          />
                          <span
                            className="relative inline-flex rounded-full h-2 w-2"
                            style={{ backgroundColor: "var(--st-live)" }}
                          />
                        </span>
                        <span className="st-font-mono text-xs uppercase tracking-wider" style={{ color: "var(--st-ink-muted)" }}>
                          {demoCfg.portal}
                        </span>
                      </div>
                      <p className="st-title-lg" style={{ color: "var(--st-ink)" }}>
                        {demoCfg.title}
                      </p>
                    </div>

                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium shrink-0"
                      style={{
                        backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                        borderColor: "rgba(217, 67, 78, 0.4)",
                        color: "var(--st-ink)",
                      }}
                    >
                      <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: "var(--st-sos)" }} />
                      <span>SOS ready</span>
                    </span>
                  </div>

                  {/* Tab Pills */}
                  <div
                    className="relative grid grid-cols-2 p-1 rounded-full border my-4"
                    style={{
                      backgroundColor: "var(--st-surface-mid)",
                      borderColor: "var(--st-outline-variant)",
                    }}
                  >
                    <div
                      className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full shadow-sm transition-transform duration-300 ease-out"
                      style={{
                        backgroundColor: theme === "dark" ? "var(--st-surface-high)" : "var(--st-surface)",
                        transform: heroTab === "reminders" ? "translateX(0%)" : "translateX(100%)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setHeroTab("reminders")}
                      className="relative z-10 py-1.5 text-xs font-medium rounded-full transition-colors"
                      style={{ color: heroTab === "reminders" ? "var(--st-ink)" : "var(--st-ink-muted)" }}
                    >
                      Reminders
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroTab("ai")}
                      className="relative z-10 py-1.5 text-xs font-medium rounded-full transition-colors"
                      style={{ color: heroTab === "ai" ? "var(--st-ink)" : "var(--st-ink-muted)" }}
                    >
                      AI + Doctor
                    </button>
                  </div>

                  {/* Panel 1: Reminders */}
                  {heroTab === "reminders" ? (
                    <div className="space-y-4">
                      <div
                        className="p-4 rounded-xl border"
                        style={{
                          backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                          borderColor: "var(--st-outline-variant)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                            {demoCfg.metricLabel}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: "var(--st-ink)" }}>
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--st-live)" }} aria-hidden="true" />
                            <span>Clinician reviewed</span>
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 mb-2.5">
                          <span className="st-headline-md tabular-nums" style={{ color: "var(--st-ink)" }}>
                            {calorieDisplayText}
                          </span>
                          <span className="text-[13px] tabular-nums" style={{ color: "var(--st-ink-muted)" }}>
                            {demoCfg.metricTarget}
                          </span>
                        </div>
                        <div
                          className="w-full h-2 rounded-full overflow-hidden"
                          style={{ backgroundColor: "var(--st-surface-high)" }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-700 ease-out"
                            style={{ width: calorieProgressWidth, backgroundColor: "var(--st-primary)" }}
                          />
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div
                          className="p-3.5 rounded-xl border flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                            borderColor: "var(--st-outline-variant)",
                          }}
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium truncate" style={{ color: "var(--st-ink)" }}>
                              09:00 Breakfast · Chole &amp; moong dal
                            </p>
                            <p className="st-font-mono text-xs tabular-nums" style={{ color: "var(--st-ink-muted)" }}>
                              388.5 kcal · 15 g protein · 240 mg sodium
                            </p>
                          </div>
                          <span
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium"
                            style={{
                              backgroundColor: "rgba(46, 139, 87, 0.14)",
                              borderColor: "rgba(46, 139, 87, 0.3)",
                              color: "var(--st-ink)",
                            }}
                          >
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: "var(--st-live)" }} aria-hidden="true" />
                            <span>Eaten</span>
                          </span>
                        </div>

                        <div
                          className="relative p-3.5 rounded-xl border flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                            borderColor: "var(--st-outline-variant)",
                          }}
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium truncate" style={{ color: "var(--st-ink)" }}>
                              13:30 Lunch · Palak paneer &amp; brown rice
                            </p>
                            <p className="st-font-mono text-xs tabular-nums" style={{ color: "var(--st-ink-muted)" }}>
                              410 kcal · 19 g protein · Low sodium
                            </p>
                          </div>
                          {lunchEaten ? (
                            <span
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium"
                              style={{ backgroundColor: "rgba(46, 139, 87, 0.15)", color: "var(--st-live)" }}
                            >
                              <Check size={13} aria-hidden="true" />
                              <span>Eaten</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={handleMarkEaten}
                              className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium st-btn-tactile"
                              style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
                            >
                              Mark eaten
                            </button>
                          )}
                          {confettiParticles.map((p) => (
                            <span
                              key={p.id}
                              className="st-confetti-dot"
                              style={{
                                backgroundColor: p.color,
                                right: "36px",
                                top: "50%",
                                ["--tx" as string]: p.tx,
                                ["--ty" as string]: p.ty,
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Panel 2: AI + Doctor */
                    <div className="space-y-3">
                      <div
                        className="p-3.5 rounded-xl border"
                        style={{
                          backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                          borderColor: "var(--st-outline-variant)",
                        }}
                      >
                        <p className="st-eyebrow mb-1" style={{ color: "var(--st-gold)" }}>
                          PATIENT QUESTION
                        </p>
                        <p className="text-[13px]" style={{ color: "var(--st-ink)" }}>
                          &ldquo;Can I swap white rice for ragi mudde at dinner given my eGFR and evening metformin?&rdquo;
                        </p>
                      </div>
                      <div
                        className="p-3.5 rounded-xl border"
                        style={{
                          backgroundColor: "var(--st-primary-container)",
                          borderColor: "rgba(110, 20, 35, 0.22)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: "var(--st-live)" }}>
                            <ShieldCheck size={14} aria-hidden="true" />
                            <span>Approved by Dr. Mehta</span>
                          </span>
                          <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                            14m ago
                          </span>
                        </div>
                        <p className="text-[13px]" style={{ color: "var(--st-ink)" }}>
                          Yes — 1 small ragi ball (120 g) lowers post-meal glycemic spike while keeping potassium within
                          your 2,000 mg/day target.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Shimmer line at bottom */}
                  <div
                    className="st-card-shimmer relative h-0.5 w-full mt-5 overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--st-outline-variant)" }}
                  />
                </div>

                {/* Floating bottom-right BP chip */}
                <div
                  className="st-bob-chip-2 hidden sm:inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border shadow-md absolute -bottom-4 right-5 z-20 st-font-mono text-xs"
                  style={{
                    backgroundColor: theme === "dark" ? "var(--st-surface-high)" : "var(--st-surface)",
                    borderColor: "var(--st-outline-variant)",
                    color: "var(--st-ink)",
                  }}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--st-live)" }} />
                  <span>{demoCfg.vitals}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* STATS STRIP */}
        <section
          ref={statsSectionRef}
          className="border-y"
          style={{
            borderColor: "var(--st-outline-variant)",
            backgroundColor: "var(--st-surface-low)",
          }}
        >
          <div
            className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
            style={{ borderColor: "var(--st-outline-variant)" }}
          >
            <div className="st-sr-item py-8 sm:px-6 sm:first:pl-0" style={{ borderColor: "var(--st-outline-variant)" }}>
              <p className="st-headline-md tabular-nums mb-1" style={{ color: "var(--st-primary)" }}>
                {statCounts.foods}
              </p>
              <p className="text-[13px]" style={{ color: "var(--st-ink-muted)" }}>
                Indian foods in the offline ICMR-NIN IFCT 2017 dataset
              </p>
            </div>
            <div
              className="st-sr-item py-8 sm:px-6"
              style={{ transitionDelay: "80ms", borderColor: "var(--st-outline-variant)" }}
            >
              <p className="st-headline-md tabular-nums mb-1" style={{ color: "var(--st-primary)" }}>
                {statCounts.portals} portals
              </p>
              <p className="text-[13px]" style={{ color: "var(--st-ink-muted)" }}>
                Patient, doctor and admin — strictly role-isolated
              </p>
            </div>
            <div
              className="st-sr-item py-8 sm:px-6"
              style={{ transitionDelay: "160ms", borderColor: "var(--st-outline-variant)" }}
            >
              <p className="st-headline-md tabular-nums mb-1" style={{ color: "var(--st-primary)" }}>
                {statCounts.days} days
              </p>
              <p className="text-[13px]" style={{ color: "var(--st-ink-muted)" }}>
                To recover any deleted health record
              </p>
            </div>
            <div
              className="st-sr-item py-8 sm:px-6 sm:last:pr-0"
              style={{ transitionDelay: "240ms", borderColor: "var(--st-outline-variant)" }}
            >
              <p className="st-headline-md mb-1" style={{ color: "var(--st-primary)" }}>
                A / A+ / A++
              </p>
              <p className="text-[13px]" style={{ color: "var(--st-ink-muted)" }}>
                Text scaling and a high-contrast mode
              </p>
            </div>
          </div>
        </section>

        {/* FOOD MARQUEE */}
        <section
          aria-label="Indian dishes in the Nutronics database"
          className="st-marquee-wrap py-5 border-b overflow-hidden"
          style={{
            borderColor: "var(--st-outline-variant)",
            backgroundColor: "var(--st-surface)",
          }}
        >
          <div className="st-marquee-mask w-full overflow-hidden">
            <div
              className="st-marquee-track items-center gap-6 st-title-lg whitespace-nowrap"
              style={{
                color: "var(--st-ink-muted)",
                ["--marquee-duration" as string]: `${marqueeDuration}s`,
              }}
            >
              {[0, 1].map((dup) =>
                MARQUEE_DISHES.map((dish) => (
                  <span key={`${dup}-${dish}`} className="inline-flex items-center gap-6">
                    <span>{dish}</span>
                    <span style={{ color: "var(--st-gold)" }}>·</span>
                  </span>
                ))
              )}
            </div>
          </div>
        </section>

        {/* FEATURES: THE CARE SUITE */}
        <section id="features" className="py-20 lg:py-28 max-w-7xl mx-auto px-4 sm:px-6">
          <div className="st-sr-item grid grid-cols-1 lg:grid-cols-12 gap-6 items-end mb-14">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-3 mb-4">
                <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
                <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                  THE CARE SUITE
                </span>
              </div>
              <h2 className="st-headline-lg text-balance" style={{ color: "var(--st-ink)" }}>
                Everything a care routine needs.{" "}
                <span className="italic" style={{ color: "var(--st-ink-muted)" }}>
                  Nothing it doesn&apos;t.
                </span>
              </h2>
            </div>
            <div className="lg:col-span-5 lg:text-right">
              <p className="text-[15px] leading-[24px] max-w-md lg:ml-auto text-pretty" style={{ color: "var(--st-ink-muted)" }}>
                Six tools, one calm daily rhythm — designed with clinicians for people living with long-term conditions.
              </p>
            </div>
          </div>

          {/* Bento Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Card 01: LARGE */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card md:col-span-2 lg:col-span-1 lg:row-span-2 rounded-2xl border p-6 flex flex-col justify-between gap-6"
              style={{
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div
                    className="w-11 h-11 rounded-xl inline-flex items-center justify-center"
                    style={{ backgroundColor: "var(--st-primary-container)", color: "var(--st-primary)" }}
                  >
                    <Utensils size={20} aria-hidden="true" />
                  </div>
                  <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                    01
                  </span>
                </div>
                <h3 className="st-title-lg mb-3" style={{ color: "var(--st-ink)" }}>
                  Indian diet plans that respect your condition
                </h3>
                <p className="text-[15px] leading-[24px] mb-5" style={{ color: "var(--st-ink-muted)" }}>
                  Daily and weekly meal grids built on regional dishes — chole, khichdi, palak paneer — with sodium,
                  sugar and protein per dish, and one-tap swaps.
                </p>

                {/* Interactive Filter Chips */}
                <div className="flex flex-wrap gap-2 mb-6">
                  {MEAL_FILTERS.map((f) => {
                    const isActive = activeMealFilter === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setActiveMealFilter(f.key)}
                        className="st-chip-tactile px-3 py-1 rounded-full text-xs font-medium border"
                        style={
                          isActive
                            ? {
                                borderColor: "var(--st-primary)",
                                backgroundColor: "var(--st-primary)",
                                color: "var(--st-on-primary)",
                              }
                            : {
                                borderColor: "var(--st-outline-variant)",
                                backgroundColor: "var(--st-surface)",
                                color: "var(--st-ink)",
                              }
                        }
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mini 7-day Heatmap Grid */}
              <div
                className="p-4 rounded-xl border"
                style={{ backgroundColor: "var(--st-surface)", borderColor: "var(--st-outline-variant)" }}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                    WEEKLY ADHERENCE
                  </span>
                  <span className="st-font-mono text-xs" style={{ color: "var(--st-primary)" }}>
                    {HEATMAP_LABELS[activeMealFilter]}
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5 text-center mb-2">
                  {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                    <span key={i} className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                      {d}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {heatmapCells.map((val, idx) => (
                    <div
                      key={`${activeMealFilter}-${idx}`}
                      className="h-5 rounded-md transition-all duration-300"
                      style={{
                        backgroundColor: val === 2 ? "var(--st-primary)" : "var(--st-gold)",
                        opacity: val === 2 ? 0.85 : 0.45,
                      }}
                    />
                  ))}
                </div>
              </div>
            </article>

            {/* Card 02 */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card rounded-2xl border p-6"
              style={{
                transitionDelay: "80ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div className="flex items-center justify-between mb-5">
                <div
                  className="w-11 h-11 rounded-xl inline-flex items-center justify-center"
                  style={{ backgroundColor: "var(--st-primary-container)", color: "var(--st-primary)" }}
                >
                  <FileText size={20} aria-hidden="true" />
                </div>
                <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                  02
                </span>
              </div>
              <h3 className="st-title-lg mb-2" style={{ color: "var(--st-ink)" }}>
                AI answers with a doctor in the loop
              </h3>
              <p className="text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                Every reply carries a clear trust label. Medication and symptom questions are routed to your
                clinician&apos;s review queue.
              </p>
            </article>

            {/* Card 03 */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card rounded-2xl border p-6"
              style={{
                transitionDelay: "140ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div className="flex items-center justify-between mb-5">
                <div
                  className="w-11 h-11 rounded-xl inline-flex items-center justify-center"
                  style={{ backgroundColor: "var(--st-primary-container)", color: "var(--st-primary)" }}
                >
                  <FolderOpen size={20} aria-hidden="true" />
                </div>
                <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                  03
                </span>
              </div>
              <h3 className="st-title-lg mb-2" style={{ color: "var(--st-ink)" }}>
                Health records vault
              </h3>
              <p className="text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                Upload lab reports and prescriptions by drag-and-drop or camera. Share with expiring links.
              </p>
            </article>

            {/* Card 04 */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card rounded-2xl border p-6"
              style={{
                transitionDelay: "200ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div className="flex items-center justify-between mb-5">
                <div
                  className="w-11 h-11 rounded-xl inline-flex items-center justify-center"
                  style={{ backgroundColor: "var(--st-primary-container)", color: "var(--st-primary)" }}
                >
                  <Activity size={20} aria-hidden="true" />
                </div>
                <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                  04
                </span>
              </div>
              <h3 className="st-title-lg mb-2" style={{ color: "var(--st-ink)" }}>
                Vitals &amp; PDF export
              </h3>
              <p className="text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                Guided check-ins for weight, blood pressure and glucose, with clinic-ready summaries.
              </p>
            </article>

            {/* Card 05 */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card rounded-2xl border p-6"
              style={{
                transitionDelay: "260ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div className="flex items-center justify-between mb-5">
                <div
                  className="w-11 h-11 rounded-xl inline-flex items-center justify-center"
                  style={{ backgroundColor: "var(--st-primary-container)", color: "var(--st-primary)" }}
                >
                  <BellRing size={20} aria-hidden="true" />
                </div>
                <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                  05
                </span>
              </div>
              <h3 className="st-title-lg mb-2" style={{ color: "var(--st-ink)" }}>
                Gentle reminders
              </h3>
              <p className="text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                Medicines, meals and hydration on one daily timeline, with one-tap undo and weekly streaks.
              </p>
            </article>

            {/* Card 06 */}
            <article
              onMouseMove={handleBentoMove}
              className="st-sr-item st-bento-card md:col-span-2 lg:col-span-3 rounded-2xl border p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
              style={{
                transitionDelay: "320ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
              }}
            >
              <div className="st-bento-spotlight" />
              <div className="flex items-start sm:items-center gap-4">
                <div
                  className="w-11 h-11 shrink-0 rounded-xl inline-flex items-center justify-center"
                  style={{ backgroundColor: "rgba(217, 67, 78, 0.14)", color: "var(--st-sos)" }}
                >
                  <AlertTriangle size={20} aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="st-font-mono text-xs" style={{ color: "var(--st-ink-muted)" }}>
                      06
                    </span>
                    <h3 className="st-title-lg" style={{ color: "var(--st-ink)" }}>
                      One-tap SOS recording
                    </h3>
                  </div>
                  <p className="text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                    Alerts your assigned clinic in-app and surfaces your saved emergency contacts.
                  </p>
                </div>
              </div>
              <span
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium"
                style={{
                  backgroundColor: "rgba(217, 67, 78, 0.1)",
                  color: "var(--st-sos)",
                  borderColor: "rgba(217, 67, 78, 0.25)",
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: "var(--st-sos)" }} />
                <span>In-app clinic alert</span>
              </span>
            </article>
          </div>
        </section>

        {/* HOW IT WORKS: DEEP BURGUNDY SECTION */}
        <section
          id="how-it-works"
          ref={howSectionRef}
          className="relative st-burgundy-lines-bg py-20 lg:py-28 overflow-hidden"
          style={{ backgroundColor: "var(--st-burgundy)", color: "var(--st-on-burgundy)" }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            {/* Left Sticky Heading */}
            <div className="lg:col-span-5 lg:sticky lg:top-28 st-sr-item">
              <div className="inline-flex items-center gap-3 mb-4">
                <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
                <span className="st-eyebrow" style={{ color: "var(--st-gold)" }}>
                  HOW IT WORKS
                </span>
              </div>
              <h2 className="st-headline-lg mb-5 text-balance" style={{ color: "var(--st-on-burgundy)" }}>
                From first check-in to{" "}
                <span className="italic" style={{ color: "var(--st-gold)" }}>
                  clinician oversight.
                </span>
              </h2>
              <p className="text-[17px] leading-[28px] max-w-md text-pretty" style={{ color: "rgba(245, 240, 232, 0.8)" }}>
                Four quiet steps. Your routine stays simple; your care team sees what matters.
              </p>
            </div>

            {/* Right Vertical Timeline */}
            <div className="lg:col-span-7 relative pl-8 sm:pl-10">
              <div
                className="absolute left-3 top-2 bottom-2 w-px"
                style={{ backgroundColor: "rgba(245, 240, 232, 0.2)" }}
              />
              <div
                className="absolute left-3 top-2 w-px origin-top transition-all duration-150"
                style={{ backgroundColor: "var(--st-gold)", height: `${timelinePct}%` }}
              />

              <div className="space-y-8">
                {TIMELINE_STEPS.map((step, idx) => {
                  const isFocused = activeStepIdx === idx;
                  return (
                    <div
                      key={step.num}
                      ref={(el) => {
                        stepRefs.current[idx] = el;
                      }}
                      className="relative st-sr-item transition-all duration-300"
                      style={{ transitionDelay: `${idx * 80}ms` }}
                    >
                      <span
                        className={`absolute -left-8 sm:-left-10 top-6 w-6 h-6 rounded-full border flex items-center justify-center transition-all duration-300 ${
                          isFocused ? "scale-110" : ""
                        }`}
                        style={{
                          backgroundColor: "var(--st-burgundy)",
                          borderColor: isFocused ? "var(--st-gold)" : "rgba(201, 166, 107, 0.5)",
                        }}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: "rgba(201, 166, 107, 0.8)" }}
                        />
                      </span>
                      <div
                        className={`rounded-2xl border backdrop-blur-sm p-6 transition-all duration-300 ${
                          isFocused ? "scale-[1.02]" : "opacity-70"
                        }`}
                        style={{
                          borderColor: isFocused ? "rgba(201, 166, 107, 0.5)" : "rgba(245, 240, 232, 0.15)",
                          backgroundColor: isFocused ? "rgba(245, 240, 232, 0.1)" : "rgba(245, 240, 232, 0.05)",
                        }}
                      >
                        <span className="st-font-mono text-xs block mb-2" style={{ color: "var(--st-gold)" }}>
                          {step.num}
                        </span>
                        <h3 className="st-title-lg mb-2" style={{ color: "var(--st-on-burgundy)" }}>
                          {step.title}
                        </h3>
                        <p className="text-[15px] leading-[24px]" style={{ color: "rgba(245, 240, 232, 0.8)" }}>
                          {step.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* WORKSPACES */}
        <section id="workspaces" className="py-20 lg:py-28 max-w-7xl mx-auto px-4 sm:px-6">
          <div className="st-sr-item text-center max-w-2xl mx-auto mb-14">
            <div className="inline-flex items-center gap-3 mb-4">
              <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
              <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                THREE WORKSPACES
              </span>
              <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
            </div>
            <h2 className="st-headline-lg" style={{ color: "var(--st-ink)" }}>
              One platform,{" "}
              <span className="italic" style={{ color: "var(--st-primary)" }}>
                tailored to every role.
              </span>
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {/* Patients Card */}
            <article
              onMouseEnter={() => setHoveredWorkspace("patient")}
              onMouseLeave={() => setHoveredWorkspace(null)}
              className={`st-sr-item rounded-2xl border p-7 flex flex-col justify-between gap-6 transition-all duration-300 ${
                highlightedWorkspace === "patient" ? "lg:-translate-y-2 shadow-xl" : ""
              }`}
              style={{
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
                color: "var(--st-ink)",
              }}
            >
              <div>
                <div className="flex items-center justify-between mb-5">
                  <span className="st-eyebrow" style={{ color: "var(--st-gold)" }}>
                    PATIENTS
                  </span>
                  <UserIcon size={18} style={{ color: "var(--st-primary)" }} aria-hidden="true" />
                </div>
                <h3 className="st-title-lg mb-5">Warm, spacious, encouraging</h3>
                <ul className="space-y-3 text-[15px]">
                  {[
                    "Large text and high-contrast modes",
                    "Thumb-reachable SOS on mobile",
                    "30-day undo on deleted records",
                  ].map((line) => (
                    <li key={line} className="flex items-start gap-2.5">
                      <Check size={16} className="mt-1 shrink-0" style={{ color: "var(--st-live)" }} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to={user ? portalPathForUser(user) : "/auth"}
                className="st-btn-tactile inline-flex items-center justify-center gap-2 w-full py-3 rounded-full border text-sm font-medium"
                style={{
                  borderColor: "var(--st-outline-variant)",
                  backgroundColor: "var(--st-surface)",
                  color: "var(--st-ink)",
                }}
              >
                <span>Patient sign in</span>
                <ArrowRight size={15} className="st-arrow-slide" aria-hidden="true" />
              </Link>
            </article>

            {/* Doctors Card (default highlighted) */}
            <article
              onMouseEnter={() => setHoveredWorkspace("doctor")}
              onMouseLeave={() => setHoveredWorkspace(null)}
              className={`st-sr-item rounded-2xl border p-7 flex flex-col justify-between gap-6 transition-all duration-300 ${
                highlightedWorkspace === "doctor" ? "lg:-translate-y-2 shadow-xl" : ""
              }`}
              style={{
                transitionDelay: "100ms",
                borderColor: "var(--st-burgundy)",
                backgroundColor: "var(--st-burgundy)",
                color: "var(--st-on-burgundy)",
              }}
            >
              <div>
                <div className="flex items-center justify-between mb-5">
                  <span className="st-eyebrow" style={{ color: "var(--st-gold)" }}>
                    DOCTORS
                  </span>
                  <Stethoscope size={18} style={{ color: "var(--st-gold)" }} aria-hidden="true" />
                </div>
                <h3 className="st-title-lg mb-5">Clinical precision &amp; triage</h3>
                <ul className="space-y-3 text-[15px]" style={{ color: "rgba(245, 240, 232, 0.9)" }}>
                  {[
                    "Patient roster with adherence at a glance",
                    "AI review queue — approve or annotate",
                    "7 / 14 / 30-day glucose and BP trends",
                  ].map((line) => (
                    <li key={line} className="flex items-start gap-2.5">
                      <Check size={16} className="mt-1 shrink-0" style={{ color: "var(--st-gold)" }} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to="/doctor/login"
                className="st-btn-tactile inline-flex items-center justify-center gap-2 w-full py-3 rounded-full text-sm font-medium shadow-sm"
                style={{ backgroundColor: "#F7F3EA", color: "#1C1917" }}
              >
                <span>Doctor sign in</span>
                <ArrowRight size={15} className="st-arrow-slide" aria-hidden="true" />
              </Link>
            </article>

            {/* Admins Card */}
            <article
              onMouseEnter={() => setHoveredWorkspace("admin")}
              onMouseLeave={() => setHoveredWorkspace(null)}
              className={`st-sr-item rounded-2xl border p-7 flex flex-col justify-between gap-6 transition-all duration-300 ${
                highlightedWorkspace === "admin" ? "lg:-translate-y-2 shadow-xl" : ""
              }`}
              style={{
                transitionDelay: "200ms",
                borderColor: "var(--st-outline-variant)",
                backgroundColor: "var(--st-surface-low)",
                color: "var(--st-ink)",
              }}
            >
              <div>
                <div className="flex items-center justify-between mb-5">
                  <span className="st-eyebrow" style={{ color: "var(--st-gold)" }}>
                    ADMINS
                  </span>
                  <ShieldCheck size={18} style={{ color: "var(--st-primary)" }} aria-hidden="true" />
                </div>
                <h3 className="st-title-lg mb-5">Control-room telemetry</h3>
                <ul className="space-y-3 text-[15px]">
                  {[
                    "Account provisioning and care-team assignment",
                    "AI engine toggles and auto-verify monitor",
                    "Live, filterable audit feed",
                  ].map((line) => (
                    <li key={line} className="flex items-start gap-2.5">
                      <Check size={16} className="mt-1 shrink-0" style={{ color: "var(--st-live)" }} aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to="/admin/login"
                className="st-btn-tactile inline-flex items-center justify-center gap-2 w-full py-3 rounded-full border text-sm font-medium"
                style={{
                  borderColor: "var(--st-outline-variant)",
                  backgroundColor: "var(--st-surface)",
                  color: "var(--st-ink)",
                }}
              >
                <span>Admin sign in</span>
                <ArrowRight size={15} className="st-arrow-slide" aria-hidden="true" />
              </Link>
            </article>
          </div>
        </section>

        {/* TRUST & SAFETY */}
        <section
          id="safety"
          className="py-20 lg:py-28 border-t"
          style={{
            borderColor: "var(--st-outline-variant)",
            backgroundColor: "var(--st-surface-low)",
          }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 st-sr-item">
              <div className="inline-flex items-center gap-3 mb-4">
                <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
                <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                  TRUST &amp; SAFETY
                </span>
              </div>
              <h2 className="st-headline-lg mb-5 text-balance" style={{ color: "var(--st-ink)" }}>
                Built on clinical transparency,{" "}
                <span className="italic" style={{ color: "var(--st-primary)" }}>
                  not black-box guesses.
                </span>
              </h2>
              <p className="text-[17px] leading-[28px] mb-7 text-pretty" style={{ color: "var(--st-ink-muted)" }}>
                Every AI-generated note is clearly labeled. Consent can be withdrawn at any moment, and your health
                data exports cleanly to PDF or JSON.
              </p>
              <div className="flex flex-wrap gap-2.5">
                {[
                  { Icon: ShieldCheck, label: "Trust labels on every AI reply" },
                  { Icon: EyeOff, label: "PII redaction" },
                  { Icon: Lock, label: "Role-based access" },
                  { Icon: Link2, label: "Access-logged share links" },
                ].map(({ Icon, label }) => (
                  <span
                    key={label}
                    className="st-chip-tactile inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium"
                    style={{
                      borderColor: "var(--st-outline-variant)",
                      backgroundColor: "var(--st-surface)",
                      color: "var(--st-ink)",
                    }}
                  >
                    <Icon size={14} style={{ color: "var(--st-gold)" }} aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6 st-sr-item" style={{ perspective: "900px", transitionDelay: "120ms" }}>
              <div
                onMouseMove={handleSafetyMove}
                onMouseLeave={() => setSafetyTilt({ rx: 0, ry: 0 })}
                className="st-breathing-glow rounded-2xl border p-7 sm:p-8 transition-transform duration-200"
                style={{
                  borderColor: "var(--st-outline-variant)",
                  backgroundColor: theme === "dark" ? "var(--st-surface-mid)" : "var(--st-surface)",
                  transform: `rotateY(${safetyTilt.ry}deg) rotateX(${safetyTilt.rx}deg)`,
                }}
              >
                <div className="flex items-center justify-between gap-3 mb-4">
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full st-eyebrow"
                    style={{ backgroundColor: "rgba(201, 166, 107, 0.16)", color: "var(--st-secondary)" }}
                  >
                    NOTICE
                  </span>
                  <Shield size={22} style={{ color: "var(--st-primary)" }} aria-hidden="true" />
                </div>
                <h3 className="st-title-lg mb-3" style={{ color: "var(--st-ink)" }}>
                  Clinical safety notice
                </h3>
                <p className="text-[15px] leading-[24px] mb-4" style={{ color: "var(--st-ink)" }}>
                  General guidance, not a substitute for professional medical advice, diagnosis or treatment. Always
                  consult your physician about changes to diet or medication.
                </p>
                <p
                  className="text-[13px] leading-[20px] pt-4 border-t"
                  style={{ color: "var(--st-ink-muted)", borderColor: "var(--st-outline-variant)" }}
                >
                  Consent is required before personalized AI responses are enabled, and SOS recording alerts your
                  assigned clinic in-app rather than dialing emergency services.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="py-20 lg:py-28 max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-5 st-sr-item">
              <div className="inline-flex items-center gap-3 mb-4">
                <span className="w-8 h-px" style={{ backgroundColor: "var(--st-gold)" }} />
                <span className="st-eyebrow" style={{ color: "var(--st-secondary)" }}>
                  COMMON QUESTIONS
                </span>
              </div>
              <h2 className="st-headline-lg text-balance" style={{ color: "var(--st-ink)" }}>
                Clear answers{" "}
                <span className="italic" style={{ color: "var(--st-primary)" }}>
                  before you start.
                </span>
              </h2>
            </div>

            <div
              className="lg:col-span-7 st-sr-item border-t"
              style={{ transitionDelay: "100ms", borderColor: "var(--st-outline-variant)" }}
            >
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="st-faq-item border-b py-5"
                    data-open={isOpen ? "true" : "false"}
                    style={{ borderColor: "var(--st-outline-variant)" }}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      className="w-full flex items-center justify-between gap-4 text-left focus-visible:outline focus-visible:outline-2"
                    >
                      <div className="flex items-center gap-4">
                        <span className="st-font-mono text-xs" style={{ color: "var(--st-gold)" }}>
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className="st-title-lg transition-colors"
                          style={{ color: isOpen ? "var(--st-primary)" : "var(--st-ink)" }}
                        >
                          {item.q}
                        </span>
                      </div>
                      <ChevronDown
                        size={18}
                        className="st-faq-chevron shrink-0"
                        style={{ color: "var(--st-ink-muted)" }}
                        aria-hidden="true"
                      />
                    </button>
                    <div
                      className="st-faq-underline h-0.5 w-24 mt-2 rounded-full"
                      style={{ backgroundColor: "var(--st-primary)" }}
                    />
                    <div className="st-faq-panel">
                      <div className="st-faq-panel-inner">
                        <p className="pt-3 pl-8 text-[15px] leading-[24px]" style={{ color: "var(--st-ink-muted)" }}>
                          {item.a}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="pb-20 lg:pb-28 max-w-7xl mx-auto px-4 sm:px-6">
          <div
            onMouseMove={handleFinalCtaMove}
            className="st-sr-item relative overflow-hidden rounded-3xl px-6 py-16 sm:px-12 lg:px-16 lg:py-20 text-center"
            style={{ backgroundColor: "var(--st-burgundy)", color: "var(--st-on-burgundy)" }}
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-60"
              style={{
                background: `radial-gradient(460px circle at ${ctaGlowPos.x} ${ctaGlowPos.y}, rgba(217, 96, 106, ${
                  ctaGlowPos.active ? "0.32" : "0.25"
                }), transparent 70%)`,
              }}
            />

            <div className="relative z-10 max-w-2xl mx-auto">
              <h2 className="st-headline-lg mb-4 text-balance" style={{ color: "var(--st-on-burgundy)" }}>
                Bring calm precision to{" "}
                <span className="italic" style={{ color: "var(--st-gold)" }}>
                  everyday health care.
                </span>
              </h2>
              <p className="text-[17px] leading-[28px] mb-8 text-pretty" style={{ color: "rgba(245, 240, 232, 0.8)" }}>
                Start with your health profile, connect with your care team, and keep every meal, check-in and lab
                record in one place.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4">
                <Link
                  to="/auth/register"
                  className="st-btn-tactile inline-flex items-center gap-2 px-7 py-3.5 rounded-full text-sm font-medium shadow-md"
                  style={{ backgroundColor: "#F7F3EA", color: "#1C1917" }}
                >
                  <span>Create your account</span>
                  <ArrowRight size={16} className="st-arrow-slide" aria-hidden="true" />
                </Link>
                <Link
                  to="/doctor/login"
                  className="st-btn-tactile inline-flex items-center gap-2 px-7 py-3.5 rounded-full border text-sm font-medium"
                  style={{
                    borderColor: "rgba(245, 240, 232, 0.3)",
                    backgroundColor: "rgba(245, 240, 232, 0.05)",
                    color: "var(--st-on-burgundy)",
                  }}
                >
                  <Stethoscope size={16} aria-hidden="true" />
                  <span>I&apos;m a clinician</span>
                </Link>
              </div>
            </div>

            <svg
              className="absolute bottom-3 left-0 w-full h-12 opacity-60 pointer-events-none"
              viewBox="0 0 1200 60"
              preserveAspectRatio="none"
              fill="none"
              aria-hidden="true"
            >
              <path
                className="st-ecg-path"
                d="M0 35 L180 35 L205 35 L220 12 L236 52 L252 24 L268 35 L480 35 L505 35 L520 8 L538 54 L555 22 L572 35 L820 35 L845 35 L860 12 L876 52 L892 24 L908 35 L1200 35"
                stroke="#C9A66B"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t py-10" style={{ borderColor: "var(--st-outline-variant)" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
            <div className="inline-flex items-center gap-2 shrink-0">
              <span
                className="w-8 h-8 rounded-full inline-flex items-center justify-center st-font-display text-base font-medium"
                style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
              >
                N
              </span>
              <span className="st-title-lg" style={{ color: "var(--st-ink)" }}>
                Nutronics
              </span>
            </div>
            <span className="text-xs max-w-xl" style={{ color: "var(--st-ink-muted)" }}>
              {DISCLAIMER}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-[13px] shrink-0" style={{ color: "var(--st-ink-muted)" }}>
            <Link to={user ? portalPathForUser(user) : "/auth"} className="hover:opacity-80 transition-opacity">
              Patient sign in
            </Link>
            <Link to="/doctor/login" className="hover:opacity-80 transition-opacity">
              Doctor sign in
            </Link>
            <Link to="/admin/login" className="hover:opacity-80 transition-opacity">
              Admin sign in
            </Link>
          </div>
        </div>
      </footer>

      {/* FLOATING BACK TO TOP BUTTON */}
      <button
        type="button"
        aria-label="Back to top"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className={`fixed bottom-6 right-6 z-40 w-11 h-11 rounded-full shadow-lg inline-flex items-center justify-center transition-all duration-300 st-btn-tactile ${
          showBackToTop ? "opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none"
        }`}
        style={{ backgroundColor: "var(--st-primary)", color: "var(--st-on-primary)" }}
      >
        <ArrowUp size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
