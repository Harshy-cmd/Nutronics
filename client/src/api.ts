const configuredApi = import.meta.env.VITE_API_URL?.trim();
const API = configuredApi || (import.meta.env.DEV ? 'http://localhost:4000/api' : '/api');

/** Resolve API-served assets (such as profile photos) for local and deployed clients. */
export function resolveAssetUrl(value?: string | null): string | null {
  if (!value) return null;
  if (/^(?:https?:|data:|blob:)/i.test(value)) return value;
  const assetPath = value.startsWith('/') ? value : `/${value}`;
  if (/^https?:\/\//i.test(API)) {
    return new URL(assetPath, new URL(API).origin).toString();
  }
  return assetPath;
}

let refreshPromise: Promise<string> | null = null;
let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
  if (token) {
    try { localStorage.setItem('nutronics_token', token); } catch {}
  } else {
    try { localStorage.removeItem('nutronics_token'); } catch {}
  }
}

export function getAccessToken(): string | null {
  return accessToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('nutronics_token') : null);
}

export async function restoreSession(): Promise<any | null> {
  try {
    const response = await fetch(`${API}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!response.ok) return null;
    const session = await response.json();
    setAccessToken(session.token);
    if (session.user) {
      try { localStorage.setItem('nutronics_user', JSON.stringify(session.user)); } catch {}
    }
    return session.user || null;
  } catch {
    return null;
  }
}

async function getRefreshedToken(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const refreshResponse = await fetch(`${API}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });

        if (!refreshResponse.ok) {
          throw new Error('Refresh failed');
        }

        const refreshed = await refreshResponse.json();
        setAccessToken(refreshed.token);
        if (refreshed.user) {
          try { localStorage.setItem('nutronics_user', JSON.stringify(refreshed.user)); } catch {}
        }
        return refreshed.token as string;
      } catch (err) {
        setAccessToken(null);
        try {
          localStorage.removeItem('nutronics_token');
          localStorage.removeItem('nutronics_user');
        } catch {}
        window.dispatchEvent(new Event('nutronics_logout'));
        throw new Error('Session expired. Please sign in again.');
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  if (!API) {
    throw new Error(
      'The Nutronics API is not configured for this deployment. Set VITE_API_URL to the deployed API base URL and redeploy the client.'
    );
  }
  const token = getAccessToken();
  const isAuthCall = path.startsWith('/auth/');

  const fetchOptions: RequestInit = {
    ...options,
    credentials: isAuthCall ? 'include' : options.credentials || 'same-origin',
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  };

  let response: Response;
  try {
    response = await fetch(`${API}${path}`, fetchOptions);
  } catch {
    throw new Error(
      'Can’t reach the Nutronics API. Check that the backend is deployed and VITE_API_URL points to it.'
    );
  }

  let data: any = {};
  if (typeof response.json === 'function') {
    data = await response.json().catch(() => ({}));
  } else if (typeof (response as any).text === 'function') {
    const text = await (response as any).text().catch(() => '');
    try { data = JSON.parse(text); } catch { data = text; }
  }

  // Handle 401 with single-flight refresh
  if (
    response.status === 401 &&
    !isRetry &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/register') &&
    !path.startsWith('/auth/refresh')
  ) {
    const newToken = await getRefreshedToken();

    return api<T>(
      path,
      {
        ...options,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${newToken}`,
        },
      },
      true
    );
  }

  if (!response.ok) {
    const errorMsg = (typeof data === 'object' && data?.error) || (typeof data === 'string' && data) || 'Something went wrong';
    const error: any = new Error(errorMsg);
    error.status = response.status;
    throw error;
  }

  return data as T;
}

export async function apiBlob(path: string, isRetry = false): Promise<Blob> {
  if (!API) throw new Error('The Nutronics API is not configured for this deployment.');
  const token = getAccessToken();
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new Error('Can’t reach the Nutronics API. Check that the backend is deployed.');
  }
  if (response.status === 401 && !isRetry) {
    await getRefreshedToken();
    return apiBlob(path, true);
  }
  if (!response.ok) {
    const errorText = typeof response.text === 'function' ? await response.text().catch(() => '') : '';
    let message = errorText;
    try { message = JSON.parse(errorText).error || errorText; } catch {}
    throw new Error(message || `Download failed (${response.status})`);
  }
  return response.blob();
}
