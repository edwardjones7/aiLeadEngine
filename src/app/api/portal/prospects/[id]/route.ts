import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { serializeProspect, toPrismaProspectData } from "@/lib/prospects";
import {
  verifyPortalSecret,
  findActiveRep,
  REP_WRITABLE_FIELDS,
} from "@/lib/portal-api";

export const dynamic = "force-dynamic";

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .nullable()
  .optional();

const shortString = (max: number) =>
  z.string().trim().max(max).nullable().optional();

// Activity-only writes — mirrors REP_WRITABLE_FIELDS
const repUpdateSchema = z
  .object({
    status: z.string().trim().max(50).optional(),
    touchCount: z.number().int().min(0).max(1000).nullable().optional(),
    firstTouch: dateString,
    lastTouch: dateString,
    channel: shortString(60),
    outcome: shortString(120),
    objection: shortString(200),
    stage: shortString(120),
    nextStep: shortString(200),
    nextStepDate: dateString,
    activityNotes: shortString(5000),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

/**
 * PATCH /api/portal/prospects/:id
 * Body: { email: <rep portal email>, updates: {...activity fields} }
 * Auth: Authorization: Bearer <PORTAL_API_SECRET>.
 * A rep can only touch rows on their own sheet, and only the
 * activity-tracking columns.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    if (!(await verifyPortalSecret(request))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email : "";
    const rep = await findActiveRep(email);
    if (!rep) {
      return NextResponse.json(
        { error: "No active rep for that email" },
        { status: 404 }
      );
    }

    const parsed = repUpdateSchema.safeParse(body?.updates);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const prospect = await prisma.prospect.findUnique({
      where: { id: params.id },
      select: { id: true, repId: true, hiddenFromRep: true },
    });
    if (!prospect || prospect.repId !== rep.id || prospect.hiddenFromRep) {
      return NextResponse.json({ error: "Row not found" }, { status: 404 });
    }

    // Belt and braces: drop anything outside the writable set
    const data = Object.fromEntries(
      Object.entries(toPrismaProspectData(parsed.data)).filter(([key]) =>
        (REP_WRITABLE_FIELDS as readonly string[]).includes(key)
      )
    );

    const updated = await prisma.prospect.update({
      where: { id: params.id },
      data,
    });

    return NextResponse.json(serializeProspect(updated));
  } catch (error) {
    console.error("Portal prospect update error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
