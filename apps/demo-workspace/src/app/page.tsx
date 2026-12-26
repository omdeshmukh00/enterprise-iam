import { DemoWorkspaceClient } from '@/components/DemoWorkspaceClient';
import { DEMO_CLIENTS } from '@/lib/clients';
import {
  getIdentityServerPublicUrl,
  getWebPortalUrl,
  readAllDemoSessions,
} from '@/lib/demoSessions';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams?: {
    active?: string;
    error?: string;
  };
}

export default function HomePage({ searchParams }: HomePageProps) {
  const sessions = readAllDemoSessions();
  const requestedActive = searchParams?.active;
  const firstActive = Object.keys(sessions)[0] || DEMO_CLIENTS[0].clientId;
  const initialActiveClientId =
    requestedActive && DEMO_CLIENTS.some((c) => c.clientId === requestedActive)
      ? requestedActive
      : firstActive;

  return (
    <DemoWorkspaceClient
      initialSessions={sessions}
      initialActiveClientId={initialActiveClientId}
      initialError={searchParams?.error}
      webPortalUrl={getWebPortalUrl()}
      identityServerUrl={getIdentityServerPublicUrl()}
    />
  );
}
