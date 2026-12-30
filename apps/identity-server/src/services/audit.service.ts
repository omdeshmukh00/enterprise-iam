import { ResilientStore } from '../db/resilientStore.js';
import { logger } from '../utils/logger.js';

export interface CreateAuditLogParams {
  actorUserId?: string | null;
  actorSuperAdminId?: string | null;
  actorAppUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status: 'SUCCESS' | 'FAILURE';
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export class AuditService {
  public static async logEvent(params: CreateAuditLogParams) {
    try {
      return ResilientStore.auditLogs.writeAsync({
        actorUserId: params.actorUserId || null,
        actorSuperAdminId: params.actorSuperAdminId || null,
        actorAppUserId: params.actorAppUserId || null,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId || null,
        status: params.status,
        ipAddress: params.ipAddress || null,
        userAgent: params.userAgent || null,
        metadata: params.metadata || null,
      });
    } catch (err) {
      logger.error('Failed to dispatch audit log', {
        action: params.action,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  public static async getUserActivity(userId: string, limit = 20) {
    const logs = await ResilientStore.auditLogs.findForUser(userId, limit);
    return logs.map((l) => ({
      id: l.id,
      timestamp: l.timestamp,
      action: l.action,
      status: l.status,
      ipAddress: l.ipAddress,
      userAgent: l.userAgent,
      metadata: l.metadata,
    }));
  }

  public static async getAdminAuditLogs(options?: {
    limit?: number;
    offset?: number;
    action?: string;
  }) {
    return ResilientStore.auditLogs.findAdminLogs(options);
  }
}
