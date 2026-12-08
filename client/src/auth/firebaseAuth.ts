import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
const authDomain =
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || (projectId ? `${projectId}.firebaseapp.com` : '');
const googleClientId =
  import.meta.env.VITE_FIREBASE_GOOGLE_CLIENT_ID?.trim() ||
  import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ||
  '';
const requestedGoogleMode = import.meta.env.VITE_GOOGLE_AUTH_MODE?.trim().toLowerCase() || 'auto';

export const firebaseAuthEnabled = Boolean(apiKey && projectId);
// Prefer Firebase Auth by default. It avoids coupling local/fork origins to a
// single Google OAuth web client. GIS remains available when explicitly chosen.
export const googleSignInProvider =
  requestedGoogleMode === 'firebase'
    ? (firebaseAuthEnabled ? 'firebase' : null)
    : requestedGoogleMode === 'gis'
      ? (googleClientId ? 'gis' : null)
      : import.meta.env.DEV && firebaseAuthEnabled
        ? 'firebase'
        : googleClientId
          ? 'gis'
          : firebaseAuthEnabled
            ? 'firebase'
            : null;
export const googleSignInEnabled = Boolean(googleSignInProvider);
export const googleIdentityClientId = googleClientId;

let cachedFirebaseApp: FirebaseApp | null = null;

function getFirebaseApp(): FirebaseApp {
  if (!apiKey || !projectId) {
    throw new Error('Firebase sign-in is not configured for this deployment.');
  }
  if (cachedFirebaseApp) return cachedFirebaseApp;
  const existing = getApps();
  cachedFirebaseApp = existing.length
    ? existing[0]
    : initializeApp({ apiKey, authDomain, projectId });
  return cachedFirebaseApp;
}

export function isFirebaseJwtToken(token: string): boolean {
  if (!projectId) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { iss?: unknown };
    return payload.iss === `https://securetoken.google.com/${projectId}`;
  } catch {
    return false;
  }
}

export async function signInWithFirebaseGooglePopup(): Promise<string> {
  const auth = getAuth(getFirebaseApp());
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const credential = await signInWithPopup(auth, provider);
    return await credential.user.getIdToken();
  } catch (err: unknown) {
    const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in window was closed before completing sign-in.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Pop-up was blocked by the browser. Please allow pop-ups and try again.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('This domain is not authorized in Firebase Authentication settings.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Enable Google sign-in in Firebase Authentication settings, then try again.');
    }
    if (code === 'auth/invalid-api-key') {
      throw new Error('Firebase API key is invalid. Check the VITE_FIREBASE_API_KEY setting.');
    }
    throw new Error('Firebase could not complete Google sign-in.');
  }
}

type FirebaseAuthResponse = {
  idToken?: string;
  error?: { message?: string };
};

async function firebaseRequest<T extends FirebaseAuthResponse>(method: string, body: object): Promise<T> {
  if (!apiKey) throw new Error('Firebase sign-in is not configured for this deployment.');
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as T;
  if (!response.ok) {
    const code = result.error?.message || '';
    if (code.includes('OPERATION_NOT_ALLOWED')) {
      throw new Error('Enable this sign-in method in Firebase Authentication settings, then try again.');
    }
    if (code.includes('API_KEY_INVALID')) {
      throw new Error('Firebase API key is invalid. Check the VITE_FIREBASE_API_KEY deployment setting.');
    }
    if (code.includes('INVALID_OOB_CODE') || code.includes('EXPIRED_OOB_CODE')) {
      throw new Error('This sign-in link is invalid or expired. Request a new link.');
    }
    throw new Error('Firebase could not complete sign-in. Check the Firebase Authentication settings.');
  }
  return result;
}

export async function sendFirebaseEmailLink(email: string, returnPath: string) {
  const continueUrl = new URL(returnPath, window.location.origin).toString();
  await firebaseRequest('sendOobCode', {
    requestType: 'EMAIL_SIGNIN',
    email,
    continueUrl,
    canHandleCodeInApp: true,
  });
}

export async function completeFirebaseEmailLink(email: string, oobCode: string): Promise<string> {
  const result = await firebaseRequest('signInWithEmailLink', { email, oobCode });
  if (!result.idToken) throw new Error('Firebase did not return a sign-in token.');
  return result.idToken;
}

export async function exchangeGoogleCredentialForFirebaseToken(googleIdToken: string): Promise<string> {
  const result = await firebaseRequest('signInWithIdp', {
    postBody: new URLSearchParams({ id_token: googleIdToken, providerId: 'google.com' }).toString(),
    requestUri: window.location.origin,
    returnIdpCredential: true,
    returnSecureToken: true,
  });
  if (!result.idToken) throw new Error('Firebase did not return a sign-in token.');
  return result.idToken;
}
