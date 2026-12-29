'use client';

import React from 'react';
import { ApplicationProvider } from '@/context/ApplicationContext';
import { AppWorkspaceShell } from '@/components/AppWorkspaceShell';

export default function ApplicationLayout({
  params,
  children,
}: {
  params: { applicationId: string };
  children: React.ReactNode;
}) {
  return (
    <ApplicationProvider applicationId={params.applicationId}>
      <AppWorkspaceShell>{children}</AppWorkspaceShell>
    </ApplicationProvider>
  );
}
