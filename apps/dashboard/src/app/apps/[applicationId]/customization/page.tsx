'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, Palette, Upload } from 'lucide-react';
import { HostedAuthCard, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

const PRESET_COLORS = ['#6C47FF', '#18181B', '#0EA5E9', '#059669', '#D97706', '#DC2626'];

export default function ApplicationCustomizationPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [appName, setAppName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [faviconUrl, setFaviconUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#6C47FF');
  const [buttonColor, setButtonColor] = useState('#6C47FF');
  const [backgroundColor, setBackgroundColor] = useState('#F6F6F6');
  const [borderRadius, setBorderRadius] = useState('12px');
  const [cardTitle, setCardTitle] = useState('');
  const [cardSubtitle, setCardSubtitle] = useState('');
  const [allowSignup, setAllowSignup] = useState(true);
  const [allowForgotPassword, setAllowForgotPassword] = useState(true);
  const [requireMfa, setRequireMfa] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!application) return;
    const b = application.branding;
    setAppName(b.appName || application.name);
    setOrgName(b.orgName || application.name);
    setLogoUrl(b.logoUrl || '');
    setFaviconUrl(b.faviconUrl || '');
    setPrimaryColor(b.primaryColor || '#6C47FF');
    setButtonColor(b.buttonColor || b.primaryColor || '#6C47FF');
    setBackgroundColor(b.backgroundColor || '#F6F6F6');
    setBorderRadius(b.borderRadius || '12px');
    setCardTitle(b.cardTitle || `Sign in to ${application.name}`);
    setCardSubtitle(b.cardSubtitle || 'Welcome back! Please sign in to continue.');
    setAllowSignup(b.allowSignup ?? true);
    setAllowForgotPassword(b.allowForgotPassword ?? true);
    setRequireMfa(b.requireMfa ?? false);
  }, [application]);

  if (!application) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.includes('svg')) {
      notify('SVG uploads are disallowed for branding safety; use PNG, JPEG, or WebP.', 'error');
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
      await dashboardApi.applications.updateBranding(applicationId, {
        appName: appName.trim() || null,
        orgName: orgName.trim() || null,
        logoUrl: logoUrl.trim() || null,
        faviconUrl: faviconUrl.trim() || null,
        primaryColor,
        buttonColor,
        backgroundColor,
        borderRadius,
        cardTitle: cardTitle.trim() || null,
        cardSubtitle: cardSubtitle.trim() || null,
        allowSignup,
        allowForgotPassword,
        requireMfa,
      });
      notify('White-label branding saved.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save branding.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Customization</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            White-label your hosted IdentityHub authentication pages with sanitized visual styling.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
            <Palette className="w-4 h-4 text-[#6C47FF]" />
            <span>White-label settings</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Application name</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Organization display name</label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#18181B]">Logo URL or raster upload</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://example.com/logo.png"
                className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              {logoUrl && (
                <button
                  type="button"
                  onClick={() => setLogoUrl('')}
                  className="px-2.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-red-50 text-xs text-[#71717A] hover:text-[#DC2626]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[#18181B]">Favicon URL</label>
            <input
              type="text"
              value={faviconUrl}
              onChange={(e) => setFaviconUrl(e.target.value)}
              placeholder="https://example.com/favicon.ico"
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Authentication card title</label>
              <input
                type="text"
                value={cardTitle}
                onChange={(e) => setCardTitle(e.target.value)}
                placeholder={`Sign in to ${appName || application.name}`}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Card subtitle</label>
              <input
                type="text"
                value={cardSubtitle}
                onChange={(e) => setCardSubtitle(e.target.value)}
                placeholder="Welcome back! Sign in to continue."
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-[#18181B]">Primary &amp; button colour</label>
            <div className="flex flex-wrap items-center gap-2">
              {PRESET_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    setPrimaryColor(hex);
                    setButtonColor(hex);
                  }}
                  aria-label={`Select color ${hex}`}
                  className={`w-6 h-6 rounded-full border ${
                    primaryColor.toUpperCase() === hex
                      ? 'ring-2 ring-offset-2 ring-[#6C47FF]'
                      : 'border-[#E4E4E7]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="text"
                value={primaryColor}
                onChange={(e) => {
                  setPrimaryColor(e.target.value);
                  setButtonColor(e.target.value);
                }}
                className="w-24 px-2.5 py-1 rounded-lg border border-[#E4E4E7] font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Background colour</label>
              <input
                type="text"
                value={backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Card border radius</label>
              <select
                value={borderRadius}
                onChange={(e) => setBorderRadius(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white"
              >
                <option value="8px">8px (Crisp)</option>
                <option value="10px">10px</option>
                <option value="12px">12px (Standard)</option>
                <option value="14px">14px (Clerk-style)</option>
                <option value="16px">16px (Soft)</option>
              </select>
            </div>
          </div>

          <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl px-4">
            <div className="py-2.5">
              <ToggleSwitch
                label="Allow public sign-up"
                checked={allowSignup}
                onChange={setAllowSignup}
              />
            </div>
            <div className="py-2.5">
              <ToggleSwitch
                label="Show forgot password link"
                checked={allowForgotPassword}
                onChange={setAllowForgotPassword}
              />
            </div>
            <div className="py-2.5">
              <ToggleSwitch
                label="Require MFA at organization / app level"
                checked={requireMfa}
                onChange={setRequireMfa}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Saving...' : 'Save branding'}</span>
            </button>
          </div>
        </form>

        <div
          className="application-grid-background border border-[#E4E4E7] rounded-[14px] p-6 sm:p-8 flex items-center justify-center"
          style={{ backgroundColor }}
        >
          <HostedAuthCard
            isPreview
            appName={appName || application.name}
            logoUrl={logoUrl || null}
            primaryColor={primaryColor}
            buttonColor={buttonColor}
            borderRadius={borderRadius}
            title={cardTitle || `Sign in to ${appName || application.name}`}
            subtitle={cardSubtitle || 'Welcome back! Please sign in to continue.'}
            allowSignup={allowSignup}
            allowForgotPassword={allowForgotPassword}
            authConfig={application.authConfig}
          />
        </div>
      </div>
    </div>
  );
}
