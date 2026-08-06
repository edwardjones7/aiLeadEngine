-- Cleanup for the July/August 2026 list-bombing run against the public forms.
--
-- Background: /api/contact and /api/subscribe shipped with no server-side bot
-- defence, so a script could POST straight at them. It filled `contacts` with
-- junk and `subscribers` with harvested third-party addresses — each of which
-- we then emailed. bot-guard.ts closes the hole; this file cleans up after it.
--
-- Run the SELECTs first and eyeball the output. Only then run the DELETEs.
-- Nothing here is destructive until you uncomment them.


-- ---------------------------------------------------------------------------
-- 1. Bot contact submissions
-- ---------------------------------------------------------------------------
-- Signature: every field is random characters. The reliable tell is that the
-- name and message contain no whitespace at all — a real enquiry always has a
-- space somewhere in either. Company is invariably "<Randomword> LLC".

SELECT id, name, email, company, message, created_at
FROM contacts
WHERE name !~ '\s'
  AND message !~ '\s'
  AND company ~ '^[A-Z][a-z]+ LLC$'
ORDER BY created_at DESC;

-- Count by day, to confirm the window matches the attack:
SELECT date_trunc('day', created_at) AS day, count(*)
FROM contacts
WHERE name !~ '\s' AND message !~ '\s'
GROUP BY 1
ORDER BY 1 DESC;

-- DELETE FROM contacts
-- WHERE name !~ '\s'
--   AND message !~ '\s'
--   AND company ~ '^[A-Z][a-z]+ LLC$';


-- ---------------------------------------------------------------------------
-- 2. Probe records from diagnosing this
-- ---------------------------------------------------------------------------
-- Two rows written while black-box testing the live endpoints on 2026-08-06.

-- DELETE FROM contacts WHERE email = 'a@b.co' AND message = 'probe';
-- DELETE FROM subscribers WHERE email = 'probe-do-not-use@elenos-probe.invalid';


-- ---------------------------------------------------------------------------
-- 3. Bombed newsletter subscribers
-- ---------------------------------------------------------------------------
-- These are real, working addresses belonging to people who never signed up —
-- that is the point of list bombing. There is no content signature to filter
-- on, only timing and volume, so review before acting.

SELECT date_trunc('hour', created_at) AS hour, source_path, count(*)
FROM subscribers
WHERE created_at >= '2026-07-25'
GROUP BY 1, 2
ORDER BY 1 DESC;

-- The attack drove almost everything through the systems-audit landing page at
-- a steady few per hour, around the clock. Genuine signups from that page in
-- the same window are the exception, so check this list before removing it:

SELECT id, email, source_path, status, created_at
FROM subscribers
WHERE created_at >= '2026-07-25'
  AND source_path = '/services/systems-audit/'
ORDER BY created_at DESC;

-- Prefer marking over deleting: a deleted row can be re-added by the next bot
-- and would trigger another welcome email, whereas an unsubscribed one stays
-- suppressed and preserves the evidence.
--
-- UPDATE subscribers
-- SET status = 'unsubscribed'
-- WHERE created_at >= '2026-07-25'
--   AND source_path = '/services/systems-audit/';
