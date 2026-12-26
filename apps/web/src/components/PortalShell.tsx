'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  User,
  AppWindow,
  ShieldCheck,
  Laptop,
  Building2,
  Activity,
  LogOut,
  Loader2,
  Shield,
  ExternalLink,
} from 'lucide-react';

const ACCOUNT_NAV = [
  { href: '/account', label: 'Profile', icon: User },
  { href: '/account/apps', label: 'Connected Apps', icon: AppWindow },
  { href: '/account/security', label: 'Security & MFA', icon: ShieldCheck },
  { href: '/account/sessions', label: 'Active Sessions', icon: Laptop },
];

const WORKSPACE_NAV = [
  { href: '/org', label: 'Org Branding & Team', icon: Building2 },
  { href: '/admin', label: 'System & Dual-DB Health', icon: Activity, adminOnly: true },
];

export function PortalShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { user, isLoading, isAdmin, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace(`/login?return_to=${encodeURIComponent(pathname || '/account')}`);
    }
  }, [isLoading, user, pathname, router]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
          <p className="text-xs font-medium text-slate-500">Verifying IdentityHub session...</p>
        </div>
      </div>
    );
  }

  const demoWorkspaceUrl = process.env.NEXT_PUBLIC_DEMO_WORKSPACE_URL || 'http://localhost:3001';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/account" className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
                <Shield className="w-4 h-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-slate-900">IdentityHub</span>
            </Link>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80">
              Enterprise IAM
            </span>
          </div>

          <div className="flex items-center gap-3">
            <a
              href={demoWorkspaceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200/80 bg-white transition-colors"
            >
              <span>Demo Workspace</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>

            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="w-7 h-7 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center">
                {user.firstName?.[0]}
                {user.lastName?.[0]}
              </div>
              <div className="hidden md:block text-left leading-tight">
                <p className="text-xs font-medium text-slate-900">
                  {user.firstName} {user.lastName}
                </p>
                <p className="text-[11px] text-slate-500">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Clerk-Inspired Two-Column Portal */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-card overflow-hidden grid grid-cols-1 md:grid-cols-[240px_1fr] min-h-[640px]">
          {/* Sidebar */}
          <aside className="bg-slate-50/60 border-b md:border-b-0 md:border-r border-slate-200/80 p-5 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              <div>
                <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Account
                </p>
                <nav className="space-y-1">
                  {ACCOUNT_NAV.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${active ? 'text-slate-900' : 'text-slate-400'}`} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </nav>
              </div>

              <div>
                <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Organization &amp; Ops
                </p>
                <nav className="space-y-1">
                  {WORKSPACE_NAV.filter((item) => !item.adminOnly || isAdmin).map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${active ? 'text-slate-900' : 'text-slate-400'}`} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </nav>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700">Role</span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                  {user.role}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500">MFA (TOTP)</span>
                <span
                  className={`text-[10px] font-semibold ${
                    user.totpEnabled ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {user.totpEnabled ? 'Active' : 'Off'}
                </span>
              </div>
            </div>
          </aside>

          {/* Main View */}
          <main className="p-6 sm:p-8 space-y-6">
            <div className="pb-5 border-b border-slate-200/80">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
              <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
            </div>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
