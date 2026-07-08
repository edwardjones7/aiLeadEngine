import { timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { getSystemSetting } from "@/lib/services/discovery";

// ============================================================
// Portal API helpers
// ============================================================
// portal.elenos.ai calls /api/portal/* server-to-server with a shared
// secret so sales reps can work their outreach sheet from the portal.
// The portal authenticates the rep itself (Supabase magic link) and
// passes the rep's login email; we match it against SalesRep.email.

export async function verifyPortalSecret(request: Request): Promise<boolean> {
  const secret = await getSystemSetting("portalApiSecret");
  if (!secret) return false;

  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return false;

  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Resolve an ACTIVE rep from the portal login email, or null. */
export async function findActiveRep(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  return prisma.salesRep.findFirst({
    where: { email: normalized, status: "ACTIVE" },
  });
}

/**
 * The subset of prospect fields a rep may write from the portal —
 * activity logging only. Everything that defines the row (business,
 * contact info, priority, rep assignment) stays admin-controlled.
 */
export const REP_WRITABLE_FIELDS = [
  "status",
  "touchCount",
  "firstTouch",
  "lastTouch",
  "channel",
  "outcome",
  "objection",
  "stage",
  "nextStep",
  "nextStepDate",
  "activityNotes",
] as const;
