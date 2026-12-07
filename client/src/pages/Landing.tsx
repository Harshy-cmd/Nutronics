import { useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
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
  { id: "diet", label: "Day plan" },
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

const MEAL_MATRIX: { day: string; bars: Array<"coral" | "amber"> }[] = [
  { day: "Mon", bars: ["coral", "amber"] },
  { day: "Tue", bars: ["amber", "coral"] },
  { day: "Wed", bars: ["coral", "coral"] },
  { day: "Thu", bars: ["amber", "coral"] },
  { day: "Fri", bars: ["coral", "amber"] },
  { day: "Sat", bars: ["coral", "coral"] },
  { day: "Sun", bars: ["amber", "amber"] },
];

const HOW_STEPS = [
  {
    num: "01",
    title: "Share your conditions, allergies & lab numbers",
    desc: "Upload a recent report or enter fasting glucose, blood pressure, and dietary preferences once. Every subsequent recommendation respects those boundaries.",
  },
  {
    num: "02",
    title: "Receive a structured 7-day Indian meal & reminder rhythm",
    desc: "Get portioned regional meals backed by ICMR-NIN composition tables alongside medicine and hydration prompts.",
  },
  {
    num: "03",
    title: "Ask questions — flagged for your physician when it matters",
    desc: "Clinical queries route to your doctor's review queue with context attached, so answers carry clear Trusted or Pending review status.",
  },
  {
    num: "04",
    title: "Track adherence & export doctor-ready PDFs",
    desc: "Follow-up visits start with calm, readable summaries of vitals, logged meals, and symptom notes instead of scattered screenshots.",
  },
];

const FAQS = [
  {
    q: "Does Nutronics replace my doctor or prescribe medication?",
    a: "No. Nutronics supports nutrition planning, reminders, and record organization between visits. Every clinical note is clearly labeled Trusted when signed off by a physician or Pending review otherwise.",
  },
  {
    q: "Are the meal plans built around everyday Indian cooking?",
    a: "Yes. Calorie, protein, sodium, and glycemic guidance is grounded in ICMR-NIN / IFCT food composition data with practical swaps across North, South, East, and West Indian home meals.",
  },
  {
    q: "Who can view my lab records and emergency QR?",
    a: "Your records stay private to your consent settings. You control physician sharing, and your emergency QR exposes only the critical allergy, blood group, and contact card you choose.",
  },
  {
    q: "How do doctors and clinic admins use their portals?",
    a: "Doctors review flagged AI responses, inspect patient adherence trends, and adjust thresholds from one focused workspace. Admins manage clinician onboarding, audit logs, and clinic configuration.",
  },
];

export function Landing({
  login,
  user,
}: {
  login: (email: string) => Promise<void>;
  user?: User | null;
}) {
  const { theme, toggleTheme } = useTheme();
  const prefersReduced = useReducedMotion();

  const [activeTab, setActiveTab] = useState<PreviewTab>("diet");
  const [lunchEaten, setLunchEaten] = useState(false);
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [demoBusy, setDemoBusy] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const stepsRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: stepsScroll } = useScroll({
    target: stepsRef,
    offset: ["start 75%", "end 60%"],
  });
  const stepsScale = useSpring(stepsScroll, { stiffness: 140, damping: 24 });

  // 3D pointer tilt for the hero preview card
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [5, -5]), {
    stiffness: 180,
    damping: 24,
  });
  const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-6, 6]), {
    stiffness: 180,
    damping: 24,
  });

  const handleCardMove = (e: MouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleCardLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
  };

  const startDemo = async (email: string) => {
    setDemoError(null);
    setDemoBusy(email);
    try {
      await login(email);
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : "Could not launch demo session.");
    } finally {
      setDemoBusy(null);
    }
  };

  const kcalProgress = lunchEaten ? 1650 / 1800 : 1240 / 1800;

  return (
    <div className="nx-l-page">
      {/* Header */}
      <header className="nx-l-header">
        <div className="nx-l-header-inner">
          <Link to="/" className="nx-l-brand">
            <BrandLockup compact markSize={32} tone={theme === "dark" ? "on-dark" : "on-light"} />
          </Link>

          <nav className="nx-l-nav" aria-label="Primary">
            <a href="#features" className="nx-l-nav-link">
              Features
            </a>
            <a href="#how" className="nx-l-nav-link">
              How it works
            </a>
            <a href="#workspaces" className="nx-l-nav-link">
              Workspaces
            </a>
            <a href="#safety" className="nx-l-nav-link">
              Safety
            </a>
            <a href="#faq" className="nx-l-nav-link">
              FAQ
            </a>
          </nav>

          <div className="nx-l-header-actions">
            <button
              type="button"
              onClick={toggleTheme}
              className="nx-l-theme-btn"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
            </button>

            <Link to={user ? "/patient/home" : "/auth"} className="nx-l-signin-link">
              {user ? "Open portal" : "Sign in"}
            </Link>

            <Link to="/auth/register" className="nx-l-pill-cta">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="nx-l-hero">
          <div className="nx-l-hero-aurora" aria-hidden="true">
            <AuroraBackground />
          </div>

          <div className="nx-l-container nx-l-hero-grid">
            <div>
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                Clinical nutrition for chronic care
              </div>

              <h1 className="nx-l-h1">
                <BlurText as="span" text="Nutrition guidance your doctor" />{" "}
                <em>
                  <GradientText className="italic">stands</GradientText>
                </em>{" "}
                behind.
              </h1>

              <p className="nx-l-hero-sub">
                Personalized Indian diet plans, gentle medicine reminders, and a doctor-reviewed AI assistant —
                organized in one calm clinical workspace built around your lab reports.
              </p>

              <div className="nx-l-hero-ctas">
                <ClickSpark sparkColor="#f3ece6">
                  <Magnet padding={28} magnetStrength={0.18}>
                    <Link to="/auth/register" className="nx-l-pill-cta is-lg">
                      Create your account
                      <ArrowRight size={17} aria-hidden="true" />
                    </Link>
                  </Magnet>
                </ClickSpark>

                <Link to="/auth" className="nx-l-pill-outline">
                  Sign in
                </Link>
              </div>

              <div className="nx-l-hero-checks">
                <span className="nx-l-hero-check">
                  <Check size={15} strokeWidth={2.4} aria-hidden="true" />
                  Physician-reviewed AI
                </span>
                <span className="nx-l-hero-check">
                  <Check size={15} strokeWidth={2.4} aria-hidden="true" />
                  ICMR-NIN food data
                </span>
                <span className="nx-l-hero-check">
                  <Check size={15} strokeWidth={2.4} aria-hidden="true" />
                  Consent-gated personalization
                </span>
              </div>

              <div className="nx-l-demo-strip">
                <span className="nx-l-demo-label">Explore a demo</span>
                {[
                  { role: "Patient", email: DEMO_ACCOUNTS.patient },
                  { role: "Doctor", email: DEMO_ACCOUNTS.doctor },
                  { role: "Admin", email: DEMO_ACCOUNTS.admin },
                ].map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={demoBusy !== null}
                    onClick={() => void startDemo(acc.email)}
                    className="nx-l-demo-chip"
                  >
                    {demoBusy === acc.email ? "Opening…" : `${acc.role} demo`}
                  </button>
                ))}
                {demoError && (
                  <span role="alert" className="text-xs text-[var(--nx-l-coral)]">
                    {demoError}
                  </span>
                )}
              </div>
            </div>

            {/* Interactive Live Preview Card */}
            <div className="nx-l-preview-wrap" onMouseMove={handleCardMove} onMouseLeave={handleCardLeave}>
              <motion.div
                className="nx-l-preview-card"
                style={prefersReduced ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
              >
                <div className="nx-l-preview-head">
                  <div>
                    <div className="nx-l-preview-kicker">
                      <span className="nx-l-live-dot" aria-hidden="true" />
                      Live preview · Patient portal
                    </div>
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
                  <AnimatePresence initial={false}>
                    {activeTab === "diet" && (
                      <motion.div
                        key="diet"
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                      >
                        <div className="nx-l-preview-kcal-row">
                          <div>
                            <div className="nx-l-preview-subkicker">Today&apos;s calories</div>
                            <div className="nx-l-preview-kcal">
                              {lunchEaten ? "1,650" : "1,240"} <span>kcal / 1,800</span>
                            </div>
                          </div>
                          <span className="nx-l-mint-pill">Clinician reviewed</span>
                        </div>

                        <div className="nx-l-hydration-track" aria-hidden="true">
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
                              size={19}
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

                        <div className="nx-l-preview-foot">
                          <span className="nx-l-preview-foot-chip">
                            <span className="nx-l-preview-foot-dot" aria-hidden="true" />
                            BP 128/82 · steady
                          </span>
                          <span>Reviewed by Dr. Mehta</span>
                        </div>
                      </motion.div>
                    )}

                    {activeTab === "reminders" && (
                      <motion.div
                        key="reminders"
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                      >
                        <div className="nx-l-preview-kcal-row">
                          <div>
                            <div className="nx-l-preview-subkicker">Daily adherence</div>
                            <div className="nx-l-preview-kcal">
                              5 / 8 <span>completed</span>
                            </div>
                          </div>
                          <span className="nx-l-mint-pill">On schedule</span>
                        </div>

                        <div className="nx-l-preview-items">
                          <div className="nx-l-preview-row">
                            <span className="nx-l-time-badge">08:00</span>
                            <div className="nx-l-preview-row-text">
                              <div>Morning medicines</div>
                              <small>Metformin 500 mg · Post-breakfast</small>
                            </div>
                            <Check size={19} strokeWidth={2.4} className="nx-l-mint-check" aria-hidden="true" />
                          </div>

                          <div className="nx-l-preview-row">
                            <span className="nx-l-time-badge">16:00</span>
                            <div className="nx-l-preview-row-text">
                              <div>Hydration &amp; evening walk</div>
                              <small>500 ml water · 20 min gentle pace</small>
                            </div>
                            <Bell size={17} className="text-[var(--nx-l-gold)]" aria-hidden="true" />
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {activeTab === "ai" && (
                      <motion.div
                        key="ai"
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                      >
                        <div className="nx-l-preview-kcal-row">
                          <div>
                            <div className="nx-l-preview-subkicker">Clinical Q&amp;A audit</div>
                            <div className="nx-l-preview-title" style={{ fontSize: 18 }}>
                              Can I swap chapati for ragi dosa?
                            </div>
                          </div>
                          <span className="nx-l-mint-pill">Trusted · reviewed by Dr. Priya Menon</span>
                        </div>

                        <div className="nx-l-preview-items">
                          <div className="nx-l-preview-row">
                            <Sparkles size={17} className="text-[var(--nx-l-coral)] shrink-0" aria-hidden="true" />
                            <div className="nx-l-preview-row-text">
                              <div>Yes — 2 medium ragi dosas keep glycemic load steady</div>
                              <small>Pair with sambar instead of coconut chutney for lower saturated fat.</small>
                            </div>
                          </div>

                          <div className="nx-l-preview-row">
                            <ShieldCheck size={17} className="text-[var(--nx-l-gold)] shrink-0" aria-hidden="true" />
                            <div className="nx-l-preview-row-text">
                              <div>Sodium adjustment query</div>
                              <small>Status: Pending review · Queued for Dr. Menon</small>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Indian Dishes Marquee */}
        <div className="nx-l-marquee" aria-label="Supported regional Indian dishes">
          <div className="nx-l-marquee-track">
            {[...MARQUEE_DISHES, ...MARQUEE_DISHES].map((dish, idx) => (
              <span key={`${dish}-${idx}`} className="nx-l-marquee-item">
                {dish}
                <span className="nx-l-marquee-dot" aria-hidden="true" />
              </span>
            ))}
          </div>
        </div>

        {/* Features Bento */}
        <section id="features" className="nx-l-section">
          <div className="nx-l-container">
            <div className="nx-l-section-head">
              <div>
                <div className="nx-l-eyebrow">
                  <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                  The care suite
                </div>
                <h2 className="nx-l-h2">
                  Everything a care routine needs. <em>Nothing it doesn&apos;t.</em>
                </h2>
              </div>
              <p className="nx-l-section-sub">
                Six focused clinical tools designed to keep chronic nutrition guidance readable for patients and
                verifiable for physicians.
              </p>
            </div>

            <div className="nx-l-bento-top">
              <AnimatedContent className="nx-l-bento-featured-wrap">
                <SpotlightCard className="nx-l-bento-card is-featured h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <Utensils size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">Indian diet plans that respect your condition</h3>
                    <p className="nx-l-bento-desc">
                      Calibrated around your sodium limits, glycemic targets, and regional home cooking — with
                      instant meal swaps and live macro totals.
                    </p>
                    <div className="nx-l-chip-row mt-5">
                      <span className="nx-l-chip">Low sodium</span>
                      <span className="nx-l-chip">High protein</span>
                      <span className="nx-l-chip">7-day grid</span>
                      <span className="nx-l-chip">Meal swaps</span>
                    </div>
                  </div>

                  <div className="nx-l-matrix" aria-label="7-day adherence balance">
                    {MEAL_MATRIX.map((col, colIdx) => (
                      <div key={col.day} className="nx-l-matrix-col">
                        <span className="nx-l-matrix-day">{col.day}</span>
                        {col.bars.map((tone, barIdx) => (
                          <motion.div
                            key={`${col.day}-${barIdx}`}
                            className={`nx-l-matrix-bar ${tone === "coral" ? "is-coral" : "is-amber"}`}
                            initial={prefersReduced ? false : { scaleY: 0.25, opacity: 0.3 }}
                            whileInView={{ scaleY: 1, opacity: 1 }}
                            viewport={{ once: true, amount: 0.3 }}
                            transition={{
                              duration: prefersReduced ? 0 : 0.35,
                              delay: prefersReduced ? 0 : (colIdx * 2 + barIdx) * 0.04,
                            }}
                            style={{ transformOrigin: "bottom center" }}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </SpotlightCard>
              </AnimatedContent>

              <AnimatedContent delay={0.08}>
                <SpotlightCard className="nx-l-bento-card h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <Sparkles size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">AI answers with a doctor in the loop</h3>
                    <p className="nx-l-bento-desc">
                      Every assistant reply indicates whether it is physician-reviewed or pending clinical sign-off.
                    </p>
                  </div>
                  <div className="nx-l-chip-row">
                    <span className="nx-l-chip">Trusted badge</span>
                    <span className="nx-l-chip">Clinician queue</span>
                  </div>
                </SpotlightCard>
              </AnimatedContent>

              <AnimatedContent delay={0.14}>
                <SpotlightCard className="nx-l-bento-card h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <FileText size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">Health records vault</h3>
                    <p className="nx-l-bento-desc">
                      Extract HbA1c, lipid panels, and prescriptions into structured timelines and emergency QR cards.
                    </p>
                  </div>
                  <div className="nx-l-chip-row">
                    <span className="nx-l-chip">Emergency QR</span>
                    <span className="nx-l-chip">Lab extraction</span>
                  </div>
                </SpotlightCard>
              </AnimatedContent>
            </div>

            <div className="nx-l-bento-bottom">
              <AnimatedContent delay={0.06}>
                <SpotlightCard className="nx-l-bento-card h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <TrendingUp size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">Vitals &amp; PDF export</h3>
                    <p className="nx-l-bento-desc">
                      Track blood pressure, glucose, and weight trends with <CountUp to={30} />-day clinical summaries
                      ready for appointments.
                    </p>
                  </div>
                </SpotlightCard>
              </AnimatedContent>

              <AnimatedContent delay={0.12}>
                <SpotlightCard className="nx-l-bento-card h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <CalendarCheck size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">Gentle reminders</h3>
                    <p className="nx-l-bento-desc">
                      Calm prompts for meals, hydration, and medicines without noisy badge anxiety or clutter.
                    </p>
                  </div>
                </SpotlightCard>
              </AnimatedContent>

              <AnimatedContent delay={0.18}>
                <SpotlightCard className="nx-l-bento-card h-full">
                  <div>
                    <div className="nx-l-bento-icon" aria-hidden="true">
                      <AlertTriangle size={19} />
                    </div>
                    <h3 className="nx-l-bento-title">One-tap SOS recording</h3>
                    <p className="nx-l-bento-desc">
                      Escalate urgent symptom alerts directly to your care team with allergies and active meds attached.
                    </p>
                  </div>
                </SpotlightCard>
              </AnimatedContent>
            </div>
          </div>
        </section>

        {/* How It Works (Deep Burgundy Band) */}
        <section id="how" className="nx-l-how-band">
          <div className="nx-l-container nx-l-how-split">
            <div className="nx-l-how-sticky">
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                How it works
              </div>
              <h2 className="nx-l-h2">
                From first check-in to <em>clinician oversight.</em>
              </h2>
              <p className="nx-l-section-sub mt-5">
                Designed to feel effortless on day one and stay trustworthy across months of chronic-care follow-ups.
              </p>
            </div>

            <div className="nx-l-steps-rail" ref={stepsRef}>
              <motion.div
                className="nx-l-steps-progress"
                style={prefersReduced ? undefined : { scaleY: stepsScale }}
                aria-hidden="true"
              />
              {HOW_STEPS.map((step, idx) => (
                <AnimatedContent key={step.num} delay={idx * 0.06}>
                  <div className="nx-l-step-card">
                    <div className="nx-l-step-num">{step.num}</div>
                    <h3 className="nx-l-step-title">{step.title}</h3>
                    <p className="nx-l-step-desc">{step.desc}</p>
                  </div>
                </AnimatedContent>
              ))}
            </div>
          </div>
        </section>

        {/* Workspaces */}
        <section id="workspaces" className="nx-l-section">
          <div className="nx-l-container">
            <div className="nx-l-center-head">
              <div className="nx-l-eyebrow is-centered">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                Three tailored portals
              </div>
              <h2 className="nx-l-h2">
                One platform, <em>three calm workspaces.</em>
              </h2>
              <p className="nx-l-section-sub mt-4">
                Each role sees only the controls, density, and clinical safeguards it actually needs.
              </p>
            </div>

            <div className="nx-l-workspaces-grid">
              <AnimatedContent delay={0.04}>
                <div className="nx-l-role-card h-full">
                  <div>
                    <div className="nx-l-role-kicker">Patient portal</div>
                    <h3 className="nx-l-role-title">Patients</h3>
                    <p className="nx-l-role-desc">
                      Daily Indian meal plans, reminders, lab vault, emergency QR, and physician-backed AI Q&amp;A.
                    </p>
                    <ul className="nx-l-role-list">
                      <li>
                        <Check size={16} aria-hidden="true" /> 7-day meal &amp; macro rhythm
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> Voice &amp; photo lab logging
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> One-tap SOS escalation
                      </li>
                    </ul>
                  </div>
                  <Link to="/auth" className="nx-l-pill-outline w-full justify-center">
                    Patient sign in
                  </Link>
                </div>
              </AnimatedContent>

              <AnimatedContent delay={0.1}>
                <div className="nx-l-role-card is-featured h-full">
                  <div>
                    <div className="nx-l-role-kicker">Clinical oversight</div>
                    <h3 className="nx-l-role-title">Doctors</h3>
                    <p className="nx-l-role-desc">
                      Scannable cohort alerts, verification queue for AI replies, and condition-specific guidelines.
                    </p>
                    <ul className="nx-l-role-list">
                      <li>
                        <Check size={16} aria-hidden="true" /> Urgent SOS &amp; adherence triage
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> Sign off or edit AI answers
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> Custom sodium &amp; glucose caps
                      </li>
                    </ul>
                  </div>
                  <Link to="/doctor/login" className="nx-l-cream-btn">
                    Doctor sign in
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </AnimatedContent>

              <AnimatedContent delay={0.16}>
                <div className="nx-l-role-card h-full">
                  <div>
                    <div className="nx-l-role-kicker">Clinic operations</div>
                    <h3 className="nx-l-role-title">Admins</h3>
                    <p className="nx-l-role-desc">
                      Manage patient-doctor assignments, provision staff accounts, and review audit controls.
                    </p>
                    <ul className="nx-l-role-list">
                      <li>
                        <Check size={16} aria-hidden="true" /> Role &amp; clinician provisioning
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> Activity &amp; consent audit feed
                      </li>
                      <li>
                        <Check size={16} aria-hidden="true" /> Clinic maintenance controls
                      </li>
                    </ul>
                  </div>
                  <Link to="/admin/login" className="nx-l-pill-outline w-full justify-center">
                    Admin sign in
                  </Link>
                </div>
              </AnimatedContent>
            </div>
          </div>
        </section>

        {/* Trust & Safety */}
        <section id="safety" className="nx-l-section" style={{ paddingTop: 24 }}>
          <div className="nx-l-container nx-l-safety-grid">
            <div>
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                Trust &amp; safeguards
              </div>
              <h2 className="nx-l-h2">
                Built on clinical transparency, <em>not black-box guesses.</em>
              </h2>
              <p className="nx-l-section-sub mt-5">
                Every clinical number, allergy warning, and AI response preserves clear provenance so patients and
                doctors always know what has been verified.
              </p>
              <div className="nx-l-chip-row mt-6">
                <span className="nx-l-chip">Consent-gated AI</span>
                <span className="nx-l-chip">IFCT / USDA grounded</span>
                <span className="nx-l-chip">Zero hidden edits</span>
                <span className="nx-l-chip">Emergency QR ready</span>
              </div>
            </div>

            <div className="nx-l-safety-card">
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                Notice
              </div>
              <h3 className="nx-l-bento-title">Clinical safety notice</h3>
              <p className="nx-l-bento-desc">
                Nutronics provides structured nutritional guidance and care coordination alongside your physician. It
                does not issue standalone medical diagnoses or replace emergency hospital care.
              </p>
              <div className="nx-l-safety-alert">
                <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Experiencing chest pain, severe shortness of breath, or acute hypoglycemia? Contact local emergency
                  services immediately rather than waiting for portal review.
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="nx-l-section">
          <div className="nx-l-container nx-l-faq-wrap">
            <div>
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                FAQ
              </div>
              <h2 className="nx-l-h2">
                Clear answers <em>before you start.</em>
              </h2>
            </div>

            <div className="nx-l-faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className={`nx-l-faq-item ${isOpen ? "is-open" : ""}`}>
                    <button
                      type="button"
                      className="nx-l-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    >
                      <span className="nx-l-faq-q-wrap">
                        <span className="nx-l-faq-num">{String(idx + 1).padStart(2, "0")}</span>
                        <span className="nx-l-faq-q">{item.q}</span>
                      </span>
                      <ChevronDown
                        size={18}
                        style={{
                          transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                          transition: prefersReduced ? "none" : "transform 200ms ease",
                          flexShrink: 0,
                        }}
                        aria-hidden="true"
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
                          transition={{ duration: 0.22 }}
                          style={{ overflow: "hidden" }}
                        >
                          <div className="nx-l-faq-ans">{item.a}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="nx-l-section" style={{ paddingTop: 0 }}>
          <div className="nx-l-container">
            <div className="nx-l-final-cta">
              <div className="nx-l-eyebrow">
                <span className="nx-l-eyebrow-rule" aria-hidden="true" />
                Begin with Nutronics
              </div>
              <h2 className="nx-l-h2">
                Bring calm precision to <em>everyday health care.</em>
              </h2>

              <div className="nx-l-hero-ctas mt-8">
                <StarBorder
                  as="div"
                  radius={999}
                  backgroundColor="transparent"
                  color="#e9b8a0"
                  trailColor="#f3ece6"
                  duration={5}
                  className="!p-0"
                >
                  <Link to="/auth/register" className="nx-l-cream-btn">
                    Create your account
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </StarBorder>

                <Link
                  to="/doctor/login"
                  className="nx-l-pill-outline"
                  style={{ borderColor: "rgba(243,236,230,0.28)", color: "#f3ece6" }}
                >
                  I&apos;m a clinician
                </Link>
              </div>

              <svg
                className="nx-l-ecg-line"
                viewBox="0 0 280 54"
                fill="none"
                aria-hidden="true"
              >
                <motion.path
                  d="M0 32 L58 32 L72 14 L86 46 L102 6 L118 40 L132 32 L195 32 L210 20 L224 38 L238 32 L280 32"
                  stroke="#e9b8a0"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={prefersReduced ? false : { pathLength: 0.15, opacity: 0.45 }}
                  animate={
                    prefersReduced
                      ? undefined
                      : { pathLength: [0.15, 1, 0.15], opacity: [0.45, 0.95, 0.45] }
                  }
                  transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
                />
              </svg>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="nx-l-footer">
        <div className="nx-l-container nx-l-footer-inner">
          <div className="nx-l-footer-disclaimer">{DISCLAIMER}</div>
          <div className="nx-l-footer-links">
            <Link to="/auth">Patient sign in</Link>
            <Link to="/doctor/login">Doctor sign in</Link>
            <Link to="/admin/login">Admin sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
