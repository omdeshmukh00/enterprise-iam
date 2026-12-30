'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { dashboardApi, type User } from '@/lib/api';

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  isAdmin: boolean;
  refreshUser: () => Promise<User | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const fetchMe = async () => {
      const res = await dashboardApi.auth.getMe();
      setUser(res.user);
      return res.user;
    };

    try {
      return await fetchMe();
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : undefined;
      if (status !== 401) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          return await fetchMe();
        } catch (retryErr) {
          const retryStatus =
            typeof retryErr === 'object' && retryErr !== null && 'status' in retryErr
              ? Number((retryErr as { status?: unknown }).status)
              : undefined;
          if (retryStatus !== 401) {
            setUser((prev) => prev ?? null);
            return null;
          }
        }
      }
      setUser(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await dashboardApi.auth.logout();
    } catch {
      // Ignore logout errors
    } finally {
      setUser(null);
      window.location.href = `${WEB_URL}/login`;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAdmin: user?.role === 'ADMIN',
        refreshUser,
        logout,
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
