'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  KeyRound,
  MoreVertical,
  Pencil,
  Plus,
  Sliders,
  Trash2,
} from 'lucide-react';
import { AppCardSkeleton, ConfirmDialog, toSafeImageSrc, useToast } from '@identityhub/ui';
import { DeveloperShell } from '@/components/DeveloperShell';
import { dashboardApi, type ApplicationSummary } from '@/lib/api';

function formatRelativeTime(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Updated just now';
  if (mins < 60) return `Updated ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Updated ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Updated ${days}d ago`;
  return `Updated ${Math.floor(days / 30)}mo ago`;
}

export default function ApplicationsGridPage() {
  const router = useRouter();
  const { notify } = useToast();

  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ApplicationSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadApplications = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.applications.list();
      setApplications(res.applications || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load applications.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || renameValue.trim().length < 2) return;
    setRenaming(true);
    try {
      await dashboardApi.applications.update(renameTarget.id, { name: renameValue.trim() });
      notify(`Renamed application to ${renameValue.trim()}.`, 'success');
      setRenameTarget(null);
      await loadApplications();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to rename application.', 'error');
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await dashboardApi.applications.remove(deleteTarget.id);
      setApplications((prev) => prev.filter((a) => a.id !== deleteTarget.id));
      notify(`Deleted ${deleteTarget.name}.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete application.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <DeveloperShell
      title="Applications"
      dotted
      action={
        <Link
          href="/apps/new"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors duration-150 shadow-2xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create application</span>
        </Link>
      }
    >
      {isLoading ? (
        <div className="flex flex-wrap gap-5 items-start">
          <AppCardSkeleton />
          <AppCardSkeleton />
          <AppCardSkeleton />
        </div>
      ) : applications.length === 0 ? (
        <div className="max-w-lg mx-auto mt-10 bg-white border border-[#E4E4E7] rounded-2xl p-10 text-center space-y-4 shadow-2xs">
          <div className="w-11 h-11 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center mx-auto">
            <Boxes className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[#18181B]">No applications yet</h2>
            <p className="text-xs text-[#71717A] leading-relaxed">
              Create your first Consumer or B2B application to configure authentication flows,
              organizations, and OAuth 2.0 credentials.
            </p>
          </div>
          <Link
            href="/apps/new"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create application</span>
          </Link>
        </div>
      ) : (
        <div className="flex flex-wrap gap-5 items-start">
          {applications.map((app) => {
            const initials = app.name
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() || '')
              .join('') || 'IH';

            return (
              <div
                key={app.id}
                onClick={() => router.push(`/apps/${app.id}/overview`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') router.push(`/apps/${app.id}/overview`);
                }}
                className="group relative w-full sm:w-[332px] h-[264px] rounded-[14px] bg-white border border-[#E4E4E7] hover:border-[#D4D4D8] shadow-xs hover:shadow-sm transition-all duration-150 p-5 flex flex-col justify-between cursor-pointer overflow-visible"
              >
                {/* Top subtle purple accent */}
                <div className="absolute top-0 left-5 right-5 h-[2px] rounded-b-full bg-[#6C47FF]" />

                {/* Top row: Icon + Hostname + Menu */}
                <div className="flex items-start justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {toSafeImageSrc(app.logoUrl) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={toSafeImageSrc(app.logoUrl)!}
                        alt={app.name}
                        className="w-8 h-8 rounded-full object-cover border border-[#E4E4E7] shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#EFEFEF] border border-[#E4E4E7] text-[#18181B] text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                    )}
                    <span className="text-xs font-mono text-[#71717A] truncate">
                      {app.developmentHost}
                    </span>
                  </div>

                  <div
                    className="relative"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-label={`Actions for ${app.name}`}
                      onClick={() => setOpenMenuId((prev) => (prev === app.id ? null : app.id))}
                      className="p-1 rounded-lg text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF] transition-colors"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {openMenuId === app.id && (
                      <div className="absolute right-0 mt-1 w-48 rounded-xl border border-[#E4E4E7] bg-white shadow-md p-1 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => router.push(`/apps/${app.id}/overview`)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg text-[#18181B] hover:bg-[#EFEFEF] font-medium"
                        >
                          Open dashboard
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            setRenameTarget(app);
                            setRenameValue(app.name);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[#18181B] hover:bg-[#EFEFEF]"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#71717A]" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push(`/apps/${app.id}/credentials`)}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[#18181B] hover:bg-[#EFEFEF]"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#71717A]" />
                          <span>Manage credentials</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push(`/apps/${app.id}/authentication`)}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[#18181B] hover:bg-[#EFEFEF]"
                        >
                          <Sliders className="w-3.5 h-3.5 text-[#71717A]" />
                          <span>Configure authentication</span>
                        </button>
                        <div className="my-1 border-t border-[#E4E4E7]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDeleteTarget(app);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[#DC2626] hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete application</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Middle: App Name, Type Badge, Environment Status */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-[#18181B] truncate group-hover:text-[#6C47FF] transition-colors">
                      {app.name}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                        app.applicationType === 'B2B'
                          ? 'bg-[#6C47FF]/10 text-[#6C47FF] border-[#6C47FF]/20'
                          : 'bg-[#F6F6F6] text-[#18181B] border-[#E4E4E7]'
                      }`}
                    >
                      {app.applicationType === 'B2B' ? 'B2B' : 'Consumer'}
                    </span>
                  </div>

                  <div>
                    {app.hasProductionEnvironment ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-medium text-[#16A34A]">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Production Active</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-dashed border-[#D4D4D8] bg-white text-[11px] font-medium text-[#71717A]">
                        <AlertTriangle className="w-3 h-3" />
                        <span>No Production Environment</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Footer */}
                <div className="pt-3 border-t border-[#E4E4E7]/70 flex items-center justify-between text-[11px] text-[#71717A]">
                  <span>{formatRelativeTime(app.updatedAt)}</span>
                  {app.applicationType === 'B2B' && (
                    <span className="font-medium text-[#18181B]">
                      {app.serviceCount} service{app.serviceCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-zinc-900/25 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-sm bg-white border border-[#E4E4E7] rounded-2xl p-6 shadow-lg space-y-4"
          >
            <h3 className="text-base font-semibold text-[#18181B]">Rename application</h3>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">Application name</label>
              <input
                type="text"
                autoFocus
                required
                minLength={2}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-sm focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/20 focus:border-[#6C47FF]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#18181B] hover:bg-[#EFEFEF]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={renaming}
                className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-60"
              >
                {renaming ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name || 'application'}?`}
        description="This revokes all client credentials, active OAuth tokens, and application sessions. Organization memberships tied to this suite cannot authenticate through deleted clients."
        confirmLabel="Delete application"
        destructive
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
      />
    </DeveloperShell>
  );
}
