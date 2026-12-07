import { useState, useId, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Moon,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  Users,
} from 'lucide-react';
import { GoogleAuthButton } from './GoogleAuthButton';
import { firebaseAuthEnabled } from '../auth/firebaseAuth';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../demoAccounts';
import { BrandLockup, NutronicsMark } from './BrandMark';
import { useTheme } from '../hooks/useTheme';
import {
  AnimatedContent,
  AuroraBackground,
  BlurText,
  ClickSpark,
  Magnet,
} from '@/components/motion';

interface AuthPageProps {
  login: (email: string, password?: string, portalRole?: 'DOCTOR' | 'ADMIN') => Promise<void>;
  register: (payload: any) => Promise<void>;
  loginWithGoogle: (credential: string, portalRole?: 'DOCTOR' | 'ADMIN', privacyConsent?: boolean) => Promise<void>;
  requestOtp: (email: string, portalRole: 'DOCTOR' | 'ADMIN') => Promise<void>;
  loginWithOtp: (email: string, code: string, portalRole: 'DOCTOR' | 'ADMIN') => Promise<void>;
  portalRole?: 'DOCTOR' | 'ADMIN';
  initialTab?: 'signin' | 'register';
  disclaimer: string;
}

export function AuthPage({
  login,
  register,
  loginWithGoogle,
  requestOtp,
  loginWithOtp,
  portalRole,
  initialTab = 'signin',
  disclaimer,
}: AuthPageProps) {
  const [tab, setTab] = useState<'signin' | 'register'>(initialTab);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password');
  const [otpSent, setOtpSent] = useState(false);
  const [notice, setNotice] = useState('');
  const [emailLinkCode, setEmailLinkCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'signIn' ? params.get('oobCode') || '' : '';
  });
  const completingLink = useRef(false);
  const { theme, toggleTheme } = useTheme();

  const pendingStaffEmailKey = portalRole ? `nutronics_pending_staff_email_${portalRole}` : null;

  const [email, setEmail] = useState(() =>
    pendingStaffEmailKey ? localStorage.getItem(pendingStaffEmailKey) || '' : ''
  );
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('45');
  const [conditions, setConditions] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(false);

  const showDemo = import.meta.env.DEV && import.meta.env.VITE_SHOW_DEMO === 'true';
  const showGoogle = Boolean(
    import.meta.env.VITE_FIREBASE_GOOGLE_CLIENT_ID ||
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    firebaseAuthEnabled
  );

  const passwordHelpId = useId();

  const getPasswordStrength = (pwd: string) => {
    if (!pwd) return null;
    if (pwd.length < 8) return { label: 'Too short (min 8 characters)', color: 'var(--nx-sos)', pct: 25 };
    const hasNum = /\d/.test(pwd);
    const hasLetter = /[a-zA-Z]/.test(pwd);
    if (hasNum && hasLetter && pwd.length >= 10) {
      return { label: 'Strong password', color: 'var(--nx-success)', pct: 100 };
    }
    if (hasNum && hasLetter) {
      return { label: 'Good password', color: 'var(--nx-accent)', pct: 70 };
    }
    return { label: 'Include both letters and numbers for a stronger password', color: 'var(--nx-warning)', pct: 45 };
  };

  const strength = tab === 'register' ? getPasswordStrength(password) : null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password, portalRole);
    } catch (err: any) {
      setError(err.message || 'Email or password is incorrect');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestOtp = async () => {
    if (!portalRole) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (pendingStaffEmailKey) {
        localStorage.setItem(pendingStaffEmailKey, email.trim().toLowerCase());
      }
      await requestOtp(email.trim(), portalRole);
      setOtpSent(true);
      setNotice(firebaseAuthEnabled
        ? 'If an eligible account exists, a sign-in link has been sent. Open it in this browser to finish signing in.'
        : 'If an eligible account exists, a sign-in code has been sent.');
    } catch (err: any) {
      setError(err.message || 'Could not send a sign-in code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portalRole || !emailLinkCode) return;
    setError('');
    setSubmitting(true);
    try {
      await loginWithOtp(email.trim(), emailLinkCode, portalRole);
      window.history.replaceState({}, document.title, window.location.pathname);
      setEmailLinkCode('');
      if (pendingStaffEmailKey) {
        localStorage.removeItem(pendingStaffEmailKey);
      }
    } catch (err: any) {
      setError(err.message || 'The code is invalid or expired.');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (
      !firebaseAuthEnabled || !portalRole || !emailLinkCode || !email.trim() ||
      !pendingStaffEmailKey ||
      email.trim().toLowerCase() !== localStorage.getItem(pendingStaffEmailKey) ||
      completingLink.current
    ) return;

    completingLink.current = true;
    setAuthMethod('otp');
    setError('');
    setSubmitting(true);
    void loginWithOtp(email.trim(), emailLinkCode, portalRole)
      .then(() => {
        window.history.replaceState({}, document.title, window.location.pathname);
        if (pendingStaffEmailKey) {
          localStorage.removeItem(pendingStaffEmailKey);
        }
        setEmailLinkCode('');
      })
      .catch((err: any) => setError(err.message || 'The sign-in link is invalid or expired.'))
      .finally(() => {
        setSubmitting(false);
        completingLink.current = false;
      });
  }, [email, emailLinkCode, loginWithOtp, pendingStaffEmailKey, portalRole]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long');
      return;
    }
    setSubmitting(true);
    try {
      const conds = conditions
        .split(',')
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean);

      await register({
        name: name.trim(),
        email: email.trim(),
        password,
        age: Number(age) || 30,
        conditions: conds,
        privacyConsent,
      });
    } catch (err: any) {
      setError(err.message || 'Unable to register. Please check your details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (credential: string) => {
    setError('');
    setSubmitting(true);
    try {
      if (!portalRole && !privacyConsent) { setError('Please accept the privacy notice before continuing.'); return; }
      await loginWithGoogle(credential, portalRole, privacyConsent);
    } catch (err: any) {
      setError(err.message || 'Google sign-in could not be completed');
    } finally {
      setSubmitting(false);
    }
  };

  const roleMood = portalRole === 'DOCTOR'
    ? {
        className: 'is-doctor',
        eyebrow: 'CLINICAL WORKSPACE',
        heading: 'Precision oversight for every patient in your panel.',
        copy: 'Review flagged AI nutrition answers, track sodium and glucose targets, and respond to SOS notices from one calm clinical desk.',
        icon: Stethoscope,
        bullets: [
          'Pending AI review queue with condition safety context',
          'Weekly adherence & metabolic trend sparklines',
          'Editable condition thresholds & banned-food tags',
        ],
      }
    : portalRole === 'ADMIN'
      ? {
          className: 'is-admin',
          eyebrow: 'PLATFORM GOVERNANCE',
          heading: 'Control-room visibility across care teams and AI rules.',
          copy: 'Provision doctor and administrator seats, monitor AI auto-verification rates, and inspect live audit trails.',
          icon: Users,
          bullets: [
            'Role provisioning & doctor-patient assignment',
            'AI guidance engine & maintenance banner controls',
            'Filterable audit log & deletion request queue',
          ],
        }
      : {
          className: 'is-patient',
          eyebrow: 'PATIENT CARE SPACE',
          heading: 'Your everyday meals, medicines, and lab story in one place.',
          copy: 'Personalized Indian nutrition guidance, gentle daily schedules, and doctor-reviewed AI answers designed for comfort and clarity.',
          icon: Sparkles,
          bullets: [
            'Indian food plans with macro & sodium clarity',
            'A / A+ / A++ text size & dark mode support',
            'Always-reachable SOS recording & 30-day record undo',
          ],
        };

  return (
    <div className={`landing auth-view nx-auth-shell ${roleMood.className}`}>
      <AuroraBackground opacity={0.22} />
      <header className="landing-nav nx-landing-nav">
        <div className="nx-landing-nav-inner">
          <Link className="brand" to="/">
            <BrandLockup subtitle="ATELIER CLINICAL" />
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="icon-button nx-theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <Link to="/" className="text-button">
              Back to home
            </Link>
          </div>
        </div>
      </header>

      <div className="nx-auth-split">
        <aside className={`nx-auth-aside ${roleMood.className}`}>
          <AuroraBackground opacity={0.26} />
          <div className="nx-auth-aside-top relative z-10">
            <span className="nx-auth-role-pill">
              <roleMood.icon size={15} aria-hidden="true" />
              {roleMood.eyebrow}
            </span>
            <BlurText as="h2" text={roleMood.heading} className="m-0 font-inherit" />
            <p>{roleMood.copy}</p>
          </div>

          <ul className="nx-auth-aside-list relative z-10">
            {roleMood.bullets.map((b) => (
              <li key={b}>
                <Check size={16} aria-hidden="true" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <div className="nx-auth-aside-footer relative z-10">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>WCAG 2.2 AA · Explicit consent · Role-isolated sessions</span>
          </div>
        </aside>

        <main className="auth-card nx-auth-card">
          <AnimatedContent direction="vertical" distance={10} duration={0.25}>
          <span className="card-icon">
            <NutronicsMark size={44} />
          </span>
          <div className="eyebrow">
            {portalRole ? `${portalRole} PORTAL` : tab === 'signin' ? 'WELCOME BACK' : 'GET STARTED'}
          </div>
          <h1>
            {portalRole
              ? portalRole === 'DOCTOR' ? 'Doctor sign in' : 'Administrator sign in'
              : tab === 'signin'
              ? 'Sign in to your care space'
              : 'Create your patient account'}
          </h1>
          <p>
            {portalRole
              ? firebaseAuthEnabled
                ? 'Use your provisioned staff account. Sign in with a password, email link, or Google.'
                : 'Use your provisioned staff account. Choose a password, email code, or Google sign-in.'
              : tab === 'signin'
              ? 'Sign in with your email, password, or Google account.'
              : 'Personalized nutrition and care support, set up around you.'}
          </p>

          {!portalRole && (
            <div className="auth-tabs">
              <button
                type="button"
                className={tab === 'signin' ? 'active' : ''}
                onClick={() => {
                  setTab('signin');
                  setError('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={tab === 'register' ? 'active' : ''}
                onClick={() => {
                  setTab('register');
                  setError('');
                }}
              >
                Create Account
              </button>
            </div>
          )}

          {portalRole && (
            <div className="auth-tabs" role="tablist" aria-label="Staff sign-in method">
              <button type="button" className={authMethod === 'password' ? 'active' : ''} onClick={() => { setAuthMethod('password'); setError(''); setNotice(''); }}>
                Password
              </button>
              <button type="button" className={authMethod === 'otp' ? 'active' : ''} onClick={() => { setAuthMethod('otp'); setError(''); setNotice(''); }}>
                {firebaseAuthEnabled ? 'Email link' : 'Email code'}
              </button>
            </div>
          )}

          {notice && <div className="auth-notice" role="status">{notice}</div>}
          {error && (
            <div className="auth-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {tab === 'signin' && authMethod === 'password' && (
            <form onSubmit={handleSignIn}>
              <label>
                Email address
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>

              <label>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Password</span>
                  <Link
                    to="/auth/forgot-password"
                    style={{ fontSize: '12.5px', color: 'var(--nx-accent)', fontWeight: 600 }}
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <ClickSpark>
                <Magnet className="w-full" innerClassName="w-full">
                  <button className="button primary" disabled={submitting} style={{ width: '100%' }}>
                    {submitting ? 'Signing in…' : 'Sign in'} <ArrowRight size={16} />
                  </button>
                </Magnet>
              </ClickSpark>
            </form>
          )}

          {portalRole && authMethod === 'otp' && (
            <form onSubmit={handleVerifyOtp}>
              <label>
                Work email
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@work.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setOtpSent(false); setNotice(''); }}
                />
              </label>
              {!firebaseAuthEnabled && otpSent && (
                <label>
                  6-digit sign-in code
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={emailLinkCode}
                    onChange={(e) => setEmailLinkCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </label>
              )}
              {firebaseAuthEnabled && emailLinkCode && (
                <div className="auth-notice" role="status">
                  Opened a sign-in link. {pendingStaffEmailKey && email.trim().toLowerCase() === localStorage.getItem(pendingStaffEmailKey)
                    ? 'Completing sign-in…'
                    : 'Enter the same email address that received the link, then continue.'}
                </div>
              )}
              {!otpSent && !emailLinkCode ? (
                <button type="button" className="button primary" disabled={submitting || !email.trim()} onClick={() => void handleRequestOtp()} style={{ width: '100%' }}>
                  {submitting ? (firebaseAuthEnabled ? 'Sending link…' : 'Sending code…') : (firebaseAuthEnabled ? 'Send sign-in link' : 'Send sign-in code')} <ArrowRight size={16} />
                </button>
              ) : (!firebaseAuthEnabled && otpSent) ? (
                <>
                  <button className="button primary" disabled={submitting || emailLinkCode.length !== 6} style={{ width: '100%' }}>
                    {submitting ? 'Verifying…' : 'Verify and sign in'} <ArrowRight size={16} />
                  </button>
                  <button type="button" className="text-button" disabled={submitting} onClick={() => void handleRequestOtp()}>
                    Send a new code
                  </button>
                </>
              ) : firebaseAuthEnabled && emailLinkCode ? (
                <button className="button primary" disabled={submitting || !email.trim()} style={{ width: '100%' }}>
                  {submitting ? 'Verifying link…' : 'Complete sign-in'} <ArrowRight size={16} />
                </button>
              ) : firebaseAuthEnabled && otpSent ? (
                <button type="button" className="button primary" disabled={submitting || !email.trim()} onClick={() => void handleRequestOtp()} style={{ width: '100%' }}>
                  {submitting ? 'Sending link…' : 'Send a new sign-in link'} <ArrowRight size={16} />
                </button>
              ) : null}
            </form>
          )}

          {!portalRole && tab === 'register' && (
            <form onSubmit={handleRegister}>
              <label>
                Full name
                <input
                  required
                  minLength={2}
                  autoComplete="name"
                  placeholder="Your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label>
                Email address
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>

              <label>
                Password
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-describedby={passwordHelpId}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {strength && (
                  <div className="nx-strength-wrap">
                    <div className="nx-strength-track" aria-hidden="true">
                      <div className="nx-strength-fill" style={{ width: `${strength.pct}%`, background: strength.color }} />
                    </div>
                    <span id={passwordHelpId} className="password-hint" style={{ color: strength.color }}>
                      {strength.label}
                    </span>
                  </div>
                )}
              </label>

              <label>
                Age
                <input
                  type="number"
                  min={18}
                  max={120}
                  required
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                />
              </label>

              <label>
                Health conditions (optional, comma-separated)
                <input
                  placeholder="e.g. Diabetes, Hypertension"
                  value={conditions}
                  onChange={(e) => setConditions(e.target.value)}
                />
              </label>

              <label className="nx-consent-check">
                <input type="checkbox" required checked={privacyConsent} onChange={(e) => setPrivacyConsent(e.target.checked)} />
                <span>I understand this is a demonstration, not a medical service. Health details and uploaded record metadata are stored by Nutronics on its hosted backend. I will not enter real patient data. I can export my data in Profile or request account deletion.</span>
              </label>

              <ClickSpark>
                <Magnet className="w-full" innerClassName="w-full">
                  <button className="button primary" disabled={submitting} style={{ width: '100%' }}>
                    {submitting ? 'Creating account…' : 'Create patient account'}{' '}
                    <ArrowRight size={16} />
                  </button>
                </Magnet>
              </ClickSpark>
            </form>
          )}

          {showGoogle && tab === 'signin' && (
            <>
              {!portalRole && (
                <label className="nx-consent-check" style={{ marginTop: 14, marginBottom: 12 }}>
                  <input type="checkbox" checked={privacyConsent} onChange={e => setPrivacyConsent(e.target.checked)} />
                  <span>I understand this demo stores account and health information on its hosted backend; I will not enter real patient data.</span>
                </label>
              )}
              <div className="auth-divider">or continue with</div>
              <GoogleAuthButton
                onBeforeSignIn={() => {
                  if (!portalRole && !privacyConsent) {
                    setError('Please accept the privacy notice before continuing.');
                    return false;
                  }
                  setError('');
                  return true;
                }}
                onSuccess={handleGoogleSuccess}
                onError={(errMsg) => setError(errMsg || 'Google sign-in could not be completed')}
                disabled={submitting}
              />
            </>
          )}

          {!portalRole && showDemo && (
            <div className="auth-demos">
              <b>Quick demo access</b>
              <button
                type="button"
                onClick={() => login(DEMO_ACCOUNTS.patient, DEMO_PASSWORD)}
              >
                Patient demo
              </button>
              <button
                type="button"
                onClick={() => login(DEMO_ACCOUNTS.doctor, DEMO_PASSWORD)}
              >
                Doctor demo
              </button>
              <button
                type="button"
                onClick={() => login(DEMO_ACCOUNTS.admin, DEMO_PASSWORD)}
              >
                Admin demo
              </button>
            </div>
          )}

          <p className="disclaimer">{disclaimer}</p>
          </AnimatedContent>
        </main>
      </div>
    </div>
  );
}
