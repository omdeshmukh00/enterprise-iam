'use client';

import React, { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { dashboardApi, type UserAppServiceClient } from '@/lib/api';

interface PersonalAppQuickstartProps {
  app: UserAppServiceClient;
  oidcDiscoveryUrl: string;
}

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

export function PersonalAppQuickstart({ app, oidcDiscoveryUrl }: PersonalAppQuickstartProps) {
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [isRotating, setIsRotating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleRotate = async () => {
    setIsRotating(true);
    setError(null);
    try {
      const res = await dashboardApi.apps.rotateClientSecret(app.clientId);
      setRevealedSecret(res.clientSecret);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate client secret.');
    } finally {
      setIsRotating(false);
    }
  };

  const envSnippet = [
    `OIDC_DISCOVERY_URL=${oidcDiscoveryUrl}`,
    `IDENTITYHUB_CLIENT_ID=${app.clientId}`,
    `IDENTITYHUB_CLIENT_SECRET=${revealedSecret || '<rotate-or-paste-one-time-secret>'}`,
    `IDENTITYHUB_REDIRECT_URI=${app.redirectUris[0] || 'http://localhost:4000/api/auth/callback'}`,
  ].join('\n');

  return (
    <div className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">{app.name}</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-700">
                {app.clientType}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-mono">{app.clientId}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`${WEB_URL}/sso/login?client_id=${encodeURIComponent(app.clientId)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <span>Preview Login UI</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>
          <button
            type="button"
            disabled={isRotating}
            onClick={handleRotate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            {isRotating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Rotate Client Secret</span>
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Client ID</span>
            <button
              type="button"
              onClick={() => copyValue('cid', app.clientId)}
              className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900"
            >
              {copiedKey === 'cid' ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>Copy</span>
            </button>
          </div>
          <p className="mt-1 font-mono text-xs text-slate-900 break-all">{app.clientId}</p>
        </div>

        <div className="p-3.5 rounded-xl bg-white border border-slate-200">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Client Secret (API Key)</span>
            {revealedSecret && (
              <button
                type="button"
                onClick={() => copyValue('sec', revealedSecret)}
                className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900"
              >
                {copiedKey === 'sec' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>Copy</span>
              </button>
            )}
          </div>
          <p className="mt-1 font-mono text-xs text-slate-900 break-all">
            {revealedSecret || '•••••••••••••••••••••••• (click Rotate to issue new one-time secret)'}
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="text-[11px] text-slate-500 block">OIDC Discovery URL</span>
          <span className="font-mono text-slate-900">{oidcDiscoveryUrl}</span>
        </div>
        <button
          type="button"
          onClick={() => copyValue('oidc', oidcDiscoveryUrl)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
        >
          {copiedKey === 'oidc' ? (
            <Check className="w-3 h-3 text-emerald-600" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          <span>Copy URL</span>
        </button>
      </div>

      <div className="rounded-xl bg-slate-950 p-4 text-xs font-mono text-slate-100 space-y-2">
        <div className="flex items-center justify-between text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Code2 className="w-3.5 h-3.5" /> .env Integration Snippet
          </span>
          <button
            type="button"
            onClick={() => copyValue('env', envSnippet)}
            className="inline-flex items-center gap-1 text-slate-200 hover:text-white"
          >
            {copiedKey === 'env' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>Copy .env</span>
          </button>
        </div>
        <pre className="whitespace-pre-wrap break-all leading-relaxed">{envSnippet}</pre>
      </div>
    </div>
  );
}
