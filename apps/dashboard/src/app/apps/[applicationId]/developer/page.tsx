'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Code2, Copy } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';

export default function ApplicationDeveloperPage() {
  const { application } = useApplication();
  const { notify } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!application) return null;

  const baseUrl = 'http://localhost:5000';
  const endpoints = [
    { label: 'IAM_IDENTITY_URL (Primary)', value: application.iamIdentityUrl },
    { label: 'OIDC Discovery Metadata', value: application.oidcDiscoveryUrl },
    { label: 'JSON Web Key Set (JWKS)', value: `${baseUrl}/.well-known/jwks.json` },
    { label: 'OAuth 2.0 Authorization Endpoint', value: `${baseUrl}/oauth/authorize` },
    { label: 'OAuth 2.0 Token Endpoint', value: `${baseUrl}/oauth/token` },
    { label: 'OIDC UserInfo Endpoint', value: `${baseUrl}/oidc/userinfo` },
    { label: 'SDK Introspection Endpoint', value: `${baseUrl}/api/sdk/verify` },
    { label: 'Isolated App Logout Endpoint', value: `${baseUrl}/oauth/app-logout` },
  ];

  const handleCopy = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(label);
      notify(`Copied ${label}.`, 'success');
      setTimeout(() => setCopiedKey((p) => (p === label ? null : p)), 2000);
    } catch {
      notify('Copy failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Developer</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            OAuth 2.0 + OIDC endpoints and application identifiers for {application.name}.
          </p>
        </div>
        <Link
          href={`/apps/${application.id}/credentials`}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
        >
          Manage API credentials
        </Link>
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
        {endpoints.map((ep) => (
          <div
            key={ep.label}
            className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#18181B]">{ep.label}</p>
              <p className="text-xs font-mono text-[#71717A] break-all">{ep.value}</p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(ep.label, ep.value)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium shrink-0"
            >
              {copiedKey === ep.label ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        ))}
      </div>

      {application.clients.length > 0 && (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
            <Code2 className="w-4 h-4 text-[#6C47FF]" />
            <span>Registered OAuth clients</span>
          </div>
          <div className="divide-y divide-[#E4E4E7] text-xs">
            {application.clients.map((cl) => (
              <div key={cl.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#18181B]">{cl.name}</p>
                  <p className="font-mono text-[#71717A]">
                    client_id: {cl.clientId}
                    {cl.appname ? ` · appname: ${cl.appname}` : ''}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-semibold">
                  {cl.clientType}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
