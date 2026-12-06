import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase.ts';
import {
  apiFetch,
  setFirebaseTokenProvider,
  setSessionToken,
} from './api.ts';
import type { AuthUser, SchoolProfile } from '../types/sipena.ts';

interface AuthContextValue {
  user: AuthUser | null;
  school: SchoolProfile | null;
  loading: boolean;
  needsFirstRunSetup: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithCredentials: (username: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  bootstrapAdmin: (payload: {
    fullName: string;
    username: string;
    email?: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshSchool: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [school, setSchool] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsFirstRunSetup, setNeedsFirstRunSetup] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [usingPasswordSession, setUsingPasswordSession] = useState(false);

  const loadPublicInfo = useCallback(async () => {
    try {
      const info = await apiFetch<{
        school: SchoolProfile | null;
        needsFirstRunSetup: boolean;
      }>('/api/auth/public-info', { skipAuth: true });
      setSchool(info.school);
      setNeedsFirstRunSetup(info.needsFirstRunSetup);
    } catch (err) {
      console.error('Failed to fetch public info:', err);
    }
  }, []);

  useEffect(() => {
    loadPublicInfo();
  }, [loadPublicInfo]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (usingPasswordSession) {
        setLoading(false);
        return;
      }
      if (fbUser) {
        setFirebaseTokenProvider(() => fbUser.getIdToken());
        try {
          const data = await apiFetch<{ user: AuthUser; school: SchoolProfile | null }>(
            '/api/auth/me'
          );
          setUser(data.user);
          if (data.school) setSchool(data.school);
          setNeedsFirstRunSetup(false);
          setAuthError(null);
        } catch (err: unknown) {
          const message = (err as Error).message || 'Akun Google tidak memiliki akses.';
          setAuthError(message);
          setUser(null);
          setFirebaseTokenProvider(null);
          try {
            await firebaseSignOut(auth);
          } catch {
            // ignore
          }
        }
      } else {
        setFirebaseTokenProvider(null);
        if (!usingPasswordSession) {
          setUser(null);
        }
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [usingPasswordSession]);

  const loginWithCredentials = useCallback(async (username: string, password: string) => {
    setAuthError(null);
    const data = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ username, password }),
    });
    setFirebaseTokenProvider(null);
    setSessionToken(data.token);
    setUsingPasswordSession(true);
    setUser(data.user);
    setNeedsFirstRunSetup(false);
    await loadPublicInfo();
  }, [loadPublicInfo]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSessionToken(null);
    setUsingPasswordSession(false);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      setFirebaseTokenProvider(() => cred.user.getIdToken());
      const data = await apiFetch<{ user: AuthUser; school: SchoolProfile | null }>(
        '/api/auth/me'
      );
      setUser(data.user);
      if (data.school) setSchool(data.school);
      setNeedsFirstRunSetup(false);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        return;
      }
      const message =
        (err as Error).message || 'Gagal masuk menggunakan akun Google.';
      setAuthError(message);
      setFirebaseTokenProvider(null);
      try {
        await firebaseSignOut(auth);
      } catch {
        // ignore
      }
      throw err;
    }
  }, []);

  const bootstrapAdmin = useCallback(
    async (payload: {
      fullName: string;
      username: string;
      email?: string;
      password: string;
    }) => {
      setAuthError(null);
      const data = await apiFetch<{ token: string; user: AuthUser }>(
        '/api/auth/bootstrap-admin',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(payload),
        }
      );
      setFirebaseTokenProvider(null);
      setSessionToken(data.token);
      setUsingPasswordSession(true);
      setUser(data.user);
      setNeedsFirstRunSetup(false);
      await loadPublicInfo();
    },
    [loadPublicInfo]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if token already expired
    }
    setSessionToken(null);
    setFirebaseTokenProvider(null);
    setUsingPasswordSession(false);
    setUser(null);
    try {
      if (auth.currentUser) await firebaseSignOut(auth);
    } catch {
      // ignore
    }
    await loadPublicInfo();
  }, [loadPublicInfo]);

  const refreshSchool = useCallback(async () => {
    try {
      const s = await apiFetch<SchoolProfile | null>('/api/master/school');
      if (s) setSchool(s);
    } catch {
      await loadPublicInfo();
    }
  }, [loadPublicInfo]);

  const refreshUser = useCallback(async () => {
    const data = await apiFetch<{ user: AuthUser; school: SchoolProfile | null }>(
      '/api/auth/me'
    );
    setUser(data.user);
    if (data.school) setSchool(data.school);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        school,
        loading,
        needsFirstRunSetup,
        authError,
        clearAuthError: () => setAuthError(null),
        loginWithCredentials,
        loginWithGoogle,
        bootstrapAdmin,
        logout,
        refreshSchool,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider');
  return ctx;
}
