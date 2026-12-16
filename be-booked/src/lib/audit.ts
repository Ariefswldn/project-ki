import type { Context } from "hono";
import prisma from "../db";
import { getClientIp } from "./clientIp";

export type AuditStatus = "SUCCESS" | "FAILURE" | "DENIED";

/**
 * Mencatat kejadian penting ke tabel AuditLog.
 * Tidak pernah melempar error: kegagalan audit tidak boleh menggagalkan request.
 * JANGAN masukkan password/token ke metadata.
 */
export async function audit(
  c: Context,
  entry: {
    action: string;
    status: AuditStatus;
    entity?: string;
    entityId?: string | number;
    userId?: number | null;
    metadata?: Record<string, unknown>;
  }
) {
  const user = c.get("user");
  try {
    await prisma.auditLog.create({
      data: {
        action: entry.action,
        status: entry.status,
        entity: entry.entity,
        entityId: entry.entityId !== undefined ? String(entry.entityId) : null,
        userId: entry.userId !== undefined ? entry.userId : user?.id ?? null,
        ip: getClientIp(c),
        userAgent: c.req.header("user-agent")?.slice(0, 255) ?? null,
        requestId: c.get("requestId") ?? null,
        metadata: (entry.metadata as any) ?? undefined
      }
    });
  } catch (err) {
    console.error("[audit] gagal mencatat:", entry.action, err);
  }
}
