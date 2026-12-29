'use client';

import React from 'react';

export interface IdentityHubBrandProps {
  className?: string;
  alt?: string;
}

/**
 * Standalone IdentityHub violet geometric emblem (replaces generic Shield/Guard icons).
 */
export function IdentityHubMark({
  className = 'w-9 h-9',
  alt = 'IdentityHub',
}: IdentityHubBrandProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/identityhub-icon.png"
      alt={alt}
      className={`object-contain select-none mix-blend-multiply shrink-0 ${className}`}
    />
  );
}

/**
 * Full horizontal IdentityHub wordmark + violet emblem for navbars, sidebars, and collapsed headers.
 */
export function IdentityHubWordmark({
  className = 'h-7 w-auto',
  alt = 'IdentityHub',
}: IdentityHubBrandProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/identityhub-logo.png"
      alt={alt}
      className={`object-contain select-none mix-blend-multiply shrink-0 ${className}`}
    />
  );
}
