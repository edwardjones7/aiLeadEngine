import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import bcrypt from "bcryptjs";

const adapter = new PrismaNeon({
  connectionString: process.env.DATABASE_URL!,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("Seeding database...");

  // Create admin user (configurable via environment variables)
  const adminEmail = process.env.ADMIN_EMAIL?.trim() || "admin@example.com";
  const adminName = process.env.ADMIN_NAME?.trim() || "Class Admin";
  const adminPlainPassword = process.env.ADMIN_PASSWORD?.trim() || "ChangeMe123!";
  const adminPasswordHash = await bcrypt.hash(adminPlainPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: adminName,
      passwordHash: adminPasswordHash,
      role: "ADMIN",
      status: "ACTIVE",
    },
  });
  console.log("Created admin user:", admin.email);

  // Seed the Elenos ICP. Remove the legacy generic "Primary ICP" if present.
  await prisma.icpDefinition.deleteMany({ where: { name: "Primary ICP" } });

  const icpName = "Northeast Home & Auto Trades";
  const icpData = {
    name: icpName,
    isActive: true,
    // Discovery is Apify Google Maps driven, so titles/seniority are low-impact,
    // but kept sensible for any contact-level enrichment.
    targetTitles: JSON.stringify(["Owner", "Operations Manager"]),
    targetSeniority: JSON.stringify(["Owner", "Manager"]),
    companySizeMin: 5,
    companySizeMax: 25,
    // These double as the Google Maps search terms (one search per vertical).
    targetIndustries: JSON.stringify([
      "electrician",
      "hvac contractor",
      "plumber",
      "roofer",
      "auto repair",
      "auto body shop",
      "auto detailing",
    ]),
    // First location is used as the Google Maps locationQuery.
    targetLocations: JSON.stringify([
      "New Jersey",
      "Pennsylvania",
      "Delaware",
      "Maryland",
      "New York",
      "Connecticut",
      "Massachusetts",
    ]),
    richDescription:
      "Owner-operated home and auto service businesses in the Northeast US (NJ, PA, DE, MD, NY, CT, MA). $500K-$5M revenue, 5-25 employees, 5+ years in business, 30+ Google reviews at 4.5 stars or better. Best fit: electrical, HVAC, plumbing, roofing, and auto repair/body/detailing shops whose website is missing, outdated, a template, or Facebook-only. These owners are established and reputable, but their web presence does not match the quality of their work — that gap is the opening Elenos sells into.",
    painPoints:
      "No website, or a broken/outdated/template site. Strong Google reviews but weak web presence. Running Facebook ads to a poor landing page. Phone not click-to-call, slow mobile site, missing CTAs. Owners were often burned by a prior vendor who delivered nothing; they want more qualified leads and credibility, not jargon.",
    buyingTriggers:
      "Running Meta ads, recently rebranded or wrapped the fleet, hiring or expanding, opened a new location, Google reviews crossed 100, just ended a relationship with a previous web/marketing vendor, or a competitor overtook their search presence.",
    disqualifiers:
      "Already has a modern custom website. Has an in-house marketing team or is locked into a long-term agency contract. Restaurants, cafes, bars, ecommerce, SaaS, coaches, marketing agencies, or enterprise B2B. West-Coast or Mountain-West market. Business winding down.",
    scoreThreshold: 65,
  };

  const existingIcp = await prisma.icpDefinition.findFirst({ where: { name: icpName } });
  if (existingIcp) {
    await prisma.icpDefinition.update({ where: { id: existingIcp.id }, data: icpData });
    console.log("Updated ICP definition:", icpName);
  } else {
    await prisma.icpDefinition.create({ data: icpData });
    console.log("Created ICP definition:", icpName);
  }

  // Seed default messaging frameworks
  const frameworks = [
    {
      name: "Already Running Ads",
      category: "cold_outreach",
      description:
        "For businesses found running active Meta ads. Angle: they're already paying for clicks, but the landing page/system doesn't convert them. Elenos fixes the leak.",
      templateStructure: JSON.stringify({
        step1: {
          channel: "phone",
          approach:
            "Cold call. Open by acknowledging you saw they're running Facebook/Instagram ads. Ask one honest question: where are those clicks landing, and is it converting? Name the leak (ads sending traffic to a weak or missing site). Offer the free 30-minute diagnostic. Craftsman to craftsman, no pitch energy.",
          tone: "Direct, calm, specific",
          maxLength: 90,
          delayDays: 0,
        },
        step2: {
          channel: "email",
          approach:
            "Acknowledge they're already paying for clicks. One line on the gap (paying for traffic, losing it at the landing page). One line on what Elenos builds. Soft CTA to a 30-minute call. No jargon, no hype.",
          tone: "Peer, plain English",
          maxLength: 110,
          delayDays: 2,
        },
        step3: {
          channel: "email",
          approach:
            "Reference a concrete before/after of a fixed landing page converting ad traffic. Make it easy to say no. Final clear CTA.",
          tone: "Helpful, respectful",
          maxLength: 80,
          delayDays: 4,
        },
      }),
    },
    {
      name: "Pain-Led Cold Open",
      category: "cold_outreach",
      description:
        "Lead with a specific pain point identified during enrichment. No preamble, straight to the problem.",
      templateStructure: JSON.stringify({
        step1: {
          channel: "email",
          approach:
            "Open with the specific pain signal. Agitate with consequence. Position your solution as relief. Soft CTA.",
          tone: "Direct, empathetic, no fluff",
          maxLength: 120,
          delayDays: 0,
        },
        step2: {
          channel: "email",
          approach:
            "Different angle on same pain. Include proof point or case study reference. Slightly more direct CTA.",
          tone: "Consultative, value-add",
          maxLength: 100,
          delayDays: 3,
        },
        step3: {
          channel: "email",
          approach:
            "Value-add touch. Share relevant insight, data point, or content. No hard sell.",
          tone: "Helpful peer",
          maxLength: 80,
          delayDays: 4,
        },
        step4: {
          channel: "email",
          approach:
            "Breakup email. Acknowledge they're busy. Clear final CTA. Permission to close the loop.",
          tone: "Respectful, direct",
          maxLength: 60,
          delayDays: 5,
        },
      }),
    },
    {
      name: "Trigger Event",
      category: "cold_outreach",
      description:
        "Lead with the specific trigger event that prompted outreach. Creates urgency and relevance.",
      templateStructure: JSON.stringify({
        step1: {
          channel: "email",
          approach:
            "Reference the trigger event directly. Connect it to a challenge they'll face. Position your solution.",
          tone: "Informed insider, congratulatory if funding/hire",
          maxLength: 130,
          delayDays: 0,
        },
        step2: {
          channel: "linkedin",
          approach:
            "Connection request with personalized note referencing trigger. Short and genuine.",
          tone: "Professional peer",
          maxLength: 300,
          delayDays: 1,
        },
        step3: {
          channel: "email",
          approach:
            "Follow up with specific value prop relevant to their trigger. Case study or data point.",
          tone: "Consultative",
          maxLength: 100,
          delayDays: 3,
        },
        step4: {
          channel: "email",
          approach:
            "Breakup. Offer to revisit when timing is better.",
          tone: "Understanding, no pressure",
          maxLength: 60,
          delayDays: 5,
        },
      }),
    },
    {
      name: "Social Proof Heavy",
      category: "cold_outreach",
      description:
        "Lead with results and social proof. Best for skeptical personas or competitive displacement.",
      templateStructure: JSON.stringify({
        step1: {
          channel: "email",
          approach:
            "Lead with a specific result from a similar company. Create curiosity gap.",
          tone: "Confident, results-focused",
          maxLength: 110,
          delayDays: 0,
        },
        step2: {
          channel: "email",
          approach:
            "Different case study or proof point. Address likely objection preemptively.",
          tone: "Authoritative but not pushy",
          maxLength: 100,
          delayDays: 3,
        },
        step3: {
          channel: "email",
          approach:
            "Breakup with final proof point. Simple yes/no CTA.",
          tone: "Direct, respectful",
          maxLength: 70,
          delayDays: 5,
        },
      }),
    },
    {
      name: "Nurture Drip",
      category: "nurture",
      description:
        "Long-cycle nurture for leads with timing=nurture. Monthly touchpoints with value, no hard sell.",
      templateStructure: JSON.stringify({
        step1: {
          channel: "email",
          approach:
            "Share industry insight or trend relevant to their role. Establish expertise.",
          tone: "Thought leader, generous",
          maxLength: 150,
          delayDays: 0,
        },
        step2: {
          channel: "email",
          approach:
            "Share a tool, framework, or resource they'd find useful (not product-specific).",
          tone: "Helpful peer",
          maxLength: 120,
          delayDays: 21,
        },
        step3: {
          channel: "email",
          approach:
            "Check in with a relevant trigger or industry update. Gentle bridge to your solution.",
          tone: "Casual, informed",
          maxLength: 100,
          delayDays: 30,
        },
      }),
    },
  ];

  for (const fw of frameworks) {
    const existing = await prisma.messagingFramework.findFirst({
      where: { name: fw.name },
    });
    if (!existing) {
      await prisma.messagingFramework.create({ data: fw });
      console.log("Created framework:", fw.name);
    }
  }

  // Remove legacy SaaS trigger configs from the template.
  await prisma.triggerConfig.deleteMany({
    where: {
      name: {
        in: [
          "Series B+ Funding",
          "Sales Team Hiring",
          "Revenue Leadership Change",
          "Competitor Disruption",
        ],
      },
    },
  });

  // Seed trigger configs aligned to target-icp.json trigger_events.
  const triggers = [
    {
      name: "New Location / Expansion",
      type: "EXPANSION",
      searchQueries: JSON.stringify([
        "HVAC plumbing electrical company new location New Jersey",
        "home services business now open expansion",
        "auto repair shop second location opening",
      ]),
      keywords: JSON.stringify([
        "new location",
        "now open",
        "expanding",
        "second location",
        "grand opening",
      ]),
      scoreBoost: 15,
      priority: "hot",
    },
    {
      name: "Hiring / Growth",
      type: "JOB_POSTING",
      searchQueries: JSON.stringify([
        "HVAC plumbing electrical company hiring technicians Northeast",
        "home services now hiring installers",
        "auto repair shop hiring mechanics",
      ]),
      keywords: JSON.stringify([
        "now hiring",
        "join our team",
        "technician wanted",
        "hiring installers",
        "hiring mechanics",
      ]),
      scoreBoost: 10,
      priority: "warm",
    },
    {
      name: "Rebrand / New Website / Fleet Wrap",
      type: "REBRAND",
      searchQueries: JSON.stringify([
        "home services company rebrand new website",
        "contractor new logo fleet wrap",
      ]),
      keywords: JSON.stringify([
        "rebrand",
        "new look",
        "new website",
        "new logo",
        "fleet wrap",
      ]),
      scoreBoost: 10,
      priority: "warm",
    },
    {
      name: "Running Meta Ads / Vendor Change",
      type: "BUYING_INTENT",
      searchQueries: JSON.stringify([
        "home services contractor Facebook ads landing page",
        "contractor switched marketing agency",
      ]),
      keywords: JSON.stringify([
        "sponsored",
        "facebook ad",
        "meta ads",
        "new marketing",
        "left agency",
      ]),
      scoreBoost: 12,
      priority: "hot",
    },
  ];

  for (const trigger of triggers) {
    const existing = await prisma.triggerConfig.findFirst({
      where: { name: trigger.name },
    });
    if (!existing) {
      await prisma.triggerConfig.create({ data: trigger });
      console.log("Created trigger config:", trigger.name);
    }
  }

  // Seed default system settings.
  // Discovery is Apify Google Maps driven (Apollo optional). Keys read from env
  // via getSystemSetting (ANTHROPIC_API_KEY, SERPER_API_KEY, APIFY_API_TOKEN).
  const settings = [
    // Both key styles are read in different code paths — set both.
    { key: "daily_discovery_limit", value: "100" },
    { key: "dailyDiscoveryLimit", value: "100" },
    { key: "icp_score_threshold", value: "65" },
    { key: "icpScoreThreshold", value: "65" },
    { key: "enrichment_batch_size", value: "10" },
    { key: "max_sequences_per_day", value: "50" },
    // Discovery source: Apify Google Maps Scraper (compass/crawler-google-places).
    { key: "apifyDiscoveryEnabled", value: "true" },
    { key: "apifyDiscoveryActorId", value: "nwua9Gu5YrADL7ZDj" },
    // Enrichment: scrape each qualified lead's site to assess the site-quality gap.
    { key: "enrichmentWebScraping", value: "true" },
    // Claude model used for scoring + enrichment (must be a valid model id).
    { key: "claudeModel", value: "claude-sonnet-4-5-20250929" },
    { key: "discovery_cron", value: "0 2 * * *" },
    { key: "trigger_scan_cron", value: "0 */6 * * *" },
    { key: "instantly_sync_cron", value: "0 */2 * * *" },
    { key: "close_sync_cron", value: "*/15 * * * *" },
    {
      key: "company_context",
      value: `## Elenos
Elenos is a software studio that builds websites, lead systems, and AI operators for local service businesses. We close the gap between the quality of a trade's work and the quality of their web presence.

## What we sell
- Website System — production marketing site, SEO foundation, lead capture.
- Website + Lead System — copywriting, CRM/email automation, booking flow, follow-up.
- Hosting & care retainer, AI operators, custom software.
Entry point: a free 30-minute discovery call. A diagnostic, not a pitch.

## Who we serve
Owner-operated home and auto trades in the Northeast — electrical, HVAC, plumbing, roofing, auto repair/body/detailing. $500K-$5M revenue, 5-25 employees, strong Google reviews, weak or missing website.

## How we talk
Direct, calm, specific. Craftsman to craftsman. Their words: booked solid, slow season, losing leads, already paying for clicks. No jargon, no hype, no exclamation points, no emoji.

## Ideal outcome
A booked 30-minute discovery call.`,
    },
  ];

  for (const setting of settings) {
    await prisma.systemSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value },
      create: setting,
    });
  }
  console.log("Created system settings");

  // This template intentionally does not seed any lead records.
  // Students should generate or import their own lead data.

  console.log("\nSeed complete!");
  console.log(`Admin login: ${adminEmail} / ${adminPlainPassword}`);
  if (adminPlainPassword === "ChangeMe123!") {
    console.log("Warning: using default ADMIN_PASSWORD. Change it before production use.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
