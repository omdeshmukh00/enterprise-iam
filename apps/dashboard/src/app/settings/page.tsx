'use client';

import React from 'react';
import Link from 'next/link';
import { Laptop, ShieldAlert, ShieldCheck, User } from 'lucide-react';
import { DeveloperShell } from '@/components/DeveloperShell';
import { useAuth } from '@/context/AuthContext';

const ADMIN_URL = (process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3000').replace(
  /\/$/,
  ''
);

export default function WorkspaceSettingsPage() {
  const { user, isAdmin } = useAuth();

  return (
    <DeveloperShell title="Workspace Settings" dotted={false}>
      <div className="max-w-3xl space-y-5">
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
          <Link
            href="/account"
            className="p-5 flex items-center justify-between gap-4 hover:bg-[#FAFAFA] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-center">
                <User className="w-4 h-4 text-[#6C47FF]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#18181B]">My account &amp; profile</p>
                <p className="text-xs text-[#71717A]">
                  {user?.firstName} {user?.lastName} · {user?.email}
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6C47FF]">Manage</span>
          </Link>

          <Link
            href="/security"
            className="p-5 flex items-center justify-between gap-4 hover:bg-[#FAFAFA] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-[#6C47FF]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#18181B]">
                  Security, Authenticator MFA &amp; recovery codes
                </p>
                <p className="text-xs text-[#71717A]">
                  Password management, 2FA enrollment, and 8 single-use backup codes.
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6C47FF]">Configure</span>
          </Link>

          <Link
            href="/sessions"
            className="p-5 flex items-center justify-between gap-4 hover:bg-[#FAFAFA] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-center">
                <Laptop className="w-4 h-4 text-[#6C47FF]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#18181B]">Active SSO sessions</p>
                <p className="text-xs text-[#71717A]">
                  Inspect connected browsers or sign out everywhere globally.
                </p>
              </div>
            </div>
            <span className="text-xs font-medium text-[#6C47FF]">View</span>
          </Link>

          {isAdmin && (
            <a
              href={ADMIN_URL}
              className="p-5 flex items-center justify-between gap-4 hover:bg-[#FAFAFA] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#6C47FF]/10 flex items-center justify-center">
                  <ShieldAlert className="w-4 h-4 text-[#6C47FF]" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#18181B]">
                    Platform Administrative Console
                  </p>
                  <p className="text-xs text-[#71717A]">
                    Manage platform users, tenants, Dual-DB resilience, and global telemetry.
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-[#6C47FF]">Open Console</span>
            </a>
          )}
        </div>
      </div>
    </DeveloperShell>
  );
}
