'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AppWindow,
  Boxes,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { AccountDropdown, IdentityHubWordmark, Skeleton } from '@identityhub/ui';
import { useAuth } from '@/context/AuthContext';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

const NAV_ITEMS = [
  { href: '/apps', label: 'Applications', icon: Boxes },
  { href: '/team', label: 'Team', icon: Users },
  { href: '/connected', label: 'Connected applications', icon: AppWindow },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export interface DeveloperShellProps {
  title: string;
  action?: React.ReactNode;
  dotted?: boolean;
  children: React.ReactNode;
}

export function DeveloperShell({ title, action, dotted = true, children }: DeveloperShellProps) {
  const { user, isLoading, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!isLoading && !user) {
      const target =
        typeof window !== 'undefined' ? window.location.href : 'http://localhost:3002/apps';
      window.location.href = `${WEB_URL}/login?return_to=${encodeURIComponent(target)}`;
    }
  }, [isLoading, user]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex">
        <aside className="hidden lg:flex w-[244px] shrink-0 border-r border-[#E4E4E7] bg-[#F6F6F6] p-3.5 flex-col gap-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </aside>
        <main className="flex-1 p-8 space-y-6">
          <Skeleton className="h-9 w-48" />
          <div className="flex flex-wrap gap-5">
            <Skeleton className="w-[330px] h-[260px] rounded-[14px]" />
            <Skeleton className="w-[330px] h-[260px] rounded-[14px]" />
          </div>
        </main>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-3.5">
      <div className="space-y-5">
        {/* Top brand & All applications header */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <Link href="/apps" className="flex items-center">
              <IdentityHubWordmark className="h-10 w-auto" />
            </Link>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="hidden lg:inline-flex p-1.5 rounded-lg text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF] transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="lg:hidden p-1 rounded-lg text-[#71717A] hover:text-[#18181B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <Link
            href="/apps"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#18181B] hover:bg-[#EFEFEF] transition-colors duration-150"
          >
            <LayoutGrid className="w-4 h-4 text-[#71717A]" />
            <span>All applications</span>
          </Link>
        </div>

        {/* Navigation links */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/apps'
                ? pathname === '/apps' || pathname === '/'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-white text-[#18181B] border border-[#E4E4E7] shadow-2xs'
                    : 'text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#6C47FF]' : 'text-[#71717A]'}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom workspace & AccountDropdown */}
      <div className="space-y-3 pt-4 border-t border-[#E4E4E7]">
        <div className="px-2.5 py-1.5 rounded-lg bg-[#EFEFEF]/70 flex items-center justify-between text-[11px] text-[#71717A]">
          <span className="font-medium text-[#18181B] truncate">
            {user.firstName}&apos;s Workspace
          </span>
          <span className="px-1.5 py-0.5 rounded bg-white border border-[#E4E4E7] text-[10px] font-medium text-[#18181B]">
            Developer
          </span>
        </div>

        <AccountDropdown
          user={user}
          dashboardUrl="/apps"
          accountUrl="/account"
          securityUrl="/security"
          sessionsUrl="/sessions"
          onSignOut={logout}
          upward
        />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#18181B] flex">
      {/* Desktop Animated Sidebar */}
      <aside
        aria-hidden={sidebarCollapsed}
        className={`hidden lg:flex shrink-0 bg-[#F6F6F6] sticky top-0 h-screen overflow-hidden transition-[width,opacity] duration-200 ease-out ${
          sidebarCollapsed
            ? 'w-0 opacity-0 border-r-0 pointer-events-none'
            : 'w-[244px] opacity-100 border-r border-[#E4E4E7]'
        }`}
      >
        <div
          className={`w-[244px] h-full shrink-0 transition-transform duration-200 ease-out ${
            sidebarCollapsed ? '-translate-x-4' : 'translate-x-0'
          }`}
        >
          {sidebarContent}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <div
        className={`fixed inset-0 z-40 lg:hidden flex transition-opacity duration-200 ease-out ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className={`w-[244px] bg-[#F6F6F6] border-r border-[#E4E4E7] h-full shadow-lg transition-transform duration-200 ease-out ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarContent}
        </div>
        <div
          className="flex-1 bg-zinc-900/20 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
        />
      </div>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-[#F6F6F6] border-b border-[#E4E4E7] px-6 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div
              className={`flex items-center gap-3 overflow-hidden transition-all duration-200 ease-out ${
                sidebarCollapsed
                  ? 'max-w-[300px] opacity-100 translate-x-0'
                  : 'max-w-[260px] opacity-100 lg:max-w-0 lg:opacity-0 lg:-translate-x-2 lg:pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="hidden lg:inline-flex p-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[#71717A] hover:text-[#18181B] shrink-0 transition-colors"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <Link href="/apps" className="flex items-center gap-3 shrink-0">
                <IdentityHubWordmark className="h-10 w-auto" />
                <span className="text-[#D4D4D8]">/</span>
              </Link>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#18181B] truncate">
              {title}
            </h1>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>

        <main
          className={`flex-1 p-6 sm:p-8 ${dotted ? 'application-grid-background' : 'bg-[#F6F6F6]'}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
