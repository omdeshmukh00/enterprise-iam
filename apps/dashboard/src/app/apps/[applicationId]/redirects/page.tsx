'use client';

import React, { useEffect, useState } from 'react';
import { Link2, Loader2, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationRedirectsPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [selectedClientId, setSelectedClientId] = useState('');
  const [redirectUris, setRedirectUris] = useState<string[]>([]);
  const [logoutUris, setLogoutUris] = useState<string[]>([]);
  const [newRedirect, setNewRedirect] = useState('');
  const [newLogout, setNewLogout] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!application) return;
    const client =
      application.clients.find((c) => c.clientId === selectedClientId) || application.clients[0];
    if (client) {
      if (!selectedClientId) setSelectedClientId(client.clientId);
      setRedirectUris(client.redirectUris || []);
      setLogoutUris(client.logoutUris || []);
    }
  }, [application, selectedClientId]);

  if (!application) return null;

  const handleSave = async () => {
    if (!selectedClientId || redirectUris.length === 0) {
      notify('At least one valid redirect URL is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await dashboardApi.applications.updateRedirects(applicationId, {
        clientId: selectedClientId,
        redirectUris,
        logoutUris,
      });
      notify('Redirect and logout URLs updated.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save URLs.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Redirect URLs</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Exact redirect URI matching is enforced on every OAuth 2.0 authorization request.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Saving...' : 'Save URLs'}</span>
        </button>
      </div>

      {application.clients.length > 1 && (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-4 flex items-center gap-3">
          <span className="text-xs font-medium text-[#18181B]">Client:</span>
          <select
            value={selectedClientId}
            onChange={(e) => setSelectedClientId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs bg-white"
          >
            {application.clients.map((cl) => (
              <option key={cl.id} value={cl.clientId}>
                {cl.name} ({cl.appname || cl.clientId})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
          <Link2 className="w-4 h-4 text-[#6C47FF]" />
          <span>Authorized Redirect URIs</span>
        </div>
        <div className="space-y-2">
          {redirectUris.map((uri) => (
            <div
              key={uri}
              className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] text-xs font-mono"
            >
              <span className="truncate">{uri}</span>
              <button
                type="button"
                onClick={() => setRedirectUris((p) => p.filter((u) => u !== uri))}
                className="text-[#71717A] hover:text-[#DC2626]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={newRedirect}
            onChange={(e) => setNewRedirect(e.target.value)}
            placeholder="http://localhost:3000/api/auth/callback"
            className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
          />
          <button
            type="button"
            onClick={() => {
              if (!newRedirect.trim()) return;
              if (!redirectUris.includes(newRedirect.trim())) {
                setRedirectUris((p) => [...p, newRedirect.trim()]);
              }
              setNewRedirect('');
            }}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs">
        <h2 className="text-sm font-semibold text-[#18181B]">Authorized Post-Logout URIs</h2>
        <div className="space-y-2">
          {logoutUris.map((uri) => (
            <div
              key={uri}
              className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] text-xs font-mono"
            >
              <span className="truncate">{uri}</span>
              <button
                type="button"
                onClick={() => setLogoutUris((p) => p.filter((u) => u !== uri))}
                className="text-[#71717A] hover:text-[#DC2626]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            value={newLogout}
            onChange={(e) => setNewLogout(e.target.value)}
            placeholder="http://localhost:3000"
            className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
          />
          <button
            type="button"
            onClick={() => {
              if (!newLogout.trim()) return;
              if (!logoutUris.includes(newLogout.trim())) {
                setLogoutUris((p) => [...p, newLogout.trim()]);
              }
              setNewLogout('');
            }}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
      </div>
    </div>
  );
}
