import { DEMO_ACCOUNTS } from "../../demoAccounts";

export interface NavLinkItem {
  label: string;
  href: string;
}

export type PreviewTabId = "day" | "reminders" | "ai";

export interface PreviewTabItem {
  id: PreviewTabId;
  label: string;
}

export interface PreviewMealItem {
  id: string;
  time: string;
  title: string;
  meta: string;
  kcal: number;
  defaultEaten: boolean;
}

export interface PreviewReminderItem {
  id: string;
  time: string;
  title: string;
  meta: string;
  status: string;
  done: boolean;
}

export interface PreviewAiItem {
  id: string;
  tag: string;
  title: string;
  meta: string;
  status: string;
  tone: "green" | "gold";
}

export interface BentoCardItem {
  title: string;
  description: string;
}

export interface HowStepItem {
  num: string;
  title: string;
  description: string;
}

export interface WorkspaceCardItem {
  id: "patient" | "doctor" | "admin";
  eyebrow: string;
  title: string;
  features: string[];
  ctaLabel: string;
  to: string;
  highlighted?: boolean;
}

export interface FaqItem {
  num: string;
  question: string;
  answer: string;
}

export interface FooterLinkItem {
  label: string;
  to: string;
}

export const LANDING_NAV = {
  brandName: "Nutronics",
  links: [
    { label: "Features", href: "#features" },
    { label: "How it works", href: "#how" },
    { label: "Workspaces", href: "#roles" },
    { label: "Safety", href: "#safety" },
    { label: "FAQ", href: "#faq" },
  ] satisfies NavLinkItem[],
  signInLabel: "Sign in",
  signInTo: "/auth",
  getStartedLabel: "Get started",
  getStartedTo: "/auth/register",
};

export const LANDING_HERO = {
  eyebrow: "Clinical nutrition for chronic care",
  headlineBefore: "Nutrition guidance your doctor ",
  headlineEm: "stands",
  headlineAfter: " behind.",
  description:
    "Indian meal plans, daily check-ins and AI answers reviewed by physicians — built for people managing diabetes, hypertension, kidney and heart conditions.",
  primaryCta: { label: "Create your account →", to: "/auth/register" },
  secondaryCta: { label: "Sign in", to: "/auth" },
  trustItems: [
    "✓ Physician-reviewed AI",
    "✓ ICMR-NIN food data",
    "✓ Consent-gated personalization",
  ],
  demoLabel: "Explore a demo",
  demos: [
    { key: "patient", label: "Patient demo", email: DEMO_ACCOUNTS.patient, redirect: "/patient/home" },
    { key: "doctor", label: "Doctor demo", email: DEMO_ACCOUNTS.doctor, redirect: "/doctor/dashboard" },
    { key: "admin", label: "Admin demo", email: DEMO_ACCOUNTS.admin, redirect: "/admin/users" },
  ] as const,
};

export const LANDING_PREVIEW = {
  liveLabel: "● LIVE PREVIEW · PATIENT PORTAL",
  patientName: "Aarav Sharma",
  patientContext: "Care rhythm",
  sosBadge: "SOS ready",
  tabs: [
    { id: "day", label: "Day plan" },
    { id: "reminders", label: "Reminders" },
    { id: "ai", label: "AI + Doctor" },
  ] satisfies PreviewTabItem[],
  caloriesLabel: "TODAY'S CALORIES",
  baseKcal: 830,
  targetKcal: 1800,
  meals: [
    {
      id: "breakfast",
      time: "09:00",
      title: "Breakfast · Chole & moong dal",
      meta: "388.5 kcal · 15 g protein · 240 mg sodium",
      kcal: 388.5,
      defaultEaten: true,
    },
    {
      id: "lunch",
      time: "13:30",
      title: "Lunch · Palak paneer & brown rice",
      meta: "410 kcal · 19 g protein · Low sodium",
      kcal: 410,
      defaultEaten: false,
    },
  ] satisfies PreviewMealItem[],
  remindersLabel: "TODAY'S CHECK-INS",
  remindersSummary: "5 / 8",
  remindersTarget: "completed",
  reminders: [
    {
      id: "meds",
      time: "08:00",
      title: "Morning medicines · Metformin 500 mg",
      meta: "After breakfast · one-tap undo enabled",
      status: "Taken",
      done: true,
    },
    {
      id: "hydration",
      time: "16:00",
      title: "Hydration & evening walk",
      meta: "500 ml water · 20 min gentle pace",
      status: "Due",
      done: false,
    },
  ] satisfies PreviewReminderItem[],
  aiLabel: "CLINICAL AI AUDIT",
  aiSummary: "Physician-reviewed",
  aiItems: [
    {
      id: "swap",
      tag: "Trusted",
      title: "Can I swap chapati for 2 ragi dosas?",
      meta: "Pair with sambar instead of coconut chutney to keep glycemic load steady.",
      status: "Approved · Dr. Mehta",
      tone: "green",
    },
    {
      id: "sodium",
      tag: "Clinician queue",
      title: "Adjusting evening diuretic timing with dinner",
      meta: "Medication and symptom questions route automatically to your care team.",
      status: "Pending review",
      tone: "gold",
    },
  ] satisfies PreviewAiItem[],
  footerChips: ["Reviewed by Dr. Mehta", "BP 128/82 · steady"],
};

export const LANDING_FEATURES = {
  eyebrow: "The care suite",
  headingBefore: "Everything a care routine needs. ",
  headingEm: "Nothing it doesn't.",
  subtitle:
    "Six tools, one calm daily rhythm — designed with clinicians for people living with long-term conditions.",
  featuredCard: {
    title: "Indian diet plans that respect your condition",
    description:
      "Daily and weekly meal grids built on regional dishes — chole, khichdi, palak paneer — with sodium, sugar and protein per dish.",
    chips: ["Low sodium", "High protein", "7-day grid", "Meal swaps"],
    // 14 cells (2 rows of 7 columns), alternating --coral and --heat-dim
    heatmapCells: Array.from({ length: 14 }, (_, idx) => (idx % 2 === 0 ? "coral" : "dim")) as Array<
      "coral" | "dim"
    >,
  },
  sideCards: [
    {
      title: "AI answers with a doctor in the loop",
      description:
        "Every topical answer is labelled. Medication and symptom questions go to your clinician's review queue.",
    },
    {
      title: "Health records vault",
      description:
        "Upload reports and prescriptions by drag-and-drop or camera. Share with anyone, anytime.",
    },
  ] satisfies BentoCardItem[],
  bottomCards: [
    {
      title: "Vitals & PDF export",
      description:
        "Guided check-ins for weight, blood pressure and glucose, with clinic-ready summaries.",
    },
    {
      title: "Gentle reminders",
      description:
        "Medicines, meals and hydration on one daily timeline, with one-tap undo.",
    },
    {
      title: "One-tap SOS recording",
      description:
        "Alerts your assigned clinic in-app and surfaces your emergency contacts.",
    },
  ] satisfies BentoCardItem[],
};

export const LANDING_HOW_IT_WORKS = {
  eyebrow: "How it works",
  headingBefore: "From first check-in to ",
  headingEm: "clinician oversight.",
  description:
    "Four quiet steps. Your routine stays simple; your care team sees what matters.",
  steps: [
    {
      num: "01",
      title: "Set your health profile",
      description:
        "Add your conditions, food preferences and emergency contacts, with explicit consent.",
    },
    {
      num: "02",
      title: "Follow your daily rhythm",
      description:
        "Check off medicines, water and meals, and log weight, BP and glucose in under a minute.",
    },
    {
      num: "03",
      title: "Ask with transparent trust",
      description:
        "Get plain-language answers. Sensitive questions go to your clinician automatically.",
    },
    {
      num: "04",
      title: "Share clinic-ready insight",
      description:
        "Your care team sees adherence, sodium trends and SOS notices on one chart.",
    },
  ] satisfies HowStepItem[],
};

export const LANDING_WORKSPACES = {
  eyebrow: "Three workspaces",
  headingBefore: "One platform, ",
  headingEm: "tailored to every role.",
  cards: [
    {
      id: "patient",
      eyebrow: "Patients",
      title: "Warm, spacious, encouraging",
      features: [
        "Large text and high-contrast modes",
        "Thumb-reachable SOS on mobile",
        "30-day undo on deleted records",
      ],
      ctaLabel: "Patient sign in →",
      to: "/auth",
    },
    {
      id: "doctor",
      eyebrow: "Doctors",
      title: "Clinical precision & triage",
      features: [
        "Patient roster with adherence at a glance",
        "AI review queue — approve or annotate",
        "7 / 14 / 30-day glucose and BP trends",
      ],
      ctaLabel: "Doctor sign in →",
      to: "/doctor/login",
      highlighted: true,
    },
    {
      id: "admin",
      eyebrow: "Admins",
      title: "Control-room telemetry",
      features: [
        "Account provisioning and care team assignment",
        "AI engine toggles and audit-verify monitor",
        "Live, filterable audit log",
      ],
      ctaLabel: "Admin sign in →",
      to: "/admin/login",
    },
  ] satisfies WorkspaceCardItem[],
};

export const LANDING_SAFETY = {
  eyebrow: "Trust & safety",
  headingBefore: "Built on clinical transparency, ",
  headingEm: "not black-box guesses.",
  description:
    "Every AI-generated note is clearly labelled. Consent can be withdrawn at any moment, and your health data exports cleanly to PDF or JSON.",
  chips: [
    "Trust labels on every AI reply",
    "PII redaction",
    "Role-based access",
    "Audit-logged actions",
  ],
  notice: {
    eyebrow: "Notice",
    title: "Clinical safety notice",
    body: "General guidance, not a substitute for professional medical advice, diagnosis or treatment. Always consult your physician about changes to diet or medication.",
    emergencyLine:
      "In urgent or emergency situations, contact local emergency services or your assigned clinician in-app.",
  },
};

export const LANDING_FAQ = {
  eyebrow: "Common questions",
  headingBefore: "Clear answers ",
  headingEm: "before you start.",
  defaultOpenIndex: 1,
  items: [
    {
      num: "01",
      question: "Is Nutronics a medical diagnosis or emergency service?",
      answer:
        "No. Nutronics provides educational nutrition guidance and care-team tools. It does not diagnose conditions and is not an emergency service.",
    },
    {
      num: "02",
      question: "How does doctor review of AI nutrition answers work?",
      answer:
        'When a question touches medication, symptoms or lab values, the AI reply is held with a "pending review" label and sent to your assigned clinician\'s queue. They can approve it or add an annotation before it reaches you.',
    },
    {
      num: "03",
      question: "What happens if I delete a health record?",
      answer:
        "Deleted records stay recoverable for 30 days, after which they are permanently removed.",
    },
    {
      num: "04",
      question: "How do reminders work?",
      answer:
        "Medicines, meals and water sit on one daily timeline. Tick them off as you go, undo with a single tap, and watch your weekly streak build.",
    },
  ] satisfies FaqItem[],
};

export const LANDING_FINAL_CTA = {
  headingBefore: "Bring calm precision to ",
  headingEm: "everyday health care.",
  description:
    "Start with your health profile, connect with your care team, and keep every meal, check-in and lab record in one place.",
  primaryCta: { label: "Create your account →", to: "/auth/register" },
  secondaryCta: { label: "I'm a clinician", to: "/doctor/login" },
};

export const LANDING_FOOTER = {
  disclaimer:
    "Nutronics is an academic and engineering demonstration based on ICMR-NIN guidance. It is not a substitute for professional medical advice.",
  links: [
    { label: "Patient sign in", to: "/auth" },
    { label: "Doctor sign in", to: "/doctor/login" },
    { label: "Admin sign in", to: "/admin/login" },
  ] satisfies FooterLinkItem[],
};
