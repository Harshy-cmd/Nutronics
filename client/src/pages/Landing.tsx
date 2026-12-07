import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { User } from "../types";
import "./landing/landing.css";
import { LandingNavbar } from "./landing/LandingNavbar";
import { LandingHero } from "./landing/LandingHero";
import { LandingFeatures } from "./landing/LandingFeatures";
import { LandingHowItWorks } from "./landing/LandingHowItWorks";
import { LandingWorkspaces } from "./landing/LandingWorkspaces";
import { LandingSafety } from "./landing/LandingSafety";
import { LandingFaq } from "./landing/LandingFaq";
import { LandingFinalCta } from "./landing/LandingFinalCta";
import { LandingFooter } from "./landing/LandingFooter";

export function Landing({
  login,
  user,
}: {
  login: (email: string) => Promise<void>;
  user?: User | null;
}) {
  const navigate = useNavigate();
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    if (user.role === "admin") navigate("/admin/users", { replace: true });
    else if (user.role === "doctor") navigate("/doctor/dashboard", { replace: true });
    else navigate("/patient/home", { replace: true });
  }, [user, navigate]);

  const handleDemoLogin = async (email: string, redirect: string) => {
    setDemoLoading(email);
    try {
      await login(email);
      navigate(redirect, { replace: true });
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="nx-l-page">
      <LandingNavbar />
      <main>
        <LandingHero demoLoading={demoLoading} onDemoLogin={handleDemoLogin} />
        <LandingFeatures />
        <LandingHowItWorks />
        <LandingWorkspaces />
        <LandingSafety />
        <LandingFaq />
        <LandingFinalCta />
      </main>
      <LandingFooter />
    </div>
  );
}
