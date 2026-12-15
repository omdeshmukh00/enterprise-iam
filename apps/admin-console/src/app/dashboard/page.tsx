'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/AuthContext';
import { api, ConsentItem } from '../../lib/api';
import {
  User,
  KeyRound,
  Laptop,
  History,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Link2Off,
  Loader2,
  AppWindow,
} from 'lucide-react';

const WORKSPACE_APPS = [
  {
    clientId: 'identityhub-crm',
    shortLabel: 'CRM',
    name: 'IdentityHub Enterprise CRM',
    subtitle: 'Port 3001 • Customer & Pipeline Management',
    url: 'http://localhost:3001',
  },
  {
    clientId: 'identityhub-analytics',
    shortLabel: 'DATA',
    name: 'IdentityHub Analytics',
    subtitle: 'Port 3002 • Security Telemetry & Metrics',
    url: 'http://localhost:3002',
  },
];

export default function DashboardPage() {
  const { user, isAdmin } = useAuth();
  const [consents, setConsents] = useState<ConsentItem[]>([]);
  const [isLoadingConsents, setIsLoadingConsents] = useState(true);
  const [revokingClientId, setRevokingClientId] = useState<string | null>(null);

  const loadConsents = useCallback(async () => {
    setIsLoadingConsents(true);
    try {
      const res = await api.user.getConsents();
      setConsents(res.consents || []);
    } catch {
      setConsents([]);
    } finally {
      setIsLoadingConsents(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadConsents();
    }
  }, [user, loadConsents]);

  const handleRevokeConsent = async (clientId: string) => {
    setRevokingClientId(clientId);
    try {
      await api.user.revokeConsent(clientId);
      setConsents((prev) => prev.filter((c) => c.clientId !== clientId));
    } finally {
      setRevokingClientId(null);
    }
  };

  if (!user) return null;

  const connectedClientIds = new Set(consents.map((c) => c.clientId));

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-slate-200 gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome, {user.firstName} {user.lastName}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage your centralized enterprise credentials, sessions, and security activity.
          </p>
        </div>
        <div className="flex items-center space-x-3">
          {isAdmin && (
            <Link
              href="/admin"
              className="inline-flex items-center space-x-2 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-xs font-semibold shadow-sm transition-colors"
            >
              <span>Admin Console</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Account Status Card */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="flex items-start space-x-4">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 flex-shrink-0">
            <User className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">IdentityHub Account</p>
            <p className="text-sm font-bold text-slate-900 mt-0.5">{user.email}</p>
            <div className="flex items-center space-x-2 mt-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                {user.role}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                  user.status === 'ACTIVE'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {user.status}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-start space-x-4 border-t md:border-t-0 md:border-l border-slate-100 md:pl-6 pt-4 md:pt-0">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${
              user.emailVerified
                ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                : 'bg-amber-50 text-amber-600 border border-amber-100'
            }`}
          >
            {user.emailVerified ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Email Verification</p>
            <p className="text-sm font-bold text-slate-900 mt-0.5">
              {user.emailVerified ? 'Verified' : 'Pending Verification'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {user.emailVerifiedAt
                ? `Confirmed on ${new Date(user.emailVerifiedAt).toLocaleDateString()}`
                : 'Check inbox for verification email'}
            </p>
          </div>
        </div>

        <div className="flex items-start space-x-4 border-t md:border-t-0 md:border-l border-slate-100 md:pl-6 pt-4 md:pt-0">
          <div className="w-10 h-10 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-600 flex-shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Last Authentication</p>
            <p className="text-sm font-bold text-slate-900 mt-0.5">
              {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'First session'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Account created {new Date(user.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div>
        <h2 className="text-sm font-bold text-slate-900 mb-4">Security & Account Settings</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            href="/profile"
            className="group p-5 bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
          >
            <div className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <User className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
              Personal Profile
            </h3>
            <p className="text-xs text-slate-500 mt-1">Update your display name and contact preferences.</p>
          </Link>

          <Link
            href="/security"
            className="group p-5 bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
          >
            <div className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <KeyRound className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
              Security & Password
            </h3>
            <p className="text-xs text-slate-500 mt-1">Change your account password and review protection.</p>
          </Link>

          <Link
            href="/sessions"
            className="group p-5 bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
          >
            <div className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <Laptop className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
              Active Sessions
            </h3>
            <p className="text-xs text-slate-500 mt-1">View connected devices and revoke unauthorized access.</p>
          </Link>

          <Link
            href="/activity"
            className="group p-5 bg-white rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all"
          >
            <div className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <History className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
              Security Activity
            </h3>
            <p className="text-xs text-slate-500 mt-1">Review recent logins, logouts, and account changes.</p>
          </Link>
        </div>
      </div>

      {/* Connected Applications (Real OAuth Consents Granted by This Account) */}
      <div className="p-6 bg-white rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Connected Applications</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Applications you have explicitly authorized with your IdentityHub account.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {isLoadingConsents ? 'Loading...' : `${consents.length} Connected`}
          </span>
        </div>

        {isLoadingConsents ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
          </div>
        ) : consents.length === 0 ? (
          <div className="p-6 bg-slate-50 border border-dashed border-slate-200 rounded-lg text-center space-y-1.5">
            <AppWindow className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-xs font-semibold text-slate-700">No applications connected yet</p>
            <p className="text-[11px] text-slate-500 max-w-md mx-auto">
              Applications will appear here only after you sign in to them via IdentityHub SSO and grant access on the consent screen.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {consents.map((consent) => (
              <div
                key={consent.id}
                className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3 hover:bg-slate-50/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center space-x-2">
                      <h3 className="text-sm font-semibold text-slate-900">{consent.clientName}</h3>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Connected
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">{consent.clientId}</p>
                  </div>
                  <span className="text-[10px] text-slate-400 whitespace-nowrap">
                    {new Date(consent.grantedAt).toLocaleDateString()}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {consent.scopes.map((scope) => (
                    <span
                      key={scope}
                      className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold"
                    >
                      {scope}
                    </span>
                  ))}
                </div>

                <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                  {consent.launchUrl && (
                    <a
                      href={consent.launchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center space-x-1 px-2.5 py-1 border border-slate-300 rounded-md text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={revokingClientId === consent.clientId}
                    onClick={() => handleRevokeConsent(consent.clientId)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 border border-red-200 text-red-700 hover:bg-red-50 rounded-md text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    <Link2Off className="w-3 h-3" />
                    <span>{revokingClientId === consent.clientId ? 'Revoking...' : 'Revoke'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Available Workspace Applications (Launcher, not yet connected until consented) */}
      <div className="p-6 bg-white rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Workspace Applications</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            First-party enterprise applications available for Single Sign-On. Launching an unlinked app will prompt for your consent.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {WORKSPACE_APPS.map((appItem) => {
            const isConnected = connectedClientIds.has(appItem.clientId);
            return (
              <div
                key={appItem.clientId}
                className="border border-slate-200 rounded-lg p-4 flex items-center justify-between hover:bg-slate-50/50 transition-colors"
              >
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold text-sm">
                    {appItem.shortLabel}
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <h3 className="text-sm font-semibold text-slate-900">{appItem.name}</h3>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          isConnected
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isConnected ? 'Connected' : 'Not Connected'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">{appItem.subtitle}</p>
                  </div>
                </div>
                <a
                  href={appItem.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 border border-slate-300 rounded-md text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 transition-colors"
                >
                  <span>{isConnected ? 'Launch' : 'Connect'}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
