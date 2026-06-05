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

  // Seed default ICP definition
  const existingIcp = await prisma.icpDefinition.findFirst({
    where: { name: "Primary ICP" },
  });

  if (!existingIcp) {
    await prisma.icpDefinition.create({
      data: {
        name: "Primary ICP",
        isActive: true,
        targetTitles: JSON.stringify([
          "VP of Sales",
          "Head of Sales",
          "Director of Sales",
          "CRO",
          "Chief Revenue Officer",
          "SVP Sales",
          "Sales Director",
          "VP Revenue Operations",
        ]),
        targetSeniority: JSON.stringify(["VP", "Director", "C-Suite"]),
        companySizeMin: 50,
        companySizeMax: 2000,
        targetIndustries: JSON.stringify([
          "SaaS",
          "Technology",
          "Software",
          "Financial Services",
          "Insurance",
          "Real Estate Tech",
        ]),
        richDescription:
          "B2B companies with sales teams of 10-200 reps. Ideally series A-C stage SaaS companies that are scaling rapidly. They care about sales performance, rep productivity, and reducing ramp time. Sweet spot is companies that have outgrown ad-hoc sales training but haven't yet invested in a proper sales enablement stack. Often have a VP or Director of Sales who is feeling the pain of inconsistent performance across the team.",
        painPoints:
          "1. New reps take too long to ramp (3-6 months vs ideal 30-60 days). 2. No standardized way to evaluate sales calls — managers do ride-alongs manually. 3. Coaching is ad-hoc and inconsistent across managers. 4. Can't identify what top performers do differently from struggling reps. 5. No way to practice difficult selling scenarios without burning real prospects. 6. Sales leadership has no data-driven view of team skill gaps.",
        buyingTriggers:
          "1. Just raised funding (Series A-C) — need to scale sales team fast. 2. Hiring multiple SDRs/AEs — need onboarding at scale. 3. New VP/Director of Sales — wants to put their stamp on the process. 4. Revenue miss — pressure to improve rep performance. 5. Competitor of theirs just adopted AI tools — fear of falling behind. 6. Posted 'Revenue Operations' or 'Sales Enablement' role — formalizing their sales ops.",
        disqualifiers:
          "1. Company has fewer than 5 salespeople (too small). 2. Primarily product-led growth with no outbound sales motion. 3. Government/public sector (slow procurement). 4. Already using Gong + Chorus + SalesLoft (saturated stack, hard to displace all three). 5. Company in active downsizing/layoffs (not buying anything). 6. Non-English-speaking sales team (our product is English-first).",
        scoreThreshold: 70,
      },
    });
    console.log("Created Primary ICP definition");
  }

  // Seed default messaging frameworks
  const frameworks = [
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

  // Seed default trigger configs
  const triggers = [
    {
      name: "Series B+ Funding",
      type: "FUNDING_ROUND",
      searchQueries: JSON.stringify([
        "SaaS company Series B funding announcement",
        "B2B startup Series C funding round",
        "sales tech company funding announcement",
      ]),
      keywords: JSON.stringify([
        "series B",
        "series C",
        "raised",
        "funding round",
        "million",
      ]),
      scoreBoost: 15,
      priority: "hot",
    },
    {
      name: "Sales Team Hiring",
      type: "JOB_POSTING",
      searchQueries: JSON.stringify([
        "hiring SDR BDR sales development representative SaaS",
        "VP Sales job posting SaaS startup",
        "Head of Sales hiring B2B",
      ]),
      keywords: JSON.stringify([
        "SDR",
        "BDR",
        "sales development",
        "account executive",
        "VP Sales",
      ]),
      scoreBoost: 12,
      priority: "hot",
    },
    {
      name: "Revenue Leadership Change",
      type: "LEADERSHIP_CHANGE",
      searchQueries: JSON.stringify([
        "new VP Sales appointment SaaS",
        "new CRO Chief Revenue Officer announcement",
        "Head of Revenue Operations new hire",
      ]),
      keywords: JSON.stringify([
        "appointed",
        "joins as",
        "new VP",
        "new CRO",
        "promoted to",
      ]),
      scoreBoost: 10,
      priority: "warm",
    },
    {
      name: "Competitor Disruption",
      type: "COMPETITOR_ACQUIRED",
      searchQueries: JSON.stringify([
        "Gong acquired",
        "Chorus acquired",
        "SalesLoft acquired",
        "sales training software acquired",
        "revenue intelligence acquisition",
      ]),
      keywords: JSON.stringify([
        "acquired",
        "acquisition",
        "merger",
        "discontinue",
      ]),
      scoreBoost: 20,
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

  // Seed default system settings
  const settings = [
    { key: "daily_discovery_limit", value: "200" },
    { key: "icp_score_threshold", value: "70" },
    { key: "enrichment_batch_size", value: "10" },
    { key: "max_sequences_per_day", value: "50" },
    { key: "discovery_cron", value: "0 2 * * *" },
    { key: "trigger_scan_cron", value: "0 */6 * * *" },
    { key: "instantly_sync_cron", value: "0 */2 * * *" },
    { key: "close_sync_cron", value: "*/15 * * * *" },
    {
      key: "company_context",
      value: `## Company Overview
We are a B2B company using this outbound engine to discover, enrich, and contact ideal customers.

## Core Products
1. Primary Offer: Describe your product or service in one sentence.
2. Key Value Drivers: List 2-3 outcomes your buyers care about.
3. Proof Signals: Add measurable results, customer stories, or differentiators.
4. Buyer Personas: Name the roles you typically sell to.

## Key Results
- Add 2-3 quantified results here.
- Keep outcomes realistic and relevant to your audience.

## Competitive Positioning
- Main alternatives your prospects compare against
- Why your approach is different
- Where you win consistently

## Ideal Meeting Outcome
15-minute discovery call to validate fit and next steps.`,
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
