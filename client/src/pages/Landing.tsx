import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Database,
  FileText,
  Menu,
  Moon,
  QrCode,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  TrendingUp,
  Users,
  Utensils,
  X,
} from "lucide-react";

import type { User } from "../types";
import { DEMO_ACCOUNTS } from "../demoAccounts";
import { DISCLAIMER } from "../constants";
import { BrandLockup } from "../components/BrandMark";
import { useTheme } from "../hooks/useTheme";
import {
  AnimatedContent,
  AuroraBackground,
  BlurText,
  ClickSpark,
  CountUp,
  GlassSurface,
  GradientText,
  Magnet,
  SpotlightCard,
  StarBorder,
  useIsTouchDevice,
  useReducedMotionPref,
} from "@/components/motion";

type PreviewTab = "diet" | "reminders" | "ai" | "qr";
type PortalPreviewId = "patient" | "doctor" | "admin";

const PREVIEW_TABS: { id: PreviewTab; label: string }[] = [
  { id: "diet", label: "Diet plan" },
  { id: "reminders", label: "Reminders" },
  { id: "ai", label: "AI + Doctor" },
  { id: "qr", label: "Emergency QR" },
];

const MARQUEE_ITEMS = [
  { icon: Database, label: "ICMR-NIN / IFCT 2017 Indian Foods" },
  { icon: ShieldCheck, label: "Doctor Review Queue" },
  { icon: FileText, label: "30-Day Undo Records Vault" },
  { icon: QrCode, label: "Instant Emergency QR Summary" },
  { icon: Sparkles, label: "Consent-Gated AI Guidance" },
  { icon: Users, label: "Role-Isolated Sessions" },
];

const HOW_STEPS = [
  {
    num: "01",
    title: "Set your health profile",
    body: "Add your conditions, food preferences and emergency contacts, with explicit consent.",
  },
  {
    num: "02",
    title: "Follow your daily rhythm",
    body: "Check off medicines, water and meals, and log weight, BP and glucose in under a minute.",
  },
  {
    num: "03",
    title: "Ask with transparent trust",
    body: "Get plain-language answers. Sensitive questions go to your clinician automatically.",
  },
  {
    num: "04",
    title: "Share clinic-ready insight",
    body: "Your care team sees adherence, sodium trends and SOS notices on one chart.",
  },
];

const PORTAL_WORKSPACES: Record<
  PortalPreviewId,
  {
    badge: string;
    title: string;
    summary: string;
    bullets: string[];
    ctaLabel: string;
    ctaTo: string;
    previewTitle: string;
    previewMeta: string;
    metrics: Array<{ label: string; value: string }>;
  }
> = {
  patient: {
    badge: "Patient companion",
    title: "Warm, spacious, encouraging daily rhythm",
    summary:
      "Built for clarity at any text size: 7-day Indian meal plans, one-tap medicine reminders, 5-step biometric check-ins, and a private records vault.",
    bullets: [
      "Large text and high-contrast modes",
      "Thumb-reachable SOS on mobile",
      "30-day undo on deleted records",
    ],
    ctaLabel: "Patient sign in",
    ctaTo: "/auth",
    previewTitle: "Today's rhythm · Patient overview",
    previewMeta: "4 of 5 check-ins logged · Consent active",
    metrics: [
      { label: "Meal adherence", value: "92%" },
      { label: "Daily hydration", value: "1,650 ml" },
      { label: "Vault documents", value: "12 files" },
    ],
  },
  doctor: {
    badge: "Doctor clinical console",
    title: "Clinical precision & rapid triage",
    summary:
      "Scan assigned patient adherence at a glance, review flagged AI answers before patients act on them, and inspect 7/14/30-day BP & glucose trends.",
    bullets: [
      "Patient roster with adherence at a glance",
      "AI review queue — approve or annotate",
      "7 / 14 / 30-day glucose and BP trends",
    ],
    ctaLabel: "Doctor sign in",
    ctaTo: "/doctor/login",
    previewTitle: "Clinical roster · Care team triage",
    previewMeta: "Dr. Priya Menon · Priority review active",
    metrics: [
      { label: "Pending AI reviews", value: "3 items" },
      { label: "Sodium limit", value: "1,500 mg/d" },
      { label: "Active SOS (7d)", value: "1 alert" },
    ],
  },
  admin: {
    badge: "Admin control room",
    title: "Governance, assignments & live audit telemetry",
    summary:
      "Provision clinical staff, link patients to care teams, monitor AI auto-verification rates, and inspect filterable audit logs in real time.",
    bullets: [
      "Account provisioning and care-team assignment",
      "AI engine toggles and auto-verify monitor",
      "Live, filterable audit feed",
    ],
    ctaLabel: "Admin sign in",
    ctaTo: "/admin/login",
    previewTitle: "Platform telemetry · Control room",
    previewMeta: "AI engine on · Auto-verify active",
    metrics: [
      { label: "Verified answers", value: "78.3%" },
      { label: "Care team", value: "4 doctors" },
      { label: "Audit trail", value: "Live sync" },
    ],
  },
};

const FAQS = [
  {
    q: "Is Nutronics a medical diagnosis or emergency service?",
    a: "No. Nutronics provides general nutrition and care-plan tracking for everyday support. It is not a substitute for professional medical advice, diagnosis, or emergency services.",
  },
  {
    q: "How does doctor review of AI nutrition answers work?",
    a: "Nutrition answers carry a clear label. Questions about medication or symptoms are routed to your clinician’s review queue, where your doctor can approve or annotate the reply. Each answer shows whether it is Trusted or Pending review.",
  },
  {
    q: "What happens if I delete a health record?",
    a: "Deleted records stay recoverable for 30 days, so an accidental tap is never final. You can restore them from your records vault during that window.",
  },
  {
    q: "How do reminders work?",
    a: "Reminders for medicines, meals and hydration appear in-app on your daily timeline. Each can be checked off with one tap and undone just as easily.",
  },
];

export function Landing({
  login,
  user,
}: {
  login: (email: string) => Promise<void>;
  user?: User | null;
}) {
  const dashboardPath =
    user?.role === "DOCTOR"
      ? "/doctor/dashboard"
      : user?.role === "ADMIN"
        ? "/admin/dashboard"
        : "/patient/home";
  const showDemo = import.meta.env.DEV && import.meta.env.VITE_SHOW_DEMO === "true";
  const [loginError, setLoginError] = useState("");
  const [activeTab, setActiveTab] = useState<PreviewTab>("diet");
  const [activePortal, setActivePortal] = useState<PortalPreviewId>("patient");
  const [lunchEaten, setLunchEaten] = useState(false);
  const [morningMedTaken, setMorningMedTaken] = useState(true);
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const reducedMotion = useReducedMotionPref();
  const isTouch = useIsTouchDevice();

  // 3D pointer tilt for the Hero product stage (disabled on touch / reduced motion)
  const stageRef = useRef<HTMLDivElement>(null);
  const tiltXRaw = useMotionValue(0);
  const tiltYRaw = useMotionValue(0);
  const rotateX = useSpring(useTransform(tiltYRaw, [-0.5, 0.5], [4, -4]), {
    stiffness: 180,
    damping: 22,
  });
  const rotateY = useSpring(useTransform(tiltXRaw, [-0.5, 0.5], [-4, 4]), {
    stiffness: 180,
    damping: 22,
  });

  // Scroll-choreographed progress bar for How It Works
  const howSectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress: howProgress } = useScroll({
    target: howSectionRef,
    offset: ["start 85%", "end 45%"],
  });
  const howScaleX = useSpring(howProgress, { stiffness: 160, damping: 24 });

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || isTouch || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    tiltXRaw.set((e.clientX - rect.left) / rect.width - 0.5);
    tiltYRaw.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleStageLeave = () => {
    tiltXRaw.set(0);
    tiltYRaw.set(0);
  };

  const startDemo = async (email: string) => {
    setLoginError("");
    try {
      await login(email);
    } catch (error) {
      setLoginError((error as Error).message || "Could not sign in. Try again.");
    }
  };

  const portalData = PORTAL_WORKSPACES[activePortal];

  return (
    <div className="nx-l-page">
      {/* ============ HERO + FLOATING GLASS NAV ============ */}
      <section className="nx-l-hero-band overflow-hidden">
        <AuroraBackground opacity={0.26} />
        <div className="nx-l-hero-glow" aria-hidden="true" />

        <div className="nx-l-nav-sticky-wrap">
          <GlassSurface blur={14} backgroundOpacity={0.86} borderRadius={999}>
            <header className="nx-l-nav-bar">
              <Link to="/" className="nx-l-logo-link">
                <BrandLockup
                  compact
                  markSize={36}
                  tone={theme === "dark" ? "on-dark" : "on-light"}
                />
              </Link>

              <nav className="nx-l-navlinks" aria-label="Primary">
                <a className="nx-l-navlink" href="#features">
                  Features
                </a>
                <a className="nx-l-navlink" href="#how">
                  How it works
                </a>
                <a className="nx-l-navlink" href="#workspaces">
                  Workspaces
                </a>
                <a className="nx-l-navlink" href="#safety">
                  Safety
                </a>
                <a className="nx-l-navlink" href="#faq">
                  FAQ
                </a>
              </nav>

              <div className="nx-l-header-actions">
                <button
                  type="button"
                  className="nx-l-theme-btn"
                  onClick={toggleTheme}
                  aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  title={theme === "dark" ? "Light mode" : "Dark mode"}
                >
                  {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                {user ? (
                  <ClickSpark>
                    <Link className="nx-l-btn-primary nx-l-btn-sm" to={dashboardPath}>
                      Dashboard <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </ClickSpark>
                ) : (
                  <>
                    <Link className="nx-l-btn-ghost nx-l-btn-sm hidden sm:inline-flex" to="/auth">
                      Sign in
                    </Link>
                    <ClickSpark>
                      <Link className="nx-l-btn-primary nx-l-btn-sm" to="/auth/register">
                        Get started
                      </Link>
                    </ClickSpark>
                  </>
                )}
                <button
                  type="button"
                  className="nx-l-mobile-nav-btn"
                  aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileNavOpen}
                  onClick={() => setMobileNavOpen((v) => !v)}
                >
                  {mobileNavOpen ? <X size={17} /> : <Menu size={17} />}
                </button>
              </div>
            </header>
          </GlassSurface>

          <AnimatePresence>
            {mobileNavOpen && (
              <motion.nav
                initial={reducedMotion ? false : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="nx-l-mobile-drawer"
                aria-label="Mobile navigation"
              >
                <a href="#features" onClick={() => setMobileNavOpen(false)}>
                  Features
                </a>
                <a href="#how" onClick={() => setMobileNavOpen(false)}>
                  How it works
                </a>
                <a href="#workspaces" onClick={() => setMobileNavOpen(false)}>
                  Workspaces
                </a>
                <a href="#safety" onClick={() => setMobileNavOpen(false)}>
                  Safety
                </a>
                <a href="#faq" onClick={() => setMobileNavOpen(false)}>
                  FAQ
                </a>
                {!user && (
                  <Link to="/auth" onClick={() => setMobileNavOpen(false)}>
                    Sign in
                  </Link>
                )}
              </motion.nav>
            )}
          </AnimatePresence>
        </div>

        <div id="top" className="nx-l-hero-wrap">
          <div className="nx-l-hero-copy">
            <div className="nx-l-hero-pill">
              <span className="nx-l-hero-pill-dot" aria-hidden="true" />
              Clinical nutrition for chronic care
            </div>
            <h1 className="nx-l-h1">
              <BlurText as="span" text="Nutrition guidance your doctor" />{" "}
              <em>
                <GradientText className="italic">stands behind.</GradientText>
              </em>
            </h1>
            <p className="nx-l-hero-sub">
              Indian meal plans, daily check-ins and AI answers reviewed by physicians — built for
              people managing diabetes, hypertension, kidney and heart conditions.
            </p>
            <div className="nx-l-hero-ctas">
              {showDemo ? (
                <>
                  <ClickSpark>
                    <Magnet>
                      <button
                        type="button"
                        className="nx-l-btn-primary nx-l-btn-lg nx-l-btn-glow"
                        onClick={() => void startDemo(DEMO_ACCOUNTS.patient)}
                      >
                        Explore as a patient
                        <ArrowRight size={18} aria-hidden="true" />
                      </button>
                    </Magnet>
                  </ClickSpark>
                  <Link className="nx-l-btn-ghost nx-l-btn-lg" to="/auth">
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  <ClickSpark>
                    <Magnet>
                      <Link
                        className="nx-l-btn-primary nx-l-btn-lg nx-l-btn-glow"
                        to="/auth/register"
                      >
                        Create your account
                        <ArrowRight size={18} aria-hidden="true" />
                      </Link>
                    </Magnet>
                  </ClickSpark>
                  <Link className="nx-l-btn-ghost nx-l-btn-lg" to="/auth">
                    Sign in
                  </Link>
                </>
              )}
            </div>

            <div className="nx-l-hero-checks">
              <span>
                <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                Physician-reviewed AI
              </span>
              <span>
                <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                ICMR-NIN food data
              </span>
              <span>
                <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                Consent-gated personalization
              </span>
            </div>

            <div className="nx-l-hero-kpis">
              <div className="nx-l-hero-kpi">
                <strong>
                  <CountUp to={528} duration={0.6} />
                </strong>
                <span>IFCT clinical dishes</span>
              </div>
              <div className="nx-l-hero-kpi">
                <strong>
                  <CountUp to={3} duration={0.5} />
                </strong>
                <span>Coordinated portals</span>
              </div>
              <div className="nx-l-hero-kpi">
                <strong>
                  <CountUp to={30} suffix="d" duration={0.6} />
                </strong>
                <span>Record undo safety</span>
              </div>
            </div>

            <div className="nx-l-careteam-row">
              <span>Care team?</span>
              <Link to="/doctor/login">Doctor sign in →</Link>
              <Link to="/admin/login">Admin sign in →</Link>
            </div>

            {showDemo && loginError && (
              <div className="auth-error" role="alert">
                {loginError}
              </div>
            )}
          </div>

          {/* 3D Interactive Product Stage */}
          <AnimatedContent
            direction="vertical"
            distance={18}
            duration={0.35}
            className="nx-l-preview-col"
          >
            <div
              ref={stageRef}
              onPointerMove={handleStageMove}
              onPointerLeave={handleStageLeave}
              aria-label="Interactive Nutronics product preview"
              style={{ perspective: 1100 }}
            >
              <motion.div
                className="nx-l-preview-card"
                style={
                  reducedMotion || isTouch
                    ? undefined
                    : { rotateX, rotateY, transformStyle: "preserve-3d" }
                }
              >
                <div className="nx-l-preview-head">
                  <div>
                    <div className="nx-l-preview-kicker">Live preview · Patient portal</div>
                    <div className="nx-l-preview-title">Aarav Sharma · Care rhythm</div>
                  </div>
                  <span className="nx-l-sos-chip">
                    <AlertTriangle size={13} strokeWidth={2.4} aria-hidden="true" />
                    SOS ready
                  </span>
                </div>

                <div className="nx-l-preview-tabs" role="tablist" aria-label="Preview sections">
                  {PREVIEW_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      className={`nx-l-preview-tab ${activeTab === tab.id ? "is-active" : ""}`}
                      onClick={() => setActiveTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="nx-l-preview-panel" role="tabpanel">
                  {activeTab === "diet" && (
                    <div>
                      <div className="nx-l-preview-kcal-row">
                        <div>
                          <div className="nx-l-preview-subkicker">Today&apos;s calories</div>
                          <div className="nx-l-preview-kcal">
                            {lunchEaten ? "1,650" : "1,240"} <span>kcal</span>
                          </div>
                        </div>
                        <span className="nx-l-mint-pill">Clinician reviewed</span>
                      </div>

                      <div className="nx-l-preview-items">
                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">09:00</span>
                          <div className="nx-l-preview-row-text">
                            <div>Breakfast · Chole &amp; moong dal</div>
                            <small>188.5 kcal · 11 g protein · 240 mg sodium</small>
                          </div>
                          <Check
                            size={20}
                            strokeWidth={2.4}
                            className="nx-l-mint-check"
                            aria-label="Eaten"
                            role="img"
                          />
                        </div>

                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">13:30</span>
                          <div className="nx-l-preview-row-text">
                            <div>Lunch · Brown rice &amp; palak paneer</div>
                            <small>410 kcal · 18 g protein · low sodium</small>
                          </div>
                          <button
                            type="button"
                            className={`nx-l-eaten-btn ${lunchEaten ? "is-done" : ""}`}
                            onClick={() => setLunchEaten((v) => !v)}
                            aria-pressed={lunchEaten}
                          >
                            {lunchEaten ? "Eaten" : "Mark eaten"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "reminders" && (
                    <div>
                      <div className="nx-l-preview-kcal-row">
                        <div>
                          <div className="nx-l-preview-subkicker">Daily schedule</div>
                          <div className="nx-l-preview-kcal">
                            {morningMedTaken ? "5 / 8" : "4 / 8"} <span>completed</span>
                          </div>
                        </div>
                        <span className="nx-l-mint-pill">5-day streak</span>
                      </div>

                      <div className="nx-l-preview-items">
                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">08:00</span>
                          <div className="nx-l-preview-row-text">
                            <div>Morning medicines · Metformin 500mg</div>
                            <small>Daily · With breakfast</small>
                          </div>
                          <button
                            type="button"
                            className={`nx-l-eaten-btn ${morningMedTaken ? "is-done" : ""}`}
                            onClick={() => setMorningMedTaken((v) => !v)}
                            aria-pressed={morningMedTaken}
                          >
                            {morningMedTaken ? "Taken" : "Take"}
                          </button>
                        </div>

                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">16:00</span>
                          <div className="nx-l-preview-row-text">
                            <div>Hydration · 250 ml water</div>
                            <small>Up next · Snooze 15m available</small>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "ai" && (
                    <div className="nx-l-preview-ai">
                      <div className="nx-l-ai-q">
                        <span>Question · Aarav</span>
                        <p>&ldquo;Can I have a small mango after lunch with diabetes?&rdquo;</p>
                      </div>
                      <div className="nx-l-ai-a">
                        <span className="nx-l-mint-pill">
                          Trusted · reviewed by Dr. Priya Menon
                        </span>
                        <p>
                          Yes — 1/2 small Alphonso mango (about 75 g) paired with protein keeps
                          glycemic rise steady. Avoid juicing.
                        </p>
                      </div>
                      <div className="nx-l-ai-pending">
                        <span className="nx-l-amber-pill">Pending review</span>
                        <small>Medication timing queries route to your physician automatically.</small>
                      </div>
                    </div>
                  )}

                  {activeTab === "qr" && (
                    <div className="nx-l-preview-ai">
                      <div className="nx-l-preview-kcal-row">
                        <div>
                          <div className="nx-l-preview-subkicker">Emergency QR summary</div>
                          <div className="text-sm font-bold text-[var(--nx-ink)]">
                            Aarav Sharma · O+ · Diabetes &amp; Hypertension
                          </div>
                        </div>
                        <QrCode size={32} className="text-[var(--nx-accent)] shrink-0" aria-hidden="true" />
                      </div>
                      <div className="nx-l-preview-items">
                        <div className="nx-l-preview-row">
                          <div className="nx-l-preview-row-text">
                            <div>Allergies: Peanuts · Shellfish</div>
                            <small>Emergency contact: Priya Sharma (+91 98765 43210)</small>
                          </div>
                          <span className="nx-l-mint-pill">Offline ready</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="nx-l-preview-foot">
                  <span>IFCT &amp; USDA nutrition database</span>
                  <span className="nx-l-preview-foot-link">Interactive demo</span>
                </div>
              </motion.div>
            </div>
          </AnimatedContent>
        </div>
      </section>

      {/* ============ CLINICAL CREDIBILITY MARQUEE ============ */}
      <div className="nx-l-marquee-band" aria-label="Nutronics platform capabilities">
        <div className="nx-l-marquee-track">
          {MARQUEE_ITEMS.map((item) => (
            <span className="nx-l-marquee-chip" key={`m1-${item.label}`}>
              <item.icon size={14} aria-hidden="true" />
              {item.label}
            </span>
          ))}
          {MARQUEE_ITEMS.map((item) => (
            <span className="nx-l-marquee-chip nx-l-marquee-dup" aria-hidden="true" key={`m2-${item.label}`}>
              <item.icon size={14} aria-hidden="true" />
              {item.label}
            </span>
          ))}
        </div>
      </div>

      {/* ============ FEATURES BENTO (light cream) ============ */}
      <section id="features" className="nx-l-cream-band">
        <div className="nx-l-section-wrap">
          <AnimatedContent className="nx-l-section-head">
            <div className="nx-l-eyebrow-dark">Designed for daily life</div>
            <h2 className="nx-l-h2-dark">
              Everything between clinic visits, calmly in one place.
            </h2>
          </AnimatedContent>

          <div className="nx-l-bento">
            {/* Wide Diet Card */}
            <SpotlightCard className="nx-l-card nx-l-card-wide nx-l-lift !shadow-none">
              <div className="nx-l-card-icon">
                <Utensils size={22} aria-hidden="true" />
              </div>
              <h3>7-day Indian &amp; clinical meal plans</h3>
              <p>
                Built from ICMR-NIN IFCT data for real home cooking — ragi dosa, palak paneer,
                moong dal. Swap dishes in one tap with live calorie, protein, sodium and sugar
                totals.
              </p>
              <div className="nx-l-tags">
                <span>1,480 kcal target</span>
                <span>Sodium guarded</span>
                <span>7-day grid</span>
                <span>Dish swap</span>
              </div>
            </SpotlightCard>

            {/* AI */}
            <article className="nx-l-card nx-l-card-burgundy nx-l-lift">
              <div className="nx-l-card-icon-rose">
                <Sparkles size={22} aria-hidden="true" />
              </div>
              <h3>AI answers with a doctor’s eye</h3>
              <p>
                Ask about Indian foods, meal swaps or medicine timing. Sensitive topics route to
                your physician’s review queue and show a clear trust label.
              </p>
              <div className="nx-l-trust-badges">
                <span className="nx-l-trust-good">Doctor reviewed</span>
                <span className="nx-l-trust-pending">Pending review</span>
              </div>
            </article>

            {/* row 2 */}
            <SpotlightCard className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none">
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <FileText size={20} aria-hidden="true" />
              </div>
              <h3>Health records vault</h3>
              <p>
                Upload lab reports and prescriptions by drag-and-drop or camera. Share with
                expiring links.
              </p>
            </SpotlightCard>

            <SpotlightCard className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none">
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <TrendingUp size={20} aria-hidden="true" />
              </div>
              <h3>Vitals &amp; 5-step check-ins</h3>
              <p>
                Guided check-ins for weight, blood pressure and glucose, with clinic-ready
                summaries.
              </p>
            </SpotlightCard>

            <SpotlightCard className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none">
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <CalendarCheck size={20} aria-hidden="true" />
              </div>
              <h3>Gentle daily reminders</h3>
              <p>
                Medicines, meals and hydration on one daily timeline, with one-tap undo and weekly
                streaks.
              </p>
            </SpotlightCard>

            <article className="nx-l-card nx-l-card-sm nx-l-card-sos nx-l-lift">
              <div className="nx-l-card-icon-sm nx-l-icon-sos">
                <AlertTriangle size={20} aria-hidden="true" />
              </div>
              <h3>One-tap SOS &amp; emergency QR</h3>
              <p>
                Notify your assigned care team in-app and carry a scannable allergy and contact
                card.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ============ HOW IT WORKS (burgundy + scroll progress) ============ */}
      <section ref={howSectionRef} id="how" className="nx-l-burgundy-band">
        <div className="nx-l-section-wrap nx-l-section-wrap-md">
          <AnimatedContent className="nx-l-section-head">
            <div className="nx-l-eyebrow-rose">How it works</div>
            <h2 className="nx-l-h2-cream">From first check-in to clinician oversight.</h2>
          </AnimatedContent>

          <div className="nx-l-how-track-wrap" aria-hidden="true">
            <motion.div
              className="nx-l-how-track-fill"
              style={reducedMotion ? undefined : { scaleX: howScaleX }}
            />
          </div>

          <div className="nx-l-steps-grid">
            {HOW_STEPS.map((step, idx) => (
              <AnimatedContent key={step.num} delay={idx * 0.05} className="nx-l-step-card">
                <div className="nx-l-step-num">{step.num}</div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </AnimatedContent>
            ))}
          </div>
        </div>
      </section>

      {/* ============ THREE WORKSPACES (interactive switcher + portal grid) ============ */}
      <section id="workspaces" className="nx-l-cream-band">
        <div className="nx-l-section-wrap">
          <div className="nx-l-section-head">
            <div className="nx-l-eyebrow-dark">Three workspaces</div>
            <h2 className="nx-l-h2-dark">One platform, tailored to every role.</h2>
            <div className="nx-l-portal-tabs" role="tablist" aria-label="Explore portal roles">
              {(
                [
                  { id: "patient", label: "Patients" },
                  { id: "doctor", label: "Doctors" },
                  { id: "admin", label: "Admins" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={activePortal === p.id}
                  className={`nx-l-portal-tab ${activePortal === p.id ? "is-active" : ""}`}
                  onClick={() => setActivePortal(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <motion.div
            key={activePortal}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="nx-l-portal-stage"
            role="tabpanel"
          >
            <div className="space-y-4">
              <div className="nx-l-ws-badge">{portalData.badge}</div>
              <h3 className="text-2xl font-bold font-[var(--font-display)] text-[var(--nx-ink)] m-0">
                {portalData.title}
              </h3>
              <p className="text-sm text-[var(--nx-ink-muted)] leading-relaxed m-0">
                {portalData.summary}
              </p>
              <ul className="space-y-2 m-0 p-0 list-none">
                {portalData.bullets.map((b) => (
                  <li
                    key={b}
                    className="flex items-center gap-2.5 text-sm text-[var(--nx-ink-secondary)]"
                  >
                    <Check size={16} className="text-[var(--nx-accent)] shrink-0" aria-hidden="true" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-2">
                <ClickSpark>
                  <Link className="nx-l-btn-primary nx-l-ws-cta" to={portalData.ctaTo}>
                    {portalData.ctaLabel}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </ClickSpark>
              </div>
            </div>

            <div className="nx-l-portal-preview-box">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--nx-accent)]">
                    {portalData.previewTitle}
                  </div>
                  <div className="text-xs text-[var(--nx-ink-muted)] mt-0.5">
                    {portalData.previewMeta}
                  </div>
                </div>
                <Stethoscope size={18} className="text-[var(--nx-accent)] shrink-0" aria-hidden="true" />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {portalData.metrics.map((m) => (
                  <div
                    key={m.label}
                    className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3"
                  >
                    <div className="text-[11px] text-[var(--nx-ink-muted)]">{m.label}</div>
                    <div className="text-base font-bold text-[var(--nx-ink)] mt-0.5 tabular-nums">
                      {m.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>

          <div className="nx-l-workspaces-grid mt-6">
            <div className="nx-l-ws-card">
              <div className="nx-l-ws-badge">Patients</div>
              <h3>Warm, spacious, encouraging</h3>
              <ul>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  Large text and high-contrast modes
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  Thumb-reachable SOS on mobile
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  30-day undo on deleted records
                </li>
              </ul>
              <Link className="nx-l-btn-primary nx-l-ws-cta" to="/auth">
                Patient sign in
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className="nx-l-ws-card nx-l-ws-card-dark">
              <div className="nx-l-ws-badge nx-l-ws-badge-dark">Doctors</div>
              <h3>Clinical precision &amp; triage</h3>
              <ul>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  Patient roster with adherence at a glance
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  AI review queue — approve or annotate
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  7 / 14 / 30-day glucose and BP trends
                </li>
              </ul>
              <Link className="nx-l-btn-ghost nx-l-ws-cta" to="/doctor/login">
                Doctor sign in
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className="nx-l-ws-card">
              <div className="nx-l-ws-badge">Admins</div>
              <h3>Control-room telemetry</h3>
              <ul>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  Account provisioning and care-team assignment
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  AI engine toggles and auto-verify monitor
                </li>
                <li>
                  <Check size={18} strokeWidth={2.6} aria-hidden="true" />
                  Live, filterable audit feed
                </li>
              </ul>
              <Link className="nx-l-btn-primary nx-l-ws-cta" to="/admin/login">
                Admin sign in
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ============ SAFETY + FAQ (dark) ============ */}
      <section id="safety" className="nx-l-dark-band">
        <div className="nx-l-safety-wrap">
          <div className="nx-l-safety-copy">
            <div className="nx-l-eyebrow-rose-bright">Trust &amp; safety</div>
            <h2 className="nx-l-h2-cream">
              Built on clinical transparency, not black-box guesses.
            </h2>
            <p>
              Every AI-generated note is clearly labeled. Consent can be withdrawn at any moment,
              and your health data exports cleanly to PDF or JSON.
            </p>
          </div>

          <div className="nx-l-safety-detail">
            <div className="nx-l-safety-box" role="note">
              <ShieldCheck size={26} aria-hidden="true" className="nx-l-safety-shield" />
              <div>
                <div className="nx-l-safety-box-title">Clinical safety notice</div>
                <p>
                  {DISCLAIMER} Consent is required before personalized AI responses are enabled, and
                  SOS recording alerts your assigned clinic in-app rather than dialing emergency
                  services.
                </p>
              </div>
            </div>

            <div className="nx-l-safety-pills">
              <span>Trust labels on every AI reply</span>
              <span>PII redaction</span>
              <span>Role-based access</span>
              <span>Access-logged share links</span>
            </div>
          </div>
        </div>

        <div id="faq" className="nx-l-faq-wrap">
          <div className="nx-l-faq-head">
            <div className="nx-l-eyebrow-rose-bright">Common questions</div>
            <h2 className="nx-l-h2-faq">Clear answers before you start.</h2>
          </div>

          <div className="nx-l-faq-list">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="nx-l-faq-item">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      size={20}
                      strokeWidth={2.2}
                      aria-hidden="true"
                      className={`nx-l-faq-chevron ${isOpen ? "is-open" : ""}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.p
                        initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.16 }}
                      >
                        {item.a}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {showDemo && (
            <div className="nx-l-demo-banner">
              <span>
                <Sparkles size={16} aria-hidden="true" /> Try the local demo with one click
              </span>
              <div className="nx-l-demo-actions">
                <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.patient)}>
                  Patient <ArrowRight size={14} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.doctor)}>
                  Doctor <ArrowRight size={14} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.admin)}>
                  Admin <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ============ FINAL CTA ============ */}
      <section className="nx-l-cta-band">
        <div className="nx-l-cta-card">
          <svg
            width="100%"
            height="120"
            viewBox="0 0 1200 120"
            preserveAspectRatio="none"
            fill="none"
            aria-hidden="true"
            className="nx-l-cta-wave"
          >
            <path
              d="M0 80h360l30-50 50 90 40-70 30 30h120l30-40 50 80 40-60 30 20h420"
              stroke="#F8F1E7"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="nx-l-cta-inner">
            <h2>Bring calm precision to everyday health care.</h2>
            <p>
              Start with your health profile, connect with your care team, and keep every meal,
              check-in and lab record in one place.
            </p>
            <div className="nx-l-cta-actions">
              <StarBorder
                as="div"
                radius={999}
                backgroundColor="transparent"
                color="#F08A9B"
                trailColor="#F8F1E7"
                className="!p-0"
              >
                <Link className="nx-l-btn-cream" to="/auth/register">
                  Create your account
                  <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />
                </Link>
              </StarBorder>
              <Link className="nx-l-btn-ghost nx-l-btn-lg" to="/doctor/login">
                Request a clinic walkthrough
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ============ FOOTER ============ */}
      <footer className="nx-l-footer">
        <div className="nx-l-footer-inner">
          <div className="nx-l-footer-brand">
            <div className="nx-l-footer-logo">
              <BrandLockup
                compact
                markSize={32}
                tone={theme === "dark" ? "on-dark" : "on-light"}
              />
            </div>
            <p>
              Nutronics is an academic and engineering demonstration aligned with UN SDG 3 (Good
              Health &amp; Well-Being). It is not a certified medical device and offers{" "}
              {DISCLAIMER.toLowerCase()}
            </p>
          </div>

          <div className="nx-l-footer-links">
            <Link to="/auth">Patient sign in</Link>
            <Link to="/doctor/login">Doctor sign in</Link>
            <Link to="/admin/login">Admin sign in</Link>
          </div>

          <div className="nx-l-footer-copy">© 2026 Nutronics</div>
        </div>
      </footer>
    </div>
  );
}
