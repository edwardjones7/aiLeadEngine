// ============================================================
// Lead Statuses
// ============================================================

export const LEAD_STATUSES = [
  { value: "DISCOVERED", label: "Discovered", color: "bg-slate-500" },
  { value: "SCORING", label: "Scoring", color: "bg-blue-400" },
  { value: "QUALIFIED", label: "Qualified", color: "bg-green-500" },
  { value: "DISQUALIFIED", label: "Disqualified", color: "bg-red-400" },
  { value: "ENRICHING", label: "Enriching", color: "bg-blue-500" },
  { value: "ENRICHED", label: "Enriched", color: "bg-indigo-500" },
  { value: "SEQUENCED", label: "Sequenced", color: "bg-purple-500" },
  { value: "DEPLOYED", label: "Deployed", color: "bg-violet-500" },
  { value: "REPLIED", label: "Replied", color: "bg-amber-500" },
  { value: "MEETING_BOOKED", label: "Meeting Booked", color: "bg-emerald-500" },
  { value: "NURTURE", label: "Nurture", color: "bg-yellow-500" },
  { value: "REJECTED", label: "Rejected", color: "bg-red-600" },
  { value: "ARCHIVED", label: "Archived", color: "bg-gray-400" },
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number]["value"];

// ============================================================
// Lead Sources
// ============================================================

export const LEAD_SOURCES = [
  { value: "GOOGLE_MAPS", label: "Google Maps" },
  { value: "FACEBOOK_ADS", label: "Facebook Ads" },
  { value: "APOLLO_SEARCH", label: "Apollo Search" },
  { value: "APOLLO_TRIGGER", label: "Apollo Trigger" },
  { value: "APIFY_ACTOR", label: "Apify Actor" },
  { value: "COMPANY_EXPANSION", label: "Company Expansion" },
  { value: "MANUAL_IMPORT", label: "Manual Import" },
  { value: "CLOSE_IMPORT", label: "Close Import" },
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number]["value"];

// ============================================================
// Timing Scores
// ============================================================

export const TIMING_SCORES = [
  { value: "hot", label: "Hot", color: "bg-red-500", description: "Strong buying signals, act now" },
  { value: "warm", label: "Warm", color: "bg-amber-500", description: "Good timing, engage soon" },
  { value: "nurture", label: "Nurture", color: "bg-blue-400", description: "Not ready yet, keep warm" },
] as const;

export type TimingScore = (typeof TIMING_SCORES)[number]["value"];

// ============================================================
// User Roles
// ============================================================

export const USER_ROLES = [
  { value: "ADMIN", label: "Admin", description: "Full access to all features and settings" },
  { value: "MEMBER", label: "Member", description: "Standard access to leads, sequences, and replies" },
] as const;

export type UserRole = (typeof USER_ROLES)[number]["value"];

// ============================================================
// Sequence Statuses
// ============================================================

export const SEQUENCE_STATUSES = [
  { value: "DRAFT", label: "Draft", color: "bg-slate-500" },
  { value: "APPROVED", label: "Approved", color: "bg-green-500" },
  { value: "DEPLOYED", label: "Deployed", color: "bg-violet-500" },
  { value: "PAUSED", label: "Paused", color: "bg-yellow-500" },
  { value: "COMPLETED", label: "Completed", color: "bg-emerald-500" },
  { value: "CANCELLED", label: "Cancelled", color: "bg-red-400" },
] as const;

export type SequenceStatus = (typeof SEQUENCE_STATUSES)[number]["value"];

// ============================================================
// Activity Types
// ============================================================

export const ACTIVITY_TYPES = [
  { value: "DISCOVERY_STARTED", label: "Discovery Started", icon: "Radar" },
  { value: "LEAD_DISCOVERED", label: "Lead Discovered", icon: "Search" },
  { value: "LEAD_SCORED", label: "Lead Scored", icon: "BarChart3" },
  { value: "LEAD_QUALIFIED", label: "Lead Qualified", icon: "CheckCircle" },
  { value: "LEAD_DISQUALIFIED", label: "Lead Disqualified", icon: "XCircle" },
  { value: "LEAD_ENRICHED", label: "Lead Enriched", icon: "Sparkles" },
  { value: "SEQUENCE_CREATED", label: "Sequence Created", icon: "Mail" },
  { value: "SEQUENCE_APPROVED", label: "Sequence Approved", icon: "CheckSquare" },
  { value: "SEQUENCE_DEPLOYED", label: "Sequence Deployed", icon: "Send" },
  { value: "EMAIL_SENT", label: "Email Sent", icon: "Send" },
  { value: "EMAIL_OPENED", label: "Email Opened", icon: "Eye" },
  { value: "EMAIL_REPLIED", label: "Email Replied", icon: "Reply" },
  { value: "EMAIL_BOUNCED", label: "Email Bounced", icon: "AlertTriangle" },
  { value: "MEETING_BOOKED", label: "Meeting Booked", icon: "Calendar" },
  { value: "TRIGGER_DETECTED", label: "Trigger Detected", icon: "Zap" },
  { value: "CRM_SYNCED", label: "CRM Synced", icon: "RefreshCw" },
  { value: "NOTE_ADDED", label: "Note Added", icon: "StickyNote" },
  { value: "STATUS_CHANGED", label: "Status Changed", icon: "ArrowRightLeft" },
  { value: "BULK_ENRICH_STARTED", label: "Bulk Enrichment Started", icon: "Sparkles" },
  { value: "BULK_EXPAND_STARTED", label: "Company Expansion Started", icon: "Building2" },
  { value: "USER_LOGIN", label: "User Login", icon: "LogIn" },
  { value: "USER_INVITED", label: "User Invited", icon: "UserPlus" },
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number]["value"];

// ============================================================
// Navigation Items
// ============================================================

export interface NavItem {
  title: string;
  href: string;
  icon: string;
  badge?: string;
  children?: NavItem[];
}

export const NAV_ITEMS: NavItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: "LayoutDashboard",
  },
  {
    title: "Leads",
    href: "/leads",
    icon: "Users",
  },
  {
    title: "Sequences",
    href: "/sequences",
    icon: "Mail",
  },
  {
    title: "Replies",
    href: "/replies",
    icon: "MessageSquare",
  },
  {
    title: "Admin",
    href: "/admin",
    icon: "Settings",
    children: [
      {
        title: "ICP Definition",
        href: "/admin/icp",
        icon: "Target",
      },
      {
        title: "Frameworks",
        href: "/admin/frameworks",
        icon: "FileText",
      },
      {
        title: "Triggers",
        href: "/admin/triggers",
        icon: "Zap",
      },
      {
        title: "Integrations",
        href: "/admin/integrations",
        icon: "Plug",
      },
      {
        title: "Team",
        href: "/admin/team",
        icon: "UserCog",
      },
      {
        title: "Close CRM",
        href: "/admin/close",
        icon: "ArrowRightLeft",
      },
      {
        title: "Settings",
        href: "/admin/settings",
        icon: "Sliders",
      },
    ],
  },
];

// ============================================================
// ICP Score Thresholds
// ============================================================

export const ICP_SCORE_THRESHOLDS = {
  EXCELLENT: 90,
  GOOD: 75,
  MODERATE: 50,
  POOR: 25,
} as const;

// ============================================================
// Trigger Event Types
// ============================================================

export const TRIGGER_EVENT_TYPES = [
  { value: "FUNDING_ROUND", label: "Funding Round" },
  { value: "EXECUTIVE_HIRE", label: "Executive Hire" },
  { value: "JOB_POSTING", label: "Job Posting" },
  { value: "PRODUCT_LAUNCH", label: "Product Launch" },
  { value: "EXPANSION", label: "Expansion" },
  { value: "PARTNERSHIP", label: "Partnership" },
  { value: "ACQUISITION", label: "Acquisition" },
  { value: "TECHNOLOGY_ADOPTION", label: "Technology Adoption" },
  { value: "REGULATORY_CHANGE", label: "Regulatory Change" },
  { value: "EARNINGS_REPORT", label: "Earnings Report" },
] as const;

// ============================================================
// Messaging Framework Categories
// ============================================================

export const FRAMEWORK_CATEGORIES = [
  { value: "cold_outreach", label: "Cold Outreach" },
  { value: "follow_up", label: "Follow Up" },
  { value: "breakup", label: "Breakup" },
  { value: "nurture", label: "Nurture" },
  { value: "linkedin", label: "LinkedIn" },
] as const;

// ============================================================
// Batch Types
// ============================================================

export const BATCH_TYPES = [
  { value: "DISCOVERY", label: "Discovery", color: "bg-blue-500" },
  { value: "ENRICHMENT", label: "Enrichment", color: "bg-indigo-500" },
  { value: "COMPANY_EXPANSION", label: "Company Expansion", color: "bg-purple-500" },
  { value: "MANUAL_IMPORT", label: "Manual Import", color: "bg-slate-500" },
] as const;

export type BatchType = (typeof BATCH_TYPES)[number]["value"];

// ============================================================
// Cron Job Types
// ============================================================

export const CRON_JOB_TYPES = [
  { value: "TRIGGER_SCAN", label: "Trigger Scan", icon: "Zap" },
  { value: "SCHEDULED_DISCOVERY", label: "Scheduled Discovery", icon: "Radar" },
  { value: "CLOSE_REVERSE_SYNC", label: "Close Reverse Sync", icon: "ArrowRightLeft" },
] as const;

// ============================================================
// Close CRM Default Tags
// ============================================================

export const DEFAULT_CLOSE_TAGS = [
  "hot-lead", "warm-lead", "nurture",
  "icp-excellent", "icp-good", "icp-moderate",
  "source:apollo", "source:expansion", "source:import",
  "has-triggers", "enriched", "sequenced",
] as const;

// ============================================================
// Pagination & Limits
// ============================================================

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
export const MAX_BULK_OPERATIONS = 50;

// ============================================================
// Outreach Prospects (manual outreach tracker)
// ============================================================

export const PROSPECT_STATUS_OPTIONS = ["New", "Booked", "Dead"] as const;
export const PROSPECT_PRIORITY_OPTIONS = ["A", "B", "C"] as const;
export const PROSPECT_CHANNEL_OPTIONS = [
  "Call", "Text", "Text/Call", "DM", "WhatsApp", "Call/Email",
] as const;
export const PROSPECT_OUTCOME_OPTIONS = [
  "No answer", "Voicemail left", "Gatekeeper", "Spoke to owner",
  "Sent text, awaiting reply", "Not interested", "Booked call", "Dead",
] as const;

export const PROSPECT_STATUS_BADGE: Record<string, string> = {
  New: "bg-blue-50 text-blue-600 border-blue-200",
  Booked: "bg-green-100 text-green-700 border-green-200",
  Dead: "bg-gray-100 text-gray-500 border-gray-200",
};

export const PROSPECT_PRIORITY_BADGE: Record<string, string> = {
  A: "bg-green-100 text-green-700 border-green-200",
  B: "bg-amber-100 text-amber-700 border-amber-200",
  C: "bg-gray-100 text-gray-500 border-gray-200",
};
