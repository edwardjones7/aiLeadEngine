// ============================================================
// Lead Deduplication Service
// Detects duplicate leads and merges them with data preservation.
// ============================================================

import { prisma } from "@/lib/prisma";

// ============================================================
// Types
// ============================================================

export interface DuplicateLead {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  companyName: string;
  title: string | null;
  status: string;
  icpScore: number | null;
  createdAt: Date;
}

export interface DuplicateGroup {
  key: string;
  matchType: "email" | "name_company" | "domain_title";
  leads: DuplicateLead[];
}

// Fields that can be merged from secondary leads into the primary
const MERGEABLE_FIELDS = [
  "email",
  "emailVerified",
  "phone",
  "linkedinUrl",
  "title",
  "seniority",
  "companyDomain",
  "companyLinkedinUrl",
  "companySize",
  "industry",
  "companyLocation",
  "companyDescription",
  "apolloPersonId",
  "apolloOrgId",
  "icpScore",
  "icpScoreReasoning",
  "painSignals",
  "timingScore",
  "timingReasoning",
  "companyBrief",
  "contactBrief",
  "competitiveIntel",
  "recommendedAngle",
  "triggerEvents",
  "techStack",
  "recentNews",
  "jobPostings",
  "socialActivity",
  "websiteContent",
  "closeLeadId",
  "closeSyncedAt",
  "closeTags",
  "closeStatusId",
  "instantlyLeadId",
  "instantlyCampaignId",
] as const;

// ============================================================
// Find Duplicates
// ============================================================

export async function findDuplicates(): Promise<DuplicateGroup[]> {
  const groups: DuplicateGroup[] = [];

  // We need a set to track lead IDs already assigned to a group,
  // so a lead doesn't appear in multiple groups
  const claimedLeadIds = new Set<string>();

  // ----------------------------------------------------------
  // 1. Exact email match (case-insensitive, excluding nulls)
  // ----------------------------------------------------------
  const allLeads = await prisma.lead.findMany({
    where: { status: { not: "ARCHIVED" } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      companyName: true,
      companyDomain: true,
      title: true,
      status: true,
      icpScore: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  // Group by lowercase email
  const emailMap = new Map<string, DuplicateLead[]>();
  for (const lead of allLeads) {
    if (!lead.email) continue;
    const key = lead.email.toLowerCase().trim();
    if (!emailMap.has(key)) {
      emailMap.set(key, []);
    }
    emailMap.get(key)!.push({
      id: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      companyName: lead.companyName,
      title: lead.title,
      status: lead.status,
      icpScore: lead.icpScore,
      createdAt: lead.createdAt,
    });
  }

  for (const [email, leads] of emailMap) {
    if (leads.length < 2) continue;
    for (const l of leads) claimedLeadIds.add(l.id);
    groups.push({
      key: `email:${email}`,
      matchType: "email",
      leads,
    });
  }

  // ----------------------------------------------------------
  // 2. Same firstName + lastName + companyName (case-insensitive)
  // ----------------------------------------------------------
  const nameCompanyMap = new Map<string, DuplicateLead[]>();
  for (const lead of allLeads) {
    if (claimedLeadIds.has(lead.id)) continue;
    const key = [
      lead.firstName.toLowerCase().trim(),
      lead.lastName.toLowerCase().trim(),
      lead.companyName.toLowerCase().trim(),
    ].join("|");
    if (!nameCompanyMap.has(key)) {
      nameCompanyMap.set(key, []);
    }
    nameCompanyMap.get(key)!.push({
      id: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      companyName: lead.companyName,
      title: lead.title,
      status: lead.status,
      icpScore: lead.icpScore,
      createdAt: lead.createdAt,
    });
  }

  for (const [key, leads] of nameCompanyMap) {
    if (leads.length < 2) continue;
    for (const l of leads) claimedLeadIds.add(l.id);
    groups.push({
      key: `name_company:${key}`,
      matchType: "name_company",
      leads,
    });
  }

  // ----------------------------------------------------------
  // 3. Same companyDomain + title (only if domain is not null)
  // ----------------------------------------------------------
  const domainTitleMap = new Map<string, DuplicateLead[]>();
  for (const lead of allLeads) {
    if (claimedLeadIds.has(lead.id)) continue;
    const domain = (lead as typeof allLeads[number]).companyDomain;
    if (!domain || !lead.title) continue;
    const key = [
      domain.toLowerCase().trim(),
      lead.title.toLowerCase().trim(),
    ].join("|");
    if (!domainTitleMap.has(key)) {
      domainTitleMap.set(key, []);
    }
    domainTitleMap.get(key)!.push({
      id: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      companyName: lead.companyName,
      title: lead.title,
      status: lead.status,
      icpScore: lead.icpScore,
      createdAt: lead.createdAt,
    });
  }

  for (const [key, leads] of domainTitleMap) {
    if (leads.length < 2) continue;
    for (const l of leads) claimedLeadIds.add(l.id);
    groups.push({
      key: `domain_title:${key}`,
      matchType: "domain_title",
      leads,
    });
  }

  return groups;
}

// ============================================================
// Merge Duplicates
// ============================================================

export async function mergeDuplicates(
  keepId: string,
  mergeIds: string[]
): Promise<void> {
  if (mergeIds.length === 0) {
    throw new Error("No merge IDs provided");
  }

  if (mergeIds.includes(keepId)) {
    throw new Error("keepId cannot be in mergeIds");
  }

  // Verify all leads exist
  const keepLead = await prisma.lead.findUnique({ where: { id: keepId } });
  if (!keepLead) {
    throw new Error(`Primary lead ${keepId} not found`);
  }

  const mergeLeads = await prisma.lead.findMany({
    where: { id: { in: mergeIds } },
  });

  if (mergeLeads.length !== mergeIds.length) {
    const foundIds = new Set(mergeLeads.map((l) => l.id));
    const missing = mergeIds.filter((id) => !foundIds.has(id));
    throw new Error(`Merge leads not found: ${missing.join(", ")}`);
  }

  // ----------------------------------------------------------
  // 1. Transfer sequences from merge leads to keep lead
  // ----------------------------------------------------------
  await prisma.sequence.updateMany({
    where: { leadId: { in: mergeIds } },
    data: { leadId: keepId },
  });

  // ----------------------------------------------------------
  // 2. Transfer activities from merge leads to keep lead
  // ----------------------------------------------------------
  await prisma.activity.updateMany({
    where: { leadId: { in: mergeIds } },
    data: { leadId: keepId },
  });

  // ----------------------------------------------------------
  // 3. Transfer enrichment raw data from merge leads to keep lead
  // ----------------------------------------------------------
  await prisma.enrichmentRaw.updateMany({
    where: { leadId: { in: mergeIds } },
    data: { leadId: keepId },
  });

  // ----------------------------------------------------------
  // 4. Merge enrichment data (fill in null fields from merge leads)
  // ----------------------------------------------------------
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: Record<string, any> = {};

  for (const field of MERGEABLE_FIELDS) {
    // If the keep lead already has a value for this field, skip
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const keepValue = (keepLead as any)[field];
    if (keepValue !== null && keepValue !== undefined) continue;

    // Find the first merge lead that has a non-null value
    for (const mergeLead of mergeLeads) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mergeValue = (mergeLead as any)[field];
      if (mergeValue !== null && mergeValue !== undefined) {
        updateData[field] = mergeValue;
        break;
      }
    }
  }

  // Apply merged data to keep lead
  if (Object.keys(updateData).length > 0) {
    await prisma.lead.update({
      where: { id: keepId },
      data: updateData,
    });
  }

  // ----------------------------------------------------------
  // 5. Delete the merge leads
  // ----------------------------------------------------------
  await prisma.lead.deleteMany({
    where: { id: { in: mergeIds } },
  });

  // ----------------------------------------------------------
  // 6. Create activity log entry about the merge
  // ----------------------------------------------------------
  const mergedNames = mergeLeads
    .map((l) => `${l.firstName} ${l.lastName} (${l.companyName})`)
    .join(", ");

  await prisma.activity.create({
    data: {
      leadId: keepId,
      type: "LEADS_MERGED",
      title: `Merged ${mergeIds.length} duplicate lead${mergeIds.length > 1 ? "s" : ""}`,
      description: `Kept ${keepLead.firstName} ${keepLead.lastName} (${keepLead.companyName}). Merged and removed: ${mergedNames}`,
      metadata: JSON.stringify({
        keepId,
        mergeIds,
        fieldsUpdated: Object.keys(updateData),
      }),
    },
  });
}
