import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  getAccessToken,
  clearTokens,
  setTokens,
  authFetch,
  logout as apiLogout,
} from '../services/api';

/** @type {import('react').Context<{ user: any; login: (a: string, r: string, u: any) => void; logout: () => Promise<void>; refreshUser: () => Promise<any>; loading: boolean; authError: string | null; clearAuthError: () => void } | null>} */
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const verifyCurrentUser = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const res = await authFetch('/users/me');
      if (res.ok) {
        const me = await res.json();
        setUser(me);
        setAuthError(null);
        return me;
      }
      clearTokens();
      setUser(null);
      setAuthError('Your session could not be verified. Please sign in again.');
      return null;
    } catch {
      // Preserve offline/network feedback without blocking unauthenticated public pages
      clearTokens();
      setUser(null);
      setAuthError('Unable to reach the authentication server.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlAccess = params.get('access_token');
    const urlRefresh = params.get('refresh_token');
    const urlError = params.get('error') || params.get('oauth_error');

    if (urlError) {
      setAuthError(
        urlError === 'access_denied'
          ? 'Google sign-in was cancelled.'
          : `Sign-in failed: ${urlError}`,
      );
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (urlAccess && urlRefresh) {
      setTokens(urlAccess, urlRefresh);
      window.history.replaceState({}, '', window.location.pathname);
    }

    verifyCurrentUser();
  }, [verifyCurrentUser]);

  const login = (access, refresh, userData) => {
    setTokens(access, refresh);
    setUser(userData);
    setAuthError(null);
  };

  const logout = async () => {
    await apiLogout();
    setUser(null);
    setAuthError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        logout,
        refreshUser: verifyCurrentUser,
        loading,
        authError,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
