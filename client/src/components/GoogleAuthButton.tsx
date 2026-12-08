import { useEffect, useRef, useState } from 'react';
import {
  googleIdentityClientId,
  googleSignInProvider,
  signInWithFirebaseGooglePopup,
} from '../auth/firebaseAuth';

interface GoogleAuthButtonProps {
  onSuccess: (credential: string) => void;
  onError: (message?: string) => void;
  onBeforeSignIn?: () => boolean;
  disabled?: boolean;
}

declare global {
  interface Window {
    google?: any;
  }
}

export function GoogleAuthButton({ onSuccess, onError, onBeforeSignIn, disabled }: GoogleAuthButtonProps) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [popupPending, setPopupPending] = useState(false);
  const clientId = googleIdentityClientId;

  useEffect(() => {
    if (googleSignInProvider !== 'gis' || !clientId) {
      return;
    }

    const renderButton = () => {
      if (window.google?.accounts?.id && buttonRef.current) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response: any) => {
            if (response.credential) {
              onSuccess(response.credential);
            } else {
              onError();
            }
          },
        });

        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'large',
          width: '100%',
          text: 'continue_with',
          shape: 'rectangular',
        });
      }
    };

    if (window.google?.accounts?.id) {
      renderButton();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = renderButton;
      document.head.appendChild(script);
    }
  }, [clientId, onSuccess, onError]);

  const handleFirebasePopup = async () => {
    if (disabled || popupPending) return;
    if (onBeforeSignIn && !onBeforeSignIn()) return;
    setPopupPending(true);
    try {
      const token = await signInWithFirebaseGooglePopup();
      onSuccess(token);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : undefined);
    } finally {
      setPopupPending(false);
    }
  };

  if (googleSignInProvider === 'gis' && clientId) {
    return (
      <div
        ref={buttonRef}
        className="google-btn-wrapper"
        style={{ minHeight: '40px', display: 'flex', justifyContent: 'center', width: '100%' }}
      />
    );
  }

  if (googleSignInProvider === 'firebase') {
    return (
      <button
        type="button"
        className="google-popup-btn"
        onClick={handleFirebasePopup}
        disabled={disabled || popupPending}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.71v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.61Z" />
          <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.8.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
          <path fill="#FBBC05" d="M3.96 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z" />
          <path fill="#EA4335" d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
        </svg>
        <span>{popupPending ? 'Connecting to Google…' : 'Continue with Google'}</span>
      </button>
    );
  }

  return null;
}
