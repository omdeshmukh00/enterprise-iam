'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  AppWindow,
  Building2,
  ChevronDown,
  ExternalLink,
  Laptop,
  LayoutGrid,
  Loader2,
  LogOut,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const ADMIN_URL = (process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3000').replace(
  /\/$/,
  ''
);
const NEON_MAIN_URL = (process.env.NEXT_PUBLIC_NEON_MAIN_URL || 'http://localhost:5173').replace(
  /\/$/,
  ''
);

const NAV_ITEMS = [
  { href: '/', label: 'Your Applications', icon: LayoutGrid },
  { href: '/connected', label: 'Connected Applications', icon: AppWindow },
  { href: '/security', label: 'Security & MFA', icon: ShieldCheck },
  { href: '/sessions', label: 'Active Sessions', icon: Laptop },
];

export function DashboardShell({
  title,
  subtitle,
  workspaceLabel = 'Developer Workspace',
  onCreateApplication,
  children,
}: {
  title: string;
  subtitle: string;
  workspaceLabel?: string;
  onCreateApplication?: () => void;
  children: React.ReactNode;
}) {
  const { user, isLoading, isAdmin, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) {
      const target =
        typeof window !== 'undefined' ? window.location.href : 'http://localhost:3002';
      window.location.href = `${WEB_URL}/login?return_to=${encodeURIComponent(target)}`;
    }
  }, [isLoading, user]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8FAFC]">
        <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        <p className="text-xs font-medium text-slate-500">Loading EnterpriseIAM Dashboard...</p>
      </div>
    );
  }

  const handleCreateClick = () => {
    if (onCreateApplication) {
      onCreateApplication();
    } else {
      router.push('/?create=1');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
                <Shield className="w-4 h-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                EnterpriseIAM
              </span>
            </Link>

            <span className="text-slate-300">/</span>

            {/* Workspace / App Switcher Badge */}
            <Link
              href="/"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200/80 bg-slate-50/70 hover:bg-slate-100 text-xs font-medium text-slate-700 transition"
            >
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="max-w-[160px] truncate">{workspaceLabel}</span>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={NEON_MAIN_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600"
            >
              <span>NEON-ORG Demo</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>

            <button
              type="button"
              onClick={handleCreateClick}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition"
            >
              <span>Create Application</span>
              <Plus className="w-3.5 h-3.5" />
            </button>

            {/* User Avatar Menu */}
            <div className="relative pl-1 border-l border-slate-200">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-100 transition"
              >
                <div className="w-7 h-7 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center">
                  {user.firstName?.[0]}
                  {user.lastName?.[0]}
                </div>
                <div className="hidden lg:block text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-900">
                    {user.firstName} {user.lastName}
                  </p>
                  <p className="text-[10px] text-slate-500">{user.email}</p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white shadow-card py-1.5 z-40 text-xs">
                  <div className="px-3 py-2 border-b border-slate-100">
                    <p className="font-semibold text-slate-900">
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                    <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px] text-slate-700">
                      {user.role}
                    </span>
                  </div>
                  <Link
                    href="/profile"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50"
                  >
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Profile Settings</span>
                  </Link>
                  {isAdmin && (
                    <a
                      href={ADMIN_URL}
                      className="flex items-center gap-2 px-3 py-2 text-amber-800 hover:bg-amber-50"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                      <span>Super-Admin Console (:3000)</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full flex items-center gap-2 px-3 py-2 text-red-600 hover:bg-red-50 text-left"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Two-Column Clerk-Style Layout */}
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-7 flex-1 grid grid-cols-1 md:grid-cols-[235px_1fr] gap-6">
        {/* Left Sidebar */}
        <aside className="space-y-6">
          <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 shadow-sm space-y-5">
            <div>
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Developer &amp; Account
              </p>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition ${
                        active
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Identity &amp; Shortcuts
              </p>
              <nav className="space-y-1">
                <Link
                  href="/profile"
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition ${
                    pathname === '/profile'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                  }`}
                >
                  <User
                    className={`w-4 h-4 ${
                      pathname === '/profile' ? 'text-white' : 'text-slate-400'
                    }`}
                  />
                  <span>Profile</span>
                </Link>
                {isAdmin && (
                  <a
                    href={ADMIN_URL}
                    className="flex items-center justify-between px-2.5 py-2 rounded-xl text-[13px] font-medium text-amber-800 hover:bg-amber-50 transition"
                  >
                    <span>Admin Console</span>
                    <ExternalLink className="w-3.5 h-3.5 text-amber-600" />
                  </a>
                )}
              </nav>
            </div>
          </div>
        </aside>

        {/* Content Pane */}
        <main className="bg-white border border-slate-200/80 rounded-2xl shadow-card p-6 sm:p-8 space-y-6">
          <div className="border-b border-slate-100 pb-4">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
            <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
