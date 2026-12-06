import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, AlertCircle, Moon, Sun } from 'lucide-react';
import { api } from '../api';
import { BrandLockup, NutronicsMark } from './BrandMark';
import { useTheme } from '../hooks/useTheme';
import { AnimatedContent, AuroraBackground, BlurText, ClickSpark, Magnet } from '@/components/motion';

export function ForgotPasswordPage({ disclaimer }: { disclaimer: string }) {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { theme, toggleTheme } = useTheme();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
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
        <div className="eyebrow">RECOVERY</div>
        <BlurText as="h1" text="Reset your password" className="justify-center" />
        <p>
          Enter the email associated with your account, and we will send you instructions
          to reset your password.
        </p>

        {error && (
          <div className="auth-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {submitted ? (
          <div>
            <div className="auth-success" style={{ margin: '20px 0' }}>
              <CheckCircle2 size={18} />
              <span>
                If an account exists with that email address, a password reset link has been
                sent. The link expires in 30 minutes.
              </span>
            </div>
            <Link
              to="/auth"
              className="button primary"
              style={{ width: '100%', marginTop: '12px' }}
            >
              Return to Sign In <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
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

            <ClickSpark>
              <Magnet className="w-full" innerClassName="w-full">
                <button
                  className="button primary"
                  disabled={loading}
                  style={{ width: '100%', marginTop: '8px' }}
                >
                  {loading ? 'Sending link…' : 'Send reset link'} <ArrowRight size={16} />
                </button>
              </Magnet>
            </ClickSpark>
          </form>
        )}

        <div style={{ textAlign: 'center', marginTop: '16px' }}>
          <Link to="/auth" className="inline-link">
            Remembered your password? Sign in
          </Link>
        </div>

        <p className="disclaimer">{disclaimer}</p>
        </AnimatedContent>
      </main>
    </div>
  );
}
