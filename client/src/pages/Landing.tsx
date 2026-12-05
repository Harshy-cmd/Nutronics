import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  HeartPulse,
  Moon,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  TrendingUp,
  Users,
  Utensils,
} from "lucide-react";

import type { User } from "../types";
import { DEMO_ACCOUNTS } from "../demoAccounts";
import { DISCLAIMER } from "../constants";
import { BrandLockup, PulseDivider } from "../components/BrandMark";
import { useTheme } from "../hooks/useTheme";

type PreviewTab = "diet" | "reminders" | "assistant" | "records";

const PREVIEW_TABS: { id: PreviewTab; label: string; icon: typeof Utensils }[] = [
  { id: "diet", label: "Diet plan", icon: Utensils },
  { id: "reminders", label: "Reminders", icon: CalendarCheck },
  { id: "assistant", label: "AI + Doctor", icon: Sparkles },
  { id: "records", label: "Vault & SOS", icon: FileText },
];

const FAQS = [
  {
    q: "Is Nutronics a medical diagnosis or emergency service?",
    a: "No. Nutronics provides general nutrition and care-plan tracking for everyday support. It is not a substitute for professional medical advice, diagnosis, or emergency services.",
  },
  {
    q: "How does doctor review of AI nutrition answers work?",
    a: "Every AI-drafted reply clearly carries an AI-generated or Needs review label. Assigned clinicians can inspect flagged responses in their Review Queue and mark them Doctor approved or follow up directly.",
  },
  {
    q: "What happens if I delete a health record or request account deletion?",
    a: "Deleted health records remain recoverable for a 30-day undo window before permanent removal, and you can export your profile and health logs at any time.",
  },
  {
    q: "Are reminders sent via SMS or push notifications?",
    a: "In this version, reminders operate as structured in-app schedules with one-tap completion, undo, and weekly adherence tracking.",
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
  const [lunchMarked, setLunchMarked] = useState(false);
  const [previewDayIdx, setPreviewDayIdx] = useState(5);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const { theme, toggleTheme } = useTheme();

  const startDemo = async (email: string) => {
    setLoginError("");
    try {
      await login(email);
    } catch (error) {
      setLoginError((error as Error).message || "Could not sign in. Try again.");
    }
  };

  return (
    <div className="landing nx-landing">
      <header className="landing-nav nx-landing-nav">
        <div className="nx-landing-nav-inner">
          <Link className="brand" to="/">
            <BrandLockup subtitle="ATELIER CLINICAL" />
          </Link>

          <nav className="nx-landing-links" aria-label="Primary">
            <a href="#product">Product</a>
            <a href="#how-it-works">How it works</a>
            <a href="#workspaces">Workspaces</a>
            <a href="#trust">Safety</a>
            <a href="#pricing">Plans</a>
          </nav>

          <div className="nx-landing-nav-actions">
            <span className="sdg-pill" title="UN SDG 3: Good Health & Well-being">
              <span>3</span> SDG 3
            </span>
            <button
              type="button"
              className="icon-button nx-theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            {user ? (
              <Link className="button primary small" to={dashboardPath}>
                Go to my dashboard <ArrowRight size={15} />
              </Link>
            ) : (
              <Link className="button outline small" to="/auth">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="nx-landing-main">
        {/* 01 — Editorial Hero */}
        <section className="hero nx-hero">
          <div className="hero-copy nx-hero-copy">
            <div className="hero-tag nx-eyebrow-pill">
              <span className="nx-mono-idx">01</span>
              PERSONALIZED CARE, IN YOUR CORNER
            </div>
            <h1>
              Feel more confident in your <em>everyday care.</em>
            </h1>
            <p className="hero-sub">
              A calmer, clinically grounded health companion for Indian meals,
              daily medication rhythms, AI nutrition notes reviewed by doctors,
              and an instant SOS record vault.
            </p>
            <div className="hero-actions">
              {showDemo ? (
                <>
                  <button
                    className="button primary"
                    onClick={() => void startDemo(DEMO_ACCOUNTS.patient)}
                  >
                    Explore as a patient <ArrowRight size={17} />
                  </button>
                  <button
                    className="text-button"
                    onClick={() => void startDemo(DEMO_ACCOUNTS.doctor)}
                  >
                    Doctor sign in <ChevronRight size={16} />
                  </button>
                </>
              ) : (
                <>
                  <Link className="button primary" to="/auth/register">
                    Create your account <ArrowRight size={17} />
                  </Link>
                  <Link className="text-button" to="/auth">
                    Sign in <ChevronRight size={16} />
                  </Link>
                </>
              )}
            </div>

            <div className="portal-entry-links">
              <Link to="/doctor/login">
                Doctor portal sign in <ChevronRight size={15} />
              </Link>
              <Link to="/admin/login">
                Admin portal sign in <ChevronRight size={15} />
              </Link>
            </div>

            {showDemo && loginError && (
              <div className="auth-error" role="alert">
                {loginError}
              </div>
            )}

            <div className="trust-row">
              <div className="trust-avatars" aria-hidden="true">
                <span>AS</span>
                <span>PM</span>
                <span>VD</span>
              </div>
              <div>
                <b>Care that feels more connected</b>
                <small>
                  Built for Aarav, Dr. Priya Menon, and clinic care teams across India
                </small>
              </div>
            </div>
          </div>

          {/* Interactive Live Product Preview */}
          <div className="nx-hero-stage" aria-label="Interactive Nutronics product preview">
            <div className="nx-stage-chrome">
              <div className="nx-stage-top">
                <div>
                  <span className="nx-stage-kicker">LIVE PREVIEW · PATIENT PORTAL</span>
                  <strong>Aarav Sharma · Care Rhythm</strong>
                </div>
                <span className="nx-stage-sos-pill">
                  <AlertTriangle size={13} aria-hidden="true" /> SOS Ready
                </span>
              </div>

              <div className="nx-stage-tabs" role="tablist" aria-label="Product areas">
                {PREVIEW_TABS.map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === t.id}
                      className={`nx-stage-tab ${activeTab === t.id ? "active" : ""}`}
                      onClick={() => setActiveTab(t.id)}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="nx-stage-body" role="tabpanel">
                {activeTab === "diet" && (
                  <div className="nx-preview-pane">
                    <div className="nx-preview-metric-row">
                      <div>
                        <small>TODAY&apos;S CALORIES</small>
                        <strong className="nx-display-num">{lunchMarked ? "1,650 kcal" : "1,240 kcal"}</strong>
                      </div>
                      <span className="nx-sem-pill ok">Clinician reviewed</span>
                    </div>
                    <div className="nx-preview-list">
                      <div className="nx-preview-item">
                        <span className="nx-mono-tag">09:00</span>
                        <div>
                          <b>Breakfast · Chole &amp; Moong Dal</b>
                          <small>188.5 kcal · 11g protein · 240mg sodium</small>
                        </div>
                        <Check size={16} className="nx-ok-icon" />
                      </div>
                      <div className="nx-preview-item">
                        <span className="nx-mono-tag">13:30</span>
                        <div>
                          <b>Lunch · Palak Paneer &amp; Brown Rice</b>
                          <small>410 kcal · 19g protein · Low sodium</small>
                        </div>
                        <button
                          type="button"
                          className={`nx-preview-toggle ${lunchMarked ? "done" : ""}`}
                          onClick={() => setLunchMarked((v) => !v)}
                        >
                          {lunchMarked ? "Eaten ✓" : "Mark eaten"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "reminders" && (
                  <div className="nx-preview-pane">
                    <div className="nx-preview-metric-row">
                      <div>
                        <small>WEEKLY ADHERENCE · {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][previewDayIdx]}</small>
                        <strong className="nx-display-num">{[64, 78, 82, 91, 86, 94, 88][previewDayIdx]}%</strong>
                      </div>
                      <span className="nx-sem-pill ok">+12% vs last week</span>
                    </div>
                    <div className="nx-preview-bars">
                      {[64, 78, 82, 91, 86, 94, 88].map((val, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`nx-preview-bar-col ${previewDayIdx === idx ? "active" : ""}`}
                          onClick={() => setPreviewDayIdx(idx)}
                          aria-label={`${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][idx]}: ${val}% adherence`}
                        >
                          <span style={{ height: `${val}%` }} />
                          <small>{["S", "M", "T", "W", "T", "F", "S"][idx]}</small>
                        </button>
                      ))}
                    </div>
                    <p className="nx-preview-note">
                      In-app schedule: Morning medicine 08:00 · Hydration 250 ml · Evening medicine 20:00
                    </p>
                  </div>
                )}

                {activeTab === "assistant" && (
                  <div className="nx-preview-pane">
                    <div className="nx-preview-chat-q">
                      &ldquo;Can I have half a mango with diabetes if my fasting glucose is 108 mg/dL?&rdquo;
                    </div>
                    <div className="nx-preview-chat-a">
                      <div className="nx-preview-badges">
                        <span className="nx-sem-pill warn">Needs review</span>
                        <span className="nx-sem-pill ok">Dr. Priya Menon notified</span>
                      </div>
                      <p>
                        Pair 60g fresh mango with soaked almonds or plain curd after lunch to soften the glycemic rise.
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === "records" && (
                  <div className="nx-preview-pane">
                    <div className="nx-preview-metric-row">
                      <div>
                        <small>HEALTH VAULT &amp; SOS</small>
                        <strong className="nx-display-num">126 mg/dL</strong>
                      </div>
                      <span className="nx-sem-pill neutral">30-day delete undo</span>
                    </div>
                    <div className="nx-preview-list">
                      <div className="nx-preview-item">
                        <span className="nx-mono-tag">PDF</span>
                        <div>
                          <b>HbA1c &amp; Lipid Panel · Apollo Labs</b>
                          <small>Shared with Dr. Priya Menon · 2 days ago</small>
                        </div>
                      </div>
                      <div className="nx-preview-item">
                        <span className="nx-mono-tag sos">SOS</span>
                        <div>
                          <b>Emergency contact · +91 98••• ••210</b>
                          <small>Instant in-app clinician flag &amp; SMS draft</small>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <PulseDivider label="DESIGNED AROUND EVERYDAY HEALTH" />

        {/* 02 — Product Showcase */}
        <section id="product" className="landing-section nx-section">
          <div className="section-header nx-section-head">
            <div className="eyebrow">02 · THE CARE SUITE</div>
            <h2>Six integrated surfaces, built for clarity</h2>
            <p>
              From regional Indian meal planning to doctor-verified AI answers, every module shares one calm, readable language.
            </p>
          </div>

          <div className="nx-bento-grid">
            <article className="nx-bento-card nx-bento-wide">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">01</span>
                <Utensils size={18} aria-hidden="true" />
              </div>
              <h3>Personalized Indian Diet Plans</h3>
              <p>
                Structured daily meals featuring chole, khichdi, palak paneer, and moong dal tadka with per-dish sodium, sugar, protein, and instant dish swapping.
              </p>
              <div className="nx-bento-tags">
                <span>Low sodium filter</span>
                <span>High protein</span>
                <span>7-day grid</span>
              </div>
            </article>

            <article className="nx-bento-card">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">02</span>
                <CalendarCheck size={18} aria-hidden="true" />
              </div>
              <h3>Gentle In-App Reminders</h3>
              <p>
                Track medicines, meals, and hydration in one daily timeline with one-tap undo and weekly streak rings.
              </p>
            </article>

            <article className="nx-bento-card">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">03</span>
                <TrendingUp size={18} aria-hidden="true" />
              </div>
              <h3>Vitals &amp; Doctor PDF Export</h3>
              <p>
                Guided 5-step check-ins for weight (kg/lb), blood pressure, and glucose (mg/dL or mmol/L) with clinic-ready PDF summaries.
              </p>
            </article>

            <article className="nx-bento-card">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">04</span>
                <Sparkles size={18} aria-hidden="true" />
              </div>
              <h3>Doctor-Reviewed AI Assistant</h3>
              <p>
                Consent-gated nutrition Q&amp;A where flagged answers enter your clinician&apos;s review queue with explicit trust labels.
              </p>
            </article>

            <article className="nx-bento-card">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">05</span>
                <FileText size={18} aria-hidden="true" />
              </div>
              <h3>Health Records Vault</h3>
              <p>
                Upload lab reports and prescriptions via drag-and-drop or camera scan, zoom in preview, and recover deleted items for 30 days.
              </p>
            </article>

            <article className="nx-bento-card nx-bento-sos">
              <div className="nx-bento-meta">
                <span className="nx-mono-idx">06</span>
                <AlertTriangle size={18} aria-hidden="true" />
              </div>
              <h3>Unmistakable SOS Recording</h3>
              <p>
                Always-reachable SOS trigger records an urgent care notice for your doctor and surfaces saved +91 emergency contacts immediately.
              </p>
            </article>
          </div>
        </section>

        {/* 03 — How it works */}
        <section id="how-it-works" className="landing-section nx-section">
          <div className="section-header nx-section-head">
            <div className="eyebrow">03 · HOW IT WORKS</div>
            <h2>From first check-in to clinician oversight</h2>
            <p>A four-step rhythm designed so patients never feel overwhelmed and clinicians see what matters first.</p>
          </div>

          <div className="nx-steps-4">
            {[
              {
                num: "01",
                title: "Set your health profile",
                body: "Add conditions like Diabetes or Hypertension, dietary preferences, and +91 emergency contacts with explicit privacy consent.",
              },
              {
                num: "02",
                title: "Follow your daily rhythm",
                body: "Check off medicines, hydration, and regional Indian meals while logging weight, BP, and glucose in under 60 seconds.",
              },
              {
                num: "03",
                title: "Ask with transparent trust",
                body: "Query Nutronics AI in plain language. Sensitive medication or symptom questions route automatically for clinician review.",
              },
              {
                num: "04",
                title: "Share clinic-ready insight",
                body: "Your care team tracks adherence trends, sodium thresholds, and SOS notices in real time across one unified chart.",
              },
            ].map((s) => (
              <div className="nx-step-editorial" key={s.num}>
                <span className="nx-step-num">{s.num}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 04 — Three Portals Split */}
        <section id="workspaces" className="landing-section nx-section">
          <div className="section-header nx-section-head">
            <div className="eyebrow">04 · THREE WORKSPACES</div>
            <h2>One design family, tailored per role</h2>
            <p>Each role gets the visual density, contrast, and controls that match its responsibility.</p>
          </div>

          <div className="nx-portals-grid">
            <div className="nx-portal-card patient">
              <span className="audience-tag">PATIENT PORTAL</span>
              <h3>Warm, spacious &amp; encouraging</h3>
              <ul>
                <li><Check size={16} /> A / A+ / A++ text sizing &amp; high contrast</li>
                <li><Check size={16} /> Thumb-reachable SOS &amp; mobile dock</li>
                <li><Check size={16} /> 30-day undo on record deletion</li>
              </ul>
              <Link className="button primary small" to="/auth">
                Patient sign in <ArrowRight size={15} />
              </Link>
            </div>

            <div className="nx-portal-card doctor">
              <span className="audience-tag">DOCTOR WORKSPACE</span>
              <h3>Clinical precision &amp; triage</h3>
              <ul>
                <li><Stethoscope size={16} /> Midnight Aubergine triage header &amp; ⌘K search</li>
                <li><Stethoscope size={16} /> AI Review Queue with Approve / Reject</li>
                <li><Stethoscope size={16} /> Condition range sliders &amp; normal bands</li>
              </ul>
              <Link className="button outline small" to="/doctor/login">
                Doctor sign in <ArrowRight size={15} />
              </Link>
            </div>

            <div className="nx-portal-card admin">
              <span className="audience-tag">ADMIN PLATFORM</span>
              <h3>Control-room telemetry</h3>
              <ul>
                <li><Users size={16} /> Role provisioning &amp; care-team assignment</li>
                <li><Users size={16} /> AI engine toggles &amp; auto-verify monitor</li>
                <li><Users size={16} /> Live sync &amp; filterable audit feed</li>
              </ul>
              <Link className="button outline small" to="/admin/login">
                Admin sign in <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </section>

        {/* 05 — Trust & Safety */}
        <section id="trust" className="landing-section nx-section">
          <div className="nx-trust-editorial">
            <div className="nx-trust-copy">
              <div className="eyebrow">05 · TRUST &amp; SAFETY</div>
              <h2>Built around clinical transparency, not black-box guesses</h2>
              <p>
                Every AI-generated nutrition note is clearly labeled, consent can be withdrawn at any moment, health data exports cleanly to PDF or JSON, and deleted records keep a 30-day recovery window.
              </p>
            </div>
            <div className="nx-trust-metrics">
              <div>
                <strong className="nx-display-num">100%</strong>
                <span>Explicit AI &amp; clinician trust labels</span>
              </div>
              <div>
                <strong className="nx-display-num">30 days</strong>
                <span>Recovery window for deleted records</span>
              </div>
              <div>
                <strong className="nx-display-num">AA+</strong>
                <span>WCAG 2.2 contrast &amp; A++ text scaling</span>
              </div>
            </div>
          </div>

          <div className="disclaimer-box nx-disclaimer-card" role="note">
            <ShieldCheck size={20} className="disclaimer-icon" aria-hidden="true" />
            <p>
              <strong>Clinical safety notice:</strong> {DISCLAIMER} Consent is required before personalized AI responses are enabled, and SOS recording alerts your assigned clinic in-app rather than dialing emergency services.
            </p>
          </div>
        </section>

        {/* 06 — FAQ & Plans */}
        <section id="pricing" className="landing-section nx-section">
          <div className="nx-faq-pricing-grid">
            <div>
              <div className="eyebrow">06 · COMMON QUESTIONS</div>
              <h2 className="nx-sub-heading">Clear answers before you start</h2>
              <div className="nx-faq-list">
                {FAQS.map((item, idx) => {
                  const open = openFaq === idx;
                  return (
                    <div className={`nx-faq-item ${open ? "open" : ""}`} key={item.q}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenFaq(open ? null : idx)}
                      >
                        <span>{item.q}</span>
                        <ChevronDown size={17} aria-hidden="true" />
                      </button>
                      {open && <p>{item.a}</p>}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="nx-plan-card">
              <div className="eyebrow">PILOT &amp; CLINIC ACCESS</div>
              <h3>Ready for patients and care teams</h3>
              <p className="nx-plan-price">
                <strong className="nx-display-num">₹0</strong>
                <span>Demonstration sandbox · Full 3-portal access</span>
              </p>
              <ul>
                <li><Check size={16} /> Patient diet, reminders, vitals &amp; AI chat</li>
                <li><Check size={16} /> Doctor review queue &amp; care guidelines</li>
                <li><Check size={16} /> Admin user provisioning &amp; audit logs</li>
              </ul>
              <div className="nx-plan-actions">
                <Link className="button primary" to="/auth/register">
                  Create your account <ArrowRight size={16} />
                </Link>
                <Link className="button outline" to="/doctor/login">
                  Request clinic walkthrough
                </Link>
              </div>
            </div>
          </div>
        </section>

        {showDemo && (
          <div className="demo-banner">
            <span>
              <Sparkles size={17} /> Try the local demo with one click
            </span>
            <button onClick={() => void startDemo(DEMO_ACCOUNTS.patient)}>
              Patient <ArrowRight size={15} />
            </button>
            <button onClick={() => void startDemo(DEMO_ACCOUNTS.doctor)}>
              Doctor <ArrowRight size={15} />
            </button>
            <button onClick={() => void startDemo(DEMO_ACCOUNTS.admin)}>
              Admin <ArrowRight size={15} />
            </button>
          </div>
        )}

        <section className="closing-cta-card nx-closing-cta">
          <div className="hero-tag inverted">
            <HeartPulse size={15} aria-hidden="true" /> ATELIER CLINICAL HEALTH COMPANION
          </div>
          <h2>Bring calm precision to everyday health care.</h2>
          <p>
            Start with your patient profile, connect with your care team, and keep every meal, check-in, and lab record in one place.
          </p>
          <div className="closing-actions">
            <Link className="button primary" to="/auth/register">
              Create your account <ArrowRight size={16} />
            </Link>
            <Link className="button-secondary-white" to="/auth">
              Sign in
            </Link>
          </div>
        </section>
      </main>

      <footer className="landing-footer nx-landing-footer">
        <div>
          <strong>nutronics</strong>
          <span>·</span>
          <span>Thoughtful digital health for everyday life</span>
        </div>
        <div>
          <span>© 2026 Nutronics</span>
          <span>·</span>
          <span>{DISCLAIMER}</span>
        </div>
      </footer>
    </div>
  );
}
