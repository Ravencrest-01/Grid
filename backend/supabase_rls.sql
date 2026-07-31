-- Lock the REST surface (Supabase only).
--
-- Tables created by schema.sql land in the `public` schema, which Supabase grants
-- to the `anon` and `authenticated` roles by default. The dashboard turns RLS on
-- when it creates a table; raw SQL does not — so without this file the publishable
-- key, which is meant to ship inside frontend JavaScript, can SELECT, INSERT,
-- UPDATE, DELETE and TRUNCATE every table through PostgREST.
--
-- Enabling RLS with no policies denies all access through the API. The FastAPI
-- backend is unaffected: it connects as `postgres`, which bypasses RLS.
--
--     python -m app.db rls        (or paste into the Supabase SQL editor)
--
-- Idempotent. To let a frontend read directly later, add explicit SELECT
-- policies — do not re-grant the write privileges revoked below.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'substation', 'device', 'reading', 'anomaly_score', 'alert',
    'tariff', 'cost_record', 'app_user', 'user_subscription'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      -- Belt and braces: RLS alone is enough, but leaving write grants in place
      -- means one accidental permissive policy re-opens destructive access.
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

-- Sequences are granted separately and would otherwise still be callable.
DO $$
DECLARE s text;
BEGIN
  FOR s IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', s);
  END LOOP;
END $$;

-- Stop future tables from inheriting the same exposure.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
