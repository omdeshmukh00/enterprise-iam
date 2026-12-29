'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AccessModeConfig,
  ApplicationAccessMode,
  WaitlistEntryItem,
} from '@identityhub/shared-types';
import { ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

const MODE_OPTIONS: Array<{
  id: ApplicationAccessMode;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'WAITLIST',
    title: 'Waitlist',
    description: 'Sign-ups are disabled, but people can join a waitlist.',
    icon: Users,
  },
  {
    id: 'INVITE_ONLY',
    title: 'Invite-only',
    description: 'Sign-ups are disabled, and only users who are invited can join.',
    icon: UserCheck,
  },
  {
    id: 'OPEN',
    title: 'Open',
    description: 'Sign-ups are enabled and all users can join your application.',
    icon: Globe,
  },
];

export default function ApplicationAccessModePage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [policy, setPolicy] = useState<AccessModeConfig>({
    accessMode: 'OPEN',
    allowlistEnabled: false,
    allowlistIdentifiers: [],
  });
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntryItem[]>([]);
  const [identifierInput, setIdentifierInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actingEntryId, setActingEntryId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await dashboardApi.applications.getAccessMode(applicationId);
      setPolicy(res.accessPolicy);
      setWaitlistEntries(res.waitlistEntries || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load access mode.', 'error');
    } finally {
      setLoading(false);
    }
  }, [applicationId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddIdentifier = () => {
    const cleaned = identifierInput.trim().toLowerCase();
    if (!cleaned) return;
    if (cleaned.length < 3 || (!cleaned.includes('@') && !cleaned.includes('.'))) {
      notify('Enter an email (e.g. alice@company.com) or domain (e.g. acme.com).', 'error');
      return;
    }
    if (policy.allowlistIdentifiers.includes(cleaned)) {
      setIdentifierInput('');
      return;
    }
    setPolicy((p) => ({
      ...p,
      allowlistIdentifiers: [...p.allowlistIdentifiers, cleaned],
    }));
    setIdentifierInput('');
  };

  const handleRemoveIdentifier = (target: string) => {
    setPolicy((p) => ({
      ...p,
      allowlistIdentifiers: p.allowlistIdentifiers.filter((item) => item !== target),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await dashboardApi.applications.updateAccessMode(applicationId, policy);
      setPolicy(res.accessPolicy);
      notify('Access mode settings saved.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save access mode.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveWaitlist = async (entryId: string) => {
    setActingEntryId(entryId);
    try {
      await dashboardApi.applications.approveWaitlistEntry(applicationId, entryId);
      notify('Approved waitlist entry and added to approved identifiers.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to approve waitlist entry.', 'error');
    } finally {
      setActingEntryId(null);
    }
  };

  const handleRemoveWaitlist = async (entryId: string) => {
    setActingEntryId(entryId);
    try {
      await dashboardApi.applications.deleteWaitlistEntry(applicationId, entryId);
      setWaitlistEntries((prev) => prev.filter((e) => e.id !== entryId));
      notify('Removed waitlist entry.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to remove entry.', 'error');
    } finally {
      setActingEntryId(null);
    }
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Access mode</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Control who can sign up or join {application.name} via email, OTP, or Google SSO.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Saving...' : 'Save changes'}</span>
        </button>
      </div>

      {/* 3-Card Access Mode Selector */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-4 shadow-2xs">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = policy.accessMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPolicy((p) => ({ ...p, accessMode: opt.id }))}
                className={`text-left rounded-xl border p-4 transition-all duration-150 space-y-2 ${
                  selected
                    ? 'border-[#6C47FF] bg-[#6C47FF]/[0.03] ring-2 ring-[#6C47FF]/15'
                    : 'border-[#E4E4E7] bg-white hover:border-[#D4D4D8] hover:bg-[#FAFAFA]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                      selected ? 'bg-[#6C47FF]/10 text-[#6C47FF]' : 'bg-[#F6F6F6] text-[#71717A]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  {selected && (
                    <span className="px-2 py-0.5 rounded-full bg-[#6C47FF]/10 text-[#6C47FF] text-[10px] font-semibold">
                      Active
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#18181B]">{opt.title}</p>
                  <p className="text-xs text-[#71717A] mt-1 leading-relaxed">{opt.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Allowlist Card */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[#18181B]">Allowlist</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#6C47FF]/10 text-[#6C47FF] text-[10px] font-semibold">
                <ShieldCheck className="w-3 h-3" />
                Enforced server-side
              </span>
            </div>
            <p className="text-xs text-[#71717A]">
              Only allow sign-ups and new SSO joins from accounts with pre-approved emails or domains.
            </p>
          </div>
          <ToggleSwitch
            label=""
            checked={policy.allowlistEnabled}
            onChange={(val) => setPolicy((p) => ({ ...p, allowlistEnabled: val }))}
          />
        </div>

        {(policy.allowlistEnabled || policy.allowlistIdentifiers.length > 0) && (
          <div className="pt-3 border-t border-[#E4E4E7] space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={identifierInput}
                onChange={(e) => setIdentifierInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddIdentifier();
                  }
                }}
                placeholder="alice@company.com or acme.com"
                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
              />
              <button
                type="button"
                onClick={handleAddIdentifier}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {policy.allowlistIdentifiers.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {policy.allowlistIdentifiers.map((entry) => (
                  <span
                    key={entry}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] text-xs font-mono text-[#18181B]"
                  >
                    <span>{entry}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveIdentifier(entry)}
                      aria-label={`Remove ${entry}`}
                      className="text-[#71717A] hover:text-[#DC2626]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[#71717A]">
                No pre-approved identifiers added yet.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Waitlist Queue */}
      {(policy.accessMode === 'WAITLIST' || waitlistEntries.length > 0) && (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#18181B]">Waitlist requests</h2>
              <p className="text-xs text-[#71717A] mt-0.5">
                Users who requested access while {application.name} is in Waitlist mode.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-medium text-[#71717A]">
              {waitlistEntries.length} total
            </span>
          </div>

          {waitlistEntries.length === 0 ? (
            <div className="py-6 text-center rounded-xl border border-dashed border-[#E4E4E7] bg-[#FAFAFA] text-xs text-[#71717A]">
              No waitlist submissions yet. Users visiting your sign-up link while Waitlist mode is active will appear here.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl overflow-hidden">
              {waitlistEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#18181B] truncate">{entry.email}</p>
                    <p className="text-[11px] text-[#71717A]">
                      {[entry.firstName, entry.lastName].filter(Boolean).join(' ') || 'Applicant'} ·{' '}
                      {new Date(entry.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        entry.status === 'APPROVED'
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-amber-50 text-[#B45309] border-amber-200'
                      }`}
                    >
                      {entry.status}
                    </span>
                    {entry.status !== 'APPROVED' && (
                      <button
                        type="button"
                        disabled={actingEntryId === entry.id}
                        onClick={() => handleApproveWaitlist(entry.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-[11px] font-medium disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Approve</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actingEntryId === entry.id}
                      onClick={() => handleRemoveWaitlist(entry.id)}
                      aria-label={`Remove ${entry.email}`}
                      className="p-1.5 rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
