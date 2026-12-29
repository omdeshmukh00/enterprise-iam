'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { dashboardApi, type ApplicationDetails } from '@/lib/api';

interface ApplicationContextValue {
  applicationId: string;
  application: ApplicationDetails | null;
  isLoading: boolean;
  error: string | null;
  activeEnv: 'Development' | 'Production';
  setActiveEnv: (env: 'Development' | 'Production') => void;
  reload: () => Promise<void>;
}

const ApplicationContext = createContext<ApplicationContextValue | undefined>(undefined);

export function ApplicationProvider({
  applicationId,
  children,
}: {
  applicationId: string;
  children: React.ReactNode;
}) {
  const [application, setApplication] = useState<ApplicationDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeEnv, setActiveEnv] = useState<'Development' | 'Production'>('Development');

  const reload = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await dashboardApi.applications.get(applicationId);
      setApplication(res.application);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load application.');
    } finally {
      setIsLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <ApplicationContext.Provider
      value={{
        applicationId,
        application,
        isLoading,
        error,
        activeEnv,
        setActiveEnv,
        reload,
      }}
    >
      {children}
    </ApplicationContext.Provider>
  );
}

export function useApplication() {
  const ctx = useContext(ApplicationContext);
  if (!ctx) {
    throw new Error('useApplication must be used inside ApplicationProvider');
  }
  return ctx;
}
