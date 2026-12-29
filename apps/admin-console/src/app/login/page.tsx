'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Skeleton } from '@identityhub/ui';
import { adminApi } from '@/lib/api';
import { SuperAdminLoginView } from '@/components/SuperAdminLoginView';

export default function AdminLoginPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getMe()
      .then(() => {
        if (!cancelled) {
          router.replace('/');
        }
      })
      .catch(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (checking) {
    return (
      <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
        <Skeleton className="w-full max-w-[400px] h-[380px] rounded-[14px]" />
      </div>
    );
  }

  return <SuperAdminLoginView onSuccess={() => router.replace('/')} />;
}
