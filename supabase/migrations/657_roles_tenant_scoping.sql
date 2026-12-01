-- Migration 657: tenant scoping for custom roles
-- System/superuser roles remain global (tenant_id IS NULL); custom roles
-- created by a tenant admin are scoped to that tenant.

alter table public.roles
  add column if not exists tenant_id uuid references public.tenants(id) on delete cascade;

create index if not exists roles_tenant_id_idx
  on public.roles (tenant_id);

comment on column public.roles.tenant_id is
  'NULL for global/system roles; set to tenants.id for tenant-scoped custom roles.';
