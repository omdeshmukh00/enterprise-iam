'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  Building2,
  ChevronDown,
  Code2,
  ExternalLink,
  Globe,
  KeyRound,
  Laptop,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  Menu,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { AccountDropdown, IdentityHubWordmark, Skeleton, toSafeImageSrc } from '@identityhub/ui';
import { useAuth } from '@/context/AuthContext';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi, type ApplicationSummary } from '@/lib/api';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

interface NavEntry {
  segment: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'General' | 'Monitoring' | 'Configure';
  b2bOnly?: boolean;
}

const APP_NAV_ENTRIES: NavEntry[] = [
  { segment: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'General' },
  { segment: 'users', label: 'Users', icon: Users, group: 'General' },
  { segment: 'organizations', label: 'Organizations', icon: Building2, group: 'General', b2bOnly: true },
  { segment: 'services', label: 'Services', icon: Layers, group: 'General', b2bOnly: true },

  { segment: 'logs', label: 'Activity logs', icon: Activity, group: 'Monitoring' },
  { segment: 'security', label: 'Security', icon: ShieldCheck, group: 'Monitoring' },
  { segment: 'sessions', label: 'Active sessions', icon: Laptop, group: 'Monitoring' },

  { segment: 'authentication', label: 'Authentication', icon: Sliders, group: 'Configure' },
  { segment: 'sso-connections', label: 'SSO connections', icon: Globe, group: 'Configure' },
  { segment: 'access-mode', label: 'Access mode', icon: Lock, group: 'Configure' },
  { segment: 'developer', label: 'Developer', icon: Code2, group: 'Configure' },
  { segment: 'credentials', label: 'API credentials', icon: KeyRound, group: 'Configure' },
  { segment: 'customization', label: 'Customization', icon: Palette, group: 'Configure' },
  { segment: 'redirects', label: 'Redirect URLs', icon: Link2, group: 'Configure' },
  { segment: 'settings', label: 'Settings', icon: Settings, group: 'Configure' },
];

export function AppWorkspaceShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading: authLoading, logout } = useAuth();
  const { applicationId, application, isLoading: appLoading, error, activeEnv, setActiveEnv } =
    useApplication();
  const pathname = usePathname();
  const router = useRouter();

  const [allApps, setAllApps] = useState<ApplicationSummary[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [envMenuOpen, setEnvMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndex, setSearchIndex] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      const target =
        typeof window !== 'undefined' ? window.location.href : 'http://localhost:3002/apps';
      window.location.href = `${WEB_URL}/login?return_to=${encodeURIComponent(target)}`;
    }
  }, [authLoading, user]);

  useEffect(() => {
    if (!user?.id) return;
    dashboardApi.applications
      .list()
      .then((res) => setAllApps(res.applications || []))
      .catch(() => {});
  }, [user?.id, applicationId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSwitcherOpen(false);
        setEnvMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleEntries = useMemo(() => {
    const isB2B = application?.applicationType === 'B2B';
    return APP_NAV_ENTRIES.filter((entry) => !entry.b2bOnly || isB2B);
  }, [application?.applicationType]);

  const filteredSearchEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleEntries;
    return visibleEntries.filter(
      (e) => e.label.toLowerCase().includes(q) || e.group.toLowerCase().includes(q)
    );
  }, [visibleEntries, searchQuery]);

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex">
        <aside className="hidden lg:flex w-[244px] shrink-0 border-r border-[#E4E4E7] p-3 flex-col gap-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-64 w-full" />
        </aside>
        <main className="flex-1 p-8 space-y-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-64 w-full rounded-[14px]" />
        </main>
      </div>
    );
  }

  const appInitial = (application?.name?.[0] || 'A').toUpperCase();
  const activeSegment = pathname.split('/')[3] || 'overview';
  const activeEntry = visibleEntries.find((e) => e.segment === activeSegment);

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-3 overflow-y-auto">
      <div className="space-y-4">
        {/* Top Wordmark & Collapse */}
        <div className="flex items-center justify-between gap-2 px-1">
          <Link href="/apps" className="flex items-center">
            <IdentityHubWordmark className="h-10 w-auto" />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="hidden lg:inline-flex p-1 rounded-lg text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF] transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* Application Header & Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setSwitcherOpen((p) => !p)}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF]/60 transition-colors duration-150"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {toSafeImageSrc(application?.logoUrl) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={toSafeImageSrc(application?.logoUrl)!}
                  alt={application?.name || 'Application'}
                  className="w-6 h-6 rounded-md object-cover border border-[#E4E4E7] shrink-0"
                />
              ) : (
                <div className="w-6 h-6 rounded-md bg-[#6C47FF] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                  {appInitial}
                </div>
              )}
              <span className="text-xs font-semibold text-[#18181B] truncate">
                {application?.name || 'Loading...'}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
          </button>

          {switcherOpen && (
            <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-[#E4E4E7] bg-white shadow-md p-1.5 space-y-0.5 max-h-60 overflow-y-auto">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                Switch application
              </p>
              {allApps.map((appItem) => (
                <button
                  key={appItem.id}
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    router.push(`/apps/${appItem.id}/overview`);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors duration-150 ${
                    appItem.id === applicationId
                      ? 'bg-[#6C47FF]/10 text-[#6C47FF] font-semibold'
                      : 'text-[#18181B] hover:bg-[#EFEFEF]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {toSafeImageSrc(appItem.logoUrl) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={toSafeImageSrc(appItem.logoUrl)!}
                        alt={appItem.name}
                        className="w-5 h-5 rounded object-cover border border-[#E4E4E7] shrink-0"
                      />
                    ) : (
                      <span className="w-5 h-5 rounded bg-[#6C47FF] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                        {(appItem.name?.[0] || 'A').toUpperCase()}
                      </span>
                    )}
                    <span className="truncate">{appItem.name}</span>
                  </span>
                  <span className="text-[10px] text-[#71717A] shrink-0">{appItem.applicationType}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Ctrl+K Search Trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:border-[#D4D4D8] text-xs text-[#71717A] transition-colors duration-150"
        >
          <span className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5" />
            <span>Find...</span>
          </span>
          <kbd className="px-1.5 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-mono text-[#71717A]">
            CTRL K
          </kbd>
        </button>

        {/* Grouped Navigation */}
        <nav className="space-y-4">
          {(['General', 'Monitoring', 'Configure'] as const).map((groupName) => {
            const items = visibleEntries.filter((e) => e.group === groupName);
            return (
              <div key={groupName} className="space-y-0.5">
                <p className="px-2.5 pb-1 text-[11px] font-medium text-[#71717A]">
                  {groupName}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const href = `/apps/${applicationId}/${item.segment}`;
                  const active = activeSegment === item.segment;
                  return (
                    <Link
                      key={item.segment}
                      href={href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 ${
                        active
                          ? 'bg-white text-[#18181B] border border-[#E4E4E7] shadow-2xs'
                          : 'text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF]'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${active ? 'text-[#6C47FF]' : 'text-[#71717A]'}`}
                      />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Bottom Return + AccountDropdown */}
      <div className="space-y-2.5 pt-4 mt-4 border-t border-[#E4E4E7]">
        <Link
          href="/apps"
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF] transition-colors duration-150"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to all applications</span>
        </Link>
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
          <div className="flex justify-end p-2 border-b border-[#E4E4E7]">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1 text-[#71717A] hover:text-[#18181B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {sidebarContent}
        </div>
        <div className="flex-1 bg-zinc-900/20" onClick={() => setMobileOpen(false)} />
      </div>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Environment Selector */}
        <header className="h-14 bg-[#F6F6F6] border-b border-[#E4E4E7] px-5 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Toggle sidebar"
              className="lg:hidden p-1.5 rounded-lg border border-[#E4E4E7] bg-white transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div
              className={`flex items-center gap-2.5 overflow-hidden transition-all duration-200 ease-out ${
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
                className="hidden lg:inline-flex p-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[#71717A] hover:text-[#18181B] shrink-0 transition-colors"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
              </button>
              <Link href="/apps" className="flex items-center gap-2.5 shrink-0">
                <IdentityHubWordmark className="h-10 w-auto" />
                <span className="text-[#D4D4D8]">/</span>
              </Link>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setEnvMenuOpen((p) => !p)}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF]/60 text-xs font-medium text-[#18181B]"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    activeEnv === 'Development' ? 'bg-[#F59E0B]' : 'bg-[#16A34A]'
                  }`}
                />
                <span>{activeEnv}</span>
                <ChevronDown className="w-3 h-3 text-[#71717A]" />
              </button>

              {envMenuOpen && (
                <div className="absolute left-0 mt-1.5 w-44 rounded-xl border border-[#E4E4E7] bg-white shadow-md p-1 z-30">
                  {(['Development', 'Production'] as const).map((envName) => (
                    <button
                      key={envName}
                      type="button"
                      onClick={() => {
                        setActiveEnv(envName);
                        setEnvMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs ${
                        activeEnv === envName
                          ? 'bg-[#6C47FF]/10 text-[#6C47FF] font-semibold'
                          : 'text-[#18181B] hover:bg-[#EFEFEF]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          envName === 'Development' ? 'bg-[#F59E0B]' : 'bg-[#16A34A]'
                        }`}
                      />
                      <span>{envName}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeEntry && (
              <span className="hidden sm:inline text-xs text-[#71717A]">
                / {activeEntry.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {application && (
              <a
                href={`${WEB_URL}/sso/login?${
                  application.organizationSlug
                    ? `org=${encodeURIComponent(application.organizationSlug)}&`
                    : ''
                }client_id=${encodeURIComponent(application.primaryClientId || '')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF]/60 text-xs font-medium text-[#18181B]"
              >
                <span>Hosted sign-in</span>
                <ExternalLink className="w-3 h-3 text-[#71717A]" />
              </a>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto">
          {appLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-44 w-full rounded-[14px]" />
              <Skeleton className="h-64 w-full rounded-[14px]" />
            </div>
          ) : error ? (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-[#18181B]">Unable to load application</p>
              <p className="text-xs text-[#DC2626]">{error}</p>
              <Link
                href="/apps"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] text-white text-xs font-semibold"
              >
                Back to Applications
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Ctrl+K Search Palette */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-900/25 backdrop-blur-[1px] flex items-start justify-center pt-24 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white border border-[#E4E4E7] rounded-2xl shadow-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#E4E4E7]">
              <Search className="w-4 h-4 text-[#71717A]" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && filteredSearchEntries.length > 0) {
                    e.preventDefault();
                    setSearchIndex((i) => (i + 1) % filteredSearchEntries.length);
                  } else if (e.key === 'ArrowUp' && filteredSearchEntries.length > 0) {
                    e.preventDefault();
                    setSearchIndex((i) => (i - 1 + filteredSearchEntries.length) % filteredSearchEntries.length);
                  } else if (e.key === 'Enter' && filteredSearchEntries.length > 0) {
                    e.preventDefault();
                    const picked = filteredSearchEntries[searchIndex] || filteredSearchEntries[0];
                    if (picked) {
                      setSearchOpen(false);
                      setSearchQuery('');
                      setSearchIndex(0);
                      router.push(`/apps/${applicationId}/${picked.segment}`);
                    }
                  }
                }}
                placeholder="Jump to a section..."
                className="flex-1 text-sm text-[#18181B] placeholder:text-[#71717A] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs text-[#71717A] hover:text-[#18181B]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-1.5">
              {filteredSearchEntries.length === 0 ? (
                <p className="p-4 text-xs text-center text-[#71717A]">
                  No matching navigation sections
                </p>
              ) : (
                filteredSearchEntries.map((entry, idx) => {
                  const Icon = entry.icon;
                  return (
                    <button
                      key={entry.segment}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery('');
                        setSearchIndex(0);
                        router.push(`/apps/${applicationId}/${entry.segment}`);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-[#18181B] transition-colors ${
                        idx === searchIndex ? 'bg-[#EFEFEF]' : 'hover:bg-[#EFEFEF]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-3.5 h-3.5 text-[#6C47FF]" />
                        <span className="font-medium">{entry.label}</span>
                      </span>
                      <span className="text-[11px] text-[#71717A]">{entry.group}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
