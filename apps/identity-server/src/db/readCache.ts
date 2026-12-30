const RELATED_NAMESPACES: Record<string, string[]> = {
  users: ['users', 'sessions', 'memberships', 'oauth_consents', 'audit_logs'],
  app_service_users: [
    'app_service_users',
    'app_service_sessions',
    'service_accesses',
    'oauth_consents',
    'application_sessions',
    'audit_logs',
    'applications',
    'application_details',
  ],
  app_service_sessions: ['app_service_sessions'],
  app_service_password_reset_tokens: ['app_service_password_reset_tokens'],
  superadmin_users: ['superadmin_users', 'superadmin_sessions', 'audit_logs'],
  sessions: ['sessions'],
  superadmin_sessions: ['superadmin_sessions'],
  applications: [
    'applications',
    'application_details',
    'application_environments',
    'application_authentication_configs',
    'application_brandings',
    'application_sso_connections',
    'application_waitlist_entries',
    'oauth_clients',
  ],
  application_environments: ['application_environments', 'applications', 'application_details'],
  application_authentication_configs: [
    'application_authentication_configs',
    'application_sso_connections',
    'application_brandings',
    'applications',
    'application_details',
  ],
  application_brandings: ['application_brandings', 'applications', 'application_details'],
  application_sso_connections: [
    'application_sso_connections',
    'application_authentication_configs',
    'application_brandings',
    'applications',
    'application_details',
  ],
  application_waitlist_entries: ['application_waitlist_entries', 'applications', 'application_details'],
  organizations: [
    'organizations',
    'memberships',
    'services',
    'oauth_clients',
    'application_brandings',
    'applications',
    'application_details',
  ],
  memberships: ['memberships', 'service_accesses', 'applications', 'application_details'],
  oauth_clients: [
    'oauth_clients',
    'oauth_consents',
    'services',
    'application_credentials',
    'application_brandings',
    'applications',
    'application_details',
  ],
  services: ['services', 'service_accesses', 'applications', 'application_details'],
  service_accesses: ['service_accesses', 'app_service_users', 'applications', 'application_details'],
  application_credentials: ['application_credentials', 'applications', 'application_details'],
  oauth_consents: ['oauth_consents'],
  application_sessions: ['application_sessions', 'application_details'],
  mfa_enrollments: ['mfa_enrollments'],
  audit_logs: ['audit_logs', 'oauth_consents'],
};

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const MAX_KEYS_PER_NAMESPACE = 500;
const store = new Map<string, Map<string, CacheEntry>>();

function cacheEnabled(): boolean {
  return process.env.VITEST !== 'true' && process.env.NODE_ENV !== 'test';
}

export const ReadCache = {
  isEnabled(): boolean {
    return cacheEnabled();
  },

  get<T>(namespace: string, key: string): T | undefined {
    if (!cacheEnabled()) return undefined;
    const ns = store.get(namespace);
    if (!ns) return undefined;
    const entry = ns.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      ns.delete(key);
      return undefined;
    }
    return entry.value as T;
  },

  set<T>(namespace: string, key: string, value: T, ttlMs = 15_000): void {
    if (!cacheEnabled() || value === null || value === undefined) return;
    let ns = store.get(namespace);
    if (!ns) {
      ns = new Map<string, CacheEntry>();
      store.set(namespace, ns);
    }
    if (ns.size >= MAX_KEYS_PER_NAMESPACE) {
      const oldestKey = ns.keys().next().value;
      if (oldestKey !== undefined) ns.delete(oldestKey);
    }
    ns.set(key, { value, expiresAt: Date.now() + ttlMs });
  },

  invalidateNamespace(namespace: string): void {
    store.delete(namespace);
  },

  invalidateRelated(collection: string): void {
    const targets = RELATED_NAMESPACES[collection] || [collection];
    for (const target of targets) {
      store.delete(target);
    }
  },

  clearAll(): void {
    store.clear();
  },
};
