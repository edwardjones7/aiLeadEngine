import type { User, Lead, Sequence, SequenceStep, Activity, EnrichmentRaw, MessagingFramework, IcpDefinition, TriggerConfig, TriggerEvent, DailyMetrics, BackgroundJob } from "@prisma/client";

// Re-export Prisma types
export type {
  User,
  Lead,
  Sequence,
  SequenceStep,
  Activity,
  EnrichmentRaw,
  MessagingFramework,
  IcpDefinition,
  TriggerConfig,
  TriggerEvent,
  DailyMetrics,
  BackgroundJob,
};

// Extended types with relations
export type LeadWithRelations = Lead & {
  assignedTo?: User | null;
  createdBy?: User | null;
  enrichmentData?: EnrichmentRaw[];
  sequences?: SequenceWithSteps[];
  activities?: Activity[];
};

export type SequenceWithSteps = Sequence & {
  steps: SequenceStep[];
  lead?: Lead;
  user?: User;
};

export type ActivityWithRelations = Activity & {
  lead?: Lead | null;
  user?: User | null;
};

// API Response types
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  totalPages: number;
}

export interface ApiError {
  error: string;
  details?: string;
}

// Lead filter types
export interface LeadFilters {
  status?: string;
  source?: string;
  timingScore?: string;
  scoreMin?: number;
  scoreMax?: number;
  assignedToId?: string;
  industry?: string;
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

// Claude response types
export interface IcpScoreResult {
  icpScore: number;
  scoreBreakdown: {
    titleRoleFit: { score: number; reasoning: string };
    companyFit: { score: number; reasoning: string };
    painSignalStrength: { score: number; reasoning: string };
    timingReadiness: { score: number; reasoning: string };
    reachability: { score: number; reasoning: string };
  };
  overallReasoning: string;
  painSignals: Array<{
    signal: string;
    strength: "strong" | "moderate" | "weak";
    source: string;
  }>;
  timingAssessment: {
    score: "hot" | "warm" | "nurture";
    reasoning: string;
    recommendedAction: string;
  };
  risks: string[];
  disqualifiers: string[];
}

export interface EnrichmentResult {
  companyBrief: string;
  contactBrief: string;
  competitiveIntel: string;
  recommendedAngle: string;
  painSignals: Array<{
    signal: string;
    strength: "strong" | "moderate" | "weak";
    evidence: string;
    relevance: string;
  }>;
  triggerEvents: Array<{
    event: string;
    date?: string;
    relevance: string;
    urgency: "high" | "medium" | "low";
  }>;
  techStack: Array<{
    tool: string;
    category: string;
    confidence: "confirmed" | "likely" | "inferred";
  }>;
  timingScore: "hot" | "warm" | "nurture";
  timingReasoning: string;
  talkingPoints: string[];
  anticipatedObjections: Array<{
    objection: string;
    response: string;
  }>;
  enrichmentConfidence: "high" | "medium" | "low";
  enrichmentNotes: string;
}

export interface OutreachResult {
  frameworkUsed: string;
  sequence: Array<{
    stepNumber: number;
    channel: string;
    subject?: string;
    body: string;
    delayDays: number;
    internalNotes: string;
  }>;
  personalizationScore: number;
  personalizationNotes: string;
}

export interface ReplyAnalysisResult {
  classification: string;
  intent_score: number;
  sentiment: "positive" | "neutral" | "negative";
  urgency: "high" | "medium" | "low";
  analysis: string;
  suggestedResponse: string;
  responseStrategy: string;
  nextAction: string;
  closeSync: {
    updateStatus: string;
    addNote: string;
    createTask: string;
  };
}

export interface TriggerDetectionResult {
  eventsFound: Array<{
    companyName: string;
    companyDomain?: string;
    eventType: string;
    eventTitle: string;
    eventSummary: string;
    eventDate?: string;
    sourceUrl?: string;
    relevanceScore: number;
    recommendedUrgency: "immediate" | "this_week" | "this_month";
    suggestedOutreachAngle: string;
  }>;
  eventsAnalyzed: number;
  falsePositives: number;
}

// Session types
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
}
