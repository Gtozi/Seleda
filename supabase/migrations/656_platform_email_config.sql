-- Migration 656: Platform-wide Email Management configuration on global_settings
ALTER TABLE global_settings
  ADD COLUMN IF NOT EXISTS email_config JSONB NOT NULL DEFAULT '{}'::jsonb;
