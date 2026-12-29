import React, { Suspense } from 'react';
import { WhiteLabelAuthCard } from '@/components/WhiteLabelAuthCard';
import { Loader2 } from 'lucide-react';

export default function SsoLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F6F6F6]">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
        </div>
      }
    >
      <WhiteLabelAuthCard />
    </Suspense>
  );
}
