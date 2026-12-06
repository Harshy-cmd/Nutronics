import { useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  FileText,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Utensils,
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
  GradientText,
  Magnet,
  SpotlightCard,
  StarBorder,
} from "@/components/motion";

type PreviewTab = "diet" | "reminders" | "ai";

const PREVIEW_TABS: { id: PreviewTab; label: string }[] = [
  { id: "diet", label: "Diet plan" },
  { id: "reminders", label: "Reminders" },
  { id: "ai", label: "AI + Doctor" },
];

const MARQUEE_DISHES = [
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

const MATRIX_COLS: Array<Array<"coral" | "sage" | "soft" | "base">> = [
  ["coral", "soft", "sage", "base"],
  ["soft", "coral", "base", "sage"],
  ["sage", "soft", "coral", "soft"],
  ["coral", "sage", "soft", "base"],
  ["soft", "base", "coral", "sage"],
  ["sage", "coral", "soft", "base"],
  ["coral", "soft", "sage", "coral"],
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

const FAQS = [
  {
    num: "01",
    q: "Is Nutronics a medical diagnosis or emergency service?",
    a: "No. Nutronics provides general nutrition and care-plan tracking for everyday support. It is not a substitute for professional medical advice, diagnosis, or emergency services.",
  },
  {
    num: "02",
    q: "How does doctor review of AI nutrition answers work?",
    a: "Nutrition answers carry a clear label. Questions about medication or symptoms are routed to your clinician’s review queue, where your doctor can approve or annotate the reply. Each answer shows whether it is Trusted or Pending review.",
  },
  {
    num: "03",
    q: "What happens if I delete a health record?",
    a: "Deleted records stay recoverable for 30 days, so an accidental tap is never final. You can restore them from your records vault during that window.",
  },
  {
    num: "04",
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
  const [lunchEaten, setLunchEaten] = useState(false);
  const [morningMedTaken, setMorningMedTaken] = useState(true);
  const [openFaq, setOpenFaq] = useState<number>(0);
  const { theme, toggleTheme } = useTheme();
  const prefersReduced = useReducedMotion();
  const stepsRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress: stepsScroll } = useScroll({
    target: stepsRef,
    offset: ["start 80%", "end 30%"],
  });
  const stepsProgress = useSpring(stepsScroll, { stiffness: 120, damping: 24 });

  // Vivid 3D tilt on the hero interactive preview card
  const tiltXRaw = useMotionValue(0);
  const tiltYRaw = useMotionValue(0);
  const rotateX = useSpring(useTransform(tiltYRaw, [-0.5, 0.5], [7, -7]), {
    stiffness: 180,
    damping: 22,
  });
  const rotateY = useSpring(useTransform(tiltXRaw, [-0.5, 0.5], [-8, 8]), {
    stiffness: 180,
    damping: 22,
  });

  const handlePreviewMove = (e: MouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    tiltXRaw.set((e.clientX - rect.left) / rect.width - 0.5);
    tiltYRaw.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const resetPreviewTilt = () => {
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

  const kcalProgress = lunchEaten ? 1650 / 1800 : 1240 / 1800;

  return (
    <div className="nx-l-page">
      {/* ============ STICKY GLASS NAVBAR ============ */}
      <div className="nx-l-header-sticky">
        <header className="nx-l-header">
          <Link to="/" className="nx-l-logo-link">
            <BrandLockup compact markSize={38} tone={theme === "dark" ? "on-dark" : "on-light"} />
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
              <Link className="nx-l-btn-primary nx-l-btn-sm" to={dashboardPath}>
                Dashboard <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link className="nx-l-btn-ghost nx-l-btn-sm" to="/auth">
                  Sign in
                </Link>
                <ClickSpark>
                  <Link className="nx-l-btn-primary nx-l-btn-sm" to="/auth/register">
                    Get started
                  </Link>
                </ClickSpark>
              </>
            )}
          </div>
        </header>
      </div>

      {/* ============ HERO ============ */}
      <section className="nx-l-hero-band overflow-hidden">
        <AuroraBackground
          opacity={theme === "dark" ? 0.52 : 0.42}
          amplitude={0.95}
          speed={0.6}
          colorStops={
            theme === "dark"
              ? ["#5B0F18", "#B3283C", "#F08A9B"]
              : ["#DFB2B8", "#F47D84", "#EFE6DA"]
          }
        />
        <div className="nx-l-hero-grid" aria-hidden="true" />
        <div className="nx-l-hero-glow" aria-hidden="true" />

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

            <div className="nx-l-careteam-row">
              <span>Care team?</span>
              <Link to="/doctor/login">Doctor sign in →</Link>
              <Link to="/admin/login">Admin sign in →</Link>
            </div>

            {showDemo && (
              <div className="nx-l-demo-banner nx-l-mt-12" style={{ padding: "10px 14px" }}>
                <span>
                  <Sparkles size={14} aria-hidden="true" /> Explore a demo:
                </span>
                <div className="nx-l-demo-actions">
                  <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.patient)}>
                    Patient demo
                  </button>
                  <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.doctor)}>
                    Doctor demo
                  </button>
                  <button type="button" onClick={() => void startDemo(DEMO_ACCOUNTS.admin)}>
                    Admin demo
                  </button>
                </div>
              </div>
            )}

            {showDemo && loginError && (
              <div className="auth-error" role="alert">
                {loginError}
              </div>
            )}
          </div>

          {/* Interactive 3D-Tilted Live Product Preview */}
          <AnimatedContent
            direction="vertical"
            distance={18}
            duration={0.35}
            className="nx-l-preview-col"
          >
            <div
              aria-label="Interactive Nutronics product preview"
              onMouseMove={handlePreviewMove}
              onMouseLeave={resetPreviewTilt}
              style={{ perspective: 1000 }}
            >
              <motion.div
                className="nx-l-preview-card"
                animate={prefersReduced ? undefined : { y: [0, -5, 0] }}
                transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
                style={prefersReduced ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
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

                      <div className="nx-l-hydration-track" aria-hidden="true" style={{ marginTop: 10 }}>
                        <motion.div
                          className="nx-l-hydration-fill"
                          initial={false}
                          animate={{ scaleX: kcalProgress }}
                          transition={{ duration: prefersReduced ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
                          style={{ width: "100%", transformOrigin: "left center" }}
                        />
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
                            <div>Lunch · Palak paneer &amp; brown rice</div>
                            <small>410 kcal · 19 g protein · Low sodium</small>
                          </div>
                          <button
                            type="button"
                            aria-pressed={lunchEaten}
                            className={`nx-l-eaten-btn ${lunchEaten ? "is-done" : ""}`}
                            onClick={() => setLunchEaten((prev) => !prev)}
                          >
                            {lunchEaten ? "Eaten" : "Mark eaten"}
                          </button>
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-between pt-3 mt-3 border-t border-[var(--nx-border)] text-xs text-[var(--nx-ink-muted)]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[var(--nx-success)]" aria-hidden="true" />
                          BP 126/82 · steady
                        </span>
                        <span className="font-medium text-[var(--nx-ink-secondary)]">Reviewed by Dr. Mehta</span>
                      </div>
                    </div>
                  )}

                  {activeTab === "reminders" && (
                    <div>
                      <div className="nx-l-preview-subkicker">Today&apos;s timeline</div>
                      <div className="nx-l-preview-items nx-l-mt-12">
                        <button
                          type="button"
                          className="nx-l-preview-row nx-l-preview-row-btn"
                          aria-pressed={morningMedTaken}
                          onClick={() => setMorningMedTaken((v) => !v)}
                        >
                          <span className="nx-l-time-badge">08:00</span>
                          <div className="nx-l-preview-row-text">
                            <div>Morning medicines</div>
                            <small>{morningMedTaken ? "Taken · tap to undo" : "Pending · tap to log"}</small>
                          </div>
                          {morningMedTaken && (
                            <Check
                              size={20}
                              strokeWidth={2.4}
                              className="nx-l-mint-check"
                              aria-label="Done"
                              role="img"
                            />
                          )}
                        </button>

                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">All day</span>
                          <div className="nx-l-preview-row-text">
                            <div>Hydration</div>
                            <div className="nx-l-hydration-track" aria-hidden="true">
                              <div className="nx-l-hydration-fill" style={{ width: "62%" }} />
                            </div>
                          </div>
                          <span className="nx-l-hydration-count">5 / 8</span>
                        </div>

                        <div className="nx-l-preview-row">
                          <span className="nx-l-time-badge">20:00</span>
                          <div className="nx-l-preview-row-text">
                            <div>Evening medicines</div>
                            <small>Upcoming</small>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === "ai" && (
                    <div className="nx-l-ai-preview">
                      <div className="nx-l-ai-q">
                        Can I have khichdi if I&apos;m watching my sodium?
                      </div>
                      <div className="nx-l-ai-a">
                        Yes — keep the portion moderate, cook it with minimal added salt and pair it
                        with curd.
                        <div>
                          <span className="nx-l-mint-pill nx-l-pill-with-icon">
                            <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                            Trusted · reviewed by Dr. Priya Menon
                          </span>
                        </div>
                      </div>

                      <div className="nx-l-ai-q">Should I change my medicine dose?</div>
                      <div className="nx-l-ai-a">
                        That&apos;s one for your clinician — I&apos;ve sent it to their review queue.
                        <div>
                          <span className="nx-l-amber-pill">Pending review</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          </AnimatedContent>
        </div>

        {/* facts strip */}
        <div className="nx-l-facts-strip">
          <div className="nx-l-facts-inner">
            <div className="nx-l-fact-item">
              <div className="nx-l-fact-num">
                <CountUp to={542} />
              </div>
              <div className="nx-l-fact-desc">
                Indian foods in the offline ICMR-NIN IFCT 2017 dataset
              </div>
            </div>
            <div className="nx-l-fact-item">
              <div className="nx-l-fact-num">
                <CountUp to={3} suffix=" portals" />
              </div>
              <div className="nx-l-fact-desc">
                Patient, doctor and admin — strictly role-isolated
              </div>
            </div>
            <div className="nx-l-fact-item">
              <div className="nx-l-fact-num">
                <CountUp to={30} suffix=" days" />
              </div>
              <div className="nx-l-fact-desc">To recover any deleted health record</div>
            </div>
            <div className="nx-l-fact-item">
              <div className="nx-l-fact-num">A / A+ / A++</div>
              <div className="nx-l-fact-desc">Text scaling and a high-contrast mode</div>
            </div>
          </div>
        </div>
      </section>

      {/* ============ REGIONAL DISH MARQUEE ============ */}
      <div className="nx-l-marquee-wrap" aria-label="Regional Indian clinical food dataset highlights">
        <div className="nx-l-marquee-track">
          {[...MARQUEE_DISHES, ...MARQUEE_DISHES].map((dish, idx) => (
            <span className="nx-l-marquee-item" key={`${dish}-${idx}`} aria-hidden={idx >= MARQUEE_DISHES.length}>
              <span className="nx-l-marquee-dot" aria-hidden="true" />
              {dish}
            </span>
          ))}
        </div>
      </div>

      {/* ============ FEATURES (BENTO) ============ */}
      <section id="features" className="nx-l-cream-band">
        <div className="nx-l-section-wrap">
          <AnimatedContent className="nx-l-section-head-split">
            <div className="nx-l-section-head">
              <div className="nx-l-eyebrow-dark">The care suite</div>
              <h2 className="nx-l-h2-dark">
                Everything a care routine needs. Nothing it doesn&apos;t.
              </h2>
            </div>
            <p className="nx-l-section-lead">
              Six tools, one calm daily rhythm — designed with clinicians for people living with
              long-term conditions.
            </p>
          </AnimatedContent>

          <div className="nx-l-features-grid">
            {/* 01 diet (wide) */}
            <SpotlightCard
              intensity={0.24}
              spotlightSize={280}
              className="nx-l-card nx-l-card-wide nx-l-lift !shadow-none"
            >
              <span className="nx-l-card-idx">01</span>
              <div className="nx-l-card-icon nx-l-icon-burgundy">
                <Utensils size={22} aria-hidden="true" />
              </div>
              <h3 className="nx-l-card-h3-lg">
                Indian diet plans that respect your condition
              </h3>
              <p className="nx-l-card-p-lg">
                Daily and weekly meal grids built on regional dishes — chole, khichdi, palak paneer
                — with sodium, sugar and protein per dish, and one-tap swaps.
              </p>
              <div className="nx-l-chip-row">
                <span>Low-sodium filter</span>
                <span>High protein</span>
                <span>7-day grid</span>
                <span>Dish swap</span>
              </div>
              <div className="nx-l-week-matrix" aria-hidden="true">
                {MATRIX_COLS.map((col, ci) => (
                  <div className="nx-l-matrix-col" key={ci}>
                    {col.map((tone, ri) => (
                      <motion.div
                        key={ri}
                        className={`nx-l-matrix-cell ${tone === "base" ? "" : `is-${tone}`}`}
                        animate={
                          prefersReduced || tone === "base"
                            ? undefined
                            : { opacity: [0.55, 1, 0.55] }
                        }
                        transition={{
                          duration: 2.8,
                          repeat: Infinity,
                          delay: (ci * 0.14) + (ri * 0.08),
                          ease: "easeInOut",
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </SpotlightCard>

            {/* 02 AI */}
            <article className="nx-l-card nx-l-card-burgundy nx-l-lift">
              <span className="nx-l-card-idx">02</span>
              <motion.div
                className="nx-l-card-icon nx-l-icon-cream-ghost"
                animate={prefersReduced ? undefined : { scale: [1, 1.08, 1] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
              >
                <Sparkles size={22} aria-hidden="true" />
              </motion.div>
              <h3 className="nx-l-card-h3-md">AI answers with a doctor in the loop</h3>
              <p className="nx-l-card-p-cream">
                Every reply carries a clear trust label. Medication and symptom questions are routed
                to your clinician&apos;s review queue.
              </p>
            </article>

            {/* 03 Vault */}
            <SpotlightCard
              intensity={0.24}
              spotlightSize={260}
              className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none"
            >
              <span className="nx-l-card-idx">03</span>
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <FileText size={20} aria-hidden="true" />
              </div>
              <h3 className="nx-l-card-h3-sm">Health records vault</h3>
              <p className="nx-l-card-p-sm">
                Upload lab reports and prescriptions by drag-and-drop or camera. Share with
                expiring links.
              </p>
            </SpotlightCard>

            {/* 04 Vitals */}
            <SpotlightCard
              intensity={0.24}
              spotlightSize={260}
              className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none"
            >
              <span className="nx-l-card-idx">04</span>
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <TrendingUp size={20} aria-hidden="true" />
              </div>
              <h3 className="nx-l-card-h3-sm">Vitals &amp; PDF export</h3>
              <p className="nx-l-card-p-sm">
                Guided check-ins for weight, blood pressure and glucose, with clinic-ready
                summaries.
              </p>
            </SpotlightCard>

            {/* 05 Reminders */}
            <SpotlightCard
              intensity={0.24}
              spotlightSize={260}
              className="nx-l-card nx-l-card-sm nx-l-lift !shadow-none"
            >
              <span className="nx-l-card-idx">05</span>
              <div className="nx-l-card-icon-sm nx-l-icon-soft">
                <CalendarCheck size={20} aria-hidden="true" />
              </div>
              <h3 className="nx-l-card-h3-sm">Gentle reminders</h3>
              <p className="nx-l-card-p-sm">
                Medicines, meals and hydration on one daily timeline, with one-tap undo and weekly
                streaks.
              </p>
            </SpotlightCard>

            {/* 06 SOS */}
            <article className="nx-l-card nx-l-card-sm nx-l-card-sos nx-l-lift">
              <span className="nx-l-card-idx">06</span>
              <div className="nx-l-card-icon-sm nx-l-icon-sos">
                <AlertTriangle size={20} aria-hidden="true" />
              </div>
              <h3 className="nx-l-card-h3-sm">One-tap SOS recording</h3>
              <p className="nx-l-card-p-sm">
                Alerts your assigned clinic in-app and surfaces your saved emergency contacts.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ============ HOW IT WORKS (burgundy split) ============ */}
      <section id="how" className="nx-l-burgundy-band">
        <div className="nx-l-section-wrap nx-l-section-wrap-md">
          <div className="nx-l-how-split">
            <AnimatedContent className="nx-l-how-sticky">
              <div className="nx-l-eyebrow-rose">How it works</div>
              <h2 className="nx-l-h2-cream">From first check-in to clinician oversight.</h2>
              <p className="nx-l-how-lead">
                Four quiet steps. Your routine stays simple; your care team sees what matters.
              </p>
            </AnimatedContent>

            <div className="nx-l-steps-stack" ref={stepsRef}>
              {!prefersReduced && (
                <motion.div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: -1,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    background: "linear-gradient(to bottom, #F47D84, #F8F1E7)",
                    transformOrigin: "top center",
                    scaleY: stepsProgress,
                  }}
                />
              )}
              {HOW_STEPS.map((step, idx) => (
                <AnimatedContent key={step.num} delay={idx * 0.05} className="nx-l-step-card">
                  <div className="nx-l-step-num">{step.num}</div>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </div>
                </AnimatedContent>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ============ WORKSPACES ============ */}
      <section id="workspaces" className="nx-l-cream-band">
        <div className="nx-l-section-wrap">
          <div className="nx-l-section-head mx-auto text-center">
            <div className="nx-l-eyebrow-dark">Three workspaces</div>
            <h2 className="nx-l-h2-dark">One platform, tailored to every role.</h2>
          </div>

          <div className="nx-l-workspaces-grid">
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

      {/* ============ SAFETY + FAQ ============ */}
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
            <div className="nx-l-safety-pills nx-l-mt-12" style={{ marginTop: 24 }}>
              <span>Trust labels on every AI reply</span>
              <span>PII redaction</span>
              <span>Role-based access</span>
              <span>Access-logged share links</span>
            </div>
          </div>

          <div className="nx-l-safety-detail">
            <div className="nx-l-safety-box" role="note">
              <ShieldCheck size={26} aria-hidden="true" className="nx-l-safety-shield" />
              <div>
                <div className="nx-l-eyebrow-rose-bright" style={{ fontSize: 11, marginBottom: 4 }}>
                  Notice
                </div>
                <div className="nx-l-safety-box-title">Clinical safety notice</div>
                <p>
                  {DISCLAIMER} Consent is required before personalized AI responses are enabled, and
                  SOS recording alerts your assigned clinic in-app rather than dialing emergency
                  services.
                </p>
              </div>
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
                    <span className="inline-flex items-center">
                      <span className="nx-l-faq-num">{item.num}</span>
                      <span>{item.q}</span>
                    </span>
                    <ChevronDown
                      size={20}
                      strokeWidth={2.2}
                      aria-hidden="true"
                      className={`nx-l-faq-chevron ${isOpen ? "is-open" : ""}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={prefersReduced ? false : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.18 }}
                      >
                        <p>{item.a}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ============ FINAL CTA WITH ANIMATED ECG ============ */}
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
              stroke="rgba(248, 241, 231, 0.25)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {!prefersReduced && (
              <motion.path
                d="M0 80h360l30-50 50 90 40-70 30 30h120l30-40 50 80 40-60 30 20h420"
                stroke="#F47D84"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 0 8px rgba(244, 125, 132, 0.75))" }}
                initial={{ pathLength: 0.25, pathOffset: 0 }}
                animate={{ pathOffset: [0, 1] }}
                transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
              />
            )}
          </svg>

          <div className="nx-l-cta-inner">
            <h2>
              Bring calm precision to <em>everyday</em> health care.
            </h2>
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
                I&apos;m a clinician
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
              <BrandLockup compact markSize={32} tone={theme === "dark" ? "on-dark" : "on-light"} />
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
