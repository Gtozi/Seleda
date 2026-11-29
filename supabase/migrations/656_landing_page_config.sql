-- Migration 656: landing page configuration for www.seledabet.com
-- Stores CMS content, hero copy, modules, pricing plans, and contact/footer
-- settings managed from admin.seledabet.com (SuperAdminPortal).

alter table public.global_settings
  add column if not exists landing_config jsonb not null default '{}'::jsonb;

comment on column public.global_settings.landing_config is
  'JSONB configuration for the public www.seledabet.com landing page, managed from admin.seledabet.com.';
