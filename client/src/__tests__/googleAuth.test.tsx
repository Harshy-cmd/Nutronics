// @vitest-environment happy-dom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { createRoot } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function makeFakeJwt(payload: object): string {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${header}.${body}.fakesig`;
}

describe('Patient Google & Firebase authentication UI', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('hides Google sign-in button when neither Firebase nor Google Client ID env vars are set', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    vi.stubEnv('VITE_FIREBASE_GOOGLE_CLIENT_ID', '');

    const { AuthPage } = await import('../components/AuthPage');
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AuthPage
            login={vi.fn()}
            register={vi.fn()}
            loginWithGoogle={vi.fn()}
            requestOtp={vi.fn()}
            loginWithOtp={vi.fn()}
            disclaimer="Demo disclaimer"
          />
        </MemoryRouter>
      );
    });

    expect(container.textContent).not.toContain('Continue with Google');
    expect(container.querySelector('.auth-divider')).toBeNull();
    act(() => root.unmount());
  });

  it('shows Firebase Google popup button when Firebase keys are configured and enforces privacy consent', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'nutronics-test');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    vi.stubEnv('VITE_FIREBASE_GOOGLE_CLIENT_ID', '');

    const signInWithPopupMock = vi.fn().mockResolvedValue({
      user: { getIdToken: async () => makeFakeJwt({ iss: 'https://securetoken.google.com/nutronics-test' }) },
    });

    vi.doMock('firebase/app', () => ({
      initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
      getApps: vi.fn(() => []),
    }));
    vi.doMock('firebase/auth', () => ({
      getAuth: vi.fn(() => ({})),
      GoogleAuthProvider: class {
        setCustomParameters = vi.fn();
      },
      signInWithPopup: signInWithPopupMock,
    }));

    const { isFirebaseJwtToken } = await import('../auth/firebaseAuth');
    expect(isFirebaseJwtToken(makeFakeJwt({ iss: 'https://securetoken.google.com/nutronics-test' }))).toBe(true);
    expect(isFirebaseJwtToken(makeFakeJwt({ iss: 'https://accounts.google.com' }))).toBe(false);

    const { AuthPage } = await import('../components/AuthPage');
    const loginWithGoogle = vi.fn().mockResolvedValue(undefined);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AuthPage
            login={vi.fn()}
            register={vi.fn()}
            loginWithGoogle={loginWithGoogle}
            requestOtp={vi.fn()}
            loginWithOtp={vi.fn()}
            disclaimer="Demo disclaimer"
          />
        </MemoryRouter>
      );
    });

    const googleBtn = container.querySelector('.google-popup-btn') as HTMLButtonElement | null;
    expect(googleBtn).not.toBeNull();
    expect(googleBtn?.textContent).toContain('Continue with Google');

    // Clicking without accepting privacy checkbox shows an error and does not trigger Firebase popup
    await act(async () => {
      googleBtn?.click();
    });
    expect(container.textContent).toContain('Please accept the privacy notice before continuing.');
    expect(signInWithPopupMock).not.toHaveBeenCalled();

    // Check privacy consent checkbox and click again
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(checkbox.checked).toBe(true);
    await act(async () => {
      googleBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(signInWithPopupMock).toHaveBeenCalledTimes(1);
    expect(loginWithGoogle).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    container.remove();
  });

  it('renders Google GSI wrapper when VITE_FIREBASE_GOOGLE_CLIENT_ID is set', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    vi.stubEnv('VITE_FIREBASE_GOOGLE_CLIENT_ID', '12345.apps.googleusercontent.com');
    (window as any).google = {
      accounts: { id: { initialize: vi.fn(), renderButton: vi.fn() } },
    };

    const { AuthPage } = await import('../components/AuthPage');
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AuthPage
            login={vi.fn()}
            register={vi.fn()}
            loginWithGoogle={vi.fn()}
            requestOtp={vi.fn()}
            loginWithOtp={vi.fn()}
            disclaimer="Demo disclaimer"
          />
        </MemoryRouter>
      );
    });

    expect(container.querySelector('.google-btn-wrapper')).not.toBeNull();
    act(() => root.unmount());
  });
});
