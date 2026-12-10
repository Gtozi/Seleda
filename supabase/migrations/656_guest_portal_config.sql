-- Add configurable Guest Portal settings JSONB column to global_settings
ALTER TABLE public.global_settings
  ADD COLUMN IF NOT EXISTS guest_portal_config JSONB DEFAULT '{}'::jsonb;
