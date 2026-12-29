'use client';

import React from 'react';
import Link from 'next/link';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { useApplication } from '@/context/ApplicationContext';

export default function ApplicationSecurityPage() {
  const { application } = useApplication();

  if (!application) return null;

  const { authConfig, branding } = application;

  const postureChecks = [
    {
      title: 'Mandatory PKCE S256',
      detail: 'Enforced on all OAuth 2.0 Authorization Code requests.',
      active: true,
    },
    {
      title: 'RS256 Signed OIDC Tokens & JWKS Rotation',
      detail: 'Tokens are asymmetrically signed and verified via JWKS endpoint.',
      active: true,
    },
    {
      title: 'MFA Support (TOTP Authenticator + Recovery Codes)',
      detail: authConfig.mfa.enabled
        ? 'Multi-factor authentication is enabled for users of this app.'
        : 'Enable Authenticator MFA under Authentication settings.',
      active: authConfig.mfa.enabled,
    },
    {
      title: 'Strict Organization / App MFA Requirement',
      detail:
        authConfig.mfa.required || branding.requireMfa
          ? 'Every sign-in (including social OAuth) enforces 2FA verification.'
          : 'MFA is currently optional unless configured by individual users.',
      active: authConfig.mfa.required || branding.requireMfa,
    },
    {
      title: 'Exact Redirect URI Whitelisting',
      detail: `${application.redirectUris.length} authorized redirect URI(s) registered.`,
      active: application.redirectUris.length > 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Security</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Active protocol protections and MFA enforcement policy for {application.name}.
          </p>
        </div>
        <Link
          href={`/apps/${application.id}/authentication`}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
        >
          Configure MFA &amp; methods
        </Link>
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
        {postureChecks.map((check) => (
          <div key={check.title} className="p-5 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  check.active
                    ? 'bg-emerald-50 text-[#16A34A]'
                    : 'bg-[#F6F6F6] text-[#71717A]'
                }`}
              >
                {check.active ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#18181B]">{check.title}</h2>
                <p className="text-xs text-[#71717A] mt-0.5">{check.detail}</p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                check.active
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
              }`}
            >
              {check.active ? 'Enforced' : 'Optional'}
            </span>
          </div>
        ))}
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 flex items-center gap-3 text-xs text-[#71717A]">
        <ShieldCheck className="w-4 h-4 text-[#6C47FF] shrink-0" />
        <span>
          Application secrets are Argon2/SHA-256 hashed server-side and validated via isolated{' '}
          <code className="font-mono text-[#18181B]">Authorization: Bearer</code> headers — never
          via query parameters.
        </span>
      </div>
    </div>
  );
}
