'use client';

import React, { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';
import {
  clearOneTimeClientSecret,
  setOneTimeClientSecret,
} from '@/lib/ephemeralSecretStore';

export default function ApplicationCredentialsPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [newKeyName, setNewKeyName] = useState('Production Server Key');
  const [creating, setCreating] = useState(false);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [revokeTargetId, setRevokeTargetId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<{
    label: string;
    rawSecret: string;
    identityUrl: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!application) return null;

  const targetClientId = selectedClientId || application.primaryClientId || application.clients[0]?.clientId || '';

  const copyText = async (id: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(id);
      notify('Copied to clipboard.', 'success');
      setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
    } catch {
      notify('Copy failed.', 'error');
    }
  };

  const resolveIdentityUrlForClient = (clientId: string) => {
    const cl = application.clients.find((c) => c.clientId === clientId);
    if (cl?.appname) {
      return `http://localhost:5000/oauth/authorize?appname=${encodeURIComponent(cl.appname)}`;
    }
    return `http://localhost:5000/oauth/authorize?client_id=${encodeURIComponent(clientId)}`;
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetClientId) return;
    setCreating(true);
    try {
      const res = await dashboardApi.applications.createCredential(applicationId, {
        clientId: targetClientId,
        name: newKeyName.trim() || 'Server Secret',
      });
      setOneTimeClientSecret(res.credential.clientId, res.rawSecret);
      setRevealedSecret({
        label: `${res.credential.name} (${res.credential.clientId})`,
        rawSecret: res.rawSecret,
        identityUrl: resolveIdentityUrlForClient(res.credential.clientId),
      });
      notify('New secret generated. Copy it now before leaving this view.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create key.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRotate = async (credId: string, clientId: string) => {
    setRotatingId(credId);
    try {
      const res = await dashboardApi.applications.rotateCredential(applicationId, credId);
      setOneTimeClientSecret(clientId, res.rawSecret);
      setRevealedSecret({
        label: `Rotated secret (${clientId})`,
        rawSecret: res.rawSecret,
        identityUrl: resolveIdentityUrlForClient(clientId),
      });
      notify('Credential rotated. Previous secret hash has been invalidated.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to rotate key.', 'error');
    } finally {
      setRotatingId(null);
    }
  };

  const handleRevokeConfirm = async () => {
    if (!revokeTargetId) return;
    setRevoking(true);
    try {
      const revokedCred = application.credentials.find((c) => c.id === revokeTargetId);
      await dashboardApi.applications.revokeCredential(applicationId, revokeTargetId);
      if (revokedCred?.clientId) {
        clearOneTimeClientSecret(revokedCred.clientId);
      }
      notify('Credential revoked.', 'success');
      setRevokeTargetId(null);
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to revoke credential.', 'error');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#18181B]">API credentials</h1>
        <p className="text-xs text-[#71717A] mt-0.5">
          Two-variable backend configuration (<code className="font-mono text-[#18181B]">IAM_SECRET_KEY</code>{' '}
          &amp; <code className="font-mono text-[#18181B]">IAM_IDENTITY_URL</code>). Raw secrets
          are hashed via SHA-256 and displayed once upon creation or rotation.
        </p>
      </div>

      {/* One-time raw secret reveal */}
      {revealedSecret && (
        <div className="bg-white border border-[#6C47FF]/30 rounded-[14px] p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <KeyRound className="w-4 h-4 text-[#6C47FF]" />
              <span>{revealedSecret.label} — copy now</span>
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-xs text-[#71717A] hover:text-[#18181B]"
            >
              Dismiss
            </button>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">IAM_SECRET_KEY={revealedSecret.rawSecret}</span>
              <button
                type="button"
                onClick={() => copyText('reveal-sk', revealedSecret.rawSecret)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#E4E4E7] text-[11px] font-sans font-medium shrink-0"
              >
                {copiedId === 'reveal-sk' ? (
                  <Check className="w-3 h-3 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>Copy key</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">IAM_IDENTITY_URL={revealedSecret.identityUrl}</span>
              <button
                type="button"
                onClick={() => copyText('reveal-url', revealedSecret.identityUrl)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#E4E4E7] text-[11px] font-sans font-medium shrink-0"
              >
                {copiedId === 'reveal-url' ? (
                  <Check className="w-3 h-3 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>Copy URL</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate New Key */}
      <form
        onSubmit={handleCreateKey}
        className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 flex flex-wrap items-end gap-3 shadow-2xs"
      >
        {application.clients.length > 1 && (
          <div className="space-y-1 min-w-[200px] flex-1">
            <label className="text-xs font-medium text-[#18181B]">Target client / service</label>
            <select
              value={targetClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white"
            >
              {application.clients.map((cl) => (
                <option key={cl.id} value={cl.clientId}>
                  {cl.name} ({cl.appname || cl.clientId})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1 min-w-[200px] flex-1">
          <label className="text-xs font-medium text-[#18181B]">Key label</label>
          <input
            type="text"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Primary Server Key"
            className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={creating || !targetClientId}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Create key</span>
        </button>
      </form>

      {/* Masked Key Registry */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center justify-between">
          <span className="text-xs font-semibold text-[#18181B]">Active &amp; rotated credentials</span>
          <span className="text-[11px] text-[#71717A]">{application.credentials.length} key(s)</span>
        </div>

        {application.credentials.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#71717A]">
            No confidential credentials exist yet (public clients authenticate safely with PKCE S256).
          </div>
        ) : (
          <div className="divide-y divide-[#E4E4E7] text-xs">
            {application.credentials.map((cred) => (
              <div
                key={cred.id}
                className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#18181B]">{cred.name}</span>
                    <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px]">
                      {cred.clientId}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        cred.isActive && !cred.revokedAt
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-red-50 text-[#DC2626] border-red-200'
                      }`}
                    >
                      {cred.isActive && !cred.revokedAt ? 'Active' : 'Revoked'}
                    </span>
                  </div>
                  <p className="font-mono text-[#71717A]">
                    {cred.secretMask} · Created {new Date(cred.createdAt).toLocaleDateString()}
                    {cred.lastUsedAt ? ` · Last used ${new Date(cred.lastUsedAt).toLocaleDateString()}` : ''}
                  </p>
                </div>

                {cred.isActive && !cred.revokedAt && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={rotatingId === cred.id}
                      onClick={() => handleRotate(cred.id, cred.clientId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] font-medium"
                    >
                      <RefreshCw className={`w-3 h-3 ${rotatingId === cred.id ? 'animate-spin' : ''}`} />
                      <span>Rotate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevokeTargetId(cred.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-medium"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Revoke</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-4 rounded-xl bg-white border border-[#E4E4E7] flex items-start gap-3 text-xs text-[#71717A]">
        <ShieldAlert className="w-4 h-4 text-[#6C47FF] shrink-0 mt-0.5" />
        <span>
          Never commit <code className="font-mono text-[#18181B]">IAM_SECRET_KEY</code> to Git or
          expose it in browser bundles (<code className="font-mono">NEXT_PUBLIC_*</code> /{' '}
          <code className="font-mono">VITE_*</code>). Public SPAs and mobile clients should authenticate
          exclusively via PKCE (<code className="font-mono">S256</code>).
        </span>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTargetId)}
        title="Revoke secret key?"
        description="Any server application using this IAM_SECRET_KEY will immediately fail token verification."
        confirmLabel="Revoke credential"
        destructive
        loading={revoking}
        onCancel={() => setRevokeTargetId(null)}
        onConfirm={handleRevokeConfirm}
      />
    </div>
  );
}
