import { Fragment } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export interface BreadcrumbSegment {
  label: string;
  to?: string;
}

/**
 * Single route-to-label map matching the sidebar labels exactly.
 */
export const ROUTE_LABELS: Record<string, string> = {
  "/patient": "Overview",
  "/patient/home": "Overview",
  "/patient/overview": "Overview",
  "/patient/diet": "My diet plan",
  "/patient/reminders": "Reminders",
  "/patient/progress": "My progress",
  "/patient/assistant": "Nutrition assistant",
  "/patient/records": "Health records",
  "/patient/devices": "Connected devices",
  "/patient/profile": "Profile & settings",
  "/patient/settings": "Profile & settings",
  "/doctor": "Overview",
  "/doctor/dashboard": "Overview",
  "/doctor/verification": "Review queue",
  "/doctor/guidelines": "Care guidelines",
  "/admin": "Overview",
  "/admin/dashboard": "Overview",
  "/admin/users": "User management",
  "/admin/config": "System settings",
};

function formatFallbackSegment(segment: string): string {
  if (!segment) return "Overview";
  return segment
    .split(/[-_]/g)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function buildBreadcrumbs(pathname: string, homeTo = "/"): BreadcrumbSegment[] {
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const segments: BreadcrumbSegment[] = [{ label: "Nutronics", to: homeTo }];

  if (cleanPath === "/") {
    return segments;
  }

  // Exact match for top-level portal pages
  if (ROUTE_LABELS[cleanPath]) {
    segments.push({ label: ROUTE_LABELS[cleanPath] });
    return segments;
  }

  // Handle nested doctor patient detail route: /doctor/patients/:id
  if (cleanPath.startsWith("/doctor/patients/")) {
    segments.push({ label: "Overview", to: "/doctor/dashboard" });
    segments.push({ label: "Patient clinical detail" });
    return segments;
  }

  // Handle nested patient or portal routes (e.g. /patient/diet/meal-1)
  const parts = cleanPath.split("/").filter(Boolean);
  if (parts.length >= 2) {
    const baseRoute = `/${parts[0]}/${parts[1]}`;
    const baseLabel = ROUTE_LABELS[baseRoute] || formatFallbackSegment(parts[1]);

    if (parts.length === 2) {
      segments.push({ label: baseLabel });
      return segments;
    }

    segments.push({ label: baseLabel, to: baseRoute });
    for (let i = 2; i < parts.length; i++) {
      const subPath = `/${parts.slice(0, i + 1).join("/")}`;
      const isLast = i === parts.length - 1;
      const subLabel =
        ROUTE_LABELS[subPath] ||
        (parts[1] === "diet" && isLast ? "Meal details" : formatFallbackSegment(parts[i]));
      segments.push(isLast ? { label: subLabel } : { label: subLabel, to: subPath });
    }
    return segments;
  }

  segments.push({ label: formatFallbackSegment(parts[parts.length - 1] || "") });
  return segments;
}

export function Breadcrumbs({ homeTo = "/" }: { homeTo?: string }) {
  const { pathname } = useLocation();
  const trail = buildBreadcrumbs(pathname, homeTo);
  const collapseMiddle = trail.length > 3;

  return (
    <nav aria-label="Breadcrumb" className="crumb-nav">
      <ol className="crumb">
        {trail.map((item, idx) => {
          const isLast = idx === trail.length - 1;
          const isMiddle = idx > 0 && idx < trail.length - 1;
          return (
            <Fragment key={`${item.label}-${idx}`}>
              {idx > 0 && (
                <li className={`crumb-sep ${collapseMiddle && isMiddle ? "crumb-hide-mobile" : ""}`} aria-hidden="true">
                  <ChevronRight size={14} />
                </li>
              )}
              <li className={`crumb-item ${collapseMiddle && isMiddle ? "crumb-hide-mobile" : ""}`}>
                {item.to && !isLast ? (
                  <Link to={item.to} className="crumb-link">
                    {item.label}
                  </Link>
                ) : (
                  <span className="crumb-current" aria-current={isLast ? "page" : undefined}>
                    {item.label}
                  </span>
                )}
              </li>
              {collapseMiddle && idx === 0 && (
                <>
                  <li className="crumb-sep crumb-mobile-ellipsis" aria-hidden="true">
                    <ChevronRight size={14} />
                  </li>
                  <li className="crumb-item crumb-mobile-ellipsis" aria-hidden="true">
                    <span className="crumb-ellipsis">…</span>
                  </li>
                </>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
