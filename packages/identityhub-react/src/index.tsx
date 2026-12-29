'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export interface IdentityHubUser {
  id: string;
  email: string;
  username?: string | null;
  firstName: string;
  lastName: string;
  role: string;
  orgId?: string | null;
  orgSlug?: string | null;
  orgRole?: string | null;
  department?: string | null;
  allowedServices?: string[];
}

export interface IdentityHubProviderProps {
  /** Base URL for the hosted auth server (default http://localhost:5000) */
  identityServerUrl?: string;
  /** Optional public client_id or appname for public PKCE browser sign-in */
  clientId?: string;
  appname?: string;
  org?: string;
  /** BFF endpoints on your app origin when pairing with @identityhub/node */
  meEndpoint?: string;
  loginEndpoint?: string;
  logoutEndpoint?: string;
  accountPortalUrl?: string;
  children: React.ReactNode;
}

interface AuthContextValue {
  isLoaded: boolean;
  isSignedIn: boolean;
  user: IdentityHubUser | null;
  signIn: (returnTo?: string) => Promise<void>;
  signOut: () => Promise<void>;
  hasPermission: (serviceOrPermission: string) => boolean;
  refresh: () => Promise<void>;
  accountPortalUrl: string;
}

const IdentityHubContext = createContext<AuthContextValue | undefined>(undefined);

function toBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function generateBrowserPkce(): Promise<{ verifier: string; challenge: string }> {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  const verifier = toBase64Url(arr.buffer);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: toBase64Url(digest) };
}

export function IdentityHubProvider({
  identityServerUrl = 'http://localhost:5000',
  clientId,
  appname,
  org,
  meEndpoint = '/api/auth/me',
  loginEndpoint = '/api/auth/login',
  logoutEndpoint = '/api/auth/logout',
  accountPortalUrl = 'http://localhost:3002/account',
  children,
}: IdentityHubProviderProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [user, setUser] = useState<IdentityHubUser | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(meEndpoint, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const json = (await res.json()) as {
        user?: IdentityHubUser;
        data?: { user?: IdentityHubUser };
      };
      setUser(json?.user ?? json?.data?.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setIsLoaded(true);
    }
  }, [meEndpoint]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(
    async (returnTo?: string) => {
      if (loginEndpoint && (!clientId || loginEndpoint.startsWith('/'))) {
        window.location.href = returnTo
          ? `${loginEndpoint}?return_to=${encodeURIComponent(returnTo)}`
          : loginEndpoint;
        return;
      }

      if (clientId || appname) {
        const { verifier, challenge } = await generateBrowserPkce();
        const stateArr = new Uint8Array(16);
        crypto.getRandomValues(stateArr);
        const state = toBase64Url(stateArr.buffer);
        try {
          window.sessionStorage.setItem(
            `ih_pkce_${state}`,
            JSON.stringify({ verifier, returnTo: returnTo || window.location.href })
          );
        } catch {
          // Ignore storage error
        }

        const authorize = new URL(`${identityServerUrl.replace(/\/$/, '')}/oauth/authorize`);
        if (appname) authorize.searchParams.set('appname', appname);
        else if (clientId) authorize.searchParams.set('client_id', clientId);
        if (org) authorize.searchParams.set('org', org);
        authorize.searchParams.set('redirect_uri', `${window.location.origin}/api/auth/callback`);
        authorize.searchParams.set('response_type', 'code');
        authorize.searchParams.set('scope', 'openid profile email');
        authorize.searchParams.set('state', state);
        authorize.searchParams.set('code_challenge', challenge);
        authorize.searchParams.set('code_challenge_method', 'S256');
        window.location.href = authorize.toString();
      }
    },
    [loginEndpoint, clientId, appname, org, identityServerUrl]
  );

  const signOut = useCallback(async () => {
    try {
      await fetch(logoutEndpoint, { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network failure
    } finally {
      setUser(null);
      window.location.reload();
    }
  }, [logoutEndpoint]);

  const hasPermission = useCallback(
    (serviceOrPermission: string) => {
      if (!user?.allowedServices) return false;
      const target = serviceOrPermission.toLowerCase();
      return user.allowedServices.some((s) => s.toLowerCase() === target);
    },
    [user]
  );

  return (
    <IdentityHubContext.Provider
      value={{
        isLoaded,
        isSignedIn: Boolean(user),
        user,
        signIn,
        signOut,
        hasPermission,
        refresh,
        accountPortalUrl,
      }}
    >
      {children}
    </IdentityHubContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(IdentityHubContext);
  if (!ctx) {
    throw new Error('useAuth must be used within <IdentityHubProvider>');
  }
  return ctx;
}

export function useUser() {
  const { isLoaded, isSignedIn, user } = useAuth();
  return { isLoaded, isSignedIn, user };
}

export function SignedIn({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded || !isSignedIn) return null;
  return <>{children}</>;
}

export function SignedOut({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded || isSignedIn) return null;
  return <>{children}</>;
}

export interface SignInButtonProps {
  children?: React.ReactNode;
  className?: string;
  returnTo?: string;
}

export function SignInButton({ children, className, returnTo }: SignInButtonProps) {
  const { signIn } = useAuth();
  return (
    <button
      type="button"
      onClick={() => void signIn(returnTo)}
      className={
        className ||
        'inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors cursor-pointer'
      }
    >
      {children || 'Sign in'}
    </button>
  );
}

export interface UserButtonProps {
  afterSignOutUrl?: string;
}

export function UserButton({ afterSignOutUrl }: UserButtonProps) {
  const { user, signOut, accountPortalUrl } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!user) return null;
  const initials =
    `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase() ||
    user.email[0]?.toUpperCase() ||
    'U';

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-label="Open user menu"
        className="w-8 h-8 rounded-full bg-[#6C47FF] text-white text-xs font-semibold flex items-center justify-center border border-[#E4E4E7] cursor-pointer"
      >
        {initials}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#E4E4E7] bg-white shadow-md p-2 z-50 text-xs text-[#18181B]">
          <div className="px-2.5 py-2 border-b border-[#E4E4E7]">
            <p className="font-semibold truncate">
              {user.firstName} {user.lastName}
            </p>
            <p className="text-[11px] text-[#71717A] truncate">{user.email}</p>
            {user.orgRole && (
              <p className="text-[10px] text-[#6C47FF] font-medium mt-0.5">
                {user.orgSlug ? `${user.orgSlug} · ` : ''}
                {user.orgRole}
              </p>
            )}
          </div>
          <div className="py-1 space-y-0.5">
            <a
              href={accountPortalUrl}
              className="block px-2.5 py-1.5 rounded-lg hover:bg-[#EFEFEF] text-[#18181B]"
            >
              Manage account
            </a>
            <button
              type="button"
              onClick={async () => {
                setOpen(false);
                await signOut();
                if (afterSignOutUrl) window.location.href = afterSignOutUrl;
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-red-50 text-[#DC2626]"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
