-- =============================================================================
-- Migration 713: Add tenant_id to all remaining public tables & expose on views
-- =============================================================================
-- Covers:
--   1. All 26 remaining public base tables that lacked tenant_id (every public
--      table except `tenants` itself).
--      - Nullable `tenant_id uuid REFERENCES public.tenants(id)` so global /
--        cross-tenant rows (system permissions, global locales, platform jobs,
--        multi-tenant users, super-admin accounts) remain valid with NULL.
--      - `ON DELETE SET NULL` on shared/user-identity tables (`system_users`,
--        `mfa_secrets`, `user_roles`) so deleting a tenant does not cascade-
--        delete multi-tenant users or super-admins; `ON DELETE CASCADE` on all
--        other tables.
--      - B-tree indexes on `(tenant_id)` for every table.
--      - Safe backfills from parent `properties`, `organizations`, `roles`,
--        `scheduled_jobs*`, `tenant_user_assignments`, and `user_sessions`.
--      - Backstop triggers on property-keyed tables (`property_users`,
--        `system_users`, `user_role_assignments`, `scheduled_jobs`,
--        `scheduled_jobs_enhanced`) plus a `user_sessions` sync trigger keeping
--        `tenant_id` aligned with `active_tenant_id`.
--      - Updated `log_permission_change()` and `purge_tenant_data(uuid)`.
--   2. All 34 SQL-defined public views that previously omitted `tenant_id`,
--      appending `tenant_id` at the end of each view's projection so
--      `CREATE OR REPLACE VIEW` preserves existing column ordering.
--      (Note: `usali_revenue_summary` and `usali_cost_summary` exist only in
--      the live database with no definition in `supabase/migrations/`.)
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- PART 1: Add tenant_id columns & indexes to all 26 remaining base tables
-- ─────────────────────────────────────────────────────────────────────────────

-- 1a. Shared/user-identity tables: ON DELETE SET NULL
DO $$
DECLARE
  t text;
  v_idx text;
  set_null_tables text[] := ARRAY[
    'system_users',
    'mfa_secrets',
    'user_roles'
  ];
BEGIN
  FOREACH t IN ARRAY set_null_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
      ) THEN
        EXECUTE format(
          'ALTER TABLE public.%I ADD COLUMN tenant_id uuid REFERENCES public.tenants(id) ON DELETE SET NULL',
          t
        );
      END IF;

      v_idx := 'idx_' || t || '_tenant_id';
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id)', v_idx, t);
    END IF;
  END LOOP;
END $$;

-- 1b. All remaining 23 base tables: ON DELETE CASCADE
DO $$
DECLARE
  t text;
  v_idx text;
  cascade_tables text[] := ARRAY[
    'organizations',
    'organization_users',
    'property_users',
    'user_sessions',
    'api_keys',
    'permissions',
    'permission_categories',
    'department_permission_categories',
    'permission_versions',
    'user_role_assignments',
    'role_permissions',
    'modules',
    'setting_definitions',
    'admin_licenses',
    'admin_locales',
    'admin_identity_providers',
    'admin_reports',
    'scheduled_jobs',
    'scheduled_jobs_enhanced',
    'job_runs',
    'job_runs_enhanced',
    'job_execution_queue',
    'job_dependencies'
  ];
BEGIN
  FOREACH t IN ARRAY cascade_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
      ) THEN
        EXECUTE format(
          'ALTER TABLE public.%I ADD COLUMN tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE',
          t
        );
      END IF;

      v_idx := CASE
        WHEN length(t) <= 45 THEN 'idx_' || t || '_tenant_id'
        ELSE 'idx_' || left(t, 36) || '_' || substr(md5(t), 1, 8) || '_tenant_id'
      END;
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id)', v_idx, t);
    END IF;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- PART 2: Backfills, triggers, unique index adjustment & purge_tenant_data
-- ─────────────────────────────────────────────────────────────────────────────

-- 2a. Backfill organizations from properties or matching tenant code/name
UPDATE public.organizations o
SET tenant_id = sub.tenant_id
FROM (
  SELECT DISTINCT ON (p.organization_id)
    p.organization_id,
    p.tenant_id
  FROM public.properties p
  WHERE p.organization_id IS NOT NULL
    AND p.tenant_id IS NOT NULL
  ORDER BY p.organization_id, p.created_at ASC
) sub
WHERE o.id = sub.organization_id
  AND o.tenant_id IS NULL;

UPDATE public.organizations o
SET tenant_id = t.id
FROM public.tenants t
WHERE o.tenant_id IS NULL
  AND (lower(t.code) = lower(o.org_code) OR lower(t.name) = lower(o.org_name));

-- 2b. Backfill organization_users from organizations or single-tenant assignment
UPDATE public.organization_users ou
SET tenant_id = o.tenant_id
FROM public.organizations o
WHERE ou.organization_id = o.id
  AND o.tenant_id IS NOT NULL
  AND ou.tenant_id IS NULL;

UPDATE public.organization_users ou
SET tenant_id = sub.tenant_id
FROM (
  SELECT user_id, (array_agg(tenant_id))[1] AS tenant_id
  FROM public.tenant_user_assignments
  WHERE COALESCE(is_super_admin, false) = false
  GROUP BY user_id
  HAVING count(*) = 1
) sub
WHERE ou.user_id::text = sub.user_id
  AND ou.tenant_id IS NULL;

-- 2c. Backfill property_users from properties + attach backstop trigger
UPDATE public.property_users pu
SET tenant_id = p.tenant_id
FROM public.properties p
WHERE pu.property_id = p.id
  AND p.tenant_id IS NOT NULL
  AND pu.tenant_id IS NULL;

-- 2d. Backfill system_users (skip super-admins so they remain global/cross-tenant)
UPDATE public.system_users su
SET tenant_id = p.tenant_id
FROM public.properties p
WHERE su.property_id = p.id
  AND p.tenant_id IS NOT NULL
  AND su.tenant_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.tenant_user_assignments tua
    WHERE tua.user_id = su.id AND tua.is_super_admin = true
  );

UPDATE public.system_users su
SET tenant_id = tua.tenant_id
FROM (
  SELECT DISTINCT ON (user_id)
    user_id,
    tenant_id
  FROM public.tenant_user_assignments
  WHERE COALESCE(is_super_admin, false) = false
  ORDER BY user_id, is_default DESC, created_at ASC
) tua
WHERE su.id = tua.user_id
  AND su.tenant_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.tenant_user_assignments s
    WHERE s.user_id = su.id AND s.is_super_admin = true
  );

-- 2e. Backfill user_sessions from active_tenant_id + keep in sync via trigger
UPDATE public.user_sessions
SET tenant_id = active_tenant_id
WHERE tenant_id IS NULL
  AND active_tenant_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_user_session_tenant_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.tenant_id := COALESCE(NEW.tenant_id, NEW.active_tenant_id);
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.active_tenant_id IS DISTINCT FROM OLD.active_tenant_id THEN
      NEW.tenant_id := NEW.active_tenant_id;
    ELSE
      NEW.tenant_id := COALESCE(NEW.tenant_id, NEW.active_tenant_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_user_session_tenant_id ON public.user_sessions;
CREATE TRIGGER trg_sync_user_session_tenant_id
  BEFORE INSERT OR UPDATE ON public.user_sessions
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_session_tenant_id();

-- 2f. Backfill mfa_secrets & api_keys from system_users
UPDATE public.mfa_secrets ms
SET tenant_id = su.tenant_id
FROM public.system_users su
WHERE ms.user_id = su.id
  AND su.tenant_id IS NOT NULL
  AND ms.tenant_id IS NULL;

UPDATE public.api_keys ak
SET tenant_id = su.tenant_id
FROM public.system_users su
WHERE ak.created_by = su.id
  AND su.tenant_id IS NOT NULL
  AND ak.tenant_id IS NULL;

-- 2g. Backfill user_roles, user_role_assignments, role_permissions
UPDATE public.user_roles ur
SET tenant_id = r.tenant_id
FROM public.roles r
WHERE ur.role_id = r.id
  AND r.tenant_id IS NOT NULL
  AND ur.tenant_id IS NULL;

UPDATE public.user_roles ur
SET tenant_id = su.tenant_id
FROM public.system_users su
WHERE ur.user_id = su.id
  AND su.tenant_id IS NOT NULL
  AND ur.tenant_id IS NULL;

UPDATE public.user_role_assignments ura
SET tenant_id = p.tenant_id
FROM public.properties p
WHERE ura.property_id = p.id
  AND p.tenant_id IS NOT NULL
  AND ura.tenant_id IS NULL;

UPDATE public.user_role_assignments ura
SET tenant_id = o.tenant_id
FROM public.organizations o
WHERE ura.organization_id = o.id
  AND o.tenant_id IS NOT NULL
  AND ura.tenant_id IS NULL;

UPDATE public.user_role_assignments ura
SET tenant_id = r.tenant_id
FROM public.roles r
WHERE ura.role_id::text = r.id::text
  AND r.tenant_id IS NOT NULL
  AND ura.tenant_id IS NULL;

UPDATE public.user_role_assignments ura
SET tenant_id = su.tenant_id
FROM public.system_users su
WHERE ura.user_id::text = su.id::text
  AND su.tenant_id IS NOT NULL
  AND ura.tenant_id IS NULL;

UPDATE public.role_permissions rp
SET tenant_id = r.tenant_id
FROM public.roles r
WHERE rp.role_id = r.id
  AND r.tenant_id IS NOT NULL
  AND rp.tenant_id IS NULL;

-- 2h. Backfill scheduler & job engine tables
UPDATE public.scheduled_jobs sj
SET tenant_id = p.tenant_id
FROM public.properties p
WHERE sj.property_id = p.id
  AND p.tenant_id IS NOT NULL
  AND sj.tenant_id IS NULL;

UPDATE public.scheduled_jobs_enhanced sje
SET tenant_id = p.tenant_id
FROM public.properties p
WHERE sje.property_id = p.id
  AND p.tenant_id IS NOT NULL
  AND sje.tenant_id IS NULL;

UPDATE public.job_runs jr
SET tenant_id = sj.tenant_id
FROM public.scheduled_jobs sj
WHERE jr.job_id = sj.id
  AND sj.tenant_id IS NOT NULL
  AND jr.tenant_id IS NULL;

UPDATE public.job_runs_enhanced jre
SET tenant_id = sje.tenant_id
FROM public.scheduled_jobs_enhanced sje
WHERE jre.job_id = sje.id
  AND sje.tenant_id IS NOT NULL
  AND jre.tenant_id IS NULL;

UPDATE public.job_execution_queue jeq
SET tenant_id = sje.tenant_id
FROM public.scheduled_jobs_enhanced sje
WHERE jeq.job_id = sje.id
  AND sje.tenant_id IS NOT NULL
  AND jeq.tenant_id IS NULL;

UPDATE public.job_dependencies jd
SET tenant_id = sje.tenant_id
FROM public.scheduled_jobs_enhanced sje
WHERE jd.job_id = sje.id
  AND sje.tenant_id IS NOT NULL
  AND jd.tenant_id IS NULL;

-- Allow both global (tenant_id IS NULL) and per-tenant scheduled_jobs of a type
DROP INDEX IF EXISTS public.scheduled_jobs_type_key;
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_jobs_global_type_key
  ON public.scheduled_jobs (type) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_jobs_tenant_type_key
  ON public.scheduled_jobs (tenant_id, type) WHERE tenant_id IS NOT NULL;

-- 2i. Attach property -> tenant backstop trigger to newly covered property-keyed tables
DO $$
DECLARE
  t text;
  prop_tables text[] := ARRAY[
    'property_users',
    'system_users',
    'user_role_assignments',
    'scheduled_jobs',
    'scheduled_jobs_enhanced'
  ];
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'set_tenant_id_from_property'
  ) THEN
    FOREACH t IN ARRAY prop_tables LOOP
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = t AND column_name = 'property_id' AND data_type = 'uuid'
      ) THEN
        EXECUTE format('DROP TRIGGER IF EXISTS trg_set_tenant_id ON public.%I', t);
        EXECUTE format(
          'CREATE TRIGGER trg_set_tenant_id
             BEFORE INSERT OR UPDATE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id_from_property()',
          t
        );
      END IF;
    END LOOP;
  END IF;
END $$;

-- 2j. Propagate tenant_id into permission_versions in log_permission_change()
CREATE OR REPLACE FUNCTION public.log_permission_change()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
  v_entity_id text;
  v_tenant_id uuid;
BEGIN
  v_entity_id := COALESCE(
    to_jsonb(NEW)->>'id',
    to_jsonb(OLD)->>'id',
    NULL
  );

  IF v_entity_id IS NULL THEN
    v_entity_id := COALESCE(
      (to_jsonb(NEW)->>'role_id') || ':' || (to_jsonb(NEW)->>'permission_id'),
      (to_jsonb(OLD)->>'role_id') || ':' || (to_jsonb(OLD)->>'permission_id'),
      'unknown'
    );
  END IF;

  BEGIN
    v_tenant_id := COALESCE(
      NULLIF(to_jsonb(NEW)->>'tenant_id', '')::uuid,
      NULLIF(to_jsonb(OLD)->>'tenant_id', '')::uuid
    );
  EXCEPTION WHEN invalid_text_representation THEN
    v_tenant_id := NULL;
  END;

  INSERT INTO permission_versions (
    entity_type,
    entity_id,
    action,
    old_data,
    new_data,
    changed_by,
    changed_at,
    change_reason,
    tenant_id
  )
  VALUES (
    CASE TG_TABLE_NAME
      WHEN 'permissions' THEN 'permission'
      WHEN 'role_permissions' THEN 'role_permission'
      WHEN 'roles' THEN 'role'
      WHEN 'custom_roles' THEN 'custom_role'
      WHEN 'user_role_assignments' THEN 'user_role'
      WHEN 'user_roles' THEN 'user_role'
      ELSE TG_TABLE_NAME
    END,
    v_entity_id,
    CASE TG_OP
      WHEN 'INSERT' THEN 'create'
      WHEN 'UPDATE' THEN 'update'
      WHEN 'DELETE' THEN 'delete'
      ELSE lower(TG_OP)
    END,
    to_jsonb(OLD),
    to_jsonb(NEW),
    current_setting('app.user_id', true)::text,
    now(),
    CASE
      WHEN TG_OP = 'DELETE' THEN 'Record deleted'
      WHEN TG_OP = 'INSERT' THEN 'Record created'
      WHEN TG_OP = 'UPDATE' THEN 'Record updated'
      ELSE 'Unknown action'
    END,
    v_tenant_id
  );
  RETURN COALESCE(NEW, OLD);
END;
$function$;

-- 2k. Harden purge_tenant_data(uuid) so shared user accounts aren't deleted
--     if they are super-admins or assigned to another tenant
CREATE OR REPLACE FUNCTION public.purge_tenant_data(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t text;
  v_use_replica boolean := true;
  v_tables text[];
  v_pending text[];
  v_next text[];
  v_pass integer;
BEGIN
  -- Clean up rows in session/mapping tables that reference tenant parents
  BEGIN
    DELETE FROM public.guest_sessions
    WHERE guest_id IN (SELECT id FROM public.guests WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    DELETE FROM public.property_users
    WHERE tenant_id = p_tenant_id
       OR property_id IN (SELECT id FROM public.properties WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    DELETE FROM public.global_settings
    WHERE tenant_id = p_tenant_id AND id <> 'main';
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  -- Detach shared user-identity tables rather than deleting cross-tenant users
  BEGIN
    UPDATE public.system_users SET tenant_id = NULL WHERE tenant_id = p_tenant_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;
  BEGIN
    UPDATE public.mfa_secrets SET tenant_id = NULL WHERE tenant_id = p_tenant_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;
  BEGIN
    UPDATE public.user_roles SET tenant_id = NULL WHERE tenant_id = p_tenant_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  SELECT COALESCE(array_agg(c.relname::text ORDER BY c.relname), ARRAY[]::text[])
  INTO v_tables
  FROM information_schema.columns col
  JOIN pg_catalog.pg_namespace n ON n.nspname = col.table_schema
  JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = col.table_name
  WHERE col.table_schema = 'public'
    AND col.column_name = 'tenant_id'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relname NOT IN ('tenants', 'global_settings', 'system_users', 'mfa_secrets', 'user_roles');

  BEGIN
    PERFORM set_config('session_replication_role', 'replica', true);
  EXCEPTION WHEN insufficient_privilege THEN
    v_use_replica := false;
  END;

  IF v_use_replica THEN
    FOREACH t IN ARRAY v_tables LOOP
      EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1', t)
        USING p_tenant_id;
    END LOOP;
    PERFORM set_config('session_replication_role', 'origin', true);
  ELSE
    FOREACH t IN ARRAY v_tables LOOP
      BEGIN
        EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', t);
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END LOOP;

    v_pending := v_tables;
    FOR v_pass IN 1..25 LOOP
      v_next := ARRAY[]::text[];
      FOREACH t IN ARRAY v_pending LOOP
        BEGIN
          EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1', t)
            USING p_tenant_id;
        EXCEPTION WHEN foreign_key_violation THEN
          v_next := array_append(v_next, t);
        END;
      END LOOP;
      EXIT WHEN array_length(v_next, 1) IS NULL;
      v_pending := v_next;
    END LOOP;

    FOREACH t IN ARRAY v_tables LOOP
      BEGIN
        EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', t);
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END LOOP;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_tenant_data(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_tenant_data(uuid) TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- PART 3: Expose tenant_id on all 34 SQL-defined public views
-- (tenant_id is appended at the end of each projection to preserve column order)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. events
CREATE OR REPLACE VIEW public.events AS
SELECT
  id,
  property_id,
  event_name            AS name,
  start_date            AS event_date,
  end_date,
  event_type,
  lower(status)         AS status,
  expected_attendance   AS expected_attendees,
  quoted_amount         AS estimated_revenue,
  actual_revenue,
  setup_time,
  event_start_time      AS start_time,
  event_end_time        AS end_time,
  service_style,
  special_requirements,
  beo_generated,
  beo_generated_at,
  corporate_account_id,
  created_at,
  updated_at,
  tenant_id
FROM public.event_bookings;

-- 2. banquet_events
CREATE OR REPLACE VIEW public.banquet_events AS
SELECT
  id,
  property_id,
  event_name,
  start_date            AS event_date,
  end_date,
  client_name,
  client_id,
  organizer_name,
  event_type,
  expected_attendance   AS guest_count,
  expected_attendance   AS expected_attendees,
  package_id            AS menu_package,
  package_id,
  venue_ids,
  status,
  quoted_amount         AS estimated_revenue,
  actual_revenue,
  deposit_required      AS deposit_amount,
  notes,
  created_at,
  updated_at,
  tenant_id
FROM public.event_bookings;

-- 3. active_lost_found
CREATE OR REPLACE VIEW public.active_lost_found AS
SELECT
  id,
  item_name,
  item_description,
  item_category,
  item_color,
  found_location,
  found_date,
  found_time,
  guest_name,
  room_number,
  status,
  estimated_value,
  storage_location,
  photo_url,
  days_in_storage,
  created_at,
  tenant_id
FROM (
  SELECT
    lf.*,
    (CURRENT_DATE - lf.found_date) AS days_in_storage
  FROM public.lost_found lf
  WHERE lf.status IN ('Found', 'Transferred to Lost Property')
) active_items;

-- 4. lost_found_stats
CREATE OR REPLACE VIEW public.lost_found_stats AS
SELECT
  item_category,
  status,
  count(*) AS item_count,
  COALESCE(sum(estimated_value), 0) AS total_value,
  count(*) FILTER (WHERE found_date >= CURRENT_DATE - INTERVAL '30 days') AS last_30_days,
  count(*) FILTER (WHERE found_date >= CURRENT_DATE - INTERVAL '7 days') AS last_7_days,
  tenant_id
FROM public.lost_found
GROUP BY item_category, status, tenant_id
ORDER BY item_category, status;

-- 5. bar_expiry_alerts
CREATE OR REPLACE VIEW public.bar_expiry_alerts AS
SELECT
  bib.id AS batch_id, bib.batch_number,
  kii.id AS inventory_item_id, kii.name AS item_name, kii.item_type,
  bib.remaining_qty, bib.unit_cost,
  bib.remaining_qty * bib.unit_cost AS total_value,
  bib.production_date, bib.expiry_date, bib.best_before_date, bib.shelf_life_days,
  bib.storage_location_id, ksl.name AS storage_location_name,
  bib.status AS batch_status,
  CASE
    WHEN bib.expiry_date IS NULL THEN 'no_expiry'
    WHEN bib.expiry_date < CURRENT_DATE THEN 'expired'
    WHEN bib.expiry_date = CURRENT_DATE THEN 'expiring_today'
    WHEN bib.expiry_date <= CURRENT_DATE + COALESCE(ks.expiry_alert_days, 3) THEN 'expiring_soon'
    ELSE 'fresh'
  END AS expiry_status,
  CASE
    WHEN bib.expiry_date IS NULL THEN NULL
    ELSE bib.expiry_date - CURRENT_DATE
  END AS days_until_expiry,
  COALESCE(bib.tenant_id, kii.tenant_id) AS tenant_id
FROM public.bar_inventory_batches bib
JOIN public.bar_inventory_items kii ON bib.inventory_item_id = kii.id
LEFT JOIN public.bar_storage_locations ksl ON bib.storage_location_id = ksl.id
CROSS JOIN (SELECT expiry_alert_days FROM public.bar_settings LIMIT 1) ks
WHERE bib.remaining_qty > 0 AND bib.status = 'active' AND bib.is_deleted = false
ORDER BY bib.expiry_date ASC NULLS LAST;

-- 6. kitchen_expiry_alerts
CREATE OR REPLACE VIEW public.kitchen_expiry_alerts AS
SELECT
  bib.id AS batch_id,
  bib.batch_number,
  kii.id AS inventory_item_id,
  kii.name AS item_name,
  kii.item_type,
  bib.remaining_qty,
  bib.unit_cost,
  bib.remaining_qty * bib.unit_cost AS total_value,
  bib.production_date,
  bib.expiry_date,
  bib.best_before_date,
  bib.shelf_life_days,
  bib.storage_location_id,
  ksl.name AS storage_location_name,
  bib.status AS batch_status,
  CASE
    WHEN bib.expiry_date IS NULL THEN 'no_expiry'
    WHEN bib.expiry_date < CURRENT_DATE THEN 'expired'
    WHEN bib.expiry_date = CURRENT_DATE THEN 'expiring_today'
    WHEN bib.expiry_date <= CURRENT_DATE + COALESCE(ks.expiry_alert_days, 3) THEN 'expiring_soon'
    ELSE 'fresh'
  END AS expiry_status,
  CASE
    WHEN bib.expiry_date IS NULL THEN NULL
    ELSE bib.expiry_date - CURRENT_DATE
  END AS days_until_expiry,
  COALESCE(bib.tenant_id, kii.tenant_id) AS tenant_id
FROM public.kitchen_inventory_batches bib
JOIN public.kitchen_inventory_items kii ON bib.inventory_item_id = kii.id
LEFT JOIN public.kitchen_storage_locations ksl ON bib.storage_location_id = ksl.id
CROSS JOIN (SELECT expiry_alert_days FROM public.kitchen_settings LIMIT 1) ks
WHERE bib.remaining_qty > 0
  AND bib.status = 'active'
  AND bib.is_deleted = false
ORDER BY bib.expiry_date ASC NULLS LAST;

-- 7. channel_booking_summary
CREATE OR REPLACE VIEW public.channel_booking_summary AS
SELECT
  DATE(cb.created_at) AS date,
  cc.channel_name,
  cb.booking_status,
  COUNT(*) AS booking_count,
  SUM(cb.total_amount) AS total_revenue,
  SUM(cb.commission_amount) AS total_commission,
  SUM(cb.net_amount) AS net_revenue,
  AVG(cb.channel_rate) AS average_rate,
  COALESCE(cb.tenant_id, cc.tenant_id) AS tenant_id
FROM public.channel_bookings cb
JOIN public.channel_connections cc ON cb.channel_id = cc.id
WHERE cb.created_at >= CURRENT_DATE - INTERVAL '30 days'
GROUP BY DATE(cb.created_at), cc.channel_name, cb.booking_status, COALESCE(cb.tenant_id, cc.tenant_id)
ORDER BY date DESC, cc.channel_name;

-- 8. channel_overview
CREATE OR REPLACE VIEW public.channel_overview AS
SELECT
  cc.id,
  cc.channel_name,
  cc.channel_code,
  cc.channel_type,
  cc.active,
  cc.last_sync_at,
  cc.last_sync_status,
  cc.rate_parity_enabled,
  cc.inventory_sync_enabled,
  COUNT(DISTINCT crm.our_room_type_id) AS mapped_room_types,
  COUNT(DISTINCT cb.id) FILTER (WHERE DATE(cb.created_at) = CURRENT_DATE) AS bookings_today,
  COALESCE(SUM(cp.net_revenue) FILTER (WHERE cp.date = CURRENT_DATE), 0) AS revenue_today,
  COALESCE(SUM(cp.net_revenue) FILTER (WHERE cp.date >= CURRENT_DATE - INTERVAL '30 days'), 0) AS revenue_30days,
  cc.tenant_id
FROM public.channel_connections cc
LEFT JOIN public.channel_room_mapping crm ON crm.channel_id = cc.id AND crm.active = true
LEFT JOIN public.channel_bookings cb ON cb.channel_id = cc.id
LEFT JOIN public.channel_performance cp ON cp.channel_id = cc.id
WHERE cc.active = true
GROUP BY cc.id, cc.tenant_id
ORDER BY cc.channel_name;

-- 9. rate_parity_status
CREATE OR REPLACE VIEW public.rate_parity_status AS
SELECT
  DATE(rpm.date) AS date,
  cc.channel_name,
  rt.name AS room_type_name,
  rpm.our_rate,
  rpm.channel_rate,
  rpm.difference_percent,
  rpm.parity_status,
  rpm.auto_correction_attempted,
  rpm.auto_correction_success,
  COALESCE(rpm.tenant_id, cc.tenant_id) AS tenant_id
FROM public.rate_parity_monitor rpm
JOIN public.channel_connections cc ON rpm.channel_id = cc.id
JOIN public.room_types rt ON rpm.room_type_id = rt.id
WHERE rpm.date >= CURRENT_DATE - INTERVAL '7 days'
ORDER BY rpm.date DESC, rpm.difference_percent DESC;

-- 10. event_deposit_schedule_status (must precede event_alerts)
CREATE OR REPLACE VIEW public.event_deposit_schedule_status AS
WITH alloc AS (
  SELECT
    s.*,
    COALESCE(
      SUM(s.amount) OVER (
        PARTITION BY s.event_id
        ORDER BY s.due_date NULLS LAST, s.created_at
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ), 0) AS preceding_amount
  FROM public.event_deposit_schedule s
),
paid AS (
  SELECT f.event_id, COALESCE(SUM(fp.amount), 0) AS total_deposits
  FROM public.folio_payments fp
  JOIN public.folios f ON f.id = fp.folio_id
  WHERE NOT fp.is_voided
    AND NOT fp.is_refund
    AND fp.payment_sub_type = 'EventDeposit'
    AND f.event_id IS NOT NULL
  GROUP BY f.event_id
)
SELECT
  a.id,
  a.property_id,
  a.event_id,
  a.label,
  a.due_date,
  a.amount,
  a.notes,
  a.created_at,
  a.updated_at,
  COALESCE(p.total_deposits, 0)                                        AS event_deposits_total,
  LEAST(a.amount,
        GREATEST(COALESCE(p.total_deposits, 0) - a.preceding_amount, 0)) AS amount_paid,
  CASE
    WHEN LEAST(a.amount,
         GREATEST(COALESCE(p.total_deposits, 0) - a.preceding_amount, 0)) >= a.amount
      THEN 'Paid'
    WHEN GREATEST(COALESCE(p.total_deposits, 0) - a.preceding_amount, 0) > 0
      THEN 'PartiallyPaid'
    WHEN a.due_date IS NOT NULL AND a.due_date < CURRENT_DATE
      THEN 'Overdue'
    ELSE 'Due'
  END                                                                  AS status,
  a.tenant_id
FROM alloc a
LEFT JOIN paid p ON p.event_id = a.event_id;

-- 11. event_alerts (depends on event_deposit_schedule_status)
CREATE OR REPLACE VIEW public.event_alerts AS
SELECT
  'deposit-' || eb.id                                          AS alert_id,
  eb.property_id,
  'DepositDue'                                                 AS alert_type,
  eb.id                                                        AS event_id,
  eb.event_name,
  format('Deposit of %s outstanding for %s (%s away)',
         to_char(eb.deposit_required - eb.deposit_paid_amount, 'FM999,999,990.00'),
         eb.event_name,
         (eb.start_date - CURRENT_DATE) || ' day(s)')          AS message,
  CASE WHEN eb.start_date - CURRENT_DATE <= 7 THEN 'Critical' ELSE 'Warning' END AS severity,
  eb.start_date                                                AS due_date,
  eb.updated_at                                                AS created_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Tentative','Confirmed','Planning')
  AND eb.deposit_required > eb.deposit_paid_amount
  AND eb.start_date >= CURRENT_DATE
  AND eb.start_date <= CURRENT_DATE + 30

UNION ALL

SELECT
  'dep-sched-' || s.id,
  s.property_id,
  'DepositDue',
  s.event_id,
  eb.event_name,
  format('%s of %s for %s was due %s and is %s paid',
         s.label,
         to_char(s.amount, 'FM999,999,990.00'),
         eb.event_name,
         s.due_date,
         to_char(s.amount_paid, 'FM999,999,990.00')),
  CASE WHEN s.due_date < CURRENT_DATE - 7 THEN 'Critical' ELSE 'Warning' END,
  s.due_date,
  s.updated_at,
  COALESCE(s.tenant_id, eb.tenant_id)
FROM public.event_deposit_schedule_status s
JOIN public.event_bookings eb ON eb.id = s.event_id
WHERE s.status IN ('Due','PartiallyPaid','Overdue')
  AND s.due_date IS NOT NULL
  AND s.due_date <= CURRENT_DATE
  AND eb.status NOT IN ('Completed','Cancelled')

UNION ALL

SELECT
  'contract-' || eb.id,
  eb.property_id,
  'ContractPending',
  eb.id,
  eb.event_name,
  format('%s is still Tentative %s day(s) out — contract not signed',
         eb.event_name, eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 7 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status = 'Tentative'
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 21
  AND (
    eb.contract_id IS NULL
    OR EXISTS (SELECT 1 FROM public.sales_contracts c
               WHERE c.id = eb.contract_id AND c.signed_date IS NULL)
  )

UNION ALL

SELECT
  'beo-' || eb.id,
  eb.property_id,
  'BEOMissing',
  eb.id,
  eb.event_name,
  format('%s is in %s day(s) with no BEO generated',
         eb.event_name, eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 3 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Confirmed','Planning')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 14
  AND NOT EXISTS (SELECT 1 FROM public.banquet_beos b WHERE b.event_id = eb.id)

UNION ALL

SELECT
  'beo-undistributed-' || b.id,
  eb.property_id,
  'BEONotDistributed',
  eb.id,
  eb.event_name,
  format('BEO for %s is %s and has not been distributed (event in %s day(s))',
         eb.event_name, b.status, eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 2 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  b.updated_at,
  eb.tenant_id
FROM public.banquet_beos b
JOIN public.event_bookings eb ON eb.id = b.event_id
WHERE b.status NOT IN ('Distributed','Final','Completed')
  AND eb.status IN ('Confirmed','Planning','InProgress')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7

UNION ALL

SELECT
  'menu-' || eb.id,
  eb.property_id,
  'MenuMissing',
  eb.id,
  eb.event_name,
  format('No menu captured for %s (%s pax, in %s day(s))',
         eb.event_name, eb.expected_attendance, eb.start_date - CURRENT_DATE),
  'Warning',
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Confirmed','Planning')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 10
  AND NOT EXISTS (SELECT 1 FROM public.banquet_menu_items m WHERE m.event_id = eb.id)

UNION ALL

SELECT
  'menu-approval-' || eb.id,
  eb.property_id,
  'MenuApprovalPending',
  eb.id,
  eb.event_name,
  format('Menu for %s is %s — approval pending (event in %s day(s))',
         eb.event_name, lower(eb.menu_status), eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 3 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Confirmed','Planning')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 10
  AND eb.menu_status <> 'Approved'
  AND EXISTS (SELECT 1 FROM public.banquet_menu_items m WHERE m.event_id = eb.id)

UNION ALL

SELECT
  'task-' || c.id,
  eb.property_id,
  'TaskOverdue',
  eb.id,
  eb.event_name,
  format('%s overdue since %s (%s)', c.item_name, c.due_date, eb.event_name),
  CASE WHEN CURRENT_DATE - c.due_date > 3 THEN 'Critical' ELSE 'Warning' END,
  c.due_date,
  c.updated_at,
  eb.tenant_id
FROM public.banquet_checklists c
JOIN public.event_bookings eb ON eb.id = c.event_id
WHERE NOT c.is_completed
  AND c.due_date IS NOT NULL
  AND c.due_date < CURRENT_DATE
  AND eb.status NOT IN ('Completed','Cancelled')

UNION ALL

SELECT
  'stask-' || s.id,
  eb.property_id,
  'TaskOverdue',
  eb.id,
  eb.event_name,
  format('%s overdue since %s (%s)', s.task_name, s.end_time::date, eb.event_name),
  CASE WHEN now() - s.end_time > interval '3 days' THEN 'Critical' ELSE 'Warning' END,
  s.end_time::date,
  s.updated_at,
  eb.tenant_id
FROM public.banquet_schedules s
JOIN public.event_bookings eb ON eb.id = s.event_id
WHERE s.status NOT IN ('Completed','Cancelled')
  AND s.end_time IS NOT NULL
  AND s.end_time < now()
  AND eb.status NOT IN ('Completed','Cancelled')

UNION ALL

SELECT DISTINCT ON (eb.id)
  'setup-' || eb.id,
  eb.property_id,
  'RoomSetupDelay',
  eb.id,
  eb.event_name,
  format('Setup for %s should have started at %s; departments still pending',
         eb.event_name, to_char(eb.setup_time, 'HH24:MI')),
  'Critical',
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status = 'InProgress'
  AND eb.setup_time IS NOT NULL
  AND eb.setup_time < now()
  AND EXISTS (SELECT 1 FROM public.banquet_dept_coordination dc
              WHERE dc.event_id = eb.id AND dc.status = 'Pending')

UNION ALL

SELECT
  'equip-short-' || eb.id || '-' || d.cat_id,
  eb.property_id,
  'EquipmentShortage',
  eb.id,
  eb.event_name,
  format('%s %s in stock but %s committed across overlapping events (%s in %s day(s))',
         d.total_quantity, d.item_name, d.demand, eb.event_name, eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 3 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
JOIN LATERAL (
  SELECT c.id AS cat_id, c.item_name, c.total_quantity,
         (SELECT COALESCE(SUM(e2.quantity), 0)
          FROM public.banquet_equipment e2
          JOIN public.event_bookings eb2 ON eb2.id = e2.event_id
          WHERE e2.catalog_item_id = c.id
            AND eb2.status IN ('Confirmed','Planning','InProgress')
            AND daterange(eb2.start_date, COALESCE(eb2.end_date, eb2.start_date), '[]')
                && daterange(eb.start_date, COALESCE(eb.end_date, eb.start_date), '[]'))
         AS demand
  FROM public.banquet_equipment_catalog c
  WHERE c.is_active
    AND EXISTS (SELECT 1 FROM public.banquet_equipment e1
                WHERE e1.catalog_item_id = c.id AND e1.event_id = eb.id)
) d ON d.demand > d.total_quantity
WHERE eb.status IN ('Confirmed','Planning','InProgress')
  AND eb.start_date >= CURRENT_DATE

UNION ALL

SELECT
  'vendor-' || v.id,
  eb.property_id,
  'VendorDelay',
  eb.id,
  eb.event_name,
  format('Vendor %s still %s for %s (in %s day(s))',
         v.vendor_name, v.status, eb.event_name, eb.start_date - CURRENT_DATE),
  CASE WHEN eb.start_date - CURRENT_DATE <= 3 THEN 'Critical' ELSE 'Warning' END,
  eb.start_date,
  v.updated_at,
  eb.tenant_id
FROM public.banquet_vendors v
JOIN public.event_bookings eb ON eb.id = v.event_id
WHERE COALESCE(v.status, 'Pending') NOT IN ('Confirmed','Completed')
  AND eb.status IN ('Confirmed','Planning','InProgress')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7

UNION ALL

SELECT
  'vip-' || eb.id,
  eb.property_id,
  'VIPEvent',
  eb.id,
  eb.event_name,
  format('VIP arrangements flagged for %s (in %s day(s))',
         eb.event_name, eb.start_date - CURRENT_DATE),
  'Info',
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Confirmed','Planning','InProgress')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 14
  AND (
    EXISTS (SELECT 1 FROM public.banquet_beos b
            WHERE b.event_id = eb.id AND array_length(b.vip_information, 1) > 0)
    OR EXISTS (SELECT 1 FROM public.banquet_event_registrations r
               WHERE r.event_id = eb.id AND r.registration_type = 'VIP')
    OR EXISTS (SELECT 1 FROM public.banquet_event_seating s
               WHERE s.event_id = eb.id AND s.is_vip)
  )

UNION ALL

SELECT
  'lmc-' || eb.id,
  eb.property_id,
  'LastMinuteChange',
  eb.id,
  eb.event_name,
  format('%s was modified within the last 24h and starts in %s day(s)',
         eb.event_name, eb.start_date - CURRENT_DATE),
  'Warning',
  eb.start_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status IN ('Confirmed','Planning','InProgress')
  AND eb.start_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 3
  AND eb.updated_at > now() - interval '24 hours'
  AND eb.created_at < now() - interval '24 hours'

UNION ALL

SELECT
  'unsettled-' || eb.id,
  eb.property_id,
  'EventUnsettled',
  eb.id,
  eb.event_name,
  format('%s completed %s day(s) ago and has not been invoiced',
         eb.event_name, CURRENT_DATE - COALESCE(eb.end_date, eb.start_date)),
  CASE WHEN CURRENT_DATE - COALESCE(eb.end_date, eb.start_date) > 7
       THEN 'Critical' ELSE 'Warning' END,
  COALESCE(eb.end_date, eb.start_date),
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
WHERE eb.status = 'Completed'
  AND eb.invoice_id IS NULL
  AND COALESCE(eb.end_date, eb.start_date) < CURRENT_DATE

UNION ALL

SELECT
  'overdue-' || eb.id,
  eb.property_id,
  'InvoiceOverdue',
  eb.id,
  eb.event_name,
  format('Invoice %s for %s is %s day(s) overdue (%s outstanding)',
         inv.invoice_number, eb.event_name,
         CURRENT_DATE - inv.due_date,
         to_char(eb.balance_due, 'FM999,999,990.00')),
  'Critical',
  inv.due_date,
  eb.updated_at,
  eb.tenant_id
FROM public.event_bookings eb
JOIN public.invoice_documents inv ON inv.id = eb.invoice_id
WHERE eb.balance_due > 0
  AND inv.due_date IS NOT NULL
  AND inv.due_date < CURRENT_DATE
  AND NOT inv.is_voided

UNION ALL

SELECT
  'overdue-int-' || inv.id,
  eb.property_id,
  'InvoiceOverdue',
  eb.id,
  eb.event_name,
  format('Interim invoice %s for %s is %s day(s) overdue (%s)',
         inv.invoice_number, eb.event_name,
         CURRENT_DATE - inv.due_date,
         to_char(inv.total - inv.amount_paid, 'FM999,999,990.00')),
  'Critical',
  inv.due_date,
  eb.updated_at,
  eb.tenant_id
FROM public.invoice_documents inv
JOIN public.event_bookings eb ON eb.id = inv.event_id
WHERE inv.invoice_type = 'Interim'
  AND inv.status <> 'Paid'
  AND inv.due_date IS NOT NULL
  AND inv.due_date < CURRENT_DATE
  AND NOT inv.is_voided

UNION ALL

SELECT DISTINCT
  'venue-conflict-' || LEAST(a.id, b2.id) || '-' || GREATEST(a.id, b2.id),
  a.property_id,
  'VenueConflict',
  a.id,
  a.event_name,
  format('%s and %s are both holding a venue on overlapping dates',
         a.event_name, b2.event_name),
  'Critical',
  a.start_date,
  a.updated_at,
  a.tenant_id
FROM public.event_bookings a
JOIN public.event_bookings b2
  ON b2.id <> a.id
 AND b2.venue_ids && a.venue_ids
 AND b2.status IN ('Confirmed','Planning','InProgress')
 AND daterange(b2.start_date, COALESCE(b2.end_date, b2.start_date), '[]')
     && daterange(a.start_date, COALESCE(a.end_date, a.start_date), '[]')
WHERE a.status IN ('Confirmed','Planning','InProgress')
  AND COALESCE(a.end_date, a.start_date) >= CURRENT_DATE;

GRANT SELECT ON public.event_alerts TO authenticated;

-- 12. event_billing_summary
CREATE OR REPLACE VIEW public.event_billing_summary AS
SELECT
  eb.id                         AS event_id,
  eb.property_id,
  eb.event_code,
  eb.event_name,
  eb.event_type,
  eb.client_name,
  eb.corporate_account_id,
  ca.company_name               AS corporate_account_name,
  eb.start_date,
  eb.end_date,
  eb.status,
  eb.billing_mode,
  eb.billing_status,
  eb.expected_attendance,
  eb.actual_attendance,
  eb.currency,
  eb.charges_subtotal,
  eb.discount_total,
  eb.service_charge_total,
  eb.tax_total,
  eb.grand_total,
  eb.deposit_required,
  eb.deposit_paid_amount,
  GREATEST(eb.deposit_required - eb.deposit_paid_amount, 0) AS deposit_outstanding,
  eb.deposit_required > 0 AND eb.deposit_paid_amount >= eb.deposit_required AS deposit_settled,
  eb.paid_total,
  eb.balance_due,
  eb.quoted_amount,
  eb.actual_revenue,
  eb.actual_revenue - eb.quoted_amount AS revenue_variance,
  eb.folio_id,
  eb.invoice_id,
  inv.invoice_number,
  inv.due_date                  AS invoice_due_date,
  inv.status                    AS invoice_status,
  f.status                      AS folio_status,
  (SELECT count(*) FROM public.event_charges c
    WHERE c.event_id = eb.id AND NOT c.is_voided)                       AS charge_line_count,
  (SELECT count(*) FROM public.event_charges c
    WHERE c.event_id = eb.id AND NOT c.is_voided AND c.folio_line_id IS NULL) AS unposted_line_count,
  eb.tenant_id
FROM public.event_bookings eb
LEFT JOIN public.corporate_accounts ca ON ca.id = eb.corporate_account_id
LEFT JOIN public.invoice_documents  inv ON inv.id = eb.invoice_id
LEFT JOIN public.folios             f   ON f.id  = eb.folio_id;

-- 13. event_budget_variance
CREATE OR REPLACE VIEW public.event_budget_variance AS
SELECT
  eb.id                                              AS event_id,
  eb.property_id,
  eb.event_name,
  b.category,
  SUM(b.budgeted_amount)                             AS budgeted,
  COALESCE(act.actual, 0)                            AS actual,
  SUM(b.budgeted_amount) - COALESCE(act.actual, 0)   AS variance,
  eb.tenant_id
FROM public.event_bookings eb
JOIN public.event_budgets b ON b.event_id = eb.id
LEFT JOIN (
  SELECT event_id, charge_type, SUM(total_amount) AS actual
  FROM public.event_charges
  WHERE NOT is_voided
  GROUP BY event_id, charge_type
) act ON act.event_id = eb.id AND act.charge_type = b.category
GROUP BY eb.id, eb.property_id, eb.event_name, b.category, act.actual, eb.tenant_id;

-- 14. event_department_readiness
CREATE OR REPLACE VIEW public.event_department_readiness AS
SELECT
  eb.id                                                     AS event_id,
  eb.property_id,
  eb.event_name,
  eb.start_date,
  s.department,
  count(*)                                                  AS total_tasks,
  count(*) FILTER (
    WHERE s.status = 'Completed'
       OR (s.status <> 'Cancelled' AND s.end_time < now())
  )                                                         AS elapsed_tasks,
  CASE
    WHEN count(*) FILTER (
      WHERE s.status = 'Completed'
         OR (s.status <> 'Cancelled' AND s.end_time < now())
    ) = count(*)                                                THEN 'Ready'
    WHEN count(*) FILTER (
      WHERE s.status = 'InProgress'
         OR (s.status NOT IN ('Completed','Cancelled') AND s.start_time <= now())
    ) > 0                                                       THEN 'InProgress'
    ELSE 'NotStarted'
  END                                                       AS status,
  min(s.start_time)                                         AS first_task_at,
  max(s.end_time)                                           AS last_task_at,
  max(s.updated_at)                                         AS updated_at,
  eb.tenant_id
FROM public.event_bookings eb
JOIN public.banquet_schedules s ON s.event_id = eb.id
WHERE eb.status NOT IN ('Cancelled')
  AND COALESCE(s.department, '') <> ''
  AND s.status <> 'Cancelled'
GROUP BY eb.id, eb.property_id, eb.event_name, eb.start_date, s.department, eb.tenant_id;

-- 15. event_equipment_demand
CREATE OR REPLACE VIEW public.event_equipment_demand AS
SELECT
  c.id                                                        AS catalog_item_id,
  c.property_id,
  c.item_name,
  c.total_quantity,
  e.event_id,
  COALESCE(SUM(e.quantity), 0)                                AS quantity_committed,
  c.tenant_id
FROM public.banquet_equipment_catalog c
LEFT JOIN (
  SELECT eq.catalog_item_id, eq.event_id, eq.quantity
  FROM public.banquet_equipment eq
  JOIN public.event_bookings eb ON eb.id = eq.event_id
  WHERE eb.status IN ('Confirmed','Planning','InProgress')
) e ON e.catalog_item_id = c.id
WHERE c.is_active
GROUP BY c.id, c.property_id, c.item_name, c.total_quantity, e.event_id, c.tenant_id;

-- 16. event_kpis
CREATE OR REPLACE VIEW public.event_kpis AS
WITH scoped AS (
  SELECT * FROM public.event_bookings
),
beo AS (
  SELECT
    eb.property_id,
    eb.tenant_id,
    count(*)                                                       AS events_needing_beo,
    count(b.id)                                                    AS beos_present,
    count(*) FILTER (WHERE b.status IN ('Approved','Distributed','Final','Completed'))
                                                                   AS beos_ready
  FROM scoped eb
  LEFT JOIN public.banquet_beos b ON b.event_id = eb.id
  WHERE eb.status IN ('Confirmed','Planning','InProgress')
  GROUP BY eb.property_id, eb.tenant_id
),
tasks AS (
  SELECT
    eb.property_id,
    eb.tenant_id,
    count(c.id)                                       AS total_tasks,
    count(c.id) FILTER (WHERE c.is_completed)         AS completed_tasks
  FROM scoped eb
  JOIN public.banquet_checklists c ON c.event_id = eb.id
  WHERE eb.status NOT IN ('Completed','Cancelled')
  GROUP BY eb.property_id, eb.tenant_id
)
SELECT
  s.property_id,
  count(*) FILTER (WHERE CURRENT_DATE BETWEEN s.start_date
                     AND COALESCE(s.end_date, s.start_date))              AS events_today,
  count(*) FILTER (WHERE s.start_date BETWEEN CURRENT_DATE
                     AND CURRENT_DATE + 7)                                AS events_this_week,
  count(*) FILTER (WHERE date_trunc('month', s.start_date)
                       = date_trunc('month', CURRENT_DATE))               AS events_this_month,
  count(*) FILTER (WHERE s.status = 'Inquiry')                            AS inquiry_bookings,
  count(*) FILTER (WHERE s.status = 'Tentative')                          AS tentative_bookings,
  count(*) FILTER (WHERE s.status = 'Confirmed')                          AS confirmed_bookings,
  count(*) FILTER (WHERE s.status = 'Planning')                           AS planning_bookings,
  count(*) FILTER (WHERE s.status = 'InProgress')                         AS in_progress_bookings,
  count(*) FILTER (WHERE s.status = 'Completed')                          AS completed_bookings,
  count(*) FILTER (WHERE s.status = 'Cancelled')                          AS cancelled_bookings,
  COALESCE(SUM(s.grand_total)   FILTER (WHERE s.status <> 'Cancelled'), 0) AS total_revenue,
  COALESCE(SUM(s.actual_revenue) FILTER (WHERE s.status = 'Completed'), 0) AS realised_revenue,
  COALESCE(SUM(GREATEST(s.deposit_required - s.deposit_paid_amount, 0))
           FILTER (WHERE s.status NOT IN ('Completed','Cancelled')), 0)    AS pending_deposits,
  COALESCE(SUM(s.balance_due)
           FILTER (WHERE s.status <> 'Cancelled'
                     AND s.billing_status <> 'Paid'), 0)                   AS outstanding_balance,
  COALESCE(SUM(s.grand_total) FILTER (WHERE s.billing_status = 'Paid'), 0) AS collected_revenue,
  COALESCE(ROUND(AVG(s.grand_total) FILTER (
    WHERE s.status <> 'Cancelled' AND s.grand_total > 0), 2), 0)          AS average_event_value,
  COALESCE(ROUND(AVG(s.satisfaction_score) FILTER (
    WHERE s.satisfaction_score IS NOT NULL), 2), 0)                       AS average_satisfaction,
  CASE WHEN count(*) FILTER (WHERE s.status <> 'Inquiry') = 0 THEN 0
       ELSE ROUND(100.0 * count(*) FILTER (
              WHERE s.status IN ('Confirmed','Planning','InProgress','Completed'))
            / count(*) FILTER (WHERE s.status <> 'Inquiry'), 1)
  END                                                                     AS conversion_rate,
  CASE WHEN COALESCE(MAX(b.events_needing_beo), 0) = 0 THEN 100
       ELSE ROUND(100.0 * MAX(b.beos_ready) / MAX(b.events_needing_beo), 1)
  END                                                                     AS beo_completion,
  CASE WHEN COALESCE(MAX(t.total_tasks), 0) = 0 THEN 100
       ELSE ROUND(100.0 * MAX(t.completed_tasks) / MAX(t.total_tasks), 1)
  END                                                                     AS task_completion,
  s.tenant_id
FROM scoped s
LEFT JOIN beo   b ON b.property_id IS NOT DISTINCT FROM s.property_id AND b.tenant_id IS NOT DISTINCT FROM s.tenant_id
LEFT JOIN tasks t ON t.property_id IS NOT DISTINCT FROM s.property_id AND t.tenant_id IS NOT DISTINCT FROM s.tenant_id
GROUP BY s.property_id, s.tenant_id;

-- 17. folio_transactions
CREATE OR REPLACE VIEW public.folio_transactions AS
SELECT
  fl.id                                   AS transaction_id,
  fl.folio_id                             AS folio_id,
  fl.line_number                          AS transaction_number,
  fl.transaction_date                     AS transaction_date,
  fl.created_at                           AS created_at,
  'charge'                                AS transaction_type,
  fl.line_type                            AS category,
  fl.description                          AS description,
  fl.source_reference                     AS reference,
  fl.source_module                        AS department,
  fl.amount                               AS debit,
  0::numeric                              AS credit,
  fl.is_voided                            AS is_voided,
  fl.voided_at                            AS voided_at,
  fl.void_reason                          AS void_reason,
  fl.created_by                           AS posted_by,
  fl.reservation_id                       AS reservation_id,
  fl.window_id                            AS window_id,
  fl.invoice_id                           AS invoice_id,
  fl.is_routed                            AS is_routed,
  fl.routed_from_folio_id                 AS routed_from_folio_id,
  fl.tenant_id                            AS tenant_id
FROM public.folio_lines fl
UNION ALL
SELECT
  fp.id                                   AS transaction_id,
  fp.folio_id                             AS folio_id,
  row_number() OVER (PARTITION BY fp.folio_id ORDER BY fp.payment_date, fp.created_at) AS transaction_number,
  fp.payment_date                         AS transaction_date,
  fp.created_at                           AS created_at,
  CASE WHEN fp.is_refund THEN 'refund' ELSE 'payment' END AS transaction_type,
  fp.payment_method                       AS category,
  COALESCE(fp.notes, fp.payment_method)   AS description,
  fp.reference_number                     AS reference,
  'Finance'                               AS department,
  0::numeric                              AS debit,
  CASE WHEN fp.is_refund THEN -fp.amount ELSE fp.amount END AS credit,
  fp.is_voided                            AS is_voided,
  fp.voided_at                            AS voided_at,
  fp.void_reason                          AS void_reason,
  fp.created_by                           AS posted_by,
  fp.reservation_id                       AS reservation_id,
  NULL::text                              AS window_id,
  fp.invoice_id                           AS invoice_id,
  false                                   AS is_routed,
  NULL::text                              AS routed_from_folio_id,
  fp.tenant_id                            AS tenant_id
FROM public.folio_payments fp;

-- 18. guest_folio_view
CREATE OR REPLACE VIEW public.guest_folio_view AS
SELECT
  f.id AS folio_id,
  f.reservation_id,
  f.status AS folio_status,
  f.balance,
  f.total_charges,
  f.total_payments,
  f.tax_total,
  f.service_charge_total,
  f.currency,
  f.opened_at,
  fl.id AS line_id,
  fl.line_number,
  fl.transaction_date,
  fl.description,
  fl.amount,
  fl.quantity,
  fl.unit_price,
  fl.line_type,
  fl.is_voided,
  fl.source_module,
  f.tenant_id
FROM public.folios f
LEFT JOIN public.folio_lines fl ON fl.folio_id = f.id AND fl.is_voided = false
WHERE f.status IN ('Open', 'Closed');

-- 19. property_settings_inherited
CREATE OR REPLACE VIEW public.property_settings_inherited AS
SELECT
  p.id AS property_id,
  p.property_name,
  p.organization_id,
  o.org_name,
  sd.setting_key,
  COALESCE(ps.setting_value, os.setting_value, sd.default_value) AS setting_value,
  COALESCE(ps.setting_type, os.setting_type, sd.setting_type) AS setting_type,
  CASE
    WHEN ps.setting_value IS NOT NULL THEN 'property'
    WHEN os.setting_value IS NOT NULL THEN 'organization'
    ELSE 'default'
  END AS source,
  sd.description,
  p.tenant_id
FROM public.properties p
JOIN public.organizations o ON p.organization_id = o.id
CROSS JOIN public.setting_definitions sd
LEFT JOIN public.property_settings ps ON ps.property_id = p.id AND ps.setting_key = sd.setting_key AND ps.is_active = TRUE
LEFT JOIN public.organization_settings os ON os.organization_id = o.id AND os.setting_key = sd.setting_key AND os.is_active = TRUE
WHERE p.is_active = TRUE;

-- 20. user_property_access
CREATE OR REPLACE VIEW public.user_property_access AS
SELECT
  ou.user_id,
  ou.organization_id,
  CASE
    WHEN ou.is_global THEN p.id
    ELSE pu.property_id
  END AS property_id,
  CASE
    WHEN ou.is_global THEN ou.role
    ELSE pu.role
  END AS role,
  CASE
    WHEN ou.is_global THEN TRUE
    ELSE pu.is_active
  END AS is_active,
  COALESCE(p.tenant_id, ou.tenant_id, pu.tenant_id) AS tenant_id
FROM public.organization_users ou
CROSS JOIN public.properties p
LEFT JOIN public.property_users pu ON pu.user_id = ou.user_id AND pu.property_id = p.id
WHERE ou.organization_id = p.organization_id
  AND (ou.is_global OR pu.property_id IS NOT NULL);

-- 21. rms_competitor_comparison
CREATE OR REPLACE VIEW public.rms_competitor_comparison AS
SELECT
  DATE(cr.date) AS date,
  rt.name AS room_type_name,
  c.name AS competitor_name,
  cr.rate AS competitor_rate,
  ph.effective_rate AS our_rate,
  CASE WHEN ph.effective_rate > 0
       THEN ((cr.rate - ph.effective_rate) / ph.effective_rate) * 100
       ELSE 0 END AS rate_difference_percent,
  COALESCE(cr.tenant_id, c.tenant_id) AS tenant_id
FROM public.competitor_rates cr
JOIN public.competitors c ON cr.competitor_id = c.id
JOIN public.room_types rt ON cr.room_type_id = rt.id
LEFT JOIN public.pricing_history ph ON ph.room_type_id = cr.room_type_id AND ph.date = cr.date
WHERE c.active = true;

-- 22. rms_forecast_accuracy_summary
CREATE OR REPLACE VIEW public.rms_forecast_accuracy_summary AS
SELECT
  DATE(df.target_date) AS target_date,
  rt.name AS room_type_name,
  AVG(df.forecast_occupancy) AS avg_forecast_occupancy,
  AVG(fa.actual_occupancy) AS avg_actual_occupancy,
  AVG(ABS(fa.error_percent)) AS avg_absolute_error_percent,
  COUNT(*) AS forecast_count,
  df.tenant_id
FROM public.demand_forecasts df
JOIN public.room_types rt ON df.room_type_id = rt.id
LEFT JOIN public.forecast_accuracy fa ON fa.forecast_id = df.id
GROUP BY df.target_date, rt.name, df.tenant_id
ORDER BY df.target_date DESC;

-- 23. rms_pricing_performance
CREATE OR REPLACE VIEW public.rms_pricing_performance AS
SELECT
  ph.room_type_id,
  rt.name AS room_type_name,
  ph.date,
  ph.base_rate,
  ph.effective_rate,
  ph.occupancy_rate,
  ph.demand_score,
  ph.competitor_avg_rate,
  CASE WHEN ph.competitor_avg_rate > 0
       THEN ((ph.effective_rate - ph.competitor_avg_rate) / ph.competitor_avg_rate) * 100
       ELSE 0 END AS rate_vs_competitor_percent,
  ph.tenant_id
FROM public.pricing_history ph
JOIN public.room_types rt ON ph.room_type_id = rt.id;

-- 24. rooms_with_type_name (explicit columns preserve exact order + append tenant_id)
CREATE OR REPLACE VIEW public.rooms_with_type_name AS
SELECT
  r.id,
  r.number,
  r.type,
  r.floor,
  r.status,
  r.rate,
  r.features,
  r.room_type_id,
  rt.name AS type_name,
  rt.description AS type_description,
  rt.base_price AS type_base_price,
  rt.max_occupancy AS type_max_occupancy,
  rt.bed_configuration AS type_bed_configuration,
  rt.room_size_sqft AS type_room_size_sqft,
  rt.amenities AS type_amenities,
  rt.image_url_1 AS type_image_url_1,
  rt.image_url_2 AS type_image_url_2,
  rt.image_url_3 AS type_image_url_3,
  rt.is_active AS type_is_active,
  rt.display_order AS type_display_order,
  r.tenant_id
FROM public.rooms r
JOIN public.room_types rt ON r.room_type_id = rt.id;

-- 25. sync_health_summary
CREATE OR REPLACE VIEW public.sync_health_summary AS
SELECT
  q.outlet_id,
  o.name AS outlet_name,
  o.outlet_type,
  COUNT(*) FILTER (WHERE q.sync_status = 'pending') AS total_pending,
  COUNT(*) FILTER (WHERE q.sync_status = 'failed') AS total_failed,
  COUNT(*) FILTER (WHERE q.sync_status = 'conflict') AS total_conflicts,
  COUNT(*) AS total_operations,
  CASE
    WHEN COUNT(*) FILTER (WHERE q.sync_status = 'pending') > 0 THEN 'offline'
    WHEN COUNT(*) FILTER (WHERE q.sync_status = 'failed') > 0 THEN 'error'
    WHEN COUNT(*) FILTER (WHERE q.sync_status = 'conflict') > 0 THEN 'conflict'
    ELSE 'healthy'
  END AS health_status,
  MAX(q.client_created_at) AS last_activity,
  MAX(q.synced_at) AS last_sync,
  COALESCE(q.tenant_id, o.tenant_id) AS tenant_id
FROM public.pos_sync_queue q
LEFT JOIN public.pos_outlets o ON o.id = q.outlet_id
GROUP BY q.outlet_id, o.name, o.outlet_type, COALESCE(q.tenant_id, o.tenant_id);

-- 26. unified_sync_status
CREATE OR REPLACE VIEW public.unified_sync_status AS
SELECT
  q.outlet_id,
  o.name AS outlet_name,
  o.outlet_type,
  q.operation_type,
  COUNT(*) FILTER (WHERE q.sync_status = 'pending') AS pending_count,
  COUNT(*) FILTER (WHERE q.sync_status = 'synced') AS synced_count,
  COUNT(*) FILTER (WHERE q.sync_status = 'failed') AS failed_count,
  COUNT(*) FILTER (WHERE q.sync_status = 'conflict') AS conflict_count,
  COUNT(*) AS total_count,
  MAX(q.client_created_at) AS last_queued_at,
  MAX(q.synced_at) AS last_synced_at,
  MAX(q.updated_at) AS last_updated_at,
  COALESCE(q.tenant_id, o.tenant_id) AS tenant_id
FROM public.pos_sync_queue q
LEFT JOIN public.pos_outlets o ON o.id = q.outlet_id
GROUP BY q.outlet_id, o.name, o.outlet_type, q.operation_type, COALESCE(q.tenant_id, o.tenant_id);

-- 27. unified_inventory_items
CREATE OR REPLACE VIEW public.unified_inventory_items AS
SELECT
  i.id::text AS item_id,
  i.name,
  i.category,
  i.unit_of_measure AS unit,
  i.current_cost AS avg_cost,
  i.par_level AS reorder_level,
  i.reorder_point AS min_stock_level,
  i.is_active,
  i.pos_outlet_id,
  'core' AS source_table,
  NULL::text AS item_type,
  NULL::numeric AS available_qty,
  NULL::numeric AS reserved_qty,
  i.created_at,
  i.updated_at,
  i.tenant_id
FROM public.ingredients i
WHERE i.is_active = true

UNION ALL

SELECT
  k.id::text AS item_id,
  k.name,
  k.category,
  k.unit,
  k.avg_cost,
  k.reorder_level,
  k.min_stock_level,
  k.is_active,
  k.outlet_id AS pos_outlet_id,
  'kitchen' AS source_table,
  k.item_type,
  k.available_qty,
  k.reserved_qty,
  k.created_at,
  k.updated_at,
  k.tenant_id
FROM public.kitchen_inventory_items k
WHERE k.is_deleted = false

UNION ALL

SELECT
  b.id::text AS item_id,
  b.name,
  b.category,
  b.unit,
  b.avg_cost,
  b.reorder_level,
  b.min_stock_level,
  b.is_active,
  b.outlet_id AS pos_outlet_id,
  'bar' AS source_table,
  b.item_type,
  b.available_qty,
  b.reserved_qty,
  b.created_at,
  b.updated_at,
  b.tenant_id
FROM public.bar_inventory_items b
WHERE b.is_deleted = false;

-- 28. unified_products (must precede unified_product_summary)
CREATE OR REPLACE VIEW public.unified_products AS
SELECT
  pmi.id::text AS product_id,
  pmi.name,
  pmi.description,
  pmi.selling_price,
  pmi.cost_price,
  pmi.outlet_id::text AS pos_outlet_id,
  'pos_menu' AS source_table,
  pmi.item_type,
  pmi.is_active,
  pmi.is_available,
  pmi.prep_required,
  pmi.prep_station_id::text AS prep_station_id,
  pmi.recipe_id::text AS recipe_id,
  pmi.sku,
  pmi.barcode,
  pmi.category_id::text AS category_id,
  NULL::text AS category_name,
  NULL::text AS recipe_code,
  NULL::numeric AS yield_qty,
  NULL::text AS yield_unit,
  NULL::numeric AS cost_per_portion,
  NULL::numeric AS food_cost_percent,
  NULL::integer AS prep_time_minutes,
  pmi.created_at,
  pmi.updated_at,
  pmi.tenant_id
FROM public.pos_menu_items pmi

UNION ALL

SELECT
  mi.id::text AS product_id,
  mi.name,
  NULL::text AS description,
  mi.selling_price,
  NULL::numeric AS cost_price,
  NULL::text AS pos_outlet_id,
  'legacy_menu' AS source_table,
  NULL::text AS item_type,
  mi.is_active,
  mi.is_active AS is_available,
  false AS prep_required,
  NULL::text AS prep_station_id,
  NULL::text AS recipe_id,
  NULL::text AS sku,
  NULL::text AS barcode,
  NULL::text AS category_id,
  mi.category AS category_name,
  NULL::text AS recipe_code,
  NULL::numeric AS yield_qty,
  NULL::text AS yield_unit,
  NULL::numeric AS cost_per_portion,
  NULL::numeric AS food_cost_percent,
  NULL::integer AS prep_time_minutes,
  mi.created_at,
  mi.updated_at,
  mi.tenant_id
FROM public.menu_items mi

UNION ALL

SELECT
  kr.id::text AS product_id,
  kr.name,
  kr.notes AS description,
  kr.selling_price,
  kr.total_cost AS cost_price,
  kr.outlet_id::text AS pos_outlet_id,
  'kitchen_recipe' AS source_table,
  kr.recipe_type AS item_type,
  (kr.status = 'active') AS is_active,
  (kr.status = 'active') AS is_available,
  false AS prep_required,
  NULL::text AS prep_station_id,
  NULL::text AS recipe_id,
  kr.recipe_code AS sku,
  NULL::text AS barcode,
  NULL::text AS category_id,
  kr.category AS category_name,
  kr.recipe_code,
  kr.yield_qty,
  kr.yield_unit,
  kr.cost_per_portion,
  kr.food_cost_percent,
  kr.prep_time_minutes,
  kr.created_at,
  kr.updated_at,
  kr.tenant_id
FROM public.kitchen_recipes kr
WHERE kr.is_deleted = false

UNION ALL

SELECT
  br.id::text AS product_id,
  br.name,
  br.notes AS description,
  br.selling_price,
  br.total_cost AS cost_price,
  br.outlet_id::text AS pos_outlet_id,
  'bar_recipe' AS source_table,
  br.recipe_type AS item_type,
  (br.status = 'active') AS is_active,
  (br.status = 'active') AS is_available,
  false AS prep_required,
  NULL::text AS prep_station_id,
  NULL::text AS recipe_id,
  br.recipe_code AS sku,
  NULL::text AS barcode,
  NULL::text AS category_id,
  br.category AS category_name,
  br.recipe_code,
  br.yield_qty,
  br.yield_unit,
  br.cost_per_portion,
  br.pour_cost_percent AS food_cost_percent,
  br.prep_time_minutes,
  br.created_at,
  br.updated_at,
  br.tenant_id
FROM public.bar_recipes br
WHERE br.is_deleted = false;

-- 29. unified_product_summary (depends on unified_products)
CREATE OR REPLACE VIEW public.unified_product_summary AS
SELECT
  pos_outlet_id,
  source_table,
  COUNT(*) AS total_products,
  COUNT(*) FILTER (WHERE is_active = true) AS active_products,
  AVG(selling_price) AS avg_selling_price,
  AVG(cost_price) AS avg_cost_price,
  COUNT(*) FILTER (WHERE prep_required = true) AS prep_required_count,
  COUNT(*) FILTER (WHERE prep_station_id IS NOT NULL) AS station_linked_count,
  tenant_id
FROM public.unified_products
GROUP BY pos_outlet_id, source_table, tenant_id;

-- 30. unified_storage_locations
CREATE OR REPLACE VIEW public.unified_storage_locations AS
SELECT
  s.id::text AS location_id,
  s.name,
  s.type,
  NULL::numeric AS temperature_min,
  NULL::numeric AS temperature_max,
  s.is_active,
  s.pos_outlet_id,
  'core' AS source_table,
  s.created_at,
  s.updated_at,
  s.tenant_id
FROM public.stock_locations s
WHERE s.is_active = true

UNION ALL

SELECT
  k.id::text AS location_id,
  k.name,
  k.type,
  k.temperature_min,
  k.temperature_max,
  k.is_active,
  k.outlet_id AS pos_outlet_id,
  'kitchen' AS source_table,
  k.created_at,
  k.updated_at,
  k.tenant_id
FROM public.kitchen_storage_locations k
WHERE k.is_active = true

UNION ALL

SELECT
  b.id::text AS location_id,
  b.name,
  b.type,
  b.temperature_min,
  b.temperature_max,
  b.is_active,
  b.outlet_id AS pos_outlet_id,
  'bar' AS source_table,
  b.created_at,
  b.updated_at,
  b.tenant_id
FROM public.bar_storage_locations b
WHERE b.is_active = true;

-- 31. unified_transfer_history
CREATE OR REPLACE VIEW public.unified_transfer_history AS
SELECT
  ot.id::text AS transfer_id,
  ot.transfer_number,
  ot.transfer_type,
  ot.from_outlet_id,
  ot.to_outlet_id,
  ot.item_source,
  ot.item_id,
  ot.item_name,
  ot.quantity,
  ot.unit,
  ot.unit_cost,
  ot.total_cost,
  ot.status,
  ot.priority,
  ot.requested_by,
  ot.approved_by,
  ot.approved_at,
  ot.received_by,
  ot.received_at,
  ot.notes,
  ot.created_at,
  'unified' AS source_table,
  ot.tenant_id
FROM public.outlet_transfers ot

UNION ALL

SELECT
  kt.id::text AS transfer_id,
  kt.transfer_number,
  kt.transfer_type,
  NULL::UUID AS from_outlet_id,
  NULL::UUID AS to_outlet_id,
  'kitchen' AS item_source,
  kt.inventory_item_id::text AS item_id,
  COALESCE(ki.name, 'Unknown') AS item_name,
  kt.quantity,
  kt.unit,
  0::NUMERIC AS unit_cost,
  0::NUMERIC AS total_cost,
  kt.status,
  'normal'::TEXT AS priority,
  NULL::TEXT AS requested_by,
  kt.approved_by,
  kt.approved_at,
  kt.performed_by AS received_by,
  NULL::TIMESTAMPTZ AS received_at,
  kt.notes,
  kt.created_at,
  'kitchen' AS source_table,
  COALESCE(kt.tenant_id, ki.tenant_id) AS tenant_id
FROM public.kitchen_transfers kt
LEFT JOIN public.kitchen_inventory_items ki ON ki.id = kt.inventory_item_id
WHERE kt.is_deleted = false

UNION ALL

SELECT
  bt.id::text AS transfer_id,
  bt.transfer_number,
  bt.transfer_type,
  NULL::UUID AS from_outlet_id,
  NULL::UUID AS to_outlet_id,
  'bar' AS item_source,
  bt.inventory_item_id::text AS item_id,
  COALESCE(bi.name, 'Unknown') AS item_name,
  bt.quantity,
  bt.unit,
  0::NUMERIC AS unit_cost,
  0::NUMERIC AS total_cost,
  bt.status,
  'normal'::TEXT AS priority,
  NULL::TEXT AS requested_by,
  bt.approved_by,
  bt.approved_at,
  bt.performed_by AS received_by,
  NULL::TIMESTAMPTZ AS received_at,
  bt.notes,
  bt.created_at,
  'bar' AS source_table,
  COALESCE(bt.tenant_id, bi.tenant_id) AS tenant_id
FROM public.bar_transfers bt
LEFT JOIN public.bar_inventory_items bi ON bi.id = bt.inventory_item_id
WHERE bt.is_deleted = false;

-- 32. v_sales_kpi_summary
CREATE OR REPLACE VIEW public.v_sales_kpi_summary AS
SELECT
  p.property_id,
  COALESCE(p.property_name, p.property_id::text) AS property_name,
  (SELECT count(*) FROM public.sales_leads WHERE property_id = p.property_id) AS total_leads,
  (SELECT count(*) FROM public.sales_leads WHERE property_id = p.property_id AND stage NOT IN ('Won', 'Lost')) AS open_opportunities,
  (SELECT count(*) FROM public.sales_leads WHERE property_id = p.property_id AND stage = 'Won') AS won_leads,
  (SELECT COALESCE(sum(opportunity_value), 0) FROM public.sales_leads WHERE property_id = p.property_id) AS pipeline_value,
  (SELECT count(*) FROM public.sales_contracts WHERE property_id = p.property_id AND status = 'Active') AS active_contracts,
  (SELECT COALESCE(sum(total_value), 0) FROM public.sales_contracts WHERE property_id = p.property_id AND status = 'Active') AS active_contract_value,
  (SELECT count(*) FROM public.corporate_accounts WHERE property_id = p.property_id) AS corporate_accounts,
  (SELECT count(*) FROM public.sales_campaigns WHERE property_id = p.property_id) AS active_campaigns,
  p.tenant_id
FROM (
  SELECT DISTINCT property_id, tenant_id, NULL::text AS property_name FROM public.sales_leads
  UNION
  SELECT DISTINCT property_id, tenant_id, NULL::text FROM public.sales_contracts
  UNION
  SELECT DISTINCT property_id, tenant_id, NULL::text FROM public.corporate_accounts
  UNION
  SELECT DISTINCT property_id, tenant_id, NULL::text FROM public.sales_campaigns
) p
WHERE p.property_id IS NOT NULL;

-- 33. v_uinv_expiry_alerts
CREATE OR REPLACE VIEW public.v_uinv_expiry_alerts AS
SELECT
  b.id AS batch_id,
  'batch' AS source,
  b.item_id,
  i.item_name,
  i.property_id,
  b.store_id,
  b.batch_number,
  b.expiry_date,
  b.quantity,
  b.unit_cost,
  b.status,
  CASE
    WHEN b.expiry_date < CURRENT_DATE THEN 'Expired'
    WHEN b.expiry_date <= CURRENT_DATE + INTERVAL '7 days' THEN '7 Days'
    WHEN b.expiry_date <= CURRENT_DATE + INTERVAL '14 days' THEN '14 Days'
    WHEN b.expiry_date <= CURRENT_DATE + INTERVAL '30 days' THEN '30 Days'
    WHEN b.expiry_date <= CURRENT_DATE + INTERVAL '60 days' THEN '60 Days'
    WHEN b.expiry_date <= CURRENT_DATE + INTERVAL '90 days' THEN '90 Days'
    ELSE 'OK'
  END AS alert_bucket,
  COALESCE(i.tenant_id, b.tenant_id) AS tenant_id
FROM public.uinv_batches b
JOIN public.uinv_items i ON i.id = b.item_id
WHERE b.expiry_date IS NOT NULL
UNION ALL
SELECT
  l.id AS batch_id,
  'lot' AS source,
  l.item_id,
  i.item_name,
  l.property_id,
  l.store_id,
  l.lot_number AS batch_number,
  l.expiry_date,
  l.quantity,
  l.unit_cost,
  l.status,
  CASE
    WHEN l.expiry_date < CURRENT_DATE THEN 'Expired'
    WHEN l.expiry_date <= CURRENT_DATE + INTERVAL '7 days' THEN '7 Days'
    WHEN l.expiry_date <= CURRENT_DATE + INTERVAL '14 days' THEN '14 Days'
    WHEN l.expiry_date <= CURRENT_DATE + INTERVAL '30 days' THEN '30 Days'
    WHEN l.expiry_date <= CURRENT_DATE + INTERVAL '60 days' THEN '60 Days'
    WHEN l.expiry_date <= CURRENT_DATE + INTERVAL '90 days' THEN '90 Days'
    ELSE 'OK'
  END AS alert_bucket,
  COALESCE(i.tenant_id, l.tenant_id) AS tenant_id
FROM public.uinv_lots l
JOIN public.uinv_items i ON i.id = l.item_id
WHERE l.expiry_date IS NOT NULL;

-- 34. waste_summary
CREATE OR REPLACE VIEW public.waste_summary AS
SELECT
  w.ingredient_id,
  i.name AS ingredient_name,
  i.category,
  COUNT(*) AS waste_count,
  SUM(w.quantity) AS total_wasted,
  SUM(w.cost_value) AS total_cost_wasted,
  AVG(w.quantity) AS avg_waste_per_event,
  COALESCE(w.tenant_id, i.tenant_id) AS tenant_id
FROM public.wastage_logs w
LEFT JOIN public.ingredients i ON w.ingredient_id = i.id
GROUP BY w.ingredient_id, i.name, i.category, COALESCE(w.tenant_id, i.tenant_id)
ORDER BY total_cost_wasted DESC;
