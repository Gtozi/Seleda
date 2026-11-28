-- Fix "function digest(text, unknown) does not exist" when updating global_settings.
-- Supabase installs pgcrypto in the `extensions` schema, so trigger functions
-- running with search_path = public cannot find `digest(text, text)` unless
-- `extensions` is on search_path or wrappers exist in `public`.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.digest(data text, type text)
RETURNS bytea
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT extensions.digest(convert_to(data, 'UTF8'), type);
$$;

CREATE OR REPLACE FUNCTION public.digest(data bytea, type text)
RETURNS bytea
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT extensions.digest(data, type);
$$;
