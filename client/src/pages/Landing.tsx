import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Droplets,
  FileCheck2,
  HeartPulse,
  Lock,
  Scale,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from "lucide-react";

export function Landing({ user }: { login?: (email: string) => void; user?: any }) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link className="brand" to="/">
          <span className="brand-mark">
            <HeartPulse size={24} />
          </span>
          <span>
            <b>nutronics</b>
            <small>SMART HEALTH COMPANION</small>
          </span>
        </Link>
        <div className="nav-right">
          {user ? (
            <Link
              to={
                user.role === "PATIENT"
                  ? "/patient/home"
                  : user.role === "DOCTOR"
                    ? "/doctor/dashboard"
                    : "/admin/dashboard"
              }
              className="button primary sm nav-dashboard-btn"
            >
              Open Care Space <ArrowRight size={14} />
            </Link>
          ) : (
            <Link to="/auth" className="text-button nav-signin-btn">
              Sign In
            </Link>
          )}
          <span className="sdg-pill">
            <span>3</span> GOOD HEALTH & WELL-BEING
          </span>
        </div>
      </header>

      {/* Hero Section */}
      <main className="hero">
        <div className="hero-copy">
          <div className="hero-tag">
            <span>✳</span> PERSONALIZED CARE, IN YOUR CORNER
          </div>
          <h1>
            Feel more confident
            <br />
            in your <em>everyday care.</em>
          </h1>
          <p className="hero-sub">
            A calmer way to manage the little things that make a big difference.
            Doctor-reviewed guidance, gentle reminders, and your health story in
            one place.
          </p>
          <div className="hero-actions">
            <Link to="/auth?role=patient" className="button primary">
              Explore as a patient <ArrowRight size={17} />
            </Link>
            <Link to="/auth?role=doctor" className="text-button">
              Doctor sign in <ChevronRight size={16} />
            </Link>
          </div>
          <div className="trust-row">
            <div className="trust-avatars">
              <span>A</span>
              <span>M</span>
              <span>K</span>
            </div>
            <div>
              <b>Care that feels more connected</b>
              <small>Designed for patients, families & care teams</small>
            </div>
          </div>
        </div>
        <div className="hero-art">
          <div className="halo halo-one" />
          <div className="halo halo-two" />
          <div className="hero-orb">
            <div className="orb-core">
              <HeartPulse size={57} />
              <span>
                your health,
                <br />
                in harmony
              </span>
            </div>
          </div>
          <div className="float-card card-heart">
            <span className="mini-icon mint">
              <Activity size={16} />
            </span>
            <div>
              <small>DAILY WELLNESS</small>
              <b>One step at a time</b>
            </div>
            <span className="spark-line">~~~</span>
          </div>
          <div className="float-card card-verified">
            <span className="mini-icon green">
              <ShieldCheck size={17} />
            </span>
            <div>
              <small>YOUR CARE PLAN</small>
              <b>Doctor reviewed</b>
            </div>
            <Check size={16} className="green-text" />
          </div>
          <div className="float-card card-reminder">
            <span className="mini-icon pale">
              <Clock size={17} />
            </span>
            <div>
              <small>A GENTLE NUDGE</small>
              <b>Time for a little water</b>
            </div>
            <Droplets size={17} className="teal-text" />
          </div>
          <div className="art-caption">
            <span>✳</span> WELLNESS, WITH YOU IN MIND
          </div>
        </div>
      </main>

      {/* Feature Strip */}
      <section className="feature-strip">
        <div className="feature-intro">
          <div className="eyebrow">A LITTLE MORE PEACE OF MIND</div>
          <h2>Care that fits into real life.</h2>
        </div>
        {[
          {
            icon: ShieldCheck,
            title: "Guidance you can trust",
            text: "A doctor-reviewed approach to everyday nutrition.",
          },
          {
            icon: Clock,
            title: "Small reminders, big help",
            text: "Medication, meals, and water—right on time.",
          },
          {
            icon: HeartPulse,
            title: "Your story, all together",
            text: "Keep track of progress and health records.",
          },
        ].map((f, i) => (
          <div className="feature" key={f.title}>
            <span className={`feature-icon fi-${i}`}>
              <f.icon size={20} />
            </span>
            <div>
              <b>{f.title}</b>
              <p>{f.text}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Section 1: About Nutronics & Clinical Mission */}
      <section className="landing-section">
        <div className="section-header">
          <div className="eyebrow">ABOUT NUTRONICS & OUR MISSION</div>
          <h2>Bridging daily nutrition with physician-guided precision.</h2>
          <p>
            Managing chronic conditions—such as type 2 diabetes, chronic kidney disease (CKD), and hypertension—demands more than generic calorie tracking. Nutronics delivers clinically grounded, culturally tailored nutritional care designed around your doctor's specific limits.
          </p>
        </div>
        <div className="pillars-grid">
          <div className="pillar-card">
            <span className="pillar-icon mint">
              <Stethoscope size={22} />
            </span>
            <h3>Physician Oversight by Design</h3>
            <p>
              Recommendations, meal substitutions, and patient questions route through a clinical review queue. Your care plan is actively steered and verified by healthcare professionals.
            </p>
          </div>
          <div className="pillar-card">
            <span className="pillar-icon peach">
              <Activity size={22} />
            </span>
            <h3>Condition-Specific Guardrails</h3>
            <p>
              Strict clinical limits for sodium, potassium, phosphorus, carbohydrates, and fluid intake automatically protect patients at every stage of their treatment journey.
            </p>
          </div>
          <div className="pillar-card">
            <span className="pillar-icon blue">
              <ShieldCheck size={22} />
            </span>
            <h3>ICMR-NIN Food Standard (IFCT 2017)</h3>
            <p>
              Grounded in the laboratory-verified Indian Food Composition Tables (IFCT 2017), providing exact nutrient profiles for regional Indian staples rather than inaccurate Western equivalents.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: How Nutronics Works (3-Step Flow) */}
      <section className="landing-section">
        <div className="section-header">
          <div className="eyebrow">HOW NUTRONICS WORKS</div>
          <h2>Three simple steps to safe, continuous nutrition care.</h2>
          <p>
            From baseline health parameters to daily meals and ongoing doctor reviews, Nutronics creates a closed feedback loop between patient and clinic.
          </p>
        </div>
        <div className="steps-grid">
          <div className="step-card">
            <span className="step-badge">01</span>
            <div className="step-icon-row">
              <FileCheck2 size={24} />
            </div>
            <h3>Clinical Profile Setup</h3>
            <p>
              Enter dietary preferences, food allergies, and existing diagnoses. Your physician configures personalized nutrient ceilings—such as maximum daily sodium or per-meal carbohydrate targets.
            </p>
          </div>
          <div className="step-card">
            <span className="step-badge">02</span>
            <div className="step-icon-row">
              <Scale size={24} />
            </div>
            <h3>Intelligent Guidance & Hydration</h3>
            <p>
              Log daily meals, request safe alternatives, and receive timely hydration pacing. Real-time safety guards evaluate every food item against your clinical profile before you take a bite.
            </p>
          </div>
          <div className="step-card">
            <span className="step-badge">03</span>
            <div className="step-icon-row">
              <UserCheck size={24} />
            </div>
            <h3>Continuous Care & Review</h3>
            <p>
              Doctors review diet adjustments, monitor adherence trends, and approve meal swaps directly through their clinical workspace, ensuring care remains safe between clinic visits.
            </p>
          </div>
        </div>
      </section>

      {/* Section 3: Designed for Patients & Care Teams */}
      <section className="landing-section">
        <div className="section-header">
          <div className="eyebrow">DESIGNED FOR BOTH PATIENTS & CARE TEAMS</div>
          <h2>Collaborative healthcare, built for real life and clinical workflows.</h2>
          <p>
            Empowering patients with day-to-day confidence while giving clinicians actionable visibility without administrative burnout.
          </p>
        </div>
        <div className="audience-grid">
          <div className="audience-card">
            <span className="audience-tag">For Patients & Families</span>
            <h3>Confidence and calm at every mealtime.</h3>
            <ul className="audience-list">
              <li>
                <CheckCircle2 size={16} />
                <span>Culturally authentic meals with regional ingredient accuracy (rotis, dals, upma, and more)</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Multilingual safety detection with emergency triage in English, Hindi, Kannada, Tamil, and Telugu</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Gentle medication reminders, water pacing, and daily wellness logs</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Clear visibility into which meals are doctor-approved versus general guidance</span>
              </li>
            </ul>
            <div className="audience-cta">
              <Link to="/auth?role=patient" className="button primary sm">
                Explore as a Patient <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div className="audience-card">
            <span className="audience-tag doctor">For Clinicians & Dietitians</span>
            <h3>Precision management without chart fatigue.</h3>
            <ul className="audience-list">
              <li>
                <CheckCircle2 size={16} />
                <span>High-efficiency review queue to approve, reject, or annotate patient dietary changes in seconds</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Audit-grade nutrient verification with exact IFCT 2017 laboratory data attribution</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Automated clinical alerts whenever patient intake approaches sodium or potassium ceilings</span>
              </li>
              <li>
                <CheckCircle2 size={16} />
                <span>Consolidated longitudinal patient dashboard with vitals, adherence logs, and SOS history</span>
              </li>
            </ul>
            <div className="audience-cta">
              <Link to="/auth?role=doctor" className="button secondary sm">
                Doctor Sign In <ChevronRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Trust, Privacy & Clinical Disclaimers + Closing CTA */}
      <section className="landing-section trust-section">
        <div className="trust-card">
          <div className="trust-header">
            <span className="mini-icon green">
              <Lock size={18} />
            </span>
            <div>
              <h3>Private, Secure & Rooted in Clinical Integrity</h3>
              <p>
                Nutronics adheres to strict patient privacy standards. Your medical information, dietary logs, and communications remain confidential and accessible only to you and your designated healthcare team.
              </p>
            </div>
          </div>
          <div className="disclaimer-box">
            <ShieldCheck size={18} className="disclaimer-icon" />
            <p>
              <strong>Clinical Disclaimer:</strong> Nutronics is an assistive smart health and nutrition companion designed to support, not replace, the relationship between patients and their physicians. All dietary recommendations and nutritional boundaries should be reviewed with a licensed healthcare provider before making significant medical changes.
            </p>
          </div>
        </div>

        <div className="closing-cta-card">
          <div className="hero-tag inverted">
            <span>✳</span> START YOUR JOURNEY TODAY
          </div>
          <h2>Ready to bring peace of mind to your everyday nutrition?</h2>
          <p>
            Join patients and care teams managing chronic nutrition with confidence, precision, and doctor-verified care.
          </p>
          <div className="closing-actions">
            <Link to="/auth?role=patient" className="button primary">
              Create Your Account <ArrowRight size={16} />
            </Link>
            <Link to="/auth" className="button-secondary-white">
              Sign In to Care Space <ChevronRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        © 2026 Nutronics <span>·</span> Thoughtful digital health for everyday life <span>·</span> General guidance, not a substitute for professional medical advice
      </footer>
    </div>
  );
}
