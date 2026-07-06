import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  gatherMultiSourceData,
  formatForClaudeAnalysis,
} from "@/lib/services/enrichment-provider";
import {
  hasAnySourceData,
  hasMeaningfulEnrichmentContent,
  sanitizeEnrichmentText,
  sanitizeStructuredArray,
} from "@/lib/services/enrichment-quality";
import { getSystemSetting } from "@/lib/services/discovery";
import { callGemini, DEFAULT_GEMINI_MODEL } from "@/lib/services/gemini";

// Vercel serverless function timeout — single enrichment can take 30-60s
export const maxDuration = 60;

function parseModelJson(content: string): Record<string, unknown> {
  try {
    return JSON.parse(content);
  } catch {
    // Try extracting JSON from a markdown code block
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[1].trim());
    }
    return { raw: content };
  }
}

function buildEnrichPrompt(
  lead: Record<string, unknown>,
  researchDocument: string
): string {
  return `Analyze ALL the following research data — including web search results, scraped company website content, career page data, and social media activity — to create a comprehensive enrichment profile.

Contact: ${lead.firstName} ${lead.lastName}
Title: ${lead.title || "Unknown"}
Company: ${lead.companyName}
Domain: ${lead.companyDomain || "Unknown"}
Industry: ${lead.industry || "Unknown"}
Location: ${lead.companyLocation || "Unknown"}
Phone: ${lead.phone || "Unknown"}

RESEARCH DATA:
${researchDocument}

IDENTITY CHECK (do this FIRST): verify the research data describes ONE business that matches this lead — anchor the match on the domain, location, or phone above. If the results mix multiple distinct businesses sharing a similar name and you cannot confidently isolate which one is this lead, respond with ONLY {"identityAmbiguous": true, "identityReason": "<one sentence>"} and nothing else. Do NOT write briefs that blend or hedge across multiple businesses — an ambiguous profile is worse than none.

Otherwise, provide a JSON response with these fields:
- ownerFirstName: The owner/principal/founder's FIRST name. HUNT HARD for this across EVERY source in the research data before giving up: website About/Team page content; "owned by" / "founded by" / "owner: X" phrasing anywhere; Google review text and owner responses (reviews often say "Mike and his crew..." and owner replies are often signed with a name); BBB profiles (principal/contact listings); LinkedIn results; Facebook page intro/about text; local news mentions; a family name in the business name confirmed elsewhere. Report a name ONLY if it appears in the data — NEVER guess or invent one. Use null if genuinely absent.
- ownerLastName: The owner's LAST name under the same rule, else null. If only a first name appears, return it with ownerLastName null.
- contactEmail: A contact email address that appears verbatim in the research data (the owner's, or a business info@/contact@ address). Must be a real email string found in the data. Use null if none is present. NEVER guess or construct an email.
- companyBrief: A 2-3 paragraph overview of the company (incorporate website content for accuracy)
- contactBrief: A 2-3 sentence overview of the contact's role, background, and social activity/interests
- competitiveIntel: Key competitive insights (reference specific tools/products from their website and tech stack)
- recommendedAngle: Best approach angle for outreach (leverage their social posts and interests for personalization)
- triggerEvents: Array of {title, type, date} — recent trigger events (funding, hires, launches, job postings from career page)
- techStack: Array of known technologies used (from website, job postings, and search results)
- recentNews: Array of {title, date, url} — recent news items
- jobPostings: Array of {title, department} — relevant job postings (from career page scraping)
- socialHighlights: Array of strings — key social media activity highlights relevant to sales outreach

Return ONLY valid JSON, no markdown.`;
}

const ENRICH_SYSTEM_PROMPT =
  "You are a B2B sales research analyst with expertise in multi-source data synthesis.";

/**
 * Run the enrichment synthesis on the cheapest capable model available:
 * Gemini 2.5 Flash (free tier) when a Gemini key is configured, otherwise
 * Claude. A Gemini failure (rate limit, outage) falls back to Claude.
 */
async function enrichWithModel(
  lead: Record<string, unknown>,
  researchDocument: string
): Promise<{ enrichment: Record<string, unknown>; model: string }> {
  const prompt = buildEnrichPrompt(lead, researchDocument);

  const geminiApiKey = await getSystemSetting("geminiApiKey");
  if (geminiApiKey) {
    try {
      const text = await callGemini(geminiApiKey, ENRICH_SYSTEM_PROMPT, prompt, {
        jsonMode: true,
      });
      return { enrichment: parseModelJson(text), model: DEFAULT_GEMINI_MODEL };
    } catch (error) {
      console.warn("Gemini enrichment failed — falling back to Claude:", error);
    }
  }

  const anthropicApiKey = await getSystemSetting("anthropicApiKey");
  if (!anthropicApiKey) {
    throw new Error(
      geminiApiKey
        ? "Gemini failed and no Anthropic API key is configured as fallback"
        : "No Gemini or Anthropic API key configured"
    );
  }

  const model = (await getSystemSetting("claudeModel")) || "claude-sonnet-4-20250514";

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": anthropicApiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: ENRICH_SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Claude API error: ${response.statusText}`);
  }

  const result = await response.json();
  const content = result.content?.[0]?.text || "{}";
  return { enrichment: parseModelJson(content), model };
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  let previousStatus = "QUALIFIED";
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }
    previousStatus = lead.status;

    if (session.user.role === "MEMBER" && lead.assignedToId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Update status to ENRICHING
    await prisma.lead.update({
      where: { id },
      data: { status: "ENRICHING" },
    });

    // Manual re-enrich runs on FREE sources only: DuckDuckGo search (no key,
    // no per-query cost) + Jina Reader website scraping (free). Social intel
    // is skipped because it rides paid Serper queries. Passing an empty
    // Serper key switches the search runner to DuckDuckGo.
    const multiSourceData = await gatherMultiSourceData(
      {
        firstName: lead.firstName,
        lastName: lead.lastName,
        companyName: lead.companyName,
        companyDomain: lead.companyDomain,
        linkedinUrl: lead.linkedinUrl,
        title: lead.title,
        industry: lead.industry,
        companyLocation: lead.companyLocation,
      },
      "",
      { webSearch: true, webScraping: true, socialIntel: false, apifyIntel: false }
    );

    if (!hasAnySourceData(multiSourceData)) {
      throw new Error(
        "No enrichment source data was found for this lead (search/scraping/social returned empty)."
      );
    }

    // Store raw enrichment data for audit trail
    for (const result of multiSourceData.searchResults) {
      const record = result as Record<string, unknown>;
      const query = (record.query as string) || "search";
      await prisma.enrichmentRaw.create({
        data: {
          leadId: id,
          source: (record.source as string) || "search",
          query,
          rawData: JSON.stringify(result),
        },
      });
    }

    for (const page of multiSourceData.websiteData.pages) {
      await prisma.enrichmentRaw.create({
        data: {
          leadId: id,
          source: "scraper",
          query: page.url,
          rawData: JSON.stringify({ title: page.title, content: page.content.slice(0, 5000) }),
        },
      });
    }

    if (multiSourceData.socialData.posts.length > 0) {
      await prisma.enrichmentRaw.create({
        data: {
          leadId: id,
          source: "social",
          query: `${lead.firstName} ${lead.lastName} social activity`,
          rawData: JSON.stringify(multiSourceData.socialData),
        },
      });
    }

    // Format all source data and synthesize (Gemini free tier, Claude fallback)
    const researchDocument = formatForClaudeAnalysis(multiSourceData);
    const { enrichment, model: enrichModel } = await enrichWithModel(
      lead as unknown as Record<string, unknown>,
      researchDocument
    );

    // Identity ambiguity: research matched multiple distinct businesses with
    // the same name. Restore the prior status and surface the reason so the
    // user can decide (fix the lead's location/domain, or reject it).
    if (enrichment.identityAmbiguous === true) {
      const identityReason =
        sanitizeEnrichmentText(enrichment.identityReason) ||
        "Research matched multiple distinct businesses sharing this name; the lead's business could not be isolated.";
      await prisma.lead.update({
        where: { id },
        data: { status: previousStatus },
      });
      await prisma.activity.create({
        data: {
          leadId: id,
          userId: session.user.id,
          type: "LEAD_ENRICHED",
          title: "Enrichment skipped: ambiguous identity",
          description: identityReason.slice(0, 500),
        },
      });
      return NextResponse.json(
        {
          error: `Enrichment skipped — ambiguous identity: ${identityReason} Add a location, website, or phone number to the lead, or reject it.`,
        },
        { status: 422 }
      );
    }

    // Backfill the owner's name + email if the research surfaced them.
    // Done BEFORE the meaningful-content gate so a discovered contact
    // survives even when the briefs come back thin.
    const ownerFirst = sanitizeEnrichmentText(enrichment.ownerFirstName);
    const ownerLast = sanitizeEnrichmentText(enrichment.ownerLastName);
    const rawEmail = sanitizeEnrichmentText(enrichment.contactEmail);
    const validEmail =
      rawEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawEmail) ? rawEmail.toLowerCase() : null;

    // Placeholder covers legacy Unknown/Owner names AND the
    // company-name-as-display-name fallback.
    const isPlaceholderName = (value: string | null | undefined) =>
      !value ||
      ["unknown", "owner", "contact", "n/a"].includes(value.trim().toLowerCase()) ||
      value.trim().toLowerCase() === lead.companyName.trim().toLowerCase();

    const contactUpdate: { firstName?: string; lastName?: string; email?: string; emailVerified?: boolean } = {};
    if (ownerFirst && isPlaceholderName(lead.firstName)) {
      contactUpdate.firstName = ownerFirst;
      contactUpdate.lastName = ownerLast || "";
    }
    if (validEmail && !lead.email) {
      contactUpdate.email = validEmail;
      contactUpdate.emailVerified = false;
    }
    if (Object.keys(contactUpdate).length > 0) {
      await prisma.lead.update({ where: { id }, data: contactUpdate }).catch(() => {});
    }

    if (!hasMeaningfulEnrichmentContent(enrichment)) {
      throw new Error(
        "Enrichment returned non-informative content. Lead was not marked as enriched."
      );
    }

    const companyBrief = sanitizeEnrichmentText(enrichment.companyBrief);
    const contactBrief = sanitizeEnrichmentText(enrichment.contactBrief);
    const competitiveIntel = sanitizeEnrichmentText(enrichment.competitiveIntel);
    const recommendedAngle = sanitizeEnrichmentText(enrichment.recommendedAngle);
    const triggerEvents = sanitizeStructuredArray(enrichment.triggerEvents);
    const techStack = sanitizeStructuredArray(enrichment.techStack);
    const recentNews = sanitizeStructuredArray(enrichment.recentNews);
    const jobPostings = sanitizeStructuredArray(enrichment.jobPostings);
    const socialHighlights = sanitizeStructuredArray(enrichment.socialHighlights);

    // Update lead with enrichment data
    const updatedLead = await prisma.lead.update({
      where: { id },
      data: {
        companyBrief,
        contactBrief,
        competitiveIntel,
        recommendedAngle,
        triggerEvents: triggerEvents.length > 0 ? JSON.stringify(triggerEvents) : null,
        techStack: techStack.length > 0 ? JSON.stringify(techStack) : null,
        recentNews: recentNews.length > 0 ? JSON.stringify(recentNews) : null,
        jobPostings: jobPostings.length > 0 ? JSON.stringify(jobPostings) : null,
        socialActivity: socialHighlights.length > 0
          ? JSON.stringify(socialHighlights)
          : (multiSourceData.socialData.posts.length > 0
            ? JSON.stringify(multiSourceData.socialData)
            : null),
        websiteContent: multiSourceData.websiteData.pages.length > 0
          ? JSON.stringify({
              pagesScraped: multiSourceData.websiteData.pages.map(p => p.url),
              hasCareerPage: !!multiSourceData.websiteData.careerPage,
            })
          : null,
        enrichedAt: new Date(),
        enrichmentVersion: { increment: 1 },
        status: "ENRICHED",
      },
    });

    // Track enrichment sources in activity
    const sources: string[] = ["DuckDuckGo"];
    if (multiSourceData.websiteData.pages.length > 0) sources.push("Web Scraping");
    if (multiSourceData.socialData.posts.length > 0) sources.push("Social Intel");

    await prisma.activity.create({
      data: {
        leadId: id,
        userId: session.user.id,
        type: "LEAD_ENRICHED",
        title: "Lead enriched",
        description: `Enrichment completed for ${lead.firstName} ${lead.lastName} via ${sources.join(" + ")} — synthesized by ${enrichModel}`,
      },
    });

    return NextResponse.json(updatedLead);
  } catch (error) {
    console.error("Error enriching lead:", error);

    // Reset status on error
    await prisma.lead.update({
      where: { id: params.id },
      data: { status: previousStatus },
    }).catch(() => {});

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
