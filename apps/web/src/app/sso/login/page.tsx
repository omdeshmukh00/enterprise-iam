import React, { Suspense } from 'react';
import { WhiteLabelAuthCard } from '@/components/WhiteLabelAuthCard';
import { Loader2 } from 'lucide-react';

export default function SsoLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <WhiteLabelAuthCard />
    </Suspense>
  );
}
