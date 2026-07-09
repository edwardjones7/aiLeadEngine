import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { leadCreateSchema } from "@/lib/validations";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, parseInt(searchParams.get("limit") || String(DEFAULT_PAGE_SIZE)))
    );
    const status = searchParams.get("status");
    const source = searchParams.get("source");
    const timing = searchParams.get("timing");
    const scoreMin = searchParams.get("scoreMin");
    const scoreMax = searchParams.get("scoreMax");
    const assignedTo = searchParams.get("assignedTo");
    const search = searchParams.get("search");
    const industry = searchParams.get("industry");
    const batchId = searchParams.get("batchId");
    const sortBy = searchParams.get("sortBy") || "createdAt";
    const sortOrder = searchParams.get("sortOrder") || "desc";

    // Build where clause
    const where: Record<string, unknown> = {
      // Wrong-ICP leads never surface through the API list; they only exist
      // to block re-discovery and live on the /leads Wrong ICP view.
      OR: [{ searchExclusion: null }, { searchExclusion: "DO_NOT_SEARCH" }],
    };

    // For MEMBER role, only show assigned leads
    if (session.user.role === "MEMBER") {
      where.assignedToId = session.user.id;
    }

    if (status) {
      if (status === "QUALIFIED") {
        // "Qualified" = every lead that passed qualification, including those
        // already enriched / sequenced / further along — so one tab shows all
        // the good leads instead of only those not yet enriched.
        where.status = {
          in: ["QUALIFIED", "ENRICHED", "SEQUENCED", "DEPLOYED", "REPLIED", "MEETING_BOOKED"],
        };
      } else {
        where.status = status;
      }
    }

    if (source) {
      where.source = source;
    }

    if (timing) {
      where.timingScore = timing;
    }

    if (scoreMin || scoreMax) {
      where.icpScore = {};
      if (scoreMin) {
        (where.icpScore as Record<string, number>).gte = parseFloat(scoreMin);
      }
      if (scoreMax) {
        (where.icpScore as Record<string, number>).lte = parseFloat(scoreMax);
      }
    }

    if (assignedTo && session.user.role === "ADMIN") {
      where.assignedToId = assignedTo;
    }

    if (industry) {
      where.industry = { contains: industry, mode: "insensitive" };
    }

    if (batchId) {
      where.batchId = batchId;
    }

    if (search) {
      // AND, not OR — the top-level OR is the wrong-ICP exclusion
      where.AND = [
        {
          OR: [
            { firstName: { contains: search, mode: "insensitive" } },
            { lastName: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
            { companyName: { contains: search, mode: "insensitive" } },
            { companyDomain: { contains: search, mode: "insensitive" } },
            { title: { contains: search, mode: "insensitive" } },
          ],
        },
      ];
    }

    // Build orderBy
    const orderBy: Record<string, string> =
      sortBy === "icpScore"
        ? { icpScore: sortOrder }
        : { createdAt: sortOrder };

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          assignedTo: {
            select: { id: true, name: true, email: true },
          },
          createdBy: {
            select: { id: true, name: true, email: true },
          },
          _count: {
            select: { sequences: true, activities: true },
          },
        },
      }),
      prisma.lead.count({ where }),
    ]);

    return NextResponse.json({
      leads,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("Error listing leads:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = leadCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    const lead = await prisma.lead.create({
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email || null,
        phone: data.phone || null,
        linkedinUrl: data.linkedinUrl || null,
        title: data.title || null,
        seniority: data.seniority || null,
        companyName: data.companyName,
        companyDomain: data.companyDomain || null,
        companyLinkedinUrl: data.companyLinkedinUrl || null,
        companySize: data.companySize || null,
        industry: data.industry || null,
        companyLocation: data.companyLocation || null,
        companyDescription: data.companyDescription || null,
        source: "MANUAL_IMPORT",
        createdById: session.user.id,
      },
    });

    // Create activity log
    await prisma.activity.create({
      data: {
        leadId: lead.id,
        userId: session.user.id,
        type: "LEAD_DISCOVERED",
        title: `Lead created manually`,
        description: `${data.firstName} ${data.lastName} at ${data.companyName}`,
      },
    });

    return NextResponse.json(lead, { status: 201 });
  } catch (error) {
    console.error("Error creating lead:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
