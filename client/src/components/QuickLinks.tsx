import { Link } from "react-router-dom";
import { Utensils, Clock, FileText, Sparkles, ArrowRight } from "lucide-react";

export function QuickLinks() {
  return (
    <div className="quick-links">
      {[
        { url: "/patient/diet", icon: Utensils, label: "Your diet plan", code: "01" },
        { url: "/patient/reminders", icon: Clock, label: "Set a reminder", code: "02" },
        { url: "/patient/records", icon: FileText, label: "Health records", code: "03" },
        { url: "/patient/assistant", icon: Sparkles, label: "Ask Nutronics", code: "04" },
      ].map((x) => (
        <Link to={x.url} className="quick-link" key={x.url}>
          <span className="nx-ql-icon">
            <x.icon size={18} aria-hidden="true" />
          </span>
          <span className="nx-ql-copy">
            <small className="nx-mono-idx">{x.code}</small>
            <span>{x.label}</span>
          </span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}
