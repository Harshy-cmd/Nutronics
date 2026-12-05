import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  ChevronRight,
  CircleHelp,
  Eye,
  FileText,
  Heart,
  HeartPulse,
  Home,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
  Utensils,
  X,
} from "lucide-react";
import {
  ActivityIcon,
  BellIcon,
  BookIcon,
  ChevronIcon,
  EyeIcon,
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
  refresh,
  notify,
}: {
  page: string;
  data: any;
  role: string;
  doctorName?: string;
  refresh: () => void;
  notify: (s: string) => void;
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
    return <AdminDashboard data={data} />;
  if (page === "users")
    return <AdminUsers data={data} refresh={refresh} notify={notify} />;
  if (page === "config")
    return <AdminPanel data={data} refresh={refresh} notify={notify} />;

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
  const [contrast, setContrast] = useState(
    localStorage.getItem("contrast") === "true",
  );
  const [mobile, setMobile] = useState(false);
  const [doctorQueueCount, setDoctorQueueCount] = useState(0);
  const [doctorTopSearch, setDoctorTopSearch] = useState("");
  const doctorSearchRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    let active = true;
    restoreSession().then((user) => { if (active && user) setMe(user); });
    return () => { active = false; };
  }, []);

  const role = me?.role || "PATIENT";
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

  const nav = groups[role] || groups.PATIENT;
  const key =
    nav.find((i) => loc.pathname === i.url)?.key ||
    (role === "DOCTOR" && loc.pathname.includes("/patients/")
      ? "patient-detail"
      : route);
  const title =
    key === "patient-detail"
      ? "Patient clinical detail"
      : nav.find((i) => i.key === key)?.label || "Welcome to Nutronics";

  const load = async (k = key) => {
    if (!me) return;
    setBusy(true);
    try {
      const path: Record<string, string> = {
        home: "/patient/dashboard",
        diet: "/patient/diet",
        reminders: "/patient/reminders",
        progress: "/patient/progress",
        assistant: "/patient/assistant/history",
        records: "/patient/records",
        profile: "/patient/profile",
        dashboard: role === "DOCTOR" ? "/doctor/dashboard" : "/admin/stats",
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
      }
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (me) load(key);
  }, [me, key]);

  useEffect(() => {
    document.documentElement.style.setProperty("--base-size", large);
    document.documentElement.classList.toggle("high-contrast", contrast);
    localStorage.setItem("textSize", large);
    localStorage.setItem("contrast", String(contrast));
  }, [large, contrast]);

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

  return (
    <div className={`app-shell ${isDoctor ? "doc-shell" : ""}`}>
      <aside className={`sidebar ${mobile ? "mobile-open" : ""}`}>
        <Link
          className="brand"
          to={
            role === "PATIENT"
              ? "/patient/home"
              : isDoctor
                ? "/doctor/dashboard"
                : "/admin/dashboard"
          }
        >
          <span className="brand-mark">
            {isDoctor ? <ActivityIcon size={22} /> : <HeartPulse size={24} />}
          </span>
          <span>
            <b>nutronics</b>
            {!isDoctor && <small>SMART HEALTH COMPANION</small>}
          </span>
        </Link>
        <div className="workspace-label">
          {role === "PATIENT"
            ? "YOUR HEALTH"
            : isDoctor
              ? "CLINICAL WORKSPACE"
              : "PLATFORM"}
        </div>
        <nav>
          {nav.map((item) => (
            <Link
              key={item.key}
              to={item.url}
              onClick={() => setMobile(false)}
              className={`nav-link ${key === item.key ? "active" : ""}`}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.key === "verification" && doctorQueueCount > 0 && (
                <em className="doc-nav-badge">{doctorQueueCount}</em>
              )}
            </Link>
          ))}
        </nav>
        <div className="side-bottom">
          {!isDoctor && (
            <div className="care-card">
              <div className="care-icon">
                <Heart size={17} />
              </div>
              <div>
                <b>Care, made personal.</b>
                <p>Your health journey is yours. We’re here to help.</p>
              </div>
            </div>
          )}
          <button className="nav-link logout" onClick={logout}>
            {isDoctor ? <LogOutIcon size={18} /> : <LogOut size={18} />} Sign out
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
              <small>
                {role === "PATIENT"
                  ? "Patient account"
                  : isDoctor
                    ? "Care team"
                    : "Administrator"}
              </small>
            </div>
            {isDoctor ? <ChevronIcon size={16} /> : <ChevronRight size={16} />}
          </div>
        </div>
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
                <kbd className="doc-top-search-kbd" aria-hidden="true">⌘K</kbd>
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
            <button
              className={`icon-button ${contrast ? "on" : ""}`}
              onClick={() => setContrast(!contrast)}
              aria-label="Toggle high contrast"
            >
              {isDoctor ? <EyeIcon size={18} /> : <Eye size={18} />}
            </button>
            <button
              className="icon-button notifications"
              aria-label="Notifications"
              title={
                role === "ADMIN"
                  ? "Review admin activity"
                  : isDoctor && doctorQueueCount > 0
                    ? `${doctorQueueCount} items awaiting review`
                    : "Notifications"
              }
              onClick={() => {
                if (role === "ADMIN") {
                  navigate("/admin/config");
                } else if (isDoctor && doctorQueueCount > 0) {
                  navigate("/doctor/verification");
                } else {
                  msg("You’re all caught up");
                }
              }}
            >
              {isDoctor ? <BellIcon size={18} /> : <Bell size={19} />}
              {(!isDoctor || doctorQueueCount > 0) && <i />}
            </button>
            {role === "PATIENT" && (
              <button className="sos-button" onClick={openSos} aria-label="SOS Emergency" title="SOS Emergency">
                <AlertTriangle size={16} /> SOS Emergency
              </button>
            )}
          </div>
        </header>
        <section className="content">
          {busy && <div className="loading-bar" />}
          <PageRouter
            page={key}
            data={data}
            role={role}
            doctorName={me.name}
            refresh={load}
            notify={msg}
          />
        </section>
        <footer className="footer-disclaimer">
          <p>{DISCLAIMER}</p>
        </footer>
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {sos && (
        <div className="modal-back">
          <div className="modal sos-modal" role="dialog" aria-modal="true" aria-labelledby="sos-title" aria-describedby="sos-description">
            <button
              className="close"
              onClick={() => setSos(false)}
              aria-label="Close"
            >
              <X />
            </button>
            <div className="card-icon red">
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
        </div>
      )}
    </div>
  );
}
