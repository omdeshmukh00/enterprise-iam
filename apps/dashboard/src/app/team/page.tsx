'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Loader2, Users } from 'lucide-react';
import { DeveloperShell } from '@/components/DeveloperShell';
import { dashboardApi, type ApplicationSummary, type OrganizationSummary } from '@/lib/api';

export default function TeamOrganizationsPage() {
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      dashboardApi.user.getOrganizations().catch(() => ({ organizations: [] })),
      dashboardApi.applications.list().catch(() => ({ applications: [] })),
    ])
      .then(([oRes, aRes]) => {
        setOrgs(oRes.organizations || []);
        setApps(aRes.applications || []);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <DeveloperShell title="Team & Organizations" dotted={false}>
      <div className="max-w-4xl space-y-5">
        <p className="text-xs text-[#71717A]">
          Organizations you belong to across IdentityHub, with scoped tenant roles and permitted
          services.
        </p>

        {loading ? (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-12 flex justify-center">
            <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
          </div>
        ) : orgs.length === 0 ? (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-10 text-center space-y-3 shadow-2xs">
            <Users className="w-7 h-7 text-[#71717A] mx-auto" />
            <h2 className="text-sm font-semibold text-[#18181B]">No organization memberships</h2>
            <p className="text-xs text-[#71717A]">
              Create a B2B application to launch an organization and invite team members.
            </p>
            <Link
              href="/apps/new"
              className="inline-flex px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
            >
              Create B2B application
            </Link>
          </div>
        ) : (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
            {orgs.map((org) => {
              const linkedApp = apps.find((a) => a.organizationId === org.id);
              return (
                <div
                  key={org.id}
                  className="p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-[#18181B]">{org.name}</h2>
                        <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-semibold">
                          {org.role}
                        </span>
                      </div>
                      <p className="text-xs text-[#71717A]">
                        slug: <span className="font-mono">{org.slug}</span>
                        {org.department ? ` · Department: ${org.department}` : ''}
                      </p>
                      {org.allowedServices.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {org.allowedServices.map((srv) => (
                            <span
                              key={srv}
                              className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px] text-[#18181B]"
                            >
                              {srv}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {linkedApp && (
                    <Link
                      href={`/apps/${linkedApp.id}/users`}
                      className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                    >
                      Manage team
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </DeveloperShell>
  );
}
