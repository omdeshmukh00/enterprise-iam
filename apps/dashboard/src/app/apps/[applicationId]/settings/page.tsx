'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Settings, Trash2 } from 'lucide-react';
import { ConfirmDialog, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationSettingsPage() {
  const router = useRouter();
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (application) {
      setName(application.name);
      setIsActive(application.isActive);
    }
  }, [application]);

  if (!application) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await dashboardApi.applications.update(applicationId, {
        name: name.trim(),
        isActive,
      });
      notify('Application settings saved.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await dashboardApi.applications.remove(applicationId);
      notify(`Deleted ${application.name}.`, 'success');
      router.push('/apps');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to delete application.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-xl font-semibold text-[#18181B]">Settings</h1>
        <p className="text-xs text-[#71717A] mt-0.5">
          General application metadata and lifecycle management.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-5 shadow-2xs"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
          <Settings className="w-4 h-4 text-[#6C47FF]" />
          <span>General settings</span>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#18181B]">Application name</label>
          <input
            type="text"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#18181B]">Application slug</label>
          <input
            type="text"
            disabled
            value={application.slug}
            className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-[#F6F6F6] text-xs font-mono text-[#71717A]"
          />
        </div>

        <ToggleSwitch
          label="Application enabled"
          description="Suspending an application immediately rejects OAuth authorizations and SDK verification."
          checked={isActive}
          onChange={setIsActive}
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Saving...' : 'Save changes'}</span>
          </button>
        </div>
      </form>

      <div className="bg-white border border-red-200 rounded-[14px] p-6 space-y-3 shadow-2xs">
        <h2 className="text-sm font-semibold text-[#DC2626]">Danger zone</h2>
        <p className="text-xs text-[#71717A]">
          Deleting this application revokes every client credential, refresh token, and active
          application session.
        </p>
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete application</span>
        </button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${application.name}?`}
        description="This action permanently deactivates OAuth clients, revokes API credentials, and ends active application sessions."
        confirmLabel="Delete permanently"
        destructive
        loading={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
