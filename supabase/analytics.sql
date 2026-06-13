-- ============================================================
-- Elenos web analytics — presence (live visitors) + aggregation RPCs
-- ------------------------------------------------------------
-- Run ONCE in the Supabase SQL editor for the shared analytics project
-- (the same project the marketing site and the lead engine both use).
-- Idempotent: safe to re-run.
--
-- The `events` table is created by web/lib/schema.sql. This file adds:
--   1. `presence`            — one upserted row per active session (powers "live now")
--   2. analytics_summary()   — one-call rollup over `events`, aggregated in Postgres
--                              (replaces loading <=50k rows into app memory)
--   3. supporting indexes
-- ============================================================

-- ---- Live-visitor presence -------------------------------------------------
-- One row per session, upserted on every pageview/heartbeat. "Live now" =
-- rows whose last_seen is within the activity window (~30s). Stale rows don't
-- affect the count (it filters on last_seen); see the optional cleanup below.
create table if not exists presence (
  session_id  text primary key,
  last_seen   timestamptz not null default now(),
  path        text,
  country     text,
  vid         text
);
create index if not exists presence_last_seen_idx on presence (last_seen desc);

-- Speeds up "top clicked elements" (events.type='click' grouped by meta->>'name').
create index if not exists events_click_name_idx on events ((meta ->> 'name')) where type = 'click';

-- ---- One-call analytics rollup --------------------------------------------
-- Returns the full dashboard summary as JSON, aggregated server-side so the
-- result is correct at any volume (no client-side row cap). p_since = null
-- means "all time". Daily buckets are computed in UTC to match the app.
create or replace function analytics_summary(p_since timestamptz default null)
returns jsonb
language sql
stable
as $$
  with ev as (
    select
      e.type,
      e.path,
      e.session_id,
      e.occurred_at,
      e.country,
      coalesce(
        nullif(regexp_replace(e.referrer, '^https?://([^/]+).*$', '\1'), e.referrer),
        'direct'
      ) as ref_host,
      (e.meta ->> 'name') as click_name
    from events e
    where p_since is null or e.occurred_at >= p_since
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'sessions',       (select count(distinct session_id) from ev),
      'pageviews',      (select count(*) from ev where type = 'pageview'),
      'ctaClicks',      (select count(*) from ev where type = 'cta_click'),
      'calendlyClicks', (select count(*) from ev where type = 'calendly_click'),
      'formSubmits',    (select count(*) from ev where type = 'form_submit'),
      'clicks',         (select count(*) from ev where type = 'click')
    ),
    'topPages', coalesce((
      select jsonb_agg(jsonb_build_object('path', path, 'count', c))
      from (
        select path, count(*) c from ev where type = 'pageview'
        group by path order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'topReferrers', coalesce((
      select jsonb_agg(jsonb_build_object('referrer', ref_host, 'count', c))
      from (
        select ref_host, count(*) c from ev
        group by ref_host order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'topCountries', coalesce((
      select jsonb_agg(jsonb_build_object('country', country_label, 'count', c))
      from (
        select coalesce(country, 'Unknown') country_label, count(*) c from ev
        group by 1 order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'topClicks', coalesce((
      select jsonb_agg(jsonb_build_object('name', click_name, 'count', c))
      from (
        select click_name, count(*) c from ev
        where type = 'click' and click_name is not null
        group by click_name order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('date', d, 'pageviews', pv, 'sessions', ss) order by d)
      from (
        select
          to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD') d,
          count(*) filter (where type = 'pageview') pv,
          count(distinct session_id) ss
        from ev group by 1
      ) t
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(row_to_json(r))
      from (
        select e.id, e.occurred_at, e.type, e.path, e.referrer, e.country
        from events e
        where p_since is null or e.occurred_at >= p_since
        order by e.occurred_at desc
        limit 25
      ) r
    ), '[]'::jsonb)
  );
$$;

-- ---- Optional: prune presence rows older than a day (run on a schedule) ----
-- delete from presence where last_seen < now() - interval '1 day';
