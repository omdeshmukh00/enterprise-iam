'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RotateCw,
  X,
} from 'lucide-react';
import { ConfirmDialog, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';
import {
  getOneTimeClientSecret,
  setOneTimeClientSecret,
} from '@/lib/ephemeralSecretStore';

export default function ApplicationServicesPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [serviceKey, setServiceKey] = useState('');
  const [appname, setAppname] = useState('');
  const [appUrl, setAppUrl] = useState('http://localhost:5174');
  const [redirectUri, setRedirectUri] = useState('http://localhost:5174/api/auth/callback');
  const [logoutUrl, setLogoutUrl] = useState('http://localhost:5174');
  const [clientType, setClientType] = useState<'CONFIDENTIAL' | 'PUBLIC'>('CONFIDENTIAL');
  const [accessPolicy, setAccessPolicy] = useState<'RBAC' | 'ALL_MEMBERS'>('RBAC');
  const [creating, setCreating] = useState(false);

  const [newCredentialsBanner, setNewCredentialsBanner] = useState<{
    serviceName: string;
    iamSecretKey: string | null;
    iamIdentityUrl: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedServices, setRevealedServices] = useState<Record<string, boolean>>({});
  const [rotateTarget, setRotateTarget] = useState<{
    serviceId: string;
    serviceName: string;
    credId: string | null;
    clientId: string;
    secretMask: string | null;
    identityUrl: string;
  } | null>(null);
  const [rotatingSecret, setRotatingSecret] = useState(false);

  if (!application) return null;

  if (application.applicationType !== 'B2B') {
    return (
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-8 text-center text-xs text-[#71717A]">
        Connected multi-service architecture is available on B2B Organization applications.
      </div>
    );
  }

  const copyText = async (id: string, label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(id);
      notify(`Copied ${label}.`, 'success');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      notify('Copy failed.', 'error');
    }
  };

  const handleConfirmRotateOrCreateSecret = async () => {
    if (!rotateTarget) return;
    setRotatingSecret(true);
    try {
      const res = rotateTarget.credId
        ? await dashboardApi.applications.rotateCredential(applicationId, rotateTarget.credId)
        : await dashboardApi.applications.createCredential(applicationId, {
            clientId: rotateTarget.clientId,
            name: `${rotateTarget.serviceName} Key`,
          });

      setOneTimeClientSecret(rotateTarget.clientId, res.rawSecret);
      setRevealedServices((prev) => ({ ...prev, [rotateTarget.serviceId]: true }));
      setNewCredentialsBanner({
        serviceName: rotateTarget.serviceName,
        iamSecretKey: res.rawSecret,
        iamIdentityUrl: rotateTarget.identityUrl,
      });

      try {
        await navigator.clipboard.writeText(res.rawSecret);
        setCopiedId(`secret-${rotateTarget.serviceId}`);
        setTimeout(
          () => setCopiedId((prev) => (prev === `secret-${rotateTarget.serviceId}` ? null : prev)),
          2000
        );
        notify(
          rotateTarget.credId
            ? `Rotated & copied new IAM_SECRET_KEY for ${rotateTarget.serviceName}.`
            : `Generated & copied IAM_SECRET_KEY for ${rotateTarget.serviceName}.`,
          'success'
        );
      } catch {
        notify(
          `Generated new IAM_SECRET_KEY for ${rotateTarget.serviceName}. Use Copy to copy it.`,
          'success'
        );
      }

      setRotateTarget(null);
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate secret key.', 'error');
    } finally {
      setRotatingSecret(false);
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

      if (res.iamSecretKey && res.service.oauthClientId) {
        setOneTimeClientSecret(res.service.oauthClientId, res.iamSecretKey);
      }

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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <KeyRound className="w-4 h-4 text-[#6C47FF]" />
              <span>Credentials ready for {newCredentialsBanner.serviceName}</span>
            </div>
            <button
              type="button"
              onClick={() => setNewCredentialsBanner(null)}
              title="Dismiss credentials banner"
              aria-label="Dismiss credentials banner"
              className="p-1 rounded hover:bg-[#F6F6F6] text-[#71717A] hover:text-[#18181B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-2 font-mono text-xs bg-[#F6F6F6] border border-[#E4E4E7] rounded-xl p-3.5">
            {newCredentialsBanner.iamSecretKey && (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  IAM_SECRET_KEY={newCredentialsBanner.iamSecretKey}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('banner-sk', 'IAM_SECRET_KEY', newCredentialsBanner.iamSecretKey!)
                  }
                  title="Copy IAM_SECRET_KEY"
                  aria-label="Copy IAM_SECRET_KEY"
                  className="p-1 rounded bg-white border border-[#E4E4E7] shrink-0"
                >
                  {copiedId === 'banner-sk' ? (
                    <Check className="w-3 h-3 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">IAM_IDENTITY_URL={newCredentialsBanner.iamIdentityUrl}</span>
              <button
                type="button"
                onClick={() =>
                  copyText('banner-url', 'IAM_IDENTITY_URL', newCredentialsBanner.iamIdentityUrl)
                }
                title="Copy IAM_IDENTITY_URL"
                aria-label="Copy IAM_IDENTITY_URL"
                className="p-1 rounded bg-white border border-[#E4E4E7] shrink-0"
              >
                {copiedId === 'banner-url' ? (
                  <Check className="w-3 h-3 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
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
                placeholder="Billing Portal"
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
                placeholder="billing"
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
                placeholder="ACME-BILLING"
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
        {application.services.map((srv) => {
          const linkedClient =
            application.clients.find((c) => c.clientId === srv.oauthClientId) || null;
          const activeCred =
            srv.credentials.find((c) => c.isActive && !c.revokedAt) ||
            srv.credentials.find((c) => c.isActive) ||
            null;
          const sessionSecret = srv.oauthClientId
            ? getOneTimeClientSecret(srv.oauthClientId)
            : null;
          const isPublicClient = linkedClient?.clientType === 'PUBLIC';
          const isSecretVisible = Boolean(revealedServices[srv.id] && sessionSecret);

          return (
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
                    onClick={() => copyText(`url-${srv.id}`, 'IAM_IDENTITY_URL', srv.iamIdentityUrl)}
                    title="Copy IAM_IDENTITY_URL"
                    aria-label={`Copy IAM_IDENTITY_URL for ${srv.name}`}
                    className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                  >
                    {copiedId === `url-${srv.id}` ? (
                      <Check className="w-3 h-3 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <div className="px-3.5 py-2.5 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-wider text-[#71717A]">
                      {isPublicClient
                        ? 'Public PKCE Client ID'
                        : sessionSecret
                          ? 'IAM_SECRET_KEY (Session Reveal)'
                          : activeCred
                            ? 'Active credential mask'
                            : 'Secret key'}
                    </p>
                    <p className="font-mono text-[#18181B] truncate">
                      {isPublicClient
                        ? srv.oauthClientId || 'Public PKCE client'
                        : isSecretVisible
                          ? sessionSecret
                          : activeCred?.secretMask || 'No active secret key'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPublicClient ? (
                      srv.oauthClientId && (
                        <button
                          type="button"
                          onClick={() => copyText(`client-${srv.id}`, 'Client ID', srv.oauthClientId!)}
                          title="Copy Public Client ID"
                          aria-label={`Copy Client ID for ${srv.name}`}
                          className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                        >
                          {copiedId === `client-${srv.id}` ? (
                            <Check className="w-3 h-3 text-[#16A34A]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )
                    ) : sessionSecret ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedServices((prev) => ({
                              ...prev,
                              [srv.id]: !prev[srv.id],
                            }))
                          }
                          title={isSecretVisible ? 'Hide secret key' : 'Show secret key'}
                          aria-label={
                            isSecretVisible
                              ? `Hide IAM_SECRET_KEY for ${srv.name}`
                              : `Show IAM_SECRET_KEY for ${srv.name}`
                          }
                          className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                        >
                          {isSecretVisible ? (
                            <EyeOff className="w-3 h-3" />
                          ) : (
                            <Eye className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(`secret-${srv.id}`, 'IAM_SECRET_KEY', sessionSecret)
                          }
                          title="Copy IAM_SECRET_KEY"
                          aria-label={`Copy IAM_SECRET_KEY for ${srv.name}`}
                          className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                        >
                          {copiedId === `secret-${srv.id}` ? (
                            <Check className="w-3 h-3 text-[#16A34A]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                        {activeCred && srv.oauthClientId && (
                          <button
                            type="button"
                            onClick={() =>
                              setRotateTarget({
                                serviceId: srv.id,
                                serviceName: srv.name,
                                credId: activeCred.id,
                                clientId: srv.oauthClientId!,
                                secretMask: activeCred.secretMask,
                                identityUrl: srv.iamIdentityUrl,
                              })
                            }
                            title="Rotate secret key"
                            aria-label={`Rotate IAM_SECRET_KEY for ${srv.name}`}
                            className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                          >
                            <RotateCw className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    ) : srv.oauthClientId ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRotateTarget({
                            serviceId: srv.id,
                            serviceName: srv.name,
                            credId: activeCred?.id || null,
                            clientId: srv.oauthClientId!,
                            secretMask: activeCred?.secretMask || null,
                            identityUrl: srv.iamIdentityUrl,
                          })
                        }
                        title={
                          activeCred
                            ? 'Rotate secret to reveal & copy IAM_SECRET_KEY'
                            : 'Generate & copy IAM_SECRET_KEY'
                        }
                        aria-label={
                          activeCred
                            ? `Rotate and copy IAM_SECRET_KEY for ${srv.name}`
                            : `Generate and copy IAM_SECRET_KEY for ${srv.name}`
                        }
                        className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:bg-[#FAFAFA] shrink-0"
                      >
                        {copiedId === `secret-${srv.id}` ? (
                          <Check className="w-3 h-3 text-[#16A34A]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(rotateTarget)}
        title={
          rotateTarget?.credId
            ? `Rotate & copy secret for ${rotateTarget.serviceName}?`
            : `Generate & copy secret for ${rotateTarget?.serviceName}?`
        }
        description={
          rotateTarget?.credId
            ? `IdentityHub stores only a SHA-256 hash of "${rotateTarget.secretMask}" and displays raw secrets once at creation. Rotating generates a fresh IAM_SECRET_KEY, immediately invalidates the old key, and copies the new secret to your clipboard.`
            : `Generate a new IAM_SECRET_KEY for ${rotateTarget?.serviceName} and copy it to your clipboard.`
        }
        confirmLabel={rotateTarget?.credId ? 'Rotate & copy key' : 'Generate & copy key'}
        destructive={Boolean(rotateTarget?.credId)}
        loading={rotatingSecret}
        onCancel={() => setRotateTarget(null)}
        onConfirm={handleConfirmRotateOrCreateSecret}
      />
    </div>
  );
}
