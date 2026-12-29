'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  Plus,
} from 'lucide-react';
import { ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationServicesPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [serviceKey, setServiceKey] = useState('');
  const [appname, setAppname] = useState('');
  const [appUrl, setAppUrl] = useState('http://localhost:5176');
  const [redirectUri, setRedirectUri] = useState('http://localhost:5176/api/auth/callback');
  const [logoutUrl, setLogoutUrl] = useState('http://localhost:5176');
  const [clientType, setClientType] = useState<'CONFIDENTIAL' | 'PUBLIC'>('CONFIDENTIAL');
  const [accessPolicy, setAccessPolicy] = useState<'RBAC' | 'ALL_MEMBERS'>('RBAC');
  const [creating, setCreating] = useState(false);

  const [newCredentialsBanner, setNewCredentialsBanner] = useState<{
    serviceName: string;
    iamSecretKey: string | null;
    iamIdentityUrl: string;
  } | null>(null);

  if (!application) return null;

  if (application.applicationType !== 'B2B') {
    return (
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-8 text-center text-xs text-[#71717A]">
        Connected multi-service architecture is available on B2B Organization applications.
      </div>
    );
  }

  const copyText = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify(`Copied ${label}.`, 'success');
    } catch {
      notify('Copy failed.', 'error');
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await dashboardApi.applications.createService(applicationId, {
        name: name.trim(),
        serviceKey: serviceKey.trim().toLowerCase(),
        appname: appname.trim().toUpperCase(),
        appUrl: appUrl.trim(),
        redirectUri: redirectUri.trim(),
        logoutUrl: logoutUrl.trim() || null,
        clientType,
        accessPolicy,
      });

      setNewCredentialsBanner({
        serviceName: res.service.name,
        iamSecretKey: res.iamSecretKey,
        iamIdentityUrl: res.iamIdentityUrl,
      });

      notify(`Service ${res.service.name} created.`, 'success');
      setShowForm(false);
      setName('');
      setServiceKey('');
      setAppname('');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create service.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (serviceId: string, currentActive: boolean) => {
    try {
      await dashboardApi.applications.updateService(applicationId, serviceId, {
        isActive: !currentActive,
      });
      notify(currentActive ? 'Service suspended.' : 'Service activated.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update service status.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Services</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Connect independent services (Employee Portal, HRM, Finance, Inventory) under{' '}
            <span className="font-medium text-[#18181B]">{application.name}</span> with isolated
            credentials.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((p) => !p)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add service</span>
        </button>
      </div>

      {newCredentialsBanner && (
        <div className="bg-white border border-[#6C47FF]/30 rounded-[14px] p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
            <KeyRound className="w-4 h-4 text-[#6C47FF]" />
            <span>Credentials created for {newCredentialsBanner.serviceName}</span>
          </div>
          <div className="space-y-2 font-mono text-xs bg-[#F6F6F6] border border-[#E4E4E7] rounded-xl p-3.5">
            {newCredentialsBanner.iamSecretKey && (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  IAM_SECRET_KEY={newCredentialsBanner.iamSecretKey}
                </span>
                <button
                  type="button"
                  onClick={() => copyText('IAM_SECRET_KEY', newCredentialsBanner.iamSecretKey!)}
                  className="p-1 rounded bg-white border border-[#E4E4E7] shrink-0"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">IAM_IDENTITY_URL={newCredentialsBanner.iamIdentityUrl}</span>
              <button
                type="button"
                onClick={() => copyText('IAM_IDENTITY_URL', newCredentialsBanner.iamIdentityUrl)}
                className="p-1 rounded bg-white border border-[#E4E4E7] shrink-0"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleAddService}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs"
        >
          <h2 className="text-sm font-semibold text-[#18181B]">Register organization service</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Service name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (!serviceKey) {
                    setServiceKey(v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
                  }
                  if (!appname) {
                    setAppname(
                      `${(application.organizationSlug || 'ORG').toUpperCase()}-${v
                        .toUpperCase()
                        .replace(/[^A-Z0-9]+/g, '-')
                        .replace(/^-|-$/g, '')}`
                    );
                  }
                }}
                placeholder="Neon Inventory"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Service key</label>
              <input
                type="text"
                required
                value={serviceKey}
                onChange={(e) => setServiceKey(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                placeholder="inventory"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Service identifier (appname)</label>
              <input
                type="text"
                required
                value={appname}
                onChange={(e) => setAppname(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="NEON-INVENTORY"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Application URL</label>
              <input
                type="url"
                required
                value={appUrl}
                onChange={(e) => {
                  setAppUrl(e.target.value);
                  setRedirectUri(`${e.target.value.replace(/\/$/, '')}/api/auth/callback`);
                  setLogoutUrl(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Authorized redirect URL</label>
              <input
                type="url"
                required
                value={redirectUri}
                onChange={(e) => setRedirectUri(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Authorized logout URL</label>
              <input
                type="url"
                value={logoutUrl}
                onChange={(e) => setLogoutUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Client type</label>
              <select
                value={clientType}
                onChange={(e) => setClientType(e.target.value as 'CONFIDENTIAL' | 'PUBLIC')}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white"
              >
                <option value="CONFIDENTIAL">CONFIDENTIAL (Server SDK w/ IAM_SECRET_KEY)</option>
                <option value="PUBLIC">PUBLIC (SPA / Mobile w/ PKCE only)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Access policy</label>
              <select
                value={accessPolicy}
                onChange={(e) => setAccessPolicy(e.target.value as 'RBAC' | 'ALL_MEMBERS')}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white"
              >
                <option value="RBAC">RBAC (Explicit employee permission required)</option>
                <option value="ALL_MEMBERS">ALL_MEMBERS (Any org member)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{creating ? 'Creating...' : 'Create service'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {application.services.map((srv) => (
          <div
            key={srv.id}
            className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 flex flex-col gap-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#18181B]">{srv.name}</h3>
                    <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-mono text-[#18181B]">
                      {srv.appname}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-medium text-[#71717A]">
                      {srv.accessPolicy}
                    </span>
                  </div>
                  <a
                    href={srv.appUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#71717A] hover:text-[#6C47FF] mt-0.5"
                  >
                    <span>{srv.appUrl}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="w-36">
                <ToggleSwitch
                  label={srv.isActive ? 'Active' : 'Suspended'}
                  checked={srv.isActive}
                  onChange={() => handleToggleActive(srv.id, srv.isActive)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="px-3.5 py-2.5 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                    IAM_IDENTITY_URL
                  </p>
                  <p className="font-mono text-[#18181B] truncate">{srv.iamIdentityUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('IAM_IDENTITY_URL', srv.iamIdentityUrl)}
                  className="p-1.5 rounded bg-white border border-[#E4E4E7] shrink-0"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>

              <div className="px-3.5 py-2.5 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                    Active credential mask
                  </p>
                  <p className="font-mono text-[#18181B] truncate">
                    {srv.credentials.find((c) => c.isActive)?.secretMask || 'Public PKCE client'}
                  </p>
                </div>
                <Check className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
