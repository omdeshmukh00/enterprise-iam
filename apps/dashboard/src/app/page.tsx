'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Building2,
  KeyRound,
  LayoutGrid,
  Loader2,
  Plus,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { CreateApplicationModal } from '@/components/CreateApplicationModal';
import { OrgSuiteWorkspace } from '@/components/OrgSuiteWorkspace';
import { PersonalAppQuickstart } from '@/components/PersonalAppQuickstart';
import {
  dashboardApi,
  type UserAppOrganizationSuite,
  type UserAppServiceClient,
} from '@/lib/api';

function ApplicationsPortalContent() {
  const searchParams = useSearchParams();
  const [suites, setSuites] = useState<UserAppOrganizationSuite[]>([]);
  const [personalApps, setPersonalApps] = useState<UserAppServiceClient[]>([]);
  const [oidcDiscoveryUrl, setOidcDiscoveryUrl] = useState(
    'http://localhost:5000/.well-known/openid-configuration'
  );
  const [selected, setSelected] = useState<{ kind: 'org' | 'personal'; id: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.apps.getOverview();
      setSuites(res.organizationSuites || []);
      setPersonalApps(res.personalApps || []);
      if (res.oidcDiscoveryUrl) setOidcDiscoveryUrl(res.oidcDiscoveryUrl);

      setSelected((prev) => {
        if (prev) return prev;
        if (res.organizationSuites.length > 0) {
          return { kind: 'org', id: res.organizationSuites[0].id };
        }
        if (res.personalApps.length > 0) {
          return { kind: 'personal', id: res.personalApps[0].clientId };
        }
        return null;
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setShowCreateModal(true);
    }
  }, [searchParams]);

  const allCards = [
    ...suites.map((s) => ({ kind: 'org' as const, id: s.id, suite: s })),
    ...personalApps.map((p) => ({ kind: 'personal' as const, id: p.clientId, app: p })),
  ];

  const activeSuite =
    selected?.kind === 'org' ? suites.find((s) => s.id === selected.id) || null : null;
  const activePersonal =
    selected?.kind === 'personal'
      ? personalApps.find((p) => p.clientId === selected.id) || null
      : null;

  const workspaceLabel = activeSuite
    ? activeSuite.name
    : activePersonal
    ? activePersonal.name
    : 'Your Applications';

  return (
    <DashboardShell
      title="Your Applications"
      subtitle="Create and configure white-labeled B2B Organization Suites or standalone Personal OAuth 2.0 projects."
      workspaceLabel={workspaceLabel}
      onCreateApplication={() => setShowCreateModal(true)}
    >
      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
        </div>
      ) : allCards.length === 0 ? (
        <div className="p-10 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 text-center space-y-3">
          <LayoutGrid className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-sm font-semibold text-slate-900">No applications yet</h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Create your first B2B Organization Suite (with custom branding &amp; employee service
            matrix) or Personal OAuth Project to get instant Client ID &amp; Secret credentials.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Application</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* App Cards Grid (YOUR APP 1, YOUR APP 2...) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {allCards.map((item, idx) => {
              const isSelected = selected?.kind === item.kind && selected?.id === item.id;
              if (item.kind === 'org') {
                const s = item.suite;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelected({ kind: 'org', id: s.id })}
                    className={`p-4 rounded-xl border text-left transition ${
                      isSelected
                        ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                        : 'border-slate-200/80 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        YOUR APP {idx + 1}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200">
                        B2B Suite
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-lg text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: s.primaryColor || '#0F172A' }}
                      >
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{s.name}</p>
                        <p className="text-[11px] font-mono text-slate-500 truncate">/{s.slug}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-[11px] text-slate-500">
                      {s.services.length} services · {s.members.length} members · Role: {s.role}
                    </p>
                  </button>
                );
              }

              const p = item.app;
              return (
                <button
                  key={p.clientId}
                  type="button"
                  onClick={() => setSelected({ kind: 'personal', id: p.clientId })}
                  className={`p-4 rounded-xl border text-left transition ${
                    isSelected
                      ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                      : 'border-slate-200/80 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      YOUR APP {idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      Personal App
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">{p.clientId}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-slate-500 truncate">
                    {p.redirectUris[0] || 'No redirect URI'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Active Workspace / Quickstart Detail */}
          {activeSuite && (
            <OrgSuiteWorkspace
              suite={activeSuite}
              oidcDiscoveryUrl={oidcDiscoveryUrl}
              onRefresh={loadOverview}
            />
          )}

          {activePersonal && (
            <PersonalAppQuickstart app={activePersonal} oidcDiscoveryUrl={oidcDiscoveryUrl} />
          )}
        </div>
      )}

      <CreateApplicationModal
        isOpen={showCreateModal}
        oidcDiscoveryUrl={oidcDiscoveryUrl}
        onClose={() => setShowCreateModal(false)}
        onCreated={async (target) => {
          await loadOverview();
          if (target) setSelected(target);
        }}
      />
    </DashboardShell>
  );
}

export default function DashboardHomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <ApplicationsPortalContent />
    </Suspense>
  );
}
