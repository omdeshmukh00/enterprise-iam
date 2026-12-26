export type DemoClientType = 'type1' | 'type2';

export interface DemoClientConfig {
  clientId: string;
  name: string;
  shortName: string;
  type: DemoClientType;
  orgSlug?: string;
  requiredService?: string;
  scopes: string;
  description: string;
  accentColor: string;
  badge: string;
}

export const DEMO_CLIENTS: DemoClientConfig[] = [
  {
    clientId: 'org-a-finance',
    name: 'Org A Finance Portal',
    shortName: 'Finance',
    type: 'type1',
    orgSlug: 'org-a',
    requiredService: 'finance',
    scopes: 'openid profile email',
    description:
      'Internal Org A treasury, invoices, and quarterly ledger service. Branded with Org A white-label SSO and scoped to the finance department.',
    accentColor: '#2563EB',
    badge: 'Type 1 · Org A Internal Suite',
  },
  {
    clientId: 'org-a-hr',
    name: 'Org A HR Portal',
    shortName: 'HR',
    type: 'type1',
    orgSlug: 'org-a',
    requiredService: 'hr',
    scopes: 'openid profile email',
    description:
      'Internal Org A people directory, payroll, and leave approvals. Shares the Org A central SSO session for zero-prompt app switching.',
    accentColor: '#0EA5E9',
    badge: 'Type 1 · Org A Internal Suite',
  },
  {
    clientId: 'github-demo',
    name: 'GitHub Demo',
    shortName: 'GitHub',
    type: 'type2',
    scopes: 'openid profile email offline_access',
    description:
      'Simulated external developer platform demonstrating third-party OAuth consent and connected app audit tracking.',
    accentColor: '#0F172A',
    badge: 'Type 2 · Sign in with IdentityHub',
  },
  {
    clientId: 'vercel-demo',
    name: 'Vercel Demo',
    shortName: 'Vercel',
    type: 'type2',
    scopes: 'openid profile email',
    description:
      'Simulated external deployment cloud requesting scoped profile & email access via IdentityHub consent.',
    accentColor: '#18181B',
    badge: 'Type 2 · Sign in with IdentityHub',
  },
];

export const DEMO_CLIENT_MAP: Record<string, DemoClientConfig> = Object.fromEntries(
  DEMO_CLIENTS.map((client) => [client.clientId, client])
);

export function getDemoClient(clientId: string): DemoClientConfig | undefined {
  return DEMO_CLIENT_MAP[clientId];
}
