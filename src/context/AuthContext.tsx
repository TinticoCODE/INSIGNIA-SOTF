import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../services/firebase';

export interface AuthUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isDemoMode: boolean;
  isFirebaseReady: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  enterLocalMode: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOCAL_SESSION_KEY = 'insignia_erp_local_session';

function mapFirebaseUser(u: User): AuthUser {
  return {
    uid: u.uid,
    displayName: u.displayName || 'Usuario',
    email: u.email || '',
    photoURL: u.photoURL || undefined,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOCAL_SESSION_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        setUser(mapFirebaseUser(fbUser));
        setIsDemoMode(false);
        localStorage.removeItem(LOCAL_SESSION_KEY);
      } else {
        setUser(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      setAuthError('Faltan las credenciales de Firebase en .env.local.');
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al iniciar sesión con Google';
      setAuthError(msg);
    }
  };

  const enterLocalMode = () => {
    setAuthError(null);
    localStorage.setItem(LOCAL_SESSION_KEY, 'true');
    setIsDemoMode(true);
    setUser({
      uid: 'local-user',
      displayName: 'Propietario',
      email: 'local@insigniastudio.co',
    });
  };

  const logout = async () => {
    localStorage.removeItem(LOCAL_SESSION_KEY);
    setIsDemoMode(false);
    if (isFirebaseConfigured && auth) {
      await signOut(auth);
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user:
          user ||
          (isDemoMode
            ? {
                uid: 'local-user',
                displayName: 'Propietario',
                email: 'local@insigniastudio.co',
              }
            : null),
        loading,
        isDemoMode,
        isFirebaseReady: isFirebaseConfigured,
        authError,
        signInWithGoogle,
        enterLocalMode,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
