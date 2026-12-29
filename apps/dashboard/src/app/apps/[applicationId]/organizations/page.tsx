'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, Layers, Shield, Users } from 'lucide-react';
import { useApplication } from '@/context/ApplicationContext';

export default function ApplicationOrganizationsPage() {
  const { application } = useApplication();

  if (!application) return null;

  if (application.applicationType !== 'B2B' || !application.organizationId) {
    return (
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-8 text-center text-xs text-[#71717A]">
        Organizations multi-tenancy is disabled on Consumer applications.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#18181B]">Organizations</h1>
        <p className="text-xs text-[#71717A] mt-0.5">
          Isolated multi-tenant organization backing your B2B suite.
        </p>
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#18181B]">{application.name}</h2>
              <p className="text-xs font-mono text-[#71717A]">
                slug: {application.organizationSlug} · id: {application.organizationId}
              </p>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-md border border-[#E4E4E7] bg-[#F6F6F6] text-xs font-medium text-[#16A34A]">
            Multi-tenancy Enabled
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#E4E4E7]">
          <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
            <div className="flex items-center gap-2 text-xs text-[#71717A]">
              <Users className="w-3.5 h-3.5" />
              <span>Employees &amp; Members</span>
            </div>
            <p className="text-xl font-semibold text-[#18181B] mt-1">{application.memberCount}</p>
            <Link
              href={`/apps/${application.id}/users`}
              className="text-xs font-medium text-[#6C47FF] hover:underline mt-2 inline-block"
            >
              Open access matrix
            </Link>
          </div>

          <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
            <div className="flex items-center gap-2 text-xs text-[#71717A]">
              <Layers className="w-3.5 h-3.5" />
              <span>Connected Services</span>
            </div>
            <p className="text-xl font-semibold text-[#18181B] mt-1">{application.serviceCount}</p>
            <Link
              href={`/apps/${application.id}/services`}
              className="text-xs font-medium text-[#6C47FF] hover:underline mt-2 inline-block"
            >
              Manage services
            </Link>
          </div>

          <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
            <div className="flex items-center gap-2 text-xs text-[#71717A]">
              <Shield className="w-3.5 h-3.5" />
              <span>Tenant Branding &amp; MFA</span>
            </div>
            <p className="text-sm font-semibold text-[#18181B] mt-1.5">
              {application.branding.requireMfa ? 'MFA Required' : 'MFA Optional'}
            </p>
            <Link
              href={`/apps/${application.id}/customization`}
              className="text-xs font-medium text-[#6C47FF] hover:underline mt-2 inline-block"
            >
              Customize login page
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
