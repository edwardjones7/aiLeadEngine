import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const MAX_EXPORT = 5000;
const BATCH_SIZE = 500;

const CSV_COLUMNS = [
  "First Name",
  "Last Name",
  "Email",
  "Title",
  "Company",
  "Domain",
  "Industry",
  "ICP Score",
  "Timing",
  "Status",
  "Source",
  "Created",
] as const;

function escapeCSVField(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDate(date: Date | null | undefined): string {
  if (!date) return "";
  return new Date(date).toISOString().split("T")[0];
}

function leadToCSVRow(lead: {
  firstName: string;
  lastName: string;
  email: string | null;
  title: string | null;
  companyName: string;
  companyDomain: string | null;
  industry: string | null;
  icpScore: number | null;
  timingScore: string | null;
  status: string;
  source: string;
  createdAt: Date;
}): string {
  return [
    escapeCSVField(lead.firstName),
    escapeCSVField(lead.lastName),
    escapeCSVField(lead.email),
    escapeCSVField(lead.title),
    escapeCSVField(lead.companyName),
    escapeCSVField(lead.companyDomain),
    escapeCSVField(lead.industry),
    escapeCSVField(lead.icpScore !== null ? String(lead.icpScore) : null),
    escapeCSVField(lead.timingScore),
    escapeCSVField(lead.status),
    escapeCSVField(lead.source),
    escapeCSVField(formatDate(lead.createdAt)),
  ].join(",");
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = req.nextUrl.searchParams;

    // Parse filter params
    const ids = params.get("ids");
    const status = params.get("status");
    const source = params.get("source");
    const timing = params.get("timing");
    const search = params.get("search");
    const scoreMin = params.get("scoreMin");
    const scoreMax = params.get("scoreMax");
    const industry = params.get("industry");
    const batchId = params.get("batchId");
    const assignedTo = params.get("assignedTo");

    // Build where clause
    const where: Record<string, unknown> = {};

    // MEMBER role restriction: only see assigned leads
    if (session.user.role === "MEMBER") {
      where.assignedToId = session.user.id;
    }

    // If specific IDs are provided, filter by them
    if (ids) {
      const idList = ids.split(",").map((id) => id.trim()).filter(Boolean);
      if (idList.length > MAX_EXPORT) {
        return NextResponse.json(
          { error: `Cannot export more than ${MAX_EXPORT} leads at a time` },
          { status: 400 }
        );
      }
      where.id = { in: idList };
    }

    if (status) {
      where.status = status;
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
      where.OR = [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { companyName: { contains: search, mode: "insensitive" } },
        { companyDomain: { contains: search, mode: "insensitive" } },
        { title: { contains: search, mode: "insensitive" } },
      ];
    }

    // Check total count before export
    const totalCount = await prisma.lead.count({ where });

    if (totalCount === 0) {
      return NextResponse.json(
        { error: "No leads match the given filters" },
        { status: 404 }
      );
    }

    if (totalCount > MAX_EXPORT) {
      return NextResponse.json(
        {
          error: `Export limited to ${MAX_EXPORT} leads. Current filter matches ${totalCount} leads. Please narrow your filters.`,
        },
        { status: 400 }
      );
    }

    // Stream CSV response
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          // Write BOM for Excel compatibility + header row
          const header = "\uFEFF" + CSV_COLUMNS.join(",") + "\n";
          controller.enqueue(encoder.encode(header));

          // Fetch and stream in batches
          let cursor: string | undefined;
          let fetched = 0;

          while (fetched < totalCount) {
            const leads = await prisma.lead.findMany({
              where,
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                title: true,
                companyName: true,
                companyDomain: true,
                industry: true,
                icpScore: true,
                timingScore: true,
                status: true,
                source: true,
                createdAt: true,
              },
              // Keep ordering aligned with cursor field to avoid duplicates/skips.
              // Cursor pagination requires deterministic ordering on the same key.
              orderBy: { id: "desc" },
              take: BATCH_SIZE,
              ...(cursor
                ? { skip: 1, cursor: { id: cursor } }
                : {}),
            });

            if (leads.length === 0) break;

            const chunk = leads.map(leadToCSVRow).join("\n") + "\n";
            controller.enqueue(encoder.encode(chunk));

            cursor = leads[leads.length - 1].id;
            fetched += leads.length;
          }

          controller.close();
        } catch (err) {
          console.error("Error streaming CSV export:", err);
          controller.error(err);
        }
      },
    });

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `leads-export-${timestamp}.csv`;

    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  } catch (error) {
    console.error("Error exporting leads:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
