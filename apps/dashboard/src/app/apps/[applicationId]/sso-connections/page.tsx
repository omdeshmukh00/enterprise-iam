'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Info,
  KeyRound,
  Loader2,
  Search,
} from 'lucide-react';
import type { SsoConnectionItem } from '@identityhub/shared-types';
import { GoogleLogoIcon, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationSsoConnectionsPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();
  const router = useRouter();

  const [tab, setTab] = useState<'ALL' | 'SOCIAL'>('ALL');
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [connections, setConnections] = useState<SsoConnectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [enabling, setEnabling] = useState(false);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    try {
      const res = await dashboardApi.applications.getSsoConnections(applicationId);
      setConnections(res.ssoConnections || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load SSO connections.', 'error');
    } finally {
      setLoading(false);
    }
  }, [applicationId, notify]);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  const googleConn = useMemo(
    () => connections.find((c) => c.provider === 'google') || null,
    [connections]
  );

  const filteredConnections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((c) => {
      if (tab === 'SOCIAL' && c.type !== 'SOCIAL') return false;
      if (!q) return true;
      return (
        c.provider.toLowerCase().includes(q) ||
        c.type.toLowerCase().includes(q) ||
        (c.customAppName || '').toLowerCase().includes(q)
      );
    });
  }, [connections, tab, search]);

  const handleEnableGoogleAndConfigure = async () => {
    setMenuOpen(false);
    if (googleConn && !googleConn.enabled) {
      setEnabling(true);
      try {
        await dashboardApi.applications.updateGoogleSso(applicationId, {
          enabled: true,
          useCustomCredentials: googleConn.useCustomCredentials,
          customClientId: googleConn.customClientId,
          customAppName: googleConn.customAppName,
          allowedDomains: googleConn.allowedDomains,
          scopes: googleConn.scopes,
          alwaysSelectAccount: googleConn.alwaysSelectAccount,
          linkEmailToExisting: googleConn.linkEmailToExisting,
        });
        await reload();
        notify('Google SSO connection enabled.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to enable Google SSO.', 'error');
        setEnabling(false);
        return;
      } finally {
        setEnabling(false);
      }
    }
    router.push(`/apps/${applicationId}/sso-connections/google`);
  };

  if (!application || loading) {
    return (
      <div className="py-12 flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">SSO connections</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Manage social login providers and configure custom Google Cloud Console OAuth credentials.
          </p>
        </div>

        <div className="relative">
          <button
            type="button"
            disabled={enabling}
            onClick={() => setMenuOpen((p) => !p)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-50"
          >
            {enabling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Add connection</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[#E4E4E7] bg-white shadow-md p-1.5 z-30">
              <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                Social providers
              </p>
              <button
                type="button"
                onClick={() => void handleEnableGoogleAndConfigure()}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-[#18181B] hover:bg-[#F6F6F6]"
              >
                <span className="flex items-center gap-2 font-medium">
                  <GoogleLogoIcon />
                  <span>Google</span>
                </span>
                <span className="text-[10px] text-[#6C47FF] font-semibold">
                  {googleConn?.enabled ? 'Configure' : 'Enable'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-[#E4E4E7] flex items-center gap-6">
        {(
          [
            { id: 'ALL', label: 'All' },
            { id: 'SOCIAL', label: 'Social' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors ${
              tab === item.id
                ? 'border-[#18181B] text-[#18181B]'
                : 'border-transparent text-[#71717A] hover:text-[#18181B]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Search Bar */}
      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search..."
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#18181B] placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
        />
      </div>

      {/* Providers Table Card */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-hidden shadow-2xs">
        <div className="grid grid-cols-12 px-5 py-2.5 border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-medium text-[#71717A]">
          <div className="col-span-6">Provider</div>
          <div className="col-span-6">Configuration</div>
        </div>

        <div className="divide-y divide-[#E4E4E7]">
          {filteredConnections.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#71717A]">
              No matching SSO providers found.
            </div>
          ) : (
            filteredConnections.map((conn) => (
              <Link
                key={conn.id}
                href={`/apps/${applicationId}/sso-connections/${conn.provider}`}
                className="grid grid-cols-12 items-center px-5 py-4 hover:bg-[#FAFAFA] transition-colors"
              >
                <div className="col-span-6 flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl border border-[#E4E4E7] bg-[#F6F6F6] flex items-center justify-center shrink-0">
                    <GoogleLogoIcon />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#18181B] capitalize">
                      {conn.provider}
                    </p>
                    <p className="text-[11px] text-[#71717A]">Social provider</p>
                  </div>
                </div>

                <div className="col-span-6 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                        conn.enabled
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
                      }`}
                    >
                      {conn.enabled ? 'Used for sign-in' : 'Disabled'}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                        conn.useCustomCredentials
                          ? 'bg-[#6C47FF]/10 text-[#6C47FF] border-[#6C47FF]/25'
                          : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
                      }`}
                    >
                      {conn.useCustomCredentials ? (
                        <KeyRound className="w-3 h-3" />
                      ) : (
                        <Globe className="w-3 h-3" />
                      )}
                      <span>
                        {conn.useCustomCredentials
                          ? conn.customAppName
                            ? `Custom credentials (${conn.customAppName})`
                            : 'Custom credentials'
                          : 'Shared credentials'}
                      </span>
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#71717A] shrink-0" />
                </div>
              </Link>
            ))
          )}
        </div>
      </div>

      {/* Info Banner */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2 text-xs text-[#71717A]">
          <Info className="w-4 h-4 text-[#6C47FF] shrink-0" />
          <span>
            {googleConn?.useCustomCredentials
              ? 'Custom Google OAuth credentials are active. Users signing in with Google see the App Name configured in your Google Cloud Console project.'
              : "You'll need to add custom credentials for your SSO connections in Google Cloud Console so Google shows your own App Name."}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <a
            href="https://console.cloud.google.com/apis/credentials"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-[#18181B] hover:text-[#6C47FF]"
          >
            <span>console.google.com</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <Link
            href={`/apps/${applicationId}/sso-connections/google`}
            className="inline-flex items-center gap-1 font-semibold text-[#6C47FF] hover:underline"
          >
            <span>Configure Google</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}
