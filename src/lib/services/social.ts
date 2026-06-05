// ============================================================
// Social Media Intelligence Service
// Gathers LinkedIn posts, Twitter/X activity, and social
// presence data using Serper web search (no extra API key).
// ============================================================

import { trackUsage } from "./cost-tracking";
import { getSystemSetting } from "./discovery";

// ============================================================
// Types
// ============================================================

export interface SocialPost {
  platform: "linkedin" | "twitter" | "other";
  title: string;
  snippet: string;
  url: string;
  date?: string;
}

export interface SocialProfile {
  platform: string;
  url: string;
  headline?: string;
}

export interface SocialIntelligence {
  posts: SocialPost[];
  profiles: SocialProfile[];
  topicsOfInterest: string[];
}

// ============================================================
// Serper Search Helper
// ============================================================

async function searchSerperForSocial(
  query: string,
  apiKey: string,
  num: number = 10
): Promise<{
  organic: Array<{
    title: string;
    link: string;
    snippet: string;
    date?: string;
  }>;
}> {
  const response = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: {
      "X-API-KEY": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q: query, num }),
  });

  if (!response.ok) {
    throw new Error(`Serper API error: ${response.statusText}`);
  }

  const data = await response.json();

  void trackUsage({
    serperQueries: 1,
    estimatedCostCents: 1,
  });

  return data;
}

// ============================================================
// LinkedIn Intelligence
// ============================================================

async function getLinkedInPosts(
  firstName: string,
  lastName: string,
  companyName: string,
  apiKey: string
): Promise<SocialPost[]> {
  const posts: SocialPost[] = [];

  try {
    // Search for their LinkedIn posts/activity
    const query = `site:linkedin.com/posts "${firstName} ${lastName}" OR site:linkedin.com/pulse "${firstName} ${lastName}"`;
    const results = await searchSerperForSocial(query, apiKey, 5);

    for (const result of results.organic || []) {
      if (
        result.link.includes("linkedin.com/posts") ||
        result.link.includes("linkedin.com/pulse")
      ) {
        posts.push({
          platform: "linkedin",
          title: result.title,
          snippet: result.snippet,
          url: result.link,
          date: result.date,
        });
      }
    }
  } catch (err) {
    console.error("LinkedIn posts search failed:", err);
  }

  return posts;
}

async function getLinkedInProfile(
  firstName: string,
  lastName: string,
  companyName: string,
  apiKey: string
): Promise<SocialProfile | null> {
  try {
    const query = `site:linkedin.com/in "${firstName} ${lastName}" "${companyName}"`;
    const results = await searchSerperForSocial(query, apiKey, 3);

    const profileResult = results.organic?.find(
      (r) =>
        r.link.includes("linkedin.com/in/") &&
        !r.link.includes("/posts")
    );

    if (profileResult) {
      return {
        platform: "linkedin",
        url: profileResult.link,
        headline: profileResult.snippet,
      };
    }
  } catch (err) {
    console.error("LinkedIn profile search failed:", err);
  }

  return null;
}

// ============================================================
// Twitter/X Intelligence
// ============================================================

async function getTwitterActivity(
  firstName: string,
  lastName: string,
  companyName: string,
  apiKey: string
): Promise<SocialPost[]> {
  const posts: SocialPost[] = [];

  try {
    const query = `site:x.com OR site:twitter.com "${firstName} ${lastName}" "${companyName}"`;
    const results = await searchSerperForSocial(query, apiKey, 5);

    for (const result of results.organic || []) {
      if (
        result.link.includes("twitter.com") ||
        result.link.includes("x.com")
      ) {
        posts.push({
          platform: "twitter",
          title: result.title,
          snippet: result.snippet,
          url: result.link,
          date: result.date,
        });
      }
    }
  } catch (err) {
    console.error("Twitter search failed:", err);
  }

  return posts;
}

// ============================================================
// Public API
// ============================================================

/**
 * Gather social media intelligence for a prospect.
 * Uses Serper to search LinkedIn and Twitter — no extra API key needed.
 * Costs: 2-3 Serper queries per call (~$0.02-0.03).
 */
export async function getSocialIntelligence(
  firstName: string,
  lastName: string,
  companyName: string,
  linkedinUrl?: string | null
): Promise<SocialIntelligence> {
  const serperApiKey = await getSystemSetting("serperApiKey");
  if (!serperApiKey) {
    return { posts: [], profiles: [], topicsOfInterest: [] };
  }

  const [linkedInPosts, twitterPosts, linkedInProfile] = await Promise.all([
    getLinkedInPosts(firstName, lastName, companyName, serperApiKey),
    getTwitterActivity(firstName, lastName, companyName, serperApiKey),
    linkedinUrl
      ? Promise.resolve(null) // Already have their LinkedIn URL
      : getLinkedInProfile(firstName, lastName, companyName, serperApiKey),
  ]);

  const posts = [...linkedInPosts, ...twitterPosts];

  // Build profiles list
  const profiles: SocialProfile[] = [];
  if (linkedinUrl) {
    profiles.push({ platform: "linkedin", url: linkedinUrl });
  } else if (linkedInProfile) {
    profiles.push(linkedInProfile);
  }

  // Extract topics of interest from post content
  const topicsOfInterest = extractTopics(posts);

  return {
    posts,
    profiles,
    topicsOfInterest,
  };
}

/**
 * Extract common topics/themes from social posts.
 */
function extractTopics(posts: SocialPost[]): string[] {
  if (posts.length === 0) return [];

  // Combine all snippets and find recurring themes
  const allText = posts.map((p) => `${p.title} ${p.snippet}`).join(" ").toLowerCase();

  const topicKeywords: Record<string, string[]> = {
    "AI/ML": ["artificial intelligence", "machine learning", "ai", "ml", "llm", "gpt", "deep learning"],
    "Leadership": ["leadership", "management", "team building", "culture", "hiring"],
    "Growth": ["growth", "scaling", "revenue", "ipo", "funding", "raised"],
    "Product": ["product", "launch", "feature", "roadmap", "user experience"],
    "Sales": ["sales", "revenue", "pipeline", "quota", "deal", "close"],
    "Marketing": ["marketing", "brand", "content", "demand gen", "campaign"],
    "Engineering": ["engineering", "developer", "code", "architecture", "devops"],
    "Data": ["data", "analytics", "metrics", "dashboard", "insights"],
    "Customer Success": ["customer success", "retention", "churn", "nps", "onboarding"],
    "Fundraising": ["fundraise", "series", "investor", "venture", "valuation"],
  };

  const topics: string[] = [];
  for (const [topic, keywords] of Object.entries(topicKeywords)) {
    if (keywords.some((kw) => allText.includes(kw))) {
      topics.push(topic);
    }
  }

  return topics.slice(0, 5); // Top 5 topics
}
