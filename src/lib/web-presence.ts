// ============================================================
// Web-presence classification
// ============================================================
// Classifies a lead's companyDomain: a real website of their own, a
// directory/social/placeholder page standing in for one (a core pain
// signal — the business has no site), or nothing at all.

export type WebPresenceKind = "website" | "placeholder" | "none";

export interface WebPresence {
  kind: WebPresenceKind;
  label: string;
  /** Full URL to open, when there is anything to open */
  url: string | null;
}

// Hosts that are somebody else's platform, not the business's own site.
const PLACEHOLDER_HOSTS = [
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "linktr.ee",
  "yelp.com",
  "mapquest.com",
  "yellowpages.com",
  "bbb.org",
  "angi.com",
  "angieslist.com",
  "thumbtack.com",
  "houzz.com",
  "nextdoor.com",
  "manta.com",
  "superpages.com",
  "foursquare.com",
  "usmapid.org",
  "google.com",
  "goo.gl",
  "business.site",
  "wixsite.com",
  "square.site",
  "godaddysites.com",
  "weebly.com",
  "blogspot.com",
];

export function classifyWebPresence(
  domain: string | null | undefined
): WebPresence {
  if (!domain || !domain.trim()) {
    return { kind: "none", label: "No website", url: null };
  }

  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];

  const url = /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;

  const isPlaceholder = PLACEHOLDER_HOSTS.some(
    (h) => host === h || host.endsWith(`.${h}`)
  );
  if (isPlaceholder) {
    return { kind: "placeholder", label: "Directory / social page", url };
  }

  return { kind: "website", label: "Website", url };
}
