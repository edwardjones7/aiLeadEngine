import { NextResponse } from "next/server";
import { parse } from "csv-parse/sync";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { error: "No file provided" },
        { status: 400 }
      );
    }

    if (!file.name.endsWith(".csv")) {
      return NextResponse.json(
        { error: "File must be a CSV" },
        { status: 400 }
      );
    }

    const text = await file.text();

    let records: Record<string, string>[];
    try {
      records = parse(text, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } catch {
      return NextResponse.json(
        { error: "Failed to parse CSV file" },
        { status: 400 }
      );
    }

    if (records.length === 0) {
      return NextResponse.json(
        { error: "CSV file is empty" },
        { status: 400 }
      );
    }

    const errors: { row: number; error: string }[] = [];
    let imported = 0;

    for (let i = 0; i < records.length; i++) {
      const row = records[i];
      const rowNumber = i + 2; // Account for header row and 1-based index

      // Validate required fields
      const firstName = row.firstName || row.first_name || row["First Name"];
      const lastName = row.lastName || row.last_name || row["Last Name"];
      const companyName = row.companyName || row.company_name || row["Company Name"] || row.company || row.Company;

      if (!firstName || !lastName || !companyName) {
        errors.push({
          row: rowNumber,
          error: "Missing required fields: firstName, lastName, companyName",
        });
        continue;
      }

      try {
        await prisma.lead.create({
          data: {
            firstName,
            lastName,
            email: row.email || row.Email || null,
            phone: row.phone || row.Phone || null,
            linkedinUrl: row.linkedinUrl || row.linkedin_url || row["LinkedIn URL"] || null,
            title: row.title || row.Title || null,
            seniority: row.seniority || row.Seniority || null,
            companyName,
            companyDomain: row.companyDomain || row.company_domain || row["Company Domain"] || null,
            companyLinkedinUrl: row.companyLinkedinUrl || row.company_linkedin_url || null,
            companySize: row.companySize || row.company_size || row["Company Size"] || null,
            industry: row.industry || row.Industry || null,
            companyLocation: row.companyLocation || row.company_location || row["Company Location"] || null,
            companyDescription: row.companyDescription || row.company_description || null,
            source: "MANUAL_IMPORT",
            createdById: session.user.id,
          },
        });
        imported++;
      } catch (err) {
        errors.push({
          row: rowNumber,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    // Create activity log
    await prisma.activity.create({
      data: {
        userId: session.user.id,
        type: "LEAD_DISCOVERED",
        title: `CSV import: ${imported} leads imported`,
        description: errors.length > 0 ? `${errors.length} rows had errors` : undefined,
        metadata: JSON.stringify({ imported, totalRows: records.length, errors: errors.length }),
      },
    });

    return NextResponse.json({ imported, errors });
  } catch (error) {
    console.error("Error importing leads:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
