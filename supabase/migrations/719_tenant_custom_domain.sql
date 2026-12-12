-- Custom (masked) domains for tenant public pages.
--
-- A tenant's public site normally lives on <code>.seledabet.com. A hotel can
-- point its own domain (e.g. www.hotel-abc.com) at the platform and the server
-- resolves the tenant from the Host header. The source of truth stays in
-- tenants.settings.portal.customDomain (written by SuperAdmin); this generated
-- column exposes it for an indexed, case-insensitive host lookup and enforces
-- that one domain maps to at most one tenant.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS custom_domain TEXT
  GENERATED ALWAYS AS (NULLIF(lower(btrim(settings #>> '{portal,customDomain}')), '')) STORED;

CREATE UNIQUE INDEX IF NOT EXISTS tenants_custom_domain_key
  ON public.tenants (custom_domain)
  WHERE custom_domain IS NOT NULL;

NOTIFY pgrst, 'reload schema';
