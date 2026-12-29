'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Laptop,
  LayoutDashboard,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';

export interface AccountDropdownUser {
  firstName: string;
  lastName: string;
  email: string;
  role: 'ADMIN' | 'USER' | string;
}

export interface AccountDropdownProps {
  user: AccountDropdownUser;
  dashboardUrl?: string;
  adminConsoleUrl?: string;
  accountUrl?: string;
  securityUrl?: string;
  sessionsUrl?: string;
  onSignOut: () => void | Promise<void>;
  compact?: boolean;
  upward?: boolean;
}

export function AccountDropdown({
  user,
  dashboardUrl = 'http://localhost:3002/apps',
  adminConsoleUrl,
  accountUrl = 'http://localhost:3002/account',
  securityUrl = 'http://localhost:3002/security',
  sessionsUrl = 'http://localhost:3002/sessions',
  onSignOut,
  compact = false,
  upward = false,
}: AccountDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const initials =
    `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() ||
    user.email[0]?.toUpperCase() ||
    'U';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF]/60 transition-colors duration-150 text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-full bg-[#6C47FF] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
            {initials}
          </div>
          {!compact && (
            <div className="min-w-0 leading-tight">
              <p className="text-xs font-medium text-[#18181B] truncate">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-[11px] text-[#71717A] truncate">{user.email}</p>
            </div>
          )}
        </div>
        <ChevronDown className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
      </button>

      {open && (
        <div
          className={`absolute ${
            upward ? 'bottom-full mb-2 left-0' : 'top-full mt-2 right-0'
          } w-60 rounded-xl border border-[#E4E4E7] bg-white shadow-sm py-1.5 z-50 text-xs`}
        >
          <div className="px-3 py-2 border-b border-[#E4E4E7]">
            <p className="font-semibold text-[#18181B] truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-[11px] text-[#71717A] truncate">{user.email}</p>
            <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-[#EFEFEF] font-mono text-[10px] font-medium text-[#18181B]">
              {user.role}
            </span>
          </div>

          <div className="py-1">
            <a
              href={accountUrl}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 text-[#18181B] hover:bg-[#F6F6F6]"
            >
              <User className="w-3.5 h-3.5 text-[#71717A]" />
              <span>My account</span>
            </a>

            <a
              href={dashboardUrl}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 text-[#18181B] hover:bg-[#F6F6F6]"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-[#71717A]" />
              <span>Developer dashboard</span>
            </a>

            {adminConsoleUrl && user.role === 'ADMIN' && (
              <a
                href={adminConsoleUrl}
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 text-[#6C47FF] font-medium hover:bg-[#6C47FF]/5"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-[#6C47FF]" />
                <span>Administrative console</span>
              </a>
            )}

            <a
              href={securityUrl}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 text-[#18181B] hover:bg-[#F6F6F6]"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#71717A]" />
              <span>Security settings</span>
            </a>

            <a
              href={sessionsUrl}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 text-[#18181B] hover:bg-[#F6F6F6]"
            >
              <Laptop className="w-3.5 h-3.5 text-[#71717A]" />
              <span>Active sessions</span>
            </a>
          </div>

          <div className="border-t border-[#E4E4E7] pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void onSignOut();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-[#DC2626] hover:bg-red-50 text-left"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
