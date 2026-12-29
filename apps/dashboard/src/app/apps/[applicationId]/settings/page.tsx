'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Settings, Trash2, Upload, X } from 'lucide-react';
import { ConfirmDialog, toSafeImageSrc, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationSettingsPage() {
  const router = useRouter();
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (application) {
      setName(application.name);
      setLogoUrl(application.logoUrl ?? null);
      setIsActive(application.isActive);
    }
  }, [application]);

  if (!application) return null;

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.includes('svg')) {
      notify('SVG uploads are disallowed for branding safety; use PNG, JPEG, or WebP.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify('Please choose an image smaller than 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await dashboardApi.applications.update(applicationId, {
        name: name.trim(),
        logoUrl: logoUrl && logoUrl.trim() ? logoUrl.trim() : null,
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

  const safePreviewLogo = toSafeImageSrc(logoUrl);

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

        <div className="space-y-2 pb-1 border-b border-[#E4E4E7]">
          <label className="block text-xs font-medium text-[#18181B]">Application logo</label>
          <div className="flex flex-wrap items-center gap-4 pb-3">
            {safePreviewLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={safePreviewLogo}
                alt={name || application.name}
                className="w-12 h-12 rounded-xl object-cover border border-[#E4E4E7] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-[#6C47FF] text-white text-base font-semibold flex items-center justify-center shrink-0">
                {((name || application.name)?.[0] || 'A').toUpperCase()}
              </div>
            )}
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload logo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFile}
                    className="hidden"
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] text-xs text-[#71717A] hover:text-[#DC2626] hover:bg-red-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reset to default</span>
                  </button>
                )}
              </div>
              <input
                type="url"
                value={logoUrl && !logoUrl.startsWith('data:') ? logoUrl : ''}
                onChange={(e) => setLogoUrl(e.target.value || null)}
                placeholder="Or paste https://... image URL (PNG, JPEG, WebP up to 2 MB)"
                className="w-full px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs"
              />
              <p className="text-[11px] text-[#71717A]">
                Shown in the app switcher avatar and hosted login cards (login cards keep the IdentityHub mark when unset).
              </p>
            </div>
          </div>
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
