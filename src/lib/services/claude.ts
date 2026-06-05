import Anthropic from "@anthropic-ai/sdk";
import { trackUsage, estimateCostCents } from "./cost-tracking";

// ============================================================
// Types
// ============================================================

export interface LeadForScoring {
  firstName: string;
  lastName: string;
  title?: string | null;
  seniority?: string | null;
  companyName: string;
  companyDomain?: string | null;
  companySize?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
  companyDescription?: string | null;
  linkedinUrl?: string | null;
}

export interface IcpDefinitionForScoring {
  name: string;
  richDescription: string;
  targetTitles: string[];
  targetSeniority: string[];
  companySizeMin?: number | null;
  companySizeMax?: number | null;
  targetIndustries: string[];
  targetLocations?: string[];
  painPoints: string;
  buyingTriggers: string;
  disqualifiers: string;
}

export interface IcpScoreResult {
  score: number;
  reasoning: string;
  painSignals: string[];
  timing: {
    score: "hot" | "warm" | "nurture";
    reasoning: string;
  };
}

export interface LeadForEnrichment {
  firstName: string;
  lastName: string;
  title?: string | null;
  seniority?: string | null;
  companyName: string;
  companyDomain?: string | null;
  companySize?: string | null;
  industry?: string | null;
  companyLocation?: string | null;
  companyDescription?: string | null;
}

export interface RawResearch {
  source: string;
  query: string;
  data: string;
}

export interface EnrichmentResult {
  companyBrief: string;
  contactBrief: string;
  competitiveIntel: string;
  recommendedAngle: string;
}

export interface LeadForOutreach {
  firstName: string;
  lastName: string;
  title?: string | null;
  companyName: string;
  companyBrief?: string | null;
  contactBrief?: string | null;
  competitiveIntel?: string | null;
  recommendedAngle?: string | null;
  painSignals?: string[];
  icpScore?: number | null;
  timingScore?: string | null;
  triggerEvents?: string[];
  socialActivity?: string[];
}

export interface FrameworkForOutreach {
  name: string;
  category: string;
  templateStructure: {
    steps: Array<{
      stepNumber: number;
      channel: string;
      delayDays: number;
      subjectTemplate?: string;
      bodyTemplate: string;
      purpose?: string;
    }>;
    variables?: string[];
    toneGuidance?: string;
    lengthGuidance?: string;
  };
}

export interface OutreachStep {
  stepNumber: number;
  channel: string;
  delayDays: number;
  subject?: string;
  body: string;
}

export interface OutreachResult {
  steps: OutreachStep[];
}

export interface ReplyAnalysisResult {
  classification: "positive" | "objection" | "not_interested" | "out_of_office" | "bounce" | "unsubscribe" | "question" | "referral";
  sentiment: "positive" | "neutral" | "negative";
  summary: string;
  suggestedResponse: string;
  nextAction: string;
  urgency: "high" | "medium" | "low";
}

export interface TriggerEvent {
  companyName: string;
  companyDomain?: string;
  eventType: string;
  eventTitle: string;
  eventSummary: string;
  eventDate?: string;
  sourceUrl?: string;
  relevanceScore: number;
}

export interface TriggerDetectionResult {
  events: TriggerEvent[];
}

// ============================================================
// Client
// ============================================================

const client = new Anthropic();

const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-20250514";
const MAX_TOKENS = parseInt(process.env.CLAUDE_MAX_TOKENS || "4096", 10);

// ============================================================
// Helper
// ============================================================

async function callClaude(systemPrompt: string, userMessage: string): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    messages: [
      {
        role: "user",
        content: userMessage,
      },
    ],
    system: systemPrompt,
  });

  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response received from Claude");
  }

  // Track Claude SDK usage
  const inputTokens = response.usage?.input_tokens || 0;
  const outputTokens = response.usage?.output_tokens || 0;
  const costCents = estimateCostCents({
    claudeInputTokens: inputTokens,
    claudeOutputTokens: outputTokens,
  }, MODEL);

  void trackUsage({
    claudeInputTokens: inputTokens,
    claudeOutputTokens: outputTokens,
    estimatedCostCents: costCents,
  });

  return textBlock.text;
}

function parseJsonResponse<T>(text: string): T {
  // Try to extract JSON from the response, handling markdown code blocks
  const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const jsonString = jsonMatch ? jsonMatch[1].trim() : text.trim();

  try {
    return JSON.parse(jsonString) as T;
  } catch {
    throw new Error(`Failed to parse Claude response as JSON: ${jsonString.substring(0, 200)}...`);
  }
}

// ============================================================
// ICP Scoring
// ============================================================

const ICP_SCORING_SYSTEM_PROMPT = `You are an expert B2B sales analyst specializing in Ideal Customer Profile (ICP) scoring. Your job is to analyze a lead against an ICP definition and produce a precise score with detailed reasoning.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "score": <number 0-100>,
  "reasoning": "<detailed explanation of the score>",
  "painSignals": ["<signal 1>", "<signal 2>", ...],
  "timing": {
    "score": "<hot|warm|nurture>",
    "reasoning": "<explanation of timing assessment>"
  }
}

Scoring Criteria:
- Title/Role Match (0-25 points): How well does the contact's title match the target titles and seniority?
- Company Fit (0-25 points): Does the company match size, industry, and location requirements?
- Pain Signal Alignment (0-25 points): Based on the company description and context, how likely are they experiencing the defined pain points?
- Timing/Trigger Signals (0-25 points): Are there indicators of buying urgency?

Timing Scores:
- "hot": Score 80+, strong buying signals, active pain, recent trigger events
- "warm": Score 50-79, moderate fit, some pain signals, worth engaging
- "nurture": Score below 50, long-term potential but not ready now

Disqualifiers should result in a score of 0-10 with clear reasoning.`;

export async function scoreIcp(
  lead: LeadForScoring,
  icpDefinition: IcpDefinitionForScoring
): Promise<IcpScoreResult> {
  const userMessage = `Score this lead against the ICP definition.

LEAD:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Seniority: ${lead.seniority || "Unknown"}
- Company: ${lead.companyName}
- Domain: ${lead.companyDomain || "Unknown"}
- Company Size: ${lead.companySize || "Unknown"}
- Industry: ${lead.industry || "Unknown"}
- Location: ${lead.companyLocation || "Unknown"}
- Company Description: ${lead.companyDescription || "No description available"}
- LinkedIn: ${lead.linkedinUrl || "Not available"}

ICP DEFINITION: "${icpDefinition.name}"
- Description: ${icpDefinition.richDescription}
- Target Titles: ${icpDefinition.targetTitles.join(", ")}
- Target Seniority: ${icpDefinition.targetSeniority.join(", ")}
- Company Size Range: ${icpDefinition.companySizeMin || "Any"} - ${icpDefinition.companySizeMax || "Any"} employees
- Target Industries: ${icpDefinition.targetIndustries.join(", ")}
- Target Locations: ${icpDefinition.targetLocations?.join(", ") || "Any"}
- Pain Points: ${icpDefinition.painPoints}
- Buying Triggers: ${icpDefinition.buyingTriggers}
- Disqualifiers: ${icpDefinition.disqualifiers}`;

  const response = await callClaude(ICP_SCORING_SYSTEM_PROMPT, userMessage);
  return parseJsonResponse<IcpScoreResult>(response);
}

// ============================================================
// Lead Enrichment
// ============================================================

const ENRICHMENT_SYSTEM_PROMPT = `You are an expert B2B sales researcher. Given a lead's basic information and raw research data gathered from the web, synthesize a comprehensive enrichment profile.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "companyBrief": "<2-3 paragraph summary of the company: what they do, market position, recent developments, key metrics>",
  "contactBrief": "<1-2 paragraph summary of the contact: their role, background, likely priorities and challenges>",
  "competitiveIntel": "<analysis of their competitive landscape, current solutions they likely use, gaps in their stack>",
  "recommendedAngle": "<the single best messaging angle to use when reaching out, with specific reasoning tied to their situation>"
}

Guidelines:
- Be specific and actionable, not generic
- Reference concrete details from the research data
- Focus on information relevant to a sales conversation
- Identify the most compelling reason they would take a meeting
- The recommended angle should tie a specific pain point to a specific capability`;

export async function enrichLead(
  lead: LeadForEnrichment,
  rawResearch: RawResearch[]
): Promise<EnrichmentResult> {
  const researchSections = rawResearch
    .map((r) => `[Source: ${r.source}] [Query: ${r.query}]\n${r.data}`)
    .join("\n\n---\n\n");

  const userMessage = `Enrich this lead with the research data provided.

LEAD:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Seniority: ${lead.seniority || "Unknown"}
- Company: ${lead.companyName}
- Domain: ${lead.companyDomain || "Unknown"}
- Company Size: ${lead.companySize || "Unknown"}
- Industry: ${lead.industry || "Unknown"}
- Location: ${lead.companyLocation || "Unknown"}
- Company Description: ${lead.companyDescription || "No description available"}

RAW RESEARCH DATA:
${researchSections}`;

  const response = await callClaude(ENRICHMENT_SYSTEM_PROMPT, userMessage);
  return parseJsonResponse<EnrichmentResult>(response);
}

// ============================================================
// Outreach Generation
// ============================================================

const OUTREACH_SYSTEM_PROMPT = `You are an expert B2B copywriter specializing in cold outreach that gets replies. You write personalized, compelling sequences that feel human and relevant.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "steps": [
    {
      "stepNumber": <number>,
      "channel": "<email|linkedin|phone>",
      "delayDays": <number>,
      "subject": "<email subject line, omit for linkedin/phone>",
      "body": "<the full message body>"
    }
  ]
}

Writing Guidelines:
- Keep emails under 150 words. Shorter is better.
- Lead with relevance, not your product/service
- Reference specific details about their company or role
- Use a conversational, peer-to-peer tone (not salesy)
- Each step should have a different angle or hook
- Subject lines should be lowercase, casual, and curiosity-driven
- Include a clear but soft CTA (question, not demand)
- Follow-ups should reference previous messages naturally
- The breakup email should be gracious and leave the door open
- Use the provided pain signals and recommended angle as the foundation
- Personalization tokens: {{firstName}}, {{companyName}}, {{title}}`;

export async function generateOutreach(
  lead: LeadForOutreach,
  framework: FrameworkForOutreach
): Promise<OutreachResult> {
  const stepsGuide = framework.templateStructure.steps
    .map(
      (s) =>
        `Step ${s.stepNumber}: ${s.channel}, delay ${s.delayDays} days${s.purpose ? `, purpose: ${s.purpose}` : ""}`
    )
    .join("\n");

  const userMessage = `Generate a personalized outreach sequence for this lead.

LEAD:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Company: ${lead.companyName}
- ICP Score: ${lead.icpScore || "Not scored"}
- Timing: ${lead.timingScore || "Unknown"}
- Company Brief: ${lead.companyBrief || "Not available"}
- Contact Brief: ${lead.contactBrief || "Not available"}
- Competitive Intel: ${lead.competitiveIntel || "Not available"}
- Recommended Angle: ${lead.recommendedAngle || "Not available"}
- Pain Signals: ${lead.painSignals?.join(", ") || "None identified"}
- Trigger Events: ${lead.triggerEvents?.join(", ") || "None detected"}
- Social Activity: ${lead.socialActivity?.join("; ") || "None available"}

FRAMEWORK: "${framework.name}" (${framework.category})
${framework.templateStructure.toneGuidance ? `Tone: ${framework.templateStructure.toneGuidance}` : ""}
${framework.templateStructure.lengthGuidance ? `Length: ${framework.templateStructure.lengthGuidance}` : ""}

SEQUENCE STRUCTURE:
${stepsGuide}`;

  const response = await callClaude(OUTREACH_SYSTEM_PROMPT, userMessage);
  return parseJsonResponse<OutreachResult>(response);
}

// ============================================================
// Reply Analysis
// ============================================================

const REPLY_ANALYSIS_SYSTEM_PROMPT = `You are an expert B2B sales communication analyst. Analyze email replies to outbound sales messages and classify them to help sales teams respond effectively.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "classification": "<positive|objection|not_interested|out_of_office|bounce|unsubscribe|question|referral>",
  "sentiment": "<positive|neutral|negative>",
  "summary": "<1-2 sentence summary of the reply>",
  "suggestedResponse": "<a draft response the sales rep can use or adapt>",
  "nextAction": "<specific recommended next step>",
  "urgency": "<high|medium|low>"
}

Classification Definitions:
- positive: Expressing interest, agreeing to a meeting, asking for more info with buying intent
- objection: Raising concerns about timing, budget, authority, or need
- not_interested: Clearly declining, no room for follow-up
- out_of_office: Auto-reply, vacation, or temporary absence
- bounce: Delivery failure, invalid email
- unsubscribe: Requesting removal from emails
- question: Asking a question without clear buying intent
- referral: Pointing to someone else in the organization

Urgency:
- high: Positive replies, referrals, time-sensitive objections
- medium: Questions, soft objections worth addressing
- low: Out of office, not interested, bounce, unsubscribe`;

export async function analyzeReply(
  lead: { firstName: string; lastName: string; companyName: string; title?: string | null },
  originalEmail: { subject: string; body: string },
  reply: { subject: string; body: string }
): Promise<ReplyAnalysisResult> {
  const userMessage = `Analyze this email reply.

LEAD:
- Name: ${lead.firstName} ${lead.lastName}
- Title: ${lead.title || "Unknown"}
- Company: ${lead.companyName}

ORIGINAL EMAIL:
Subject: ${originalEmail.subject}
Body:
${originalEmail.body}

REPLY:
Subject: ${reply.subject}
Body:
${reply.body}`;

  const response = await callClaude(REPLY_ANALYSIS_SYSTEM_PROMPT, userMessage);
  return parseJsonResponse<ReplyAnalysisResult>(response);
}

// ============================================================
// Trigger Detection
// ============================================================

const TRIGGER_DETECTION_SYSTEM_PROMPT = `You are an expert at identifying B2B buying trigger events from web search results. Your job is to extract structured trigger events from raw search data.

You must respond with ONLY a valid JSON object (no markdown, no explanation outside JSON) with this exact structure:
{
  "events": [
    {
      "companyName": "<company name>",
      "companyDomain": "<company domain if identifiable>",
      "eventType": "<type of trigger event>",
      "eventTitle": "<concise title for the event>",
      "eventSummary": "<2-3 sentence summary of the event and its sales relevance>",
      "eventDate": "<ISO date string if identifiable, or null>",
      "sourceUrl": "<URL of the source if available, or null>",
      "relevanceScore": <0-100 score of how relevant this is as a buying trigger>
    }
  ]
}

Guidelines:
- Only include events that are genuine buying triggers (not just news mentions)
- Score relevance based on how likely the event creates a buying need
- Extract the company domain when possible for matching against leads
- Include the source URL so sales reps can reference it
- Ignore events older than 90 days unless they are highly significant
- Deduplicate: if the same event appears in multiple results, include it only once
- If no relevant events are found, return an empty events array`;

export async function detectTriggers(
  triggerConfig: {
    name: string;
    type: string;
    keywords: string[];
    scoreBoost: number;
  },
  searchResults: Array<{ query: string; results: string }>
): Promise<TriggerDetectionResult> {
  const resultsText = searchResults
    .map((r) => `[Query: ${r.query}]\n${r.results}`)
    .join("\n\n---\n\n");

  const userMessage = `Detect trigger events from these search results.

TRIGGER CONFIG:
- Name: ${triggerConfig.name}
- Type: ${triggerConfig.type}
- Keywords: ${triggerConfig.keywords.join(", ")}
- Score Boost: ${triggerConfig.scoreBoost} points

SEARCH RESULTS:
${resultsText}`;

  const response = await callClaude(TRIGGER_DETECTION_SYSTEM_PROMPT, userMessage);
  return parseJsonResponse<TriggerDetectionResult>(response);
}
