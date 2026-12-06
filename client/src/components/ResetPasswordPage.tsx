import { useState, useId } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, AlertCircle, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { api } from '../api';
import { BrandLockup, NutronicsMark } from './BrandMark';
import { useTheme } from '../hooks/useTheme';
import { AnimatedContent, AuroraBackground, BlurText, ClickSpark, Magnet } from '@/components/motion';

export function ResetPasswordPage({ disclaimer }: { disclaimer: string }) {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const { theme, toggleTheme } = useTheme();

  const passwordHelpId = useId();

  const getPasswordStrength = (pwd: string) => {
    if (!pwd) return null;
    if (pwd.length < 8) return { label: 'Must be at least 8 characters', color: 'var(--nx-sos)', pct: 25 };
    const hasNum = /\d/.test(pwd);
    const hasLetter = /[a-zA-Z]/.test(pwd);
    if (hasNum && hasLetter && pwd.length >= 10) {
      return { label: 'Strong password', color: 'var(--nx-success)', pct: 100 };
    }
    if (hasNum && hasLetter) {
      return { label: 'Good password', color: 'var(--nx-accent)', pct: 70 };
    }
    return { label: 'Include numbers and letters for a stronger password', color: 'var(--nx-warning)', pct: 45 };
  };

  const strength = getPasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Password reset token is missing from the URL.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please verify.');
      return;
    }

    setLoading(true);
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setSuccess(true);
    } catch (err: any) {
      setError(
        err.message ||
          'Invalid or expired password reset link. Please request a new one.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="landing auth-view nx-auth-shell">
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
            <Link to="/auth" className="text-button">
              <ArrowLeft size={16} /> Back to Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="auth-card nx-auth-card nx-auth-single">
        <AnimatedContent direction="vertical" distance={10} duration={0.25}>
        <span className="card-icon">
          <NutronicsMark size={44} />
        </span>
        <div className="eyebrow">NEW PASSWORD</div>
        <BlurText as="h1" text="Create a new password" className="justify-center" />
        <p>Choose a secure password of at least 8 characters for your account.</p>

        {error && (
          <div className="auth-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {success ? (
          <div>
            <div className="auth-success" style={{ margin: '20px 0' }}>
              <CheckCircle2 size={18} />
              <span>
                Your password has been reset successfully. You can now sign in with your
                new credentials.
              </span>
            </div>
            <Link
              to="/auth"
              className="button primary"
              style={{ width: '100%', marginTop: '12px' }}
            >
              Sign In Now <ArrowRight size={16} />
            </Link>
          </div>
        ) : !token ? (
          <div>
            <div className="auth-error" style={{ margin: '20px 0' }}>
              <AlertCircle size={18} />
              <span>
                This reset link is incomplete or missing a valid token. Please request a
                new password reset link.
              </span>
            </div>
            <Link
              to="/auth/forgot-password"
              className="button primary"
              style={{ width: '100%', marginTop: '12px' }}
            >
              Request New Link <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <label>
              New password
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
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
              Confirm new password
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </label>

            <ClickSpark>
              <Magnet className="w-full" innerClassName="w-full">
                <button
                  className="button primary"
                  disabled={loading}
                  style={{ width: '100%', marginTop: '8px' }}
                >
                  {loading ? 'Updating password…' : 'Reset password'}{' '}
                  <ArrowRight size={16} />
                </button>
              </Magnet>
            </ClickSpark>
          </form>
        )}

        <p className="disclaimer">{disclaimer}</p>
        </AnimatedContent>
      </main>
    </div>
  );
}
