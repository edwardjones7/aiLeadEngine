import { z } from "zod";

// ============================================================
// Auth Schemas
// ============================================================

export const loginSchema = z.object({
  email: z
    .string()
    .min(1, "Email is required")
    .email("Invalid email address"),
  password: z
    .string()
    .min(1, "Password is required")
    .min(8, "Password must be at least 8 characters"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const inviteSchema = z.object({
  email: z
    .string()
    .min(1, "Email is required")
    .email("Invalid email address"),
  role: z.enum(["ADMIN", "MEMBER"]),
});

export type InviteInput = z.infer<typeof inviteSchema>;

export const registerSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name must be less than 100 characters"),
  password: z
    .string()
    .min(1, "Password is required")
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be less than 128 characters"),
  token: z
    .string()
    .min(1, "Invite token is required"),
});

export type RegisterInput = z.infer<typeof registerSchema>;

// ============================================================
// Lead Schemas
// ============================================================

export const leadCreateSchema = z.object({
  firstName: z
    .string()
    .min(1, "First name is required")
    .max(100, "First name must be less than 100 characters"),
  lastName: z
    .string()
    .min(1, "Last name is required")
    .max(100, "Last name must be less than 100 characters"),
  email: z
    .string()
    .email("Invalid email address")
    .optional()
    .or(z.literal("")),
  phone: z
    .string()
    .max(50, "Phone number must be less than 50 characters")
    .optional()
    .or(z.literal("")),
  linkedinUrl: z
    .string()
    .url("Invalid LinkedIn URL")
    .optional()
    .or(z.literal("")),
  title: z
    .string()
    .max(200, "Title must be less than 200 characters")
    .optional()
    .or(z.literal("")),
  seniority: z
    .string()
    .max(50, "Seniority must be less than 50 characters")
    .optional()
    .or(z.literal("")),
  companyName: z
    .string()
    .min(1, "Company name is required")
    .max(200, "Company name must be less than 200 characters"),
  companyDomain: z
    .string()
    .max(200, "Company domain must be less than 200 characters")
    .optional()
    .or(z.literal("")),
  companyLinkedinUrl: z
    .string()
    .url("Invalid company LinkedIn URL")
    .optional()
    .or(z.literal("")),
  companySize: z
    .string()
    .max(50, "Company size must be less than 50 characters")
    .optional()
    .or(z.literal("")),
  industry: z
    .string()
    .max(100, "Industry must be less than 100 characters")
    .optional()
    .or(z.literal("")),
  companyLocation: z
    .string()
    .max(200, "Company location must be less than 200 characters")
    .optional()
    .or(z.literal("")),
  companyDescription: z
    .string()
    .max(2000, "Company description must be less than 2000 characters")
    .optional()
    .or(z.literal("")),
  source: z
    .enum(["APOLLO_SEARCH", "APOLLO_TRIGGER", "MANUAL_IMPORT", "CLOSE_IMPORT"])
    .default("MANUAL_IMPORT"),
});

export type LeadCreateInput = z.infer<typeof leadCreateSchema>;

export const leadUpdateSchema = z.object({
  // Owner names are often unknown for local-trade leads — allow empty
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  email: z
    .string()
    .email("Invalid email address")
    .optional()
    .or(z.literal("")),
  phone: z.string().max(50).optional().or(z.literal("")),
  linkedinUrl: z.string().url().optional().or(z.literal("")),
  title: z.string().max(200).optional().or(z.literal("")),
  seniority: z.string().max(50).optional().or(z.literal("")),
  companyName: z.string().min(1).max(200).optional(),
  companyDomain: z.string().max(200).optional().or(z.literal("")),
  companyLinkedinUrl: z.string().url().optional().or(z.literal("")),
  companySize: z.string().max(50).optional().or(z.literal("")),
  industry: z.string().max(100).optional().or(z.literal("")),
  companyLocation: z.string().max(200).optional().or(z.literal("")),
  companyDescription: z.string().max(2000).optional().or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal("")),
  tier: z.enum(["A", "B", "C"]).nullable().optional(),
  offer: z.enum(["WEBSITE", "OTHER"]).nullable().optional(),
  status: z
    .enum([
      "DISCOVERED",
      "SCORING",
      "QUALIFIED",
      "DISQUALIFIED",
      "ENRICHING",
      "ENRICHED",
      "SEQUENCED",
      "DEPLOYED",
      "REPLIED",
      "MEETING_BOOKED",
      "NURTURE",
      "REJECTED",
      "ARCHIVED",
    ])
    .optional(),
  assignedToId: z.string().optional().nullable(),
  searchExclusion: z.enum(["DO_NOT_SEARCH", "WRONG_ICP"]).optional().nullable(),
});

export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>;

// ============================================================
// ICP Definition Schema
// ============================================================

export const icpDefinitionSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(200, "Name must be less than 200 characters"),
  isActive: z.boolean().default(true),
  targetTitles: z
    .array(z.string())
    .min(1, "At least one target title is required"),
  targetSeniority: z
    .array(z.string())
    .min(1, "At least one seniority level is required"),
  companySizeMin: z
    .number()
    .int()
    .min(1, "Minimum company size must be at least 1")
    .optional()
    .nullable(),
  companySizeMax: z
    .number()
    .int()
    .min(1, "Maximum company size must be at least 1")
    .optional()
    .nullable(),
  targetIndustries: z
    .array(z.string())
    .min(1, "At least one target industry is required"),
  targetLocations: z.array(z.string()).optional().default([]),
  richDescription: z
    .string()
    .min(1, "Rich description is required")
    .max(5000, "Description must be less than 5000 characters"),
  painPoints: z
    .string()
    .min(1, "Pain points are required")
    .max(5000, "Pain points must be less than 5000 characters"),
  buyingTriggers: z
    .string()
    .min(1, "Buying triggers are required")
    .max(5000, "Buying triggers must be less than 5000 characters"),
  disqualifiers: z
    .string()
    .min(1, "Disqualifiers are required")
    .max(5000, "Disqualifiers must be less than 5000 characters"),
  apolloSearchParams: z.record(z.string(), z.unknown()).optional().nullable(),
  scoreThreshold: z
    .number()
    .min(0, "Score threshold must be at least 0")
    .max(100, "Score threshold must be at most 100")
    .default(70),
});

export type IcpDefinitionInput = z.infer<typeof icpDefinitionSchema>;

// ============================================================
// Trigger Config Schema
// ============================================================

export const triggerConfigSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(200, "Name must be less than 200 characters"),
  type: z.enum([
    "FUNDING_ROUND",
    "EXECUTIVE_HIRE",
    "JOB_POSTING",
    "PRODUCT_LAUNCH",
    "EXPANSION",
    "PARTNERSHIP",
    "ACQUISITION",
    "TECHNOLOGY_ADOPTION",
    "REGULATORY_CHANGE",
    "EARNINGS_REPORT",
  ]),
  isActive: z.boolean().default(true),
  searchQueries: z
    .array(z.string().min(1))
    .min(1, "At least one search query is required"),
  keywords: z
    .array(z.string().min(1))
    .min(1, "At least one keyword is required"),
  cronSchedule: z
    .string()
    .min(1, "Cron schedule is required")
    .default("0 6 * * *"),
  scoreBoost: z
    .number()
    .min(0, "Score boost must be at least 0")
    .max(50, "Score boost must be at most 50")
    .default(10),
  priority: z.enum(["hot", "warm", "nurture"]).default("warm"),
});

export type TriggerConfigInput = z.infer<typeof triggerConfigSchema>;

// ============================================================
// Messaging Framework Schema
// ============================================================

export const frameworkSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(200, "Name must be less than 200 characters"),
  description: z
    .string()
    .max(1000, "Description must be less than 1000 characters")
    .optional()
    .or(z.literal("")),
  category: z.enum([
    "cold_outreach",
    "follow_up",
    "breakup",
    "nurture",
    "linkedin",
  ]),
  templateStructure: z.object({
    steps: z.array(
      z.object({
        stepNumber: z.number().int().min(1),
        channel: z.enum(["email", "linkedin", "phone"]),
        delayDays: z.number().int().min(0),
        subjectTemplate: z.string().optional(),
        bodyTemplate: z.string().min(1, "Body template is required"),
        purpose: z.string().optional(),
      })
    ).min(1, "At least one step is required"),
    variables: z.array(z.string()).optional().default([]),
    toneGuidance: z.string().optional(),
    lengthGuidance: z.string().optional(),
  }),
  exampleOutput: z
    .string()
    .max(5000, "Example output must be less than 5000 characters")
    .optional()
    .or(z.literal("")),
  isActive: z.boolean().default(true),
});

export type FrameworkInput = z.infer<typeof frameworkSchema>;

// ============================================================
// Settings Schema
// ============================================================

export const settingsSchema = z.object({
  // API Keys (validated as non-empty strings when provided)
  apolloApiKey: z.string().optional().or(z.literal("")),
  instantlyApiKey: z.string().optional().or(z.literal("")),
  closeApiKey: z.string().optional().or(z.literal("")),
  serperApiKey: z.string().optional().or(z.literal("")),
  anthropicApiKey: z.string().optional().or(z.literal("")),
  apifyApiKey: z.string().optional().or(z.literal("")),
  apifyDiscoveryActorId: z.string().optional().or(z.literal("")),
  apifyEnrichmentActorId: z.string().optional().or(z.literal("")),

  // Claude Configuration
  claudeModel: z
    .string()
    .default("claude-sonnet-4-20250514"),
  maxTokensPerRequest: z
    .number()
    .int()
    .min(256)
    .max(8192)
    .default(4096),

  // Apollo Configuration
  apolloDailySearchLimit: z
    .number()
    .int()
    .min(0)
    .max(10000)
    .default(100),
  apolloEnrichmentEnabled: z.boolean().default(true),

  // Instantly Configuration
  instantlyDefaultFromEmail: z
    .string()
    .email("Invalid email address")
    .optional()
    .or(z.literal("")),
  instantlyDailyEmailLimit: z
    .number()
    .int()
    .min(0)
    .max(5000)
    .default(50),

  // Close CRM Configuration
  closeSyncEnabled: z.boolean().default(false),
  closeSyncInterval: z
    .number()
    .int()
    .min(5)
    .max(1440)
    .default(30), // minutes

  // ICP Scoring
  icpAutoScore: z.boolean().default(true),
  icpScoreThreshold: z
    .number()
    .min(0)
    .max(100)
    .default(70),

  // Outreach
  autoGenerateSequences: z.boolean().default(false),
  requireApprovalBeforeDeploy: z.boolean().default(true),

  // Trigger Monitoring
  triggerMonitoringEnabled: z.boolean().default(true),

  // Apify Source Toggles
  apifyDiscoveryEnabled: z.boolean().default(false),
  apifyEnrichmentEnabled: z.boolean().default(false),
});

export type SettingsInput = z.infer<typeof settingsSchema>;

// ============================================================
// Outreach Prospect Schemas (manual outreach tracker)
// ============================================================

const prospectDateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .nullable()
  .optional();

const prospectString = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const prospectFields = {
  status: z.string().trim().max(50).optional(),
  businessName: z.string().trim().max(200).optional(),
  ownerContact: prospectString(120),
  phone: prospectString(60),
  email: prospectString(200),
  websiteUrl: prospectString(400),
  city: prospectString(120),
  state: prospectString(60),
  vertical: prospectString(120),
  painSignal: prospectString(300),
  signalSource: prospectString(120),
  priority: prospectString(20),
  prospectNotes: prospectString(5000),
  touchCount: z.number().int().min(0).max(1000).nullable().optional(),
  firstTouch: prospectDateString,
  lastTouch: prospectDateString,
  channel: prospectString(60),
  outcome: prospectString(120),
  objection: prospectString(200),
  stage: prospectString(120),
  nextStep: prospectString(200),
  nextStepDate: prospectDateString,
  activityNotes: prospectString(5000),
  rowHeight: z.number().int().min(24).max(600).nullable().optional(),
  repId: z.string().trim().max(50).nullable().optional(),
};

export const prospectCreateSchema = z.object(prospectFields);

export const prospectUpdateSchema = z
  .object(prospectFields)
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export type ProspectCreateInput = z.infer<typeof prospectCreateSchema>;
export type ProspectUpdateInput = z.infer<typeof prospectUpdateSchema>;
