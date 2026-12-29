'use client';

import React from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-[#E4E4E7]/80 ${className}`}
      aria-hidden="true"
    />
  );
}

export function AppCardSkeleton() {
  return (
    <div className="w-full sm:w-[330px] h-[260px] rounded-[14px] border border-[#E4E4E7] bg-white p-5 flex flex-col justify-between">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Skeleton className="w-7 h-7 rounded-lg" />
            <Skeleton className="w-40 h-4" />
          </div>
          <Skeleton className="w-6 h-6 rounded-md" />
        </div>
        <Skeleton className="w-24 h-5 rounded-md" />
      </div>
      <div className="space-y-3">
        <Skeleton className="w-44 h-6 rounded-md" />
        <Skeleton className="w-28 h-3.5 rounded-md" />
      </div>
    </div>
  );
}
