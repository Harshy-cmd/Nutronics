import type { SVGProps } from "react";

export interface DoctorIconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function SvgBase({
  size = 18,
  children,
  ...rest
}: DoctorIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function HomeIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-5.5a1.5 1.5 0 0 1 3 0V21H18a1 1 0 0 0 1-1V9.5" />
    </SvgBase>
  );
}

export function ShieldIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 3 4.5 6v5.5c0 4.8 3.2 8.9 7.5 10.2 4.3-1.3 7.5-5.4 7.5-10.2V6L12 3Z" />
      <path d="m9 12.2 2 2 4-4.2" />
    </SvgBase>
  );
}

export function BookIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11v17H4.5A2.5 2.5 0 0 0 2 22V5.5Z" />
      <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13v17h6.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
    </SvgBase>
  );
}

export function BellIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M6.5 9.5a5.5 5.5 0 1 1 11 0c0 5.5 2 7 2 7H4.5s2-1.5 2-7Z" />
      <path d="M10 19.5a2 2 0 0 0 4 0" />
    </SvgBase>
  );
}

export function SearchIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </SvgBase>
  );
}

export function DownloadIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 3v12" />
      <path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
      <path d="M4 17.5v1.5A2 2 0 0 0 6 21h12a2 2 0 0 0 2-2v-1.5" />
    </SvgBase>
  );
}

export function FileIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6" />
      <path d="M9 17h4" />
    </SvgBase>
  );
}

export function AlertIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.3 3.9 2.6 17.3A2 2 0 0 0 4.3 20.3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4" />
      <circle cx="12" cy="16.8" r="0.5" fill="currentColor" />
    </SvgBase>
  );
}

export function ArrowIcon({
  direction = "right",
  ...props
}: DoctorIconProps & { direction?: "right" | "left" | "up" | "down" }) {
  const rotation =
    direction === "left"
      ? "rotate(180 12 12)"
      : direction === "up"
        ? "rotate(-90 12 12)"
        : direction === "down"
          ? "rotate(90 12 12)"
          : undefined;
  return (
    <SvgBase {...props}>
      <g transform={rotation}>
        <path d="M4 12h15" />
        <path d="m13.5 6.5 5.5 5.5-5.5 5.5" />
      </g>
    </SvgBase>
  );
}

export function DropIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 3.2s6 6.5 6 10.8a6 6 0 1 1-12 0c0-4.3 6-10.8 6-10.8Z" />
    </SvgBase>
  );
}

export function HeartIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M19.5 13.5 12 20.5l-7.5-7a4.9 4.9 0 0 1 7-6.8l.5.5.5-.5a4.9 4.9 0 0 1 7 6.8Z" />
    </SvgBase>
  );
}

export function ActivityIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
    </SvgBase>
  );
}

export function KidneyIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10.5 6.5C8.5 4.2 4.5 5.2 4.5 9.5c0 4.4 2.5 8.5 6 8.5 1.8 0 2.5-1.4 2-3-.5-1.3-.5-2.7 0-4 .5-1.6-.2-3.2-2-4.5Z" />
      <path d="M13.5 6.5c2-2.3 6-1.3 6 3 0 4.4-2.5 8.5-6 8.5-1.8 0-2.5-1.4-2-3" />
    </SvgBase>
  );
}

export function PlusIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </SvgBase>
  );
}

export function UsersIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 19.5a6 6 0 0 1 12 0" />
      <path d="M16.5 5.2a3.2 3.2 0 0 1 0 6.1" />
      <path d="M21 19.5a5 5 0 0 0-3.5-4.8" />
    </SvgBase>
  );
}

export function CheckIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </SvgBase>
  );
}

export function CloseIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="m6 6 12 12" />
      <path d="m18 6-12 12" />
    </SvgBase>
  );
}

export function EyeIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </SvgBase>
  );
}

export function LogOutIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M15 16.5 19.5 12 15 7.5" />
      <path d="M19.5 12H9" />
    </SvgBase>
  );
}

export function MenuIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </SvgBase>
  );
}

export function ClockIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </SvgBase>
  );
}

export function RotateCcwIcon(props: DoctorIconProps) {
  return (
    <SvgBase {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </SvgBase>
  );
}

export function ChevronIcon({
  direction = "right",
  ...props
}: DoctorIconProps & { direction?: "right" | "left" | "up" | "down" }) {
  const rotation =
    direction === "left"
      ? "rotate(180 12 12)"
      : direction === "up"
        ? "rotate(-90 12 12)"
        : direction === "down"
          ? "rotate(90 12 12)"
          : undefined;
  return (
    <SvgBase {...props}>
      <g transform={rotation}>
        <path d="m9 6 6 6-6 6" />
      </g>
    </SvgBase>
  );
}

/**
 * Returns the clinical icon paired with a given condition code.
 */
export function ConditionIcon({
  condition,
  ...props
}: DoctorIconProps & { condition: string }) {
  const key = String(condition || "").toUpperCase();
  if (key.includes("DIABETES")) return <DropIcon {...props} />;
  if (key.includes("HYPERTENSION")) return <ActivityIcon {...props} />;
  if (key.includes("CKD") || key.includes("KIDNEY")) return <KidneyIcon {...props} />;
  if (key.includes("HEART")) return <HeartIcon {...props} />;
  return <BookIcon {...props} />;
}
