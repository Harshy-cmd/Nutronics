import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  KeyRound,
  MailCheck,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import { getInitials, parseUtcDate } from "../components/admin/adminActivityUtils";
import { JellyRadio, type JellyRadioItem } from "../components/JellyRadio";
import { AnimatedContent, BlurText, GlassSurface } from "@/components/motion";

type RoleFilter = "ALL" | "PATIENT" | "DOCTOR" | "ADMIN";

function formatJoinedDate(value?: string | null): string {
  if (!value) return "—";
  const dt = parseUtcDate(value);
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatRoleLabel(role: string): string {
  if (role === "ADMIN") return "Admin";
  if (role === "DOCTOR") return "Doctor";
  if (role === "PATIENT") return "Patient";
  return role;
}

export function AdminUsers({
  data,
  currentUserId,
  refresh,
  notify,
}: {
  data: any;
  currentUserId?: string;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [filter, setFilter] = useState<RoleFilter>("ALL");
  const [search, setSearch] = useState("");
  const [roleSortAsc, setRoleSortAsc] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [deletingUser, setDeletingUser] = useState<any | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<"PATIENT" | "DOCTOR" | "ADMIN">("PATIENT");
  const [editAge, setEditAge] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editConditions, setEditConditions] = useState("");
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState<"DOCTOR" | "ADMIN">("DOCTOR");
  const [submitting, setSubmitting] = useState(false);
  const [assignPopoverUserId, setAssignPopoverUserId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    // The API refreshes the Supabase user directory before responding, so this
    // keeps admin changes made in Supabase visible without a manual reload.
    const timer = window.setInterval(() => refreshRef.current(), 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setEditingUser(null);
        setAssignPopoverUserId(null);
        return;
      }
      if (e.key === "/") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!assignPopoverUserId) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(".adm-care-team-wrap")) {
        setAssignPopoverUserId(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [assignPopoverUserId]);

  const users: any[] = Array.isArray(data?.users) ? data.users : [];
  const doctors: Array<{ id: string; name: string; email: string }> = Array.isArray(data?.doctors)
    ? data.doctors
    : [];
  const assignments: Array<{ doctor_id: string; patient_id: string }> = Array.isArray(
    data?.assignments,
  )
    ? data.assignments
    : [];

  const summary = useMemo(() => {
    if (data?.summary) return data.summary;
    return {
      total: users.length,
      active: users.filter((u) => Boolean(u.active)).length,
      patientsTotal: users.filter((u) => u.role === "PATIENT").length,
      patientsActive: users.filter((u) => u.role === "PATIENT" && Boolean(u.active)).length,
      doctorsTotal: users.filter((u) => u.role === "DOCTOR").length,
      doctorsActive: users.filter((u) => u.role === "DOCTOR" && Boolean(u.active)).length,
      adminsTotal: users.filter((u) => u.role === "ADMIN").length,
      adminsActive: users.filter((u) => u.role === "ADMIN" && Boolean(u.active)).length,
    };
  }, [data?.summary, users]);

  const activeDoctorMap = useMemo(
    () => new Map(doctors.map((d) => [d.id, d])),
    [doctors],
  );

  const doctorAssignedCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assignments) {
      counts.set(a.doctor_id, (counts.get(a.doctor_id) || 0) + 1);
    }
    return counts;
  }, [assignments]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (filter !== "ALL" && u.role !== filter) return false;
      if (!q) return true;
      return `${u.name || ""} ${u.email || ""}`.toLowerCase().includes(q);
    });
    const order: Record<string, number> = { ADMIN: 0, DOCTOR: 1, PATIENT: 2 };
    return [...list].sort((a, b) => {
      const ra = order[a.role] ?? 9;
      const rb = order[b.role] ?? 9;
      if (ra !== rb) return roleSortAsc ? ra - rb : rb - ra;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  }, [users, filter, search, roleSortAsc]);

  const submit = async (path: string, method = "POST", body: any = {}, successMsg = "Saved successfully") => {
    try {
      await api(path, { method, body: JSON.stringify(body) });
      setActionFeedback({ kind: "success", text: successMsg });
      notify(successMsg);
      refresh();
      return true;
    } catch (e) {
      const msg = (e as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
      return false;
    }
  };

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffEmail.trim());
  const showEmailError = staffEmail.trim().length > 0 && !isEmailValid;
  const isEditEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim());
  const isEditAgeValid = !editAge.trim() || (/^\d+$/.test(editAge.trim()) && Number(editAge) >= 1 && Number(editAge) <= 120);

  const openEditUser = (user: any) => {
    setEditingUser(user);
    setEditName(String(user.name || ""));
    setEditEmail(String(user.email || ""));
    setEditRole(user.role);
    setEditAge(user.age == null ? "" : String(user.age));
    setEditPhone(String(user.phone || ""));
    setEditConditions(Array.isArray(user.conditions) ? user.conditions.join(", ") : String(user.conditions || ""));
    setActionFeedback(null);
  };

  const handleEditUser = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingUser || !editName.trim() || !isEditEmailValid || editSubmitting) return;
    setEditSubmitting(true);
    const ok = await submit(
      `/admin/users/${editingUser.id}`,
      "PATCH",
      {
        name: editName.trim(),
        email: editEmail.trim(),
        role: editRole,
        age: editAge.trim() ? Number(editAge) : null,
        phone: editPhone.trim() || null,
        conditions: editConditions.split(",").map((condition) => condition.trim()).filter(Boolean),
      },
      "User profile updated",
    );
    setEditSubmitting(false);
    if (ok) setEditingUser(null);
  };

  const handleDeleteUser = async () => {
    if (!deletingUser || deletingUser.id === currentUserId || deleteSubmitting) return;
    setDeleteSubmitting(true);
    const ok = await submit(`/admin/users/${deletingUser.id}`, "DELETE", {}, "User account deleted");
    setDeleteSubmitting(false);
    if (ok) setDeletingUser(null);
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim() || !isEmailValid || submitting) return;
    setSubmitting(true);
    const ok = await submit(
      "/admin/users",
      "POST",
      {
        name: staffName.trim(),
        email: staffEmail.trim(),
        role: staffRole,
      },
      staffRole === "DOCTOR" ? "Doctor account provisioned" : "Administrator account provisioned",
    );
    setSubmitting(false);
    if (ok) {
      setStaffName("");
      setStaffEmail("");
      setDrawerOpen(false);
    }
  };

  if (!data) {
    return (
      <div className="adm-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="admin-users-skeleton"
        >
          <span className="sr-only">Loading user directory…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-52" />
            <div className="nx-skeleton-block h-4 w-80 max-w-full" />
          </div>
          <div className="adm-summary-grid">
            {[0, 1, 2].map((i) => (
              <div className="nx-skeleton-panel" key={i}>
                <div className="nx-skeleton-block h-6 w-20" />
                <div className="nx-skeleton-block h-4 w-32" />
              </div>
            ))}
          </div>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-12 w-full" />
            <div className="nx-skeleton-block h-12 w-full" />
            <div className="nx-skeleton-block h-12 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (data?.error) {
    return (
      <div className="adm-page">
        <div className="adm-card p-6 text-center space-y-2" role="alert" data-testid="admin-users-error">
          <AlertCircle size={24} className="mx-auto text-[var(--nx-sos)]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[var(--nx-ink)] m-0">Could not load users</h2>
          <p className="text-xs text-[var(--nx-ink-muted)] m-0">{String(data.error)}</p>
          <button type="button" className="adm-btn primary" onClick={refresh}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const roleFilterItems: JellyRadioItem[] = [
    { value: "ALL", label: `All ${summary.total}`, testId: "adm-role-all" },
    { value: "PATIENT", label: `Patients ${summary.patientsTotal}`, testId: "adm-role-patient" },
    { value: "DOCTOR", label: `Doctors ${summary.doctorsTotal}`, testId: "adm-role-doctor" },
    { value: "ADMIN", label: `Admins ${summary.adminsTotal}`, testId: "adm-role-admin" },
  ];

  return (
    <div className="adm-page">
      <div className="adm-page-header">
        <div>
          <div className="adm-eyebrow">PLATFORM</div>
          <BlurText as="h1" text="User management" className="adm-page-title" />
          <p className="adm-page-subtitle">
            Provision staff, control account access and assign patients to doctors.
          </p>
        </div>
        <button
          type="button"
          className="adm-btn primary"
          onClick={() => setDrawerOpen(true)}
        >
          <Plus size={16} /> Provision staff
        </button>
      </div>

      {actionFeedback && (
        <div
          className={`nx-inline-feedback ${actionFeedback.kind === "error" ? "is-error" : "is-success"} !mb-0`}
          role={actionFeedback.kind === "error" ? "alert" : "status"}
          data-testid="admin-users-feedback"
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setActionFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <AnimatedContent direction="vertical" distance={8} duration={0.2}>
        <div className="adm-summary-grid">
        <button
          type="button"
          className={`adm-summary-card ${filter === "ALL" ? "selected" : ""}`}
          onClick={() => setFilter("ALL")}
        >
          <span className="adm-kpi-icon mint">
            <Users size={18} />
          </span>
          <div>
            <strong>{summary.total}</strong>
            <span>Everyone · {summary.active} active</span>
          </div>
        </button>

        <button
          type="button"
          className={`adm-summary-card ${filter === "PATIENT" ? "selected" : ""}`}
          onClick={() => setFilter("PATIENT")}
        >
          <span className="adm-kpi-icon mint">
            <Heart size={18} />
          </span>
          <div>
            <strong>{summary.patientsTotal}</strong>
            <span>Patients · {summary.patientsActive} active</span>
          </div>
        </button>

        <button
          type="button"
          className={`adm-summary-card ${filter === "DOCTOR" ? "selected" : ""}`}
          onClick={() => setFilter("DOCTOR")}
        >
          <span className="adm-kpi-icon blue">
            <Stethoscope size={18} />
          </span>
          <div>
            <strong>{summary.doctorsTotal}</strong>
            <span>Doctors · {summary.doctorsActive} active</span>
          </div>
        </button>

        <button
          type="button"
          className={`adm-summary-card ${filter === "ADMIN" ? "selected" : ""}`}
          onClick={() => setFilter("ADMIN")}
        >
          <span className="adm-kpi-icon purple">
            <ShieldCheck size={18} />
          </span>
          <div>
            <strong>{summary.adminsTotal}</strong>
            <span>Admins · {summary.adminsActive} active</span>
          </div>
        </button>
        </div>
      </AnimatedContent>

      <section className="adm-card">
        <div className="adm-table-toolbar">
          <div className="adm-search-box">
            <Search size={15} />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search by name or email"
              aria-label="Search by name or email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="adm-search-kbd" aria-hidden="true">/</span>
          </div>

          <JellyRadio
            items={roleFilterItems}
            value={filter}
            onChange={(val) => setFilter(val as RoleFilter)}
            chipColor="var(--nx-surface-subtle)"
            activeColor="var(--nx-accent-fill)"
            textColor="var(--nx-ink-secondary)"
            activeTextColor="var(--nx-on-accent)"
            size="sm"
            gap={6}
            radius={999}
            wrap
            ariaLabel="Filter users by role"
          />
        </div>

        <div className="adm-table-scroll">
          <table className="adm-users-table">
            <thead>
              <tr>
                <th>PERSON</th>
                <th>
                  <button
                    type="button"
                    className="adm-sort-btn"
                    onClick={() => setRoleSortAsc((v) => !v)}
                    aria-label="Sort by role"
                  >
                    ROLE {roleSortAsc ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  </button>
                </th>
                <th>CARE TEAM</th>
                <th>JOINED</th>
                <th>STATUS</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "32px 16px", color: "var(--nx-ink-muted)" }}>
                    No accounts match your search or filter.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = Boolean(currentUserId && u.id === currentUserId);
                  const isActive = Boolean(u.active);
                  const assignedDoctors =
                    u.role === "PATIENT"
                      ? assignments
                          .filter((a) => a.patient_id === u.id && activeDoctorMap.has(a.doctor_id))
                          .map((a) => activeDoctorMap.get(a.doctor_id)!)
                      : [];
                  const assignedPatientCount =
                    u.role === "DOCTOR" ? doctorAssignedCountMap.get(u.id) || 0 : 0;

                  return (
                    <tr key={u.id}>
                      <td>
                        <div className="adm-person-cell">
                          <div className="adm-person-avatar" aria-hidden="true">
                            {getInitials(u.name)}
                          </div>
                          <div>
                            <div className="adm-person-name">
                              <span>{u.name}</span>
                              {isSelf && <span className="adm-you-pill">YOU</span>}
                            </div>
                            <div className="adm-person-email">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`adm-role-pill ${String(u.role || "").toLowerCase()}`}>
                          {formatRoleLabel(u.role)}
                        </span>
                      </td>
                      <td>
                        {u.role === "ADMIN" && (
                          <span style={{ color: "var(--nx-ink-secondary)" }}>Full portal access</span>
                        )}
                        {u.role === "DOCTOR" && (
                          <span style={{ color: "var(--nx-ink-secondary)" }}>
                            {assignedPatientCount} assigned patient{assignedPatientCount === 1 ? "" : "s"}
                          </span>
                        )}
                        {u.role === "PATIENT" && (
                          <div className="adm-care-team-wrap">
                            {assignedDoctors.length === 0 ? (
                              <span className="adm-care-chip unassigned">Unassigned</span>
                            ) : (
                              assignedDoctors.map((doc) => (
                                <span key={doc.id} className="adm-care-chip">
                                  {doc.name}
                                </span>
                              ))
                            )}
                            <button
                              type="button"
                              className="adm-assign-btn"
                              onClick={() =>
                                setAssignPopoverUserId((cur) => (cur === u.id ? null : u.id))
                              }
                            >
                              {assignedDoctors.length === 0 ? "+ Assign" : "Edit"}
                            </button>
                            {assignPopoverUserId === u.id && (
                              <div className="adm-assign-popover" role="dialog" aria-label={`Assign doctors for ${u.name}`}>
                                <div className="adm-assign-popover-title">Assigned doctors</div>
                                {doctors.length === 0 ? (
                                  <small style={{ color: "var(--nx-ink-muted)" }}>No active doctors available.</small>
                                ) : (
                                  doctors.map((doctor) => {
                                    const checked = assignedDoctors.some((d) => d.id === doctor.id);
                                    return (
                                      <label key={doctor.id} className="adm-assign-option">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(event) => {
                                            const activeIds = new Set(doctors.map((d) => d.id));
                                            const ids = new Set(
                                              assignments
                                                .filter(
                                                  (a) =>
                                                    a.patient_id === u.id &&
                                                    activeIds.has(a.doctor_id),
                                                )
                                                .map((a) => a.doctor_id),
                                            );
                                            if (event.target.checked) ids.add(doctor.id);
                                            else ids.delete(doctor.id);
                                            submit(
                                              `/admin/assignments/${u.id}`,
                                              "PUT",
                                              { doctorIds: [...ids] },
                                              "Care team updated",
                                            );
                                          }}
                                        />
                                        <span>{doctor.name}</span>
                                      </label>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{formatJoinedDate(u.created_at)}</td>
                      <td>
                        <span className={`adm-status-badge ${isActive ? "" : "inactive"}`}>
                          <i className={`adm-dot ${isActive ? "" : "off"}`} />
                          {isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                          <button type="button" className="adm-btn outline" onClick={() => openEditUser(u)}>
                            <Pencil size={14} /> Edit profile
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              className={`adm-btn ${isActive ? "danger-outline" : "teal-outline"}`}
                              onClick={() =>
                                submit(
                                  `/admin/users/${u.id}`,
                                  "PATCH",
                                  { active: !isActive },
                                  isActive ? "Account deactivated" : "Account activated",
                                )
                              }
                            >
                              {isActive ? "Deactivate" : "Activate"}
                            </button>
                          )}
                          {!isSelf && (
                            <button type="button" className="adm-btn danger-outline" onClick={() => setDeletingUser(u)}>
                              <Trash2 size={14} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="adm-card-foot">
          <span>
            Showing {filteredUsers.length} of {users.length} people
          </span>
          <span>Care-team changes sync to the doctor portal instantly</span>
        </div>
      </section>

      {editingUser && (
        <div
          className="adm-drawer-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !editSubmitting) setEditingUser(null);
          }}
        >
          <aside className="adm-drawer" role="dialog" aria-modal="true" aria-labelledby="edit-user-title">
            <GlassSurface blur={14} backgroundOpacity={0.96} borderRadius={0} width="100%" height="100%">
              <form onSubmit={handleEditUser} style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                <div className="adm-drawer-head">
                  <span className="adm-kpi-icon mint"><Pencil size={17} /></span>
                  <div>
                    <h2 id="edit-user-title">Edit user profile</h2>
                    <p>Update personal information and portal role for {editingUser.name}.</p>
                  </div>
                  <button
                    type="button"
                    className="adm-drawer-close"
                    aria-label="Close editor"
                    disabled={editSubmitting}
                    onClick={() => setEditingUser(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="adm-drawer-body">
                  <label className="adm-field">
                    <span className="adm-drawer-label">Full name</span>
                    <input value={editName} onChange={(event) => setEditName(event.target.value)} maxLength={120} required />
                  </label>
                  <label className="adm-field">
                    <span className="adm-drawer-label">Email address</span>
                    <input type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} required />
                  </label>
                  <label className="adm-field">
                    <span className="adm-drawer-label">Portal role</span>
                    <select
                      value={editRole}
                      onChange={(event) => setEditRole(event.target.value as "PATIENT" | "DOCTOR" | "ADMIN")}
                    >
                      <option value="PATIENT" disabled={editingUser.id === currentUserId}>Patient</option>
                      <option value="DOCTOR" disabled={editingUser.id === currentUserId}>Doctor</option>
                      <option value="ADMIN">Administrator</option>
                    </select>
                  </label>
                  <label className="adm-field">
                    <span className="adm-drawer-label">Age</span>
                    <input type="number" min="1" max="120" step="1" value={editAge} onChange={(event) => setEditAge(event.target.value)} />
                  </label>
                  <label className="adm-field">
                    <span className="adm-drawer-label">Phone</span>
                    <input type="tel" maxLength={40} value={editPhone} onChange={(event) => setEditPhone(event.target.value)} />
                  </label>
                  <label className="adm-field">
                    <span className="adm-drawer-label">Conditions (comma separated)</span>
                    <input maxLength={1000} value={editConditions} onChange={(event) => setEditConditions(event.target.value)} placeholder="e.g. DIABETES, HYPERTENSION" />
                  </label>
                  <div className="adm-info-box">
                    <ShieldCheck size={17} style={{ color: "var(--nx-accent)", flexShrink: 0, marginTop: 1 }} />
                    <span>Role permissions update immediately; a user may need to refresh or sign in again to see the new portal. Passwords and sign-in credentials are not changed here.</span>
                  </div>
                </div>
                <div className="adm-drawer-foot">
                  <button type="button" className="adm-btn outline" disabled={editSubmitting} onClick={() => setEditingUser(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="adm-btn primary" disabled={!editName.trim() || !isEditEmailValid || !isEditAgeValid || editSubmitting}>
                    <Check size={15} /> {editSubmitting ? "Saving…" : "Save profile"}
                  </button>
                </div>
              </form>
            </GlassSurface>
          </aside>
        </div>
      )}

      {deletingUser && (
        <div className="adm-drawer-backdrop" onClick={(event) => {
          if (event.target === event.currentTarget && !deleteSubmitting) setDeletingUser(null);
        }}>
          <section className="adm-drawer" role="alertdialog" aria-modal="true" aria-labelledby="delete-user-title" style={{ height: "auto", maxHeight: "90vh", margin: "auto", borderRadius: 10 }}>
            <div className="adm-drawer-head">
              <span className="adm-kpi-icon" style={{ color: "var(--nx-sos)" }}><Trash2 size={17} /></span>
              <div>
                <h2 id="delete-user-title">Delete user account?</h2>
                <p>This permanently removes {deletingUser.name} ({deletingUser.email}) from the local and Supabase user directories.</p>
              </div>
              <button type="button" className="adm-drawer-close" aria-label="Close confirmation" disabled={deleteSubmitting} onClick={() => setDeletingUser(null)}><X size={16} /></button>
            </div>
            <div className="adm-drawer-body">
              <div className="adm-info-box"><AlertCircle size={17} style={{ color: "var(--nx-sos)", flexShrink: 0 }} /><span>Account deletion cannot be undone. Accounts with linked records are protected; deactivate those accounts instead.</span></div>
            </div>
            <div className="adm-drawer-foot">
              <button type="button" className="adm-btn outline" disabled={deleteSubmitting} onClick={() => setDeletingUser(null)}>Cancel</button>
              <button type="button" className="adm-btn danger-outline" disabled={deleteSubmitting} onClick={handleDeleteUser}><Trash2 size={14} /> {deleteSubmitting ? "Deleting…" : "Delete account"}</button>
            </div>
          </section>
        </div>
      )}

      {drawerOpen && (
        <div
          className="adm-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside
            className="adm-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="provision-drawer-title"
          >
            <GlassSurface blur={14} backgroundOpacity={0.96} borderRadius={0} width="100%" height="100%">
              <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%" }}>
                <div className="adm-drawer-head">
              <span className="adm-kpi-icon mint">
                <Plus size={18} />
              </span>
              <div>
                <h2 id="provision-drawer-title">Provision staff account</h2>
                <p>
                  The staff member signs in with this exact email using the configured Firebase
                  link or Google sign-in.
                </p>
              </div>
              <button
                type="button"
                className="adm-drawer-close"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleProvision} style={{ display: "contents" }}>
              <div className="adm-drawer-body">
                <div>
                  <span className="adm-drawer-label">Portal role</span>
                  <div className="adm-role-cards">
                    <button
                      type="button"
                      className={`adm-role-card ${staffRole === "DOCTOR" ? "active" : ""}`}
                      onClick={() => setStaffRole("DOCTOR")}
                    >
                      <span className="adm-kpi-icon blue">
                        <Stethoscope size={17} />
                      </span>
                      <strong>Doctor</strong>
                      <small>Reviews AI answers and reads dossiers of assigned patients.</small>
                    </button>

                    <button
                      type="button"
                      className={`adm-role-card ${staffRole === "ADMIN" ? "active" : ""}`}
                      onClick={() => setStaffRole("ADMIN")}
                    >
                      <span className="adm-kpi-icon purple">
                        <KeyRound size={17} />
                      </span>
                      <strong>Administrator</strong>
                      <small>Manages accounts, care teams and platform settings.</small>
                    </button>
                  </div>
                </div>

                <label className="adm-field">
                  <span className="adm-drawer-label">Staff name</span>
                  <input
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Dr. Ananya Rao"
                    required
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-drawer-label">Work email</span>
                  <input
                    type="email"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    placeholder="name@nutronics.org"
                    aria-invalid={showEmailError}
                    required
                  />
                  {showEmailError && (
                    <small style={{ color: "var(--nx-sos)", fontSize: 11.5, marginTop: 4, display: "block" }}>
                      Enter a valid work email address.
                    </small>
                  )}
                </label>

                <div className="adm-info-box">
                  <MailCheck size={17} style={{ color: "var(--nx-accent)", flexShrink: 0, marginTop: 1 }} />
                  <span>
                    The account is created as <b>active</b>. Assign patients from the People table
                    once they’re provisioned.
                  </span>
                </div>
              </div>

              <div className="adm-drawer-foot">
                <button
                  type="button"
                  className="adm-btn outline"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="adm-btn primary"
                  disabled={!staffName.trim() || !isEmailValid || submitting}
                >
                  <Check size={15} />
                  {staffRole === "DOCTOR" ? "Provision doctor" : "Provision administrator"}
                </button>
              </div>
            </form>
              </div>
            </GlassSurface>
          </aside>
        </div>
      )}
    </div>
  );
}
