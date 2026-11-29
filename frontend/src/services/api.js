const API =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:8000' : 'https://ai-code-interview.onrender.com');

export function getAccessToken() {
  return localStorage.getItem('access_token');
}
export function getRefreshToken() {
  return localStorage.getItem('refresh_token');
}
export function setTokens(access, refresh) {
  localStorage.setItem('access_token', access);
  if (refresh) localStorage.setItem('refresh_token', refresh);
}
export function clearTokens() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
}

export function getWsUrl(path) {
  const wsBase = API.replace(/^http(s?):\/\//, 'ws$1://').replace(/\/$/, '');
  return `${wsBase}${path}`;
}

export function extractApiError(data, fallback = 'Request failed') {
  if (!data) return fallback;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.detail) && data.detail.length > 0) {
    return data.detail
      .map((item) => {
        if (typeof item === 'string') return item;
        const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
        return field ? `${field}: ${item.msg}` : item.msg;
      })
      .filter(Boolean)
      .join('. ');
  }
  if (typeof data.message === 'string') return data.message;
  return fallback;
}

let activeRefreshPromise = null;

export async function ensureFreshAccessToken() {
  if (activeRefreshPromise) return activeRefreshPromise;

  const refresh = getRefreshToken();
  if (!refresh) return null;

  activeRefreshPromise = (async () => {
    try {
      const ref = await fetch(`${API}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!ref.ok) return null;
      const { access_token } = await ref.json();
      if (access_token) {
        localStorage.setItem('access_token', access_token);
        return access_token;
      }
      return null;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

function handleExpiredSession() {
  clearTokens();
  if (
    typeof window !== 'undefined' &&
    !window.location.pathname.startsWith('/login') &&
    !window.location.pathname.startsWith('/register')
  ) {
    window.location.href = '/login?reason=session_expired';
  }
}

export async function authFetch(url, opts = {}, _retried = false) {
  const token = getAccessToken();
  const headers = {
    ...(opts.headers || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'Content-Type': 'application/json',
  };

  const res = await fetch(`${API}${url}`, { ...opts, headers });

  if (res.status === 401 && !_retried) {
    const newToken = await ensureFreshAccessToken();
    if (!newToken) {
      handleExpiredSession();
      return res;
    }
    return authFetch(url, opts, true);
  }
  return res;
}

export async function apiPost(path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot connect to server. Verify the backend is running and try again.');
  }

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text ? `Server returned an unexpected response (${res.status}).` : 'Empty response from server.' };
  }

  if (!res.ok) {
    throw new Error(extractApiError(data, `Request failed (${res.status})`));
  }
  return data;
}

export async function fetchGoogleOAuthStatus() {
  try {
    const res = await fetch(`${API}/auth/google/status`);
    if (!res.ok) return { configured: false, message: 'Google sign-in unavailable.' };
    return await res.json();
  } catch {
    return { configured: false, message: 'Cannot check Google sign-in status.' };
  }
}

export async function logout() {
  const r = getRefreshToken();
  if (r) {
    await fetch(`${API}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: r }),
    }).catch(() => {});
  }
  clearTokens();
}

export async function authFetchFormData(url, formData, _retried = false) {
  const token = getAccessToken();
  const res = await fetch(`${API}${url}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (res.status === 401 && !_retried) {
    const newToken = await ensureFreshAccessToken();
    if (!newToken) {
      handleExpiredSession();
      return res;
    }
    return authFetchFormData(url, formData, true);
  }
  return res;
}

export { API };
