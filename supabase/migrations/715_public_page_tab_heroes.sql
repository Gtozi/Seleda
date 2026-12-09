-- Migration 715: per-tab hero configuration for the subdomain public portal
-- Allows Sales / Admin to customize hero image, headline, subtitle, and eyebrow
-- for every tab on the public website (Home, Book Rooms, Dining, Spa, etc.).

alter table public.global_settings
  add column if not exists tab_heroes jsonb not null default '{}'::jsonb;

comment on column public.global_settings.tab_heroes is
  'JSONB map of per-tab hero overrides ({ [tabKey]: { imageUrl, title, subtitle, eyebrow } }) for the subdomain public portal.';
