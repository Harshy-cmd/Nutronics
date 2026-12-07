import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarCheck,
  CheckCheck,
  ChevronRight,
  CircleHelp,
  FileText,
  Heart,
  Home,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  Utensils,
  X,
} from "lucide-react";
import {
  BellIcon,
  BookIcon,
  ChevronIcon,
  HomeIcon,
  LogOutIcon,
  MenuIcon,
  SearchIcon,
  ShieldIcon,
} from "./components/doctor";
import { api, restoreSession, setAccessToken } from "./api";
import { DEMO_PASSWORD } from "./demoAccounts";
import { DISCLAIMER } from "./constants";
import type { User } from "./types";
import { Card } from "./components/Card";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { BrandLockup, NutronicsMark } from "./components/BrandMark";
import { CommandPalette } from "./components/CommandPalette";
import { useTheme } from "./hooks/useTheme";
import { useMagicBentoCursor } from "./hooks/useMagicBentoCursor";
import { AnimatedList, StarBorder, type AnimatedListEntry } from "@/components/motion";
import { MenuContainer, MenuItem } from "@/components/ui/fluid-menu";
import "./styles/patientStitch.css";
import { Landing } from "./pages/Landing";
import { AuthPage } from "./components/AuthPage";
import { ForgotPasswordPage } from "./components/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/ResetPasswordPage";
import { PatientDashboard } from "./pages/PatientDashboard";
import { DietPlan } from "./pages/DietPlan";
import { Reminders } from "./pages/Reminders";
import { Progress } from "./pages/Progress";
import { Assistant } from "./pages/Assistant";
import { HealthRecords } from "./pages/HealthRecords";
import { Profile } from "./pages/Profile";
import { DoctorDashboard } from "./pages/DoctorDashboard";
import { DoctorQueue } from "./pages/DoctorQueue";
import { DoctorPatientDetail } from "./pages/DoctorPatientDetail";
import { DoctorGuidelines } from "./pages/DoctorGuidelines";
import { AdminDashboard } from "./pages/AdminDashboard";
import { AdminUsers } from "./pages/AdminUsers";
import { AdminPanel } from "./pages/AdminPanel";
import { DevComponentsPreview } from "./pages/DevComponentsPreview";
import { AdminNotificationsPopover } from "./components/admin/AdminNotificationsPopover";
import type { AuditEventItem } from "./components/admin/adminActivityUtils";
import {
  completeFirebaseEmailLink,
  exchangeGoogleCredentialForFirebaseToken,
  firebaseAuthEnabled,
  isFirebaseJwtToken,
  sendFirebaseEmailLink,
} from "./auth/firebaseAuth";

function PageRouter({
  page,
  data,
  role,
  doctorName,
  adminName,
  currentUserId,
  refresh,
  notify,
  onAdminMetaUpdate,
}: {
  page: string;
  data: any;
  role: string;
  doctorName?: string;
  adminName?: string;
  currentUserId?: string;
  refresh: (k?: string, params?: string) => void;
  notify: (s: string) => void;
  onAdminMetaUpdate?: () => void;
}) {
  if (page === "home")
    return <PatientDashboard data={data} refresh={refresh} notify={notify} />;
  if (page === "diet")
    return <DietPlan data={data} refresh={refresh} notify={notify} />;
  if (page === "reminders")
    return <Reminders data={data} refresh={refresh} notify={notify} />;
  if (page === "progress")
    return <Progress data={data} refresh={refresh} notify={notify} />;
  if (page === "assistant") return <Assistant data={data} refresh={refresh} />;
  if (page === "records")
    return <HealthRecords data={data} refresh={refresh} notify={notify} />;
  if (page === "profile")
    return <Profile data={data} refresh={refresh} notify={notify} />;
  if (page === "patient-detail") return <DoctorPatientDetail data={data} notify={notify} />;
  if (page === "verification")
    return <DoctorQueue data={data} refresh={refresh} notify={notify} />;
  if (page === "guidelines") return <DoctorGuidelines data={data} refresh={refresh} notify={notify} />;
  if (page === "dashboard" && role === "DOCTOR")
    return <DoctorDashboard data={data} doctorName={doctorName} />;
  if (page === "dashboard" && role === "ADMIN")
    return <AdminDashboard data={data} adminName={adminName} onQueryChange={(qs) => refresh("dashboard", qs)} />;
  if (page === "users")
    return <AdminUsers data={data} currentUserId={currentUserId} refresh={() => { refresh(); onAdminMetaUpdate?.(); }} notify={notify} />;
  if (page === "config")
    return <AdminPanel data={data} refresh={() => { refresh(); onAdminMetaUpdate?.(); }} notify={notify} />;

  return (
    <Card
      title="Page not found"
      subtitle="That page isn’t available in this demo."
      icon={CircleHelp}
    />
  );
}

export default function App() {
  const [me, setMe] = useState<User | null>(() => {
    try {
      const u = localStorage.getItem("nutronics_user");
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  });
  const [route] = useState("home");
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [sos, setSos] = useState(false);
  const [sosContacts, setSosContacts] = useState<any[]>([]);
  const [sosContactsLoading, setSosContactsLoading] = useState(false);
  const [sosSubmitting, setSosSubmitting] = useState(false);
  const [large, setLarge] = useState(
    localStorage.getItem("textSize") || "16px",
  );
  const [mobile, setMobile] = useState(false);
  const [doctorQueueCount, setDoctorQueueCount] = useState(0);
  const [doctorTopSearch, setDoctorTopSearch] = useState("");
  const doctorSearchRef = useRef<HTMLInputElement>(null);
  const [adminBadges, setAdminBadges] = useState({ unassigned: 0, settings: 0 });
  const [adminNotifications, setAdminNotifications] = useState<AuditEventItem[]>([]);
  const [adminNotifOpen, setAdminNotifOpen] = useState(false);
  const [adminNotifLastSeenId, setAdminNotifLastSeenId] = useState<number>(() => {
    try {
      return Number(localStorage.getItem("nutronics_admin_notif_seen_id") || 0);
    } catch {
      return 0;
    }
  });
  const [adminSyncing, setAdminSyncing] = useState(false);
  const [adminStatsQuery, setAdminStatsQuery] = useState("days=14&patientId=ALL");
  const [maintenanceBanner, setMaintenanceBanner] = useState("");
  const [portalNotifOpen, setPortalNotifOpen] = useState(false);
  const [portalNotifTab, setPortalNotifTab] = useState<"all" | "messages" | "alerts">("all");
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const sosModalRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const [patientMeta, setPatientMeta] = useState<{ reminders: any[]; notifications: any[]; messages: any[] }>({
    reminders: [],
    notifications: [],
    messages: [],
  });
  const [doctorMeta, setDoctorMeta] = useState<{ reviews: any[]; sosPatients: any[] }>({
    reviews: [],
    sosPatients: [],
  });
  const [portalNotifSeenCount, setPortalNotifSeenCount] = useState<number>(() => {
    try {
      return Number(localStorage.getItem("nutronics_portal_notif_seen") || -1);
    } catch {
      return -1;
    }
  });
  const portalNotifRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const loc = useLocation();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    let active = true;
    let hasLocalSession = false;
    try {
      hasLocalSession = Boolean(
        localStorage.getItem("nutronics_token") || localStorage.getItem("nutronics_user"),
      );
    } catch {}
    if (!hasLocalSession) return;
    restoreSession().then((user) => {
      if (active && user) setMe(user);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (me?.role !== "PATIENT" && me?.role !== "DOCTOR" && me?.role !== "ADMIN") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [me?.role]);

  useEffect(() => {
    if (!sos) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const modal = sosModalRef.current;
    const focusables = modal
      ? Array.from(
          modal.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        )
      : [];
    focusables[0]?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSos(false);
        return;
      }
      if (e.key === "Tab" && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [sos]);

  const role = me?.role || "PATIENT";
  useMagicBentoCursor(Boolean(me && (role === "PATIENT" || role === "DOCTOR" || role === "ADMIN")));
  const groups: Record<
    string,
    { key: string; label: string; icon: any; url: string }[]
  > = {
    PATIENT: [
      { key: "home", label: "Overview", icon: Home, url: "/patient/home" },
      {
        key: "diet",
        label: "My diet plan",
        icon: Utensils,
        url: "/patient/diet",
      },
      {
        key: "reminders",
        label: "Reminders",
        icon: CalendarCheck,
        url: "/patient/reminders",
      },
      {
        key: "progress",
        label: "My progress",
        icon: TrendingUp,
        url: "/patient/progress",
      },
      {
        key: "assistant",
        label: "Nutrition assistant",
        icon: Sparkles,
        url: "/patient/assistant",
      },
      {
        key: "records",
        label: "Health records",
        icon: FileText,
        url: "/patient/records",
      },
      {
        key: "profile",
        label: "Profile & settings",
        icon: Settings,
        url: "/patient/profile",
      },
    ],
    DOCTOR: [
      {
        key: "dashboard",
        label: "Overview",
        icon: HomeIcon,
        url: "/doctor/dashboard",
      },
      {
        key: "verification",
        label: "Review queue",
        icon: ShieldIcon,
        url: "/doctor/verification",
      },
      {
        key: "guidelines",
        label: "Care guidelines",
        icon: BookIcon,
        url: "/doctor/guidelines",
      },
    ],
    ADMIN: [
      {
        key: "dashboard",
        label: "Overview",
        icon: Home,
        url: "/admin/dashboard",
      },
      {
        key: "users",
        label: "User management",
        icon: Users,
        url: "/admin/users",
      },
      {
        key: "config",
        label: "System settings",
        icon: Settings,
        url: "/admin/config",
      },
    ],
  };

  const isPublicOrAuthPath =
    loc.pathname === "/" ||
    loc.pathname === "/auth" ||
    loc.pathname === "/auth/register" ||
    loc.pathname === "/doctor/login" ||
    loc.pathname === "/admin/login" ||
    loc.pathname === "/auth/forgot-password" ||
    loc.pathname === "/auth/reset-password" ||
    (import.meta.env.DEV && loc.pathname === "/dev/components");

  const nav = groups[role] || groups.PATIENT;
  const fallbackKey = role === "PATIENT" ? route : "dashboard";
  const key =
    nav.find((i) => loc.pathname === i.url)?.key ||
    (role === "DOCTOR" && loc.pathname.includes("/patients/")
      ? "patient-detail"
      : fallbackKey);

  const loadAdminMeta = () => {
    if (role !== "ADMIN") return;
    api("/admin/notifications")
      .then((res) => {
        if (Array.isArray(res?.notifications)) {
          setAdminNotifications(res.notifications);
        }
        setAdminBadges({
          unassigned: Number(res?.unassignedPatients || 0),
          settings: Number(res?.pendingReviews || 0) + Number(res?.pendingDeletionRequests || 0),
        });
      })
      .catch(() => {});
    api("/maintenance-banner")
      .then((res) => {
        if (typeof res?.maintenanceBanner === "string") {
          setMaintenanceBanner(res.maintenanceBanner);
        }
      })
      .catch(() => {});
  };

  const load = async (k = key, queryParams?: string) => {
    if (!me) return;
    setBusy(true);
    const nextAdminQuery = k === "dashboard" && role === "ADMIN" && queryParams ? queryParams : adminStatsQuery;
    if (k === "dashboard" && role === "ADMIN" && queryParams) {
      setAdminStatsQuery(queryParams);
    }
    try {
      const path: Record<string, string> = {
        home: "/patient/dashboard",
        diet: "/patient/diet",
        reminders: "/patient/reminders",
        progress: "/patient/progress",
        assistant: "/patient/assistant/history",
        records: "/patient/records",
        profile: "/patient/profile",
        dashboard: role === "DOCTOR" ? "/doctor/dashboard" : `/admin/stats?${nextAdminQuery}`,
        verification: "/doctor/verification-queue",
        guidelines: "/doctor/guidelines",
        users: "/admin/users",
        config: "/admin/config",
      };
      const result =
        k === "patient-detail"
          ? await api(`/doctor/patients/${loc.pathname.split("/").pop()}`)
          : await api(path[k] || path.home);
      setData(result);
      if (role === "DOCTOR") {
        if (k === "dashboard" && typeof result?.queue === "number") {
          setDoctorQueueCount(result.queue);
        } else if (k === "verification" && typeof result?.pendingReviewCount === "number") {
          setDoctorQueueCount(result.pendingReviewCount);
        } else if (k !== "dashboard" && k !== "verification") {
          api("/doctor/dashboard")
            .then((dash) => {
              if (typeof dash?.queue === "number") {
                setDoctorQueueCount(dash.queue);
              }
            })
            .catch(() => {});
        }
      } else if (role === "ADMIN") {
        if (k === "dashboard" && result) {
          setAdminBadges({
            unassigned: Number(result.unassignedPatients || 0),
            settings: Number(result.reviewSummary?.pending || 0) + Number(result.pendingDeletionRequests || 0),
          });
        } else if (k === "users" && result?.summary) {
          setAdminBadges((prev) => ({
            ...prev,
            unassigned: Number(result.summary.unassignedPatients || 0),
          }));
        } else if (k === "config" && result) {
          setAdminBadges({
            unassigned: Number(result.unassignedPatients || 0),
            settings: Number(result.pending || 0) + Number(result.deletionRequests?.length || 0),
          });
          if (typeof result.config?.maintenanceBanner === "string") {
            setMaintenanceBanner(result.config.maintenanceBanner);
          }
        }
      }
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const loadPortalNotifs = () => {
    if (!me) return;
    if (role === "PATIENT") {
      api("/patient/dashboard")
        .then((res) => {
          setPatientMeta((prev) => ({
            ...prev,
            reminders: Array.isArray(res?.reminders) ? res.reminders : prev.reminders,
            notifications: Array.isArray(res?.notifications) ? res.notifications : prev.notifications,
          }));
        })
        .catch(() => {});
      api("/patient/assistant/history")
        .then((res) => {
          const items = Array.isArray(res?.messages) ? res.messages : Array.isArray(res?.history) ? res.history : [];
          setPatientMeta((prev) => ({ ...prev, messages: items }));
        })
        .catch(() => {});
    } else if (role === "DOCTOR") {
      api("/doctor/reviews?status=PENDING")
        .then((res) => {
          if (Array.isArray(res?.items)) {
            setDoctorMeta((prev) => ({ ...prev, reviews: res.items }));
          }
        })
        .catch(() => {});
      api("/doctor/dashboard")
        .then((res) => {
          if (typeof res?.queue === "number") {
            setDoctorQueueCount(res.queue);
          }
          if (Array.isArray(res?.patients)) {
            setDoctorMeta((prev) => ({
              ...prev,
              sosPatients: res.patients.filter((p: any) => Boolean(p?.sos)),
            }));
          }
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    if (me && !isPublicOrAuthPath) {
      load(key);
      if (role === "ADMIN") {
        loadAdminMeta();
      } else {
        loadPortalNotifs();
        api("/maintenance-banner")
          .then((res) => {
            if (typeof res?.maintenanceBanner === "string") {
              setMaintenanceBanner(res.maintenanceBanner);
            }
          })
          .catch(() => {});
      }
    }
  }, [me, key, isPublicOrAuthPath]);

  useEffect(() => {
    document.documentElement.style.setProperty("--base-size", large);
    localStorage.setItem("textSize", large);
  }, [large]);

  useEffect(() => {
    if (role !== "DOCTOR") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        doctorSearchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [role]);

  useEffect(() => {
    const onNutronicsLogout = () => {
      setAccessToken(null);
      setMe(null);
      navigate("/auth");
    };
    window.addEventListener("nutronics_logout", onNutronicsLogout);
    return () => window.removeEventListener("nutronics_logout", onNutronicsLogout);
  }, [navigate]);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      window.scrollTo(0, 0);
    }
  }, [loc.pathname]);

  useEffect(() => {
    if (!portalNotifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button[aria-label="Notifications"]')) return;
      if (portalNotifRef.current && !portalNotifRef.current.contains(target)) {
        setPortalNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPortalNotifOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [portalNotifOpen]);

  const msg = (s: string) => {
    setToast(s);
    setTimeout(() => setToast(""), 3000);
  };

  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {}
    setAccessToken(null);
    localStorage.removeItem("nutronics_token");
    localStorage.removeItem("nutronics_user");
    localStorage.removeItem("nutronics_pending_staff_email");
    localStorage.removeItem("nutronics_pending_staff_email_DOCTOR");
    localStorage.removeItem("nutronics_pending_staff_email_ADMIN");
    setMe(null);
    navigate("/");
  };

  const finishLogin = (a: any) => {
    setAccessToken(a.token);
    setMe(a.user);
    navigate(
      a.user.role === "PATIENT"
        ? "/patient/home"
        : a.user.role === "DOCTOR"
          ? "/doctor/dashboard"
          : "/admin/dashboard",
    );
  };

  const login = async (
    email: string,
    password = DEMO_PASSWORD,
    portalRole?: "DOCTOR" | "ADMIN",
  ) => {
    try {
      const a = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, ...(portalRole ? { portalRole } : {}) }),
      });
      finishLogin(a);
    } catch (e) {
      msg((e as Error).message);
      throw e;
    }
  };

  const register = async (payload: any) => {
    try {
      const a = await api("/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setAccessToken(a.token);
      setMe(a.user);
      navigate("/patient/home");
    } catch (e) {
      msg((e as Error).message);
      throw e;
    }
  };

  const loginWithGoogle = async (
    credential: string,
    portalRole?: "DOCTOR" | "ADMIN",
    privacyConsent = false,
  ) => {
    try {
      const identityToken =
        firebaseAuthEnabled && !isFirebaseJwtToken(credential)
          ? await exchangeGoogleCredentialForFirebaseToken(credential)
          : credential;
      const a = await api("/auth/google", {
        method: "POST",
        body: JSON.stringify({ credential: identityToken, ...(portalRole ? { portalRole } : { privacyConsent }) }),
      });
      finishLogin(a);
    } catch (e) {
      msg((e as Error).message);
      throw e;
    }
  };

  const requestStaffOtp = async (email: string, portalRole: "DOCTOR" | "ADMIN") => {
    if (firebaseAuthEnabled) {
      localStorage.setItem(`nutronics_pending_staff_email_${portalRole}`, email.toLowerCase());
      await sendFirebaseEmailLink(email, window.location.pathname);
      return;
    }
    await api("/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ email, portalRole }),
    });
  };

  const loginWithStaffOtp = async (
    email: string,
    code: string,
    portalRole: "DOCTOR" | "ADMIN",
  ) => {
    try {
      if (firebaseAuthEnabled) {
        const firebaseToken = await completeFirebaseEmailLink(email, code);
        const a = await api("/auth/google", {
          method: "POST",
          body: JSON.stringify({ credential: firebaseToken, portalRole }),
        });
        localStorage.removeItem(`nutronics_pending_staff_email_${portalRole}`);
        localStorage.removeItem("nutronics_pending_staff_email_DOCTOR");
        localStorage.removeItem("nutronics_pending_staff_email_ADMIN");
        finishLogin(a);
        return;
      }
      const a = await api("/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({ email, code, portalRole }),
      });
      finishLogin(a);
    } catch (e) {
      msg((e as Error).message);
      throw e;
    }
  };

  if (import.meta.env.DEV && loc.pathname === "/dev/components") {
    return <DevComponentsPreview />;
  }
  if (loc.pathname === "/") return <Landing login={login} user={me} />;
  if (!me && loc.pathname === "/auth/forgot-password")
    return <ForgotPasswordPage disclaimer={DISCLAIMER} />;
  if (!me && loc.pathname === "/auth/reset-password")
    return <ResetPasswordPage disclaimer={DISCLAIMER} />;

  const portalRole = loc.pathname === "/doctor/login"
    ? "DOCTOR"
    : loc.pathname === "/admin/login"
      ? "ADMIN"
      : undefined;

  if (loc.pathname === "/auth" || loc.pathname === "/auth/register" || portalRole) {
    if (me) {
      const dest =
        me.role === "PATIENT"
          ? "/patient/home"
          : me.role === "DOCTOR"
            ? "/doctor/dashboard"
            : "/admin/dashboard";
      return <Navigate to={dest} replace />;
    }
    return (
      <AuthPage
        login={login}
        register={register}
        loginWithGoogle={loginWithGoogle}
        requestOtp={requestStaffOtp}
        loginWithOtp={loginWithStaffOtp}
        portalRole={portalRole}
        initialTab={loc.pathname === "/auth/register" ? "register" : "signin"}
        disclaimer={DISCLAIMER}
      />
    );
  }

  if (!me) return <Navigate to="/auth" replace />;

  const sosAction = async () => {
    setSosSubmitting(true);
    try {
      const r = await api("/patient/sos", { method: "POST", body: "{}" });
      setSos(false);
      msg(r.message || "SOS event recorded. No emergency contact was notified.");
    } catch (e) {
      msg((e as Error).message);
    } finally {
      setSosSubmitting(false);
    }
  };

  const openSos = async () => {
    setSos(true);
    setSosContacts([]);
    setSosContactsLoading(true);
    try {
      const result = await api("/patient/contacts");
      setSosContacts(result.contacts || []);
    } catch (e) {
      msg((e as Error).message);
    } finally {
      setSosContactsLoading(false);
    }
  };

  const isDoctor = role === "DOCTOR";
  const isAdmin = role === "ADMIN";
  const adminUnreadCount = isAdmin
    ? adminNotifications.filter((n) => n.id > adminNotifLastSeenId).length
    : 0;

  const effectivePatientNotifications = Array.isArray(data?.notifications)
    ? data.notifications
    : patientMeta.notifications;
  const effectivePatientReminders = Array.isArray(data?.reminders)
    ? data.reminders
    : patientMeta.reminders;
  const effectivePatientMessages = Array.isArray(data?.messages)
    ? data.messages
    : patientMeta.messages;

  const patientNotifications: Array<{ id: string; kind: "messages" | "alerts"; title: string; meta: string; to: string }> =
    role === "PATIENT"
      ? [
          ...effectivePatientMessages
            .slice(-3)
            .reverse()
            .map((m: any, idx: number) => ({
              id: `msg-${m.id ?? idx}`,
              kind: "messages" as const,
              title: m.trustLabel === "Doctor approved"
                ? `Doctor approved: ${String(m.question || "Nutrition question").slice(0, 56)}`
                : `Assistant reply: ${String(m.question || m.answer || "New guidance").slice(0, 56)}`,
              meta: `${m.trustLabel || "AI guidance"} · Open in messages`,
              to: "/patient/assistant",
            })),
          ...effectivePatientNotifications.map((n: any) => ({
            id: `notif-${n.id}`,
            kind: "alerts" as const,
            title: n.message || "Update from Nutronics",
            meta: "Care notice",
            to: "/patient/home",
          })),
          ...effectivePatientReminders
            .filter((r: any) => !r.done)
            .slice(0, 4)
            .map((r: any) => ({
              id: `rem-${r.id}`,
              kind: "alerts" as const,
              title: `Upcoming: ${r.label}`,
              meta: `${r.kind} · ${r.time}`,
              to: "/patient/reminders",
            })),
        ]
      : [];

  const doctorNotifications: Array<{ id: string; kind: "messages" | "alerts"; title: string; meta: string; to: string; tone?: "sos" }> =
    isDoctor
      ? [
          ...doctorMeta.sosPatients.map((p: any) => ({
            id: `doc-sos-${p.id}`,
            kind: "alerts" as const,
            title: `SOS Alert · ${p.name}`,
            meta: "Urgent patient check-in · Open chart",
            to: `/doctor/patients/${p.id}`,
            tone: "sos" as const,
          })),
          ...doctorMeta.reviews.slice(0, 5).map((r: any) => ({
            id: `doc-rev-${r.id}`,
            kind: "messages" as const,
            title: `${r.patientName || r.patient_name || "Patient"}: ${String(r.question || "Awaiting review").slice(0, 58)}`,
            meta: "Patient message · Review AI answer",
            to: "/doctor/verification",
          })),
        ]
      : [];

  const visiblePortalNotifications = (isDoctor ? doctorNotifications : patientNotifications).filter((item) =>
    portalNotifTab === "all" ? true : item.kind === portalNotifTab,
  );

  const portalBadgeCount = isDoctor
    ? Math.max(doctorQueueCount, doctorNotifications.length)
    : patientNotifications.length;
  const showPortalDot = portalBadgeCount > 0 && portalBadgeCount !== portalNotifSeenCount;

  const brandSubtitle = isDoctor
    ? "CLINICAL WORKSPACE"
    : isAdmin
      ? "PLATFORM OPERATIONS"
      : "SMART HEALTH COMPANION";

  return (
    <div
      className={`app-shell ${role === "PATIENT" ? "nx-patient-shell" : ""} ${isDoctor ? "doc-shell" : ""} ${isAdmin ? "admin-shell" : ""}`}
    >
      {mobile && (
        <div
          className="nx-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`sidebar ${mobile ? "mobile-open" : ""}`}>
        {role === "PATIENT" || isDoctor || isAdmin ? (
          <>
            <Link
              className="brand nx-fluid-brand"
              to={isDoctor ? "/doctor/dashboard" : isAdmin ? "/admin/dashboard" : "/patient/home"}
              aria-label="Nutronics home"
              title={
                isDoctor
                  ? "Nutronics — Clinical Workspace"
                  : isAdmin
                    ? "Nutronics — Platform Operations"
                    : "Nutronics — Smart Health Companion"
              }
              onClick={() => setMobile(false)}
            >
              <NutronicsMark size={38} />
            </Link>
            <nav aria-label="Workspace navigation" className="nx-fluid-nav">
              <MenuContainer>
                <MenuItem
                  ariaLabel="Toggle navigation menu"
                  icon={
                    <div className="relative w-5 h-5">
                      <div className="absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] origin-center opacity-100 scale-100 rotate-0 [div[data-expanded=true]_&]:opacity-0 [div[data-expanded=true]_&]:scale-0 [div[data-expanded=true]_&]:rotate-180">
                        <Menu size={19} strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      <div className="absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] origin-center opacity-0 scale-0 -rotate-180 [div[data-expanded=true]_&]:opacity-100 [div[data-expanded=true]_&]:scale-100 [div[data-expanded=true]_&]:rotate-0">
                        <X size={19} strokeWidth={1.75} aria-hidden="true" />
                      </div>
                    </div>
                  }
                />
                {nav.map((item) => (
                  <MenuItem
                    key={item.key}
                    label={item.label}
                    isActive={key === item.key}
                    badge={
                      isDoctor && item.key === "verification"
                        ? doctorQueueCount
                        : isAdmin && item.key === "users"
                          ? adminBadges.unassigned
                          : isAdmin && item.key === "config"
                            ? adminBadges.settings
                            : undefined
                    }
                    badgeClassName={isAdmin ? "adm-nav-badge" : "doc-nav-badge"}
                    icon={<item.icon size={19} strokeWidth={1.75} aria-hidden="true" />}
                    onClick={() => {
                      navigate(item.url);
                      setMobile(false);
                    }}
                  />
                ))}
              </MenuContainer>
            </nav>
            <div className="side-bottom nx-fluid-bottom">
              {role === "PATIENT" && (
                <div
                  className="care-card nx-fluid-care-card"
                  title="Care, made personal. Your health journey is yours. We’re here to help."
                >
                  <div className="care-icon">
                    <Heart size={16} aria-hidden="true" />
                  </div>
                  <div className="sr-only">
                    <b>Care, made personal.</b>
                    <p>Your health journey is yours. We’re here to help.</p>
                  </div>
                </div>
              )}
              <button
                type="button"
                className="nx-fluid-rail-btn"
                onClick={logout}
                aria-label="Sign out"
                title="Sign out"
              >
                {isDoctor ? <LogOutIcon size={18} /> : <LogOut size={18} aria-hidden="true" />}
              </button>
              <div
                className="user-mini nx-fluid-avatar"
                title={
                  isDoctor
                    ? `${me.name} · Care team`
                    : isAdmin
                      ? `${me.name} · Administrator`
                      : `${me.name} · Patient account`
                }
              >
                <div className="avatar">
                  {me.name
                    .split(" ")
                    .map((x) => x[0])
                    .slice(0, 2)
                    .join("")}
                </div>
                <span className="sr-only">
                  {me.name} {isDoctor ? "Care team" : isAdmin ? "Administrator" : "Patient"}
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            <Link
              className="brand"
              to={isDoctor ? "/doctor/dashboard" : "/admin/dashboard"}
              onClick={() => setMobile(false)}
            >
              <BrandLockup subtitle={brandSubtitle} compact={isDoctor} markSize={38} />
            </Link>
            <div className="workspace-label">
              {isDoctor ? "CLINICAL WORKSPACE" : "PLATFORM"}
            </div>
            <nav aria-label="Workspace navigation">
              {nav.map((item) => {
                const isActive = key === item.key;
                return (
                  <Link
                    key={item.key}
                    to={item.url}
                    onClick={() => setMobile(false)}
                    className={`nav-link ${isActive ? "active" : ""}`}
                  >
                    <item.icon size={19} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.key === "verification" && doctorQueueCount > 0 && (
                      <em className="doc-nav-badge">{doctorQueueCount}</em>
                    )}
                    {isAdmin && item.key === "users" && adminBadges.unassigned > 0 && (
                      <em className="adm-nav-badge" aria-label={`${adminBadges.unassigned} unassigned patients`}>{adminBadges.unassigned}</em>
                    )}
                    {isAdmin && item.key === "config" && adminBadges.settings > 0 && (
                      <em className="adm-nav-badge" aria-label={`${adminBadges.settings} pending settings items`}>{adminBadges.settings}</em>
                    )}
                  </Link>
                );
              })}
            </nav>
            <div className="side-bottom">
              <button className="nav-link logout" onClick={logout}>
                {isDoctor ? <LogOutIcon size={18} /> : <LogOut size={18} aria-hidden="true" />} Sign out
              </button>
              <div className="user-mini">
                <div className="avatar">
                  {me.name
                    .split(" ")
                    .map((x) => x[0])
                    .slice(0, 2)
                    .join("")}
                </div>
                <div>
                  <b>{me.name}</b>
                  <small>{isDoctor ? "Care team" : "Administrator"}</small>
                </div>
                {isDoctor ? <ChevronIcon size={16} /> : <ChevronRight size={16} aria-hidden="true" />}
              </div>
            </div>
          </>
        )}
      </aside>
      <main className="main-area">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            onClick={() => setMobile(!mobile)}
            aria-label="Open navigation"
          >
            {isDoctor ? <MenuIcon size={19} /> : <Menu />}
          </button>
          <Link
            to={
              role === "PATIENT"
                ? "/patient/home"
                : isDoctor
                  ? "/doctor/dashboard"
                  : "/admin/dashboard"
            }
            className="nx-topbar-mobile-mark"
            aria-label="Nutronics home"
          >
            <NutronicsMark size={30} />
          </Link>
          {isDoctor ? (
            <div className="doc-topbar-left">
              <form
                className="doc-top-search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = doctorTopSearch.trim();
                  navigate(q ? `/doctor/dashboard?q=${encodeURIComponent(q)}` : "/doctor/dashboard");
                }}
              >
                <span className="doc-top-search-icon" aria-hidden="true">
                  <SearchIcon size={15} />
                </span>
                <input
                  ref={doctorSearchRef}
                  type="search"
                  className="doc-top-search-input"
                  value={doctorTopSearch}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDoctorTopSearch(next);
                    if (loc.pathname === "/doctor/dashboard") {
                      navigate(
                        next.trim()
                          ? `/doctor/dashboard?q=${encodeURIComponent(next)}`
                          : "/doctor/dashboard",
                        { replace: true },
                      );
                    }
                  }}
                  placeholder="Search patients, records..."
                  aria-label="Search patients or records"
                />
                <button
                  type="button"
                  className="doc-top-search-kbd"
                  onClick={() => setCmdPaletteOpen(true)}
                  aria-label="Open command palette"
                  title="Command palette (⌘K)"
                >
                  ⌘K
                </button>
              </form>
              <Breadcrumbs homeTo="/doctor/dashboard" />
            </div>
          ) : (
            <Breadcrumbs
              homeTo={
                role === "ADMIN"
                  ? "/admin/dashboard"
                  : "/patient/home"
              }
            />
          )}
          <div className="top-actions">
            {(role === "PATIENT" || isAdmin) && (
              <button
                type="button"
                className="nx-pill-trigger hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium"
                onClick={() => setCmdPaletteOpen(true)}
                aria-label="Open command palette"
                title="Command palette (⌘K)"
              >
                <Search size={13} aria-hidden="true" />
                <span>{isAdmin ? "Jump to page or action..." : "Search"}</span>
                <kbd className="nx-patient-mono text-[11px] opacity-75">⌘K</kbd>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                className={`adm-live-sync ${adminSyncing ? "is-syncing" : ""}`}
                onClick={async () => {
                  setAdminSyncing(true);
                  await load(key);
                  loadAdminMeta();
                  setAdminSyncing(false);
                  msg("Data synced");
                }}
                title="Refresh portal data"
              >
                <span className="adm-live-sync-dot" aria-hidden="true" />
                Live sync
              </button>
            )}
            {isAdmin ? (
              <div className="adm-text-size-group" role="group" aria-label="Text size">
                <span className="adm-text-size-label">Text</span>
                {[
                  { value: "16px", label: "A" },
                  { value: "18px", label: "A+" },
                  { value: "20px", label: "A++" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`adm-text-size-btn ${large === opt.value ? "active" : ""}`}
                    onClick={() => setLarge(opt.value)}
                    aria-pressed={large === opt.value}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <label className="size-control">
                <span>Text</span>
                <select
                  aria-label="Text size"
                  value={large}
                  onChange={(e) => setLarge(e.target.value)}
                >
                  <option value="16px">A</option>
                  <option value="18px">A+</option>
                  <option value="20px">A++</option>
                </select>
              </label>
            )}
            <button
              type="button"
              className={isAdmin ? "adm-icon-btn" : "icon-button"}
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="adm-notif-wrap">
              <button
                className={`${isAdmin ? "adm-icon-btn" : "icon-button notifications"}`}
                aria-label="Notifications"
                aria-expanded={isAdmin ? adminNotifOpen : portalNotifOpen}
                title={
                  isAdmin
                    ? "Notifications"
                    : isDoctor && doctorQueueCount > 0
                      ? `${doctorQueueCount} items awaiting review`
                      : "Notifications"
                }
                onClick={() => {
                  if (isAdmin) {
                    const nextOpen = !adminNotifOpen;
                    setAdminNotifOpen(nextOpen);
                    if (nextOpen) {
                      loadAdminMeta();
                    } else if (adminNotifications[0]?.id) {
                      setAdminNotifLastSeenId(adminNotifications[0].id);
                      try {
                        localStorage.setItem("nutronics_admin_notif_seen_id", String(adminNotifications[0].id));
                      } catch {}
                    }
                  } else {
                    const nextOpen = !portalNotifOpen;
                    setPortalNotifOpen(nextOpen);
                    if (nextOpen) {
                      loadPortalNotifs();
                    }
                    setPortalNotifSeenCount(portalBadgeCount);
                    try {
                      localStorage.setItem("nutronics_portal_notif_seen", String(portalBadgeCount));
                    } catch {}
                  }
                }}
              >
                {isDoctor ? <BellIcon size={18} /> : <Bell size={18} />}
                {isAdmin ? (
                  adminUnreadCount > 0 && <span className="adm-bell-dot" aria-hidden="true" />
                ) : (
                  showPortalDot && <i />
                )}
              </button>
              {isAdmin && (
                <AdminNotificationsPopover
                  open={adminNotifOpen}
                  onClose={() => {
                    setAdminNotifOpen(false);
                    if (adminNotifications[0]?.id) {
                      setAdminNotifLastSeenId(adminNotifications[0].id);
                      try {
                        localStorage.setItem("nutronics_admin_notif_seen_id", String(adminNotifications[0].id));
                      } catch {}
                    }
                  }}
                  notifications={adminNotifications}
                  unreadCount={adminUnreadCount}
                  onNavigate={(url) => navigate(url)}
                  onMarkAllRead={() => {
                    if (adminNotifications[0]?.id) {
                      setAdminNotifLastSeenId(adminNotifications[0].id);
                      try {
                        localStorage.setItem("nutronics_admin_notif_seen_id", String(adminNotifications[0].id));
                      } catch {}
                    }
                  }}
                />
              )}
              {!isAdmin && portalNotifOpen && (
                <div
                  ref={portalNotifRef}
                  className="adm-notif-popover nx-glass-notif"
                  role="dialog"
                  aria-label="Notifications"
                >
                    <div>
                      <div className="adm-notif-head">
                        <h3>Notifications</h3>
                        <div className="nx-notif-head-right">
                          {showPortalDot && (
                            <button
                              type="button"
                              className="nx-notif-mark-read"
                              onClick={() => {
                                setPortalNotifSeenCount(portalBadgeCount);
                                try {
                                  localStorage.setItem("nutronics_portal_notif_seen", String(portalBadgeCount));
                                } catch {}
                              }}
                              title="Mark all as read"
                            >
                              <CheckCheck size={14} aria-hidden="true" />
                              <span>Mark read</span>
                            </button>
                          )}
                          <span className={`adm-notif-badge ${portalBadgeCount === 0 ? "clear" : ""}`}>
                            {portalBadgeCount > 0 ? `${portalBadgeCount} active` : "All caught up"}
                          </span>
                        </div>
                      </div>
                      <div className="nx-notif-tabs" role="tablist" aria-label="Filter notifications">
                        {[
                          { id: "all", label: "All" },
                          { id: "messages", label: "Messages" },
                          { id: "alerts", label: isDoctor ? "SOS & Alerts" : "Reminders" },
                        ].map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="tab"
                            aria-selected={portalNotifTab === t.id}
                            className={`nx-notif-tab ${portalNotifTab === t.id ? "active" : ""}`}
                            onClick={() => setPortalNotifTab(t.id as "all" | "messages" | "alerts")}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div className="adm-notif-list">
                        {isDoctor ? (
                          visiblePortalNotifications.length > 0 ? (
                            <AnimatedList
                              items={visiblePortalNotifications.map((item) => ({
                                id: item.id,
                                title: item.title,
                                description: item.meta,
                                raw: item,
                              }))}
                              maxHeight={300}
                              gap={0}
                              className="!p-0"
                              renderItem={(entry) => {
                                const typed = entry as AnimatedListEntry & {
                                  raw: (typeof visiblePortalNotifications)[number];
                                };
                                const item = typed.raw;
                                const isSos = "tone" in item && item.tone === "sos";
                                const badgeText = isSos ? "SOS" : "AI";
                                return (
                                  <button
                                    type="button"
                                    className={`adm-notif-item nx-notif-action w-full unread ${isSos ? "is-sos" : ""}`}
                                    onClick={() => {
                                      setPortalNotifOpen(false);
                                      navigate(item.to);
                                    }}
                                  >
                                    <div className="adm-notif-avatar" aria-hidden="true">
                                      {badgeText}
                                    </div>
                                    <div className="adm-notif-body">
                                      <div className="adm-notif-title">{item.title}</div>
                                      <div className="adm-notif-meta">{item.meta}</div>
                                    </div>
                                    <ArrowRight size={14} className="nx-notif-arrow" aria-hidden="true" />
                                  </button>
                                );
                              }}
                            />
                          ) : doctorQueueCount > 0 && portalNotifTab !== "alerts" ? (
                            <button
                              type="button"
                              className="adm-notif-item nx-notif-action w-full unread"
                              onClick={() => {
                                setPortalNotifOpen(false);
                                navigate("/doctor/verification");
                              }}
                            >
                              <div className="adm-notif-avatar" aria-hidden="true">
                                AI
                              </div>
                              <div className="adm-notif-body">
                                <div className="adm-notif-title">
                                  <b>{doctorQueueCount}</b> AI guidance {doctorQueueCount === 1 ? "answer" : "answers"} awaiting review
                                </div>
                                <div className="adm-notif-meta">Click to open review queue</div>
                              </div>
                              <ArrowRight size={14} className="nx-notif-arrow" aria-hidden="true" />
                            </button>
                          ) : (
                            <div className="adm-notif-empty">No pending clinical reviews right now.</div>
                          )
                        ) : visiblePortalNotifications.length > 0 ? (
                          <AnimatedList
                            items={visiblePortalNotifications.map((item) => ({
                              id: item.id,
                              title: item.title,
                              description: item.meta,
                              raw: item,
                            }))}
                            maxHeight={300}
                            gap={0}
                            className="!p-0"
                            renderItem={(entry) => {
                              const typed = entry as AnimatedListEntry & {
                                raw: (typeof visiblePortalNotifications)[number];
                              };
                              const item = typed.raw;
                              const badgeText = item.kind === "messages" ? "AI" : "RM";
                              return (
                                <button
                                  type="button"
                                  className="adm-notif-item nx-notif-action w-full unread"
                                  onClick={() => {
                                    setPortalNotifOpen(false);
                                    navigate(item.to);
                                  }}
                                >
                                  <div className="adm-notif-avatar" aria-hidden="true">
                                    {badgeText}
                                  </div>
                                  <div className="adm-notif-body">
                                    <div className="adm-notif-title">{item.title}</div>
                                    <div className="adm-notif-meta">{item.meta}</div>
                                  </div>
                                  <ArrowRight size={14} className="nx-notif-arrow" aria-hidden="true" />
                                </button>
                              );
                            }}
                          />
                        ) : (
                          <div className="adm-notif-empty">You’re all caught up.</div>
                        )}
                      </div>
                      <div className="nx-notif-foot">
                        <button
                          type="button"
                          className="nx-notif-foot-btn"
                          onClick={() => {
                            setPortalNotifOpen(false);
                            navigate(isDoctor ? "/doctor/verification" : "/patient/assistant");
                          }}
                        >
                          <Sparkles size={14} aria-hidden="true" />
                          <span>{isDoctor ? "Open Review queue" : "Open messages"}</span>
                        </button>
                        <button
                          type="button"
                          className="nx-notif-foot-btn"
                          onClick={() => {
                            setPortalNotifOpen(false);
                            navigate(isDoctor ? "/doctor/dashboard" : "/patient/reminders");
                          }}
                        >
                          <CalendarCheck size={14} aria-hidden="true" />
                          <span>{isDoctor ? "Patient roster" : "All reminders"}</span>
                        </button>
                      </div>
                    </div>
                </div>
              )}
            </div>
            {role === "PATIENT" && (
              <button className="sos-button" onClick={openSos} aria-label="SOS Emergency" title="SOS Emergency">
                <AlertTriangle size={16} /> SOS Emergency
              </button>
            )}
          </div>
        </header>
        <section className="content">
          {busy && <div className="loading-bar" aria-hidden="true" />}
          {maintenanceBanner.trim() && (
            <div className="adm-maintenance-banner" role="status">
              <AlertTriangle size={16} />
              <span>{maintenanceBanner}</span>
            </div>
          )}
          {role === "PATIENT" || isAdmin ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={loc.pathname}
                initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                <PageRouter
                  page={key}
                  data={data}
                  role={role}
                  doctorName={me.name}
                  adminName={me.name}
                  currentUserId={me.id}
                  refresh={load}
                  notify={msg}
                  onAdminMetaUpdate={loadAdminMeta}
                />
              </motion.div>
            </AnimatePresence>
          ) : (
            <PageRouter
              page={key}
              data={data}
              role={role}
              doctorName={me.name}
              adminName={me.name}
              currentUserId={me.id}
              refresh={load}
              notify={msg}
              onAdminMetaUpdate={loadAdminMeta}
            />
          )}
        </section>
        <footer className="footer-disclaimer flex flex-wrap items-center justify-between gap-4">
          <p><NutronicsMark size={18} />{DISCLAIMER}</p>
          {isDoctor && (
            <span className="font-mono text-[11px] opacity-75">
              WCAG 2.2 AA · Role-isolated session
            </span>
          )}
          {isAdmin && <span className="adm-footer-version">Nutronics Admin · v3</span>}
        </footer>
      </main>

      {role === "PATIENT" && (
        <nav className="nx-mobile-dock" aria-label="Mobile quick navigation">
          <Link to="/patient/home" className={`nx-dock-item ${key === "home" ? "active" : ""}`}>
            <Home size={18} aria-hidden="true" />
            <span>Home</span>
          </Link>
          <Link to="/patient/diet" className={`nx-dock-item ${key === "diet" ? "active" : ""}`}>
            <Utensils size={18} aria-hidden="true" />
            <span>Diet</span>
          </Link>
          <button
            type="button"
            className="nx-dock-sos"
            onClick={openSos}
            aria-label="Record SOS Emergency"
          >
            <AlertTriangle size={18} aria-hidden="true" />
            <span>SOS</span>
          </button>
          <Link to="/patient/progress" className={`nx-dock-item ${key === "progress" ? "active" : ""}`}>
            <TrendingUp size={18} aria-hidden="true" />
            <span>Progress</span>
          </Link>
          <Link to="/patient/assistant" className={`nx-dock-item ${key === "assistant" ? "active" : ""}`}>
            <Sparkles size={18} aria-hidden="true" />
            <span>AI Chat</span>
          </Link>
        </nav>
      )}

      {isAdmin && (
        <nav className="nx-mobile-dock" aria-label="Admin mobile navigation">
          <Link to="/admin/dashboard" className={`nx-dock-item ${key === "dashboard" ? "active" : ""}`}>
            <Home size={18} aria-hidden="true" />
            <span>Overview</span>
          </Link>
          <Link to="/admin/users" className={`nx-dock-item ${key === "users" ? "active" : ""}`}>
            <Users size={18} aria-hidden="true" />
            <span>Users</span>
          </Link>
          <Link to="/admin/config" className={`nx-dock-item ${key === "config" ? "active" : ""}`}>
            <Settings size={18} aria-hidden="true" />
            <span>Settings</span>
          </Link>
          <button
            type="button"
            className="nx-dock-item"
            onClick={() => setCmdPaletteOpen(true)}
            aria-label="Open command palette"
          >
            <Search size={18} aria-hidden="true" />
            <span>Search</span>
          </button>
        </nav>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {(role === "PATIENT" || isDoctor || isAdmin) && (
        <CommandPalette
          open={cmdPaletteOpen}
          onClose={() => setCmdPaletteOpen(false)}
          onOpenSos={openSos}
          onToggleTheme={toggleTheme}
          onLogout={logout}
          theme={theme}
          role={role}
        />
      )}

      {sos && (
        <div className="modal-back">
          <StarBorder
            as="div"
            radius={22}
            color="#D75D68"
            trailColor="#FFB2B8"
            backgroundColor="transparent"
            className="!p-[1.5px] max-w-[460px] w-full"
          >
            <div
              ref={sosModalRef}
              className="modal sos-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sos-title"
              aria-describedby="sos-description"
            >
            <button
              className="close"
              onClick={() => setSos(false)}
              aria-label="Close"
            >
              <X />
            </button>
            <div className="sos-icon">
              <AlertTriangle size={26} />
            </div>
            <div className="eyebrow red">URGENT ASSISTANCE</div>
            <h2 id="sos-title">Record an SOS event?</h2>
            <p id="sos-description">This records the event and creates an in-app notice for your assigned doctor. It does not call emergency services or send SMS.</p>
            {sosContactsLoading ? <small>Loading saved contacts…</small> : sosContacts.length > 0 ? (
              <div className="sos-contacts">
                <b>Text a saved contact from this phone</b>
                {sosContacts.map((contact: any) => (
                  <a key={contact.id} href={`sms:${contact.phone}?body=${encodeURIComponent("I need help. Please contact me. Sent from Nutronics.")}`}>
                    Text {contact.name} · {contact.phone}
                  </a>
                ))}
              </div>
            ) : (
              <small>No emergency contacts are saved. Add one in Profile &amp; settings.</small>
            )}
            <div className="modal-actions">
              <button className="button subtle" disabled={sosSubmitting} onClick={() => setSos(false)}>
                I’m okay
              </button>
              <button className="button danger" disabled={sosSubmitting} onClick={sosAction}>
                {sosSubmitting ? "Recording…" : "Record SOS event"}
              </button>
            </div>
            <small>For urgent danger, contact your local emergency number directly.</small>
            </div>
          </StarBorder>
        </div>
      )}
    </div>
  );
}
