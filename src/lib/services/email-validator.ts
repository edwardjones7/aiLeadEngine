// ============================================================
// Email Validation Service
// Validates email addresses for format, disposable domains,
// and MX record existence.
// ============================================================

import { promises as dns } from "dns";

// ============================================================
// Types
// ============================================================

export interface EmailValidation {
  isValid: boolean;
  reason?: string;
  isCatchAll: boolean;
  isDisposable: boolean;
  mxRecords: boolean;
  formatValid: boolean;
}

// ============================================================
// Disposable Email Domains
// ============================================================

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.net",
  "guerrillamail.org",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "throwaway.email",
  "throwawaymail.com",
  "yopmail.com",
  "yopmail.fr",
  "sharklasers.com",
  "guerrillamailblock.com",
  "grr.la",
  "dispostable.com",
  "trashmail.com",
  "trashmail.me",
  "trashmail.net",
  "mailnesia.com",
  "maildrop.cc",
  "discard.email",
  "fakeinbox.com",
  "mailcatch.com",
  "tempail.com",
  "tempr.email",
  "10minutemail.com",
  "10minutemail.net",
  "minutemail.com",
  "emailondeck.com",
  "getnada.com",
  "mohmal.com",
  "burnermail.io",
  "inboxbear.com",
  "mailtemp.net",
  "tempinbox.com",
  "spamgourmet.com",
  "mytemp.email",
  "harakirimail.com",
  "jetable.org",
  "trashinbox.com",
  "binkmail.com",
  "safetymail.info",
  "filzmail.com",
  "mailexpire.com",
  "tempsky.com",
  "tempmailaddress.com",
  "crazymailing.com",
  "mailnull.com",
  "spamfree24.org",
  "bugmenot.com",
  "mailzilla.com",
  "getairmail.com",
]);

// ============================================================
// Format Validation
// ============================================================

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;

function isValidFormat(email: string): boolean {
  if (!email || email.length > 254) return false;
  return EMAIL_REGEX.test(email);
}

// ============================================================
// Disposable Check
// ============================================================

export function isDisposableEmail(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return false;
  return DISPOSABLE_DOMAINS.has(domain);
}

// ============================================================
// MX Record Check
// ============================================================

async function hasMxRecords(domain: string): Promise<boolean> {
  try {
    const records = await dns.resolveMx(domain);
    return records.length > 0;
  } catch {
    return false;
  }
}

// ============================================================
// Catch-All Detection
// Heuristic: domains with a single wildcard MX or known
// catch-all providers. This is a best-effort check.
// ============================================================

const KNOWN_CATCHALL_PROVIDERS = new Set([
  "zoho.com",
  "hey.com",
]);

async function isCatchAllDomain(domain: string): Promise<boolean> {
  if (KNOWN_CATCHALL_PROVIDERS.has(domain)) return true;

  try {
    const records = await dns.resolveMx(domain);
    // Heuristic: a single low-priority MX with a wildcard-style
    // hostname often indicates catch-all configuration
    if (records.length === 1 && records[0].priority <= 5) {
      const exchange = records[0].exchange.toLowerCase();
      if (
        exchange.includes("inbound-smtp") ||
        exchange.includes("aspmx") ||
        exchange.includes("mail-filter")
      ) {
        return true;
      }
    }
  } catch {
    // DNS failure — can't determine catch-all status
  }

  return false;
}

// ============================================================
// Single Email Validation
// ============================================================

export async function validateEmail(
  email: string
): Promise<EmailValidation> {
  const normalized = email.trim().toLowerCase();

  // Step 1: Format check
  const formatValid = isValidFormat(normalized);
  if (!formatValid) {
    return {
      isValid: false,
      reason: "Invalid email format",
      isCatchAll: false,
      isDisposable: false,
      mxRecords: false,
      formatValid: false,
    };
  }

  const domain = normalized.split("@")[1];

  // Step 2: Disposable domain check
  const disposable = isDisposableEmail(normalized);
  if (disposable) {
    return {
      isValid: false,
      reason: "Disposable email domain",
      isCatchAll: false,
      isDisposable: true,
      mxRecords: false, // skip MX check for disposable
      formatValid: true,
    };
  }

  // Step 3: MX record check
  const mxRecords = await hasMxRecords(domain);
  if (!mxRecords) {
    return {
      isValid: false,
      reason: "No MX records found for domain",
      isCatchAll: false,
      isDisposable: false,
      mxRecords: false,
      formatValid: true,
    };
  }

  // Step 4: Catch-all detection
  const isCatchAll = await isCatchAllDomain(domain);

  return {
    isValid: true,
    isCatchAll,
    isDisposable: false,
    mxRecords: true,
    formatValid: true,
  };
}

// ============================================================
// Batch Email Validation
// ============================================================

export async function validateEmailBatch(
  emails: string[]
): Promise<Map<string, EmailValidation>> {
  const results = new Map<string, EmailValidation>();

  // Process in parallel with concurrency limit of 10
  const CONCURRENCY = 10;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < emails.length) {
      const i = nextIndex++;
      const email = emails[i];
      const result = await validateEmail(email);
      results.set(email, result);
    }
  }

  const workers = Array.from(
    { length: Math.min(CONCURRENCY, emails.length) },
    () => worker()
  );
  await Promise.all(workers);

  return results;
}
