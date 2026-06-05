import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { validateEmail } from "@/lib/services/email-validator";

const validateEmailsSchema = z.object({
  ids: z
    .array(z.string())
    .min(1, "At least one lead ID required")
    .max(100, "Maximum 100 leads per request"),
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = validateEmailsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { ids } = parsed.data;

    // Fetch leads with their emails
    const leads = await prisma.lead.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, firstName: true, lastName: true },
    });

    if (leads.length === 0) {
      return NextResponse.json(
        { error: "No leads found for the provided IDs" },
        { status: 404 }
      );
    }

    const results: Array<{
      leadId: string;
      email: string | null;
      isValid: boolean;
      reason?: string;
    }> = [];

    let validCount = 0;
    let invalidCount = 0;
    let noEmailCount = 0;

    // Validate each lead's email
    for (const lead of leads) {
      if (!lead.email) {
        noEmailCount++;
        results.push({
          leadId: lead.id,
          email: null,
          isValid: false,
          reason: "No email address",
        });
        continue;
      }

      const validation = await validateEmail(lead.email);

      if (validation.isValid) {
        validCount++;
      } else {
        invalidCount++;
      }

      // Update lead's emailVerified field
      await prisma.lead.update({
        where: { id: lead.id },
        data: { emailVerified: validation.isValid },
      });

      results.push({
        leadId: lead.id,
        email: lead.email,
        isValid: validation.isValid,
        reason: validation.reason,
      });
    }

    return NextResponse.json({
      total: leads.length,
      valid: validCount,
      invalid: invalidCount,
      noEmail: noEmailCount,
      results,
    });
  } catch (error) {
    console.error("Error validating emails:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}
