-- =============================================================================
-- Migration 714: Complete tenant deletion & parent-child tenant_id backstop
-- =============================================================================
-- Fixes gaps where tenant deletion could leave orphaned data behind or fail on
-- FK constraints (e.g. rooms_room_type_id_fkey ON DELETE RESTRICT):
--   1. Backfills NULL tenant_id rows on property/outlet-keyed tables and
--      attaches trg_set_tenant_id to property-keyed tables that lacked it.
--   2. Updates purge_tenant_data(uuid) to:
--        - Backfill tenant_id = p_tenant_id on any child rows whose parent
--          belongs to p_tenant_id (properties, outlets, rooms, room_types,
--          folios, reservations, journal_entries, organizations, roles,
--          scheduled_jobs*, guests) BEFORE deleting, so the topological
--          multi-pass / replica sweep deletes children before parents cleanly
--        - Clean user_sessions (by tenant_id or active_tenant_id) & guest_sessions
--        - Sweep all public base tables with a tenant_id column
--        - Remove trigger-generated permission_versions rows after role deletes
--   3. Adds delete_tenant_completely(uuid) used by DELETE /api/admin/tenants/:id:
--        - Runs purge_tenant_data(uuid)
--        - Deletes tenant_user_assignments and user_sessions for the tenant
--        - Deletes system_users (and mfa_secrets, user_roles, user_role_assignments,
--          organization_users, property_users, password_reset_requests, audit_events)
--          for users that belong ONLY to this tenant (preserving super-admins
--          and multi-tenant users, whose tenant_id is reassigned or cleared)
--        - Deletes the tenants row itself
-- =============================================================================

-- 1. Backfill any NULL tenant_id rows on property/outlet-keyed tables
DO $$
DECLARE
  t text;
  prop_tables text[] := ARRAY[
    'room_types', 'banquet_venues', 'transport_config_items', 'payroll_runs',
    'sales_opportunities', 'spa_treatments', 'rms_promotions',
    'rms_daily_rate_overrides', 'public_testimonials', 'usali_chart_of_accounts',
    'rooms'
  ];
  outlet_tables text[] := ARRAY[
    'fb_table_reservations', 'fb_room_service_orders', 'fb_room_service_menu_items'
  ];
BEGIN
  FOREACH t IN ARRAY prop_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'property_id' AND data_type = 'uuid'
    ) THEN
      EXECUTE format(
        'UPDATE public.%I c SET tenant_id = p.tenant_id
         FROM public.properties p
         WHERE c.property_id = p.id AND c.tenant_id IS NULL AND p.tenant_id IS NOT NULL',
        t
      );

      IF EXISTS (
        SELECT 1 FROM pg_proc pr
        JOIN pg_namespace n ON n.oid = pr.pronamespace
        WHERE n.nspname = 'public' AND pr.proname = 'set_tenant_id_from_property'
      ) THEN
        EXECUTE format('DROP TRIGGER IF EXISTS trg_set_tenant_id ON public.%I', t);
        EXECUTE format(
          'CREATE TRIGGER trg_set_tenant_id
             BEFORE INSERT OR UPDATE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id_from_property()',
          t
        );
      END IF;
    END IF;
  END LOOP;

  FOREACH t IN ARRAY outlet_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'outlet_id'
    ) THEN
      EXECUTE format(
        'UPDATE public.%I c SET tenant_id = o.tenant_id
         FROM public.outlets o
         WHERE c.outlet_id::text = o.id::text AND c.tenant_id IS NULL AND o.tenant_id IS NOT NULL',
        t
      );
    END IF;
  END LOOP;
END $$;

-- 2. Upgrade purge_tenant_data(uuid) — clears all tenant business/operational data
--    while keeping tenant_user_assignments & shared user accounts intact (also used
--    by DELETE /api/admin/tenants/:tenantId/data before re-import).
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
  v_prop_tables text[] := ARRAY[
    'room_types', 'banquet_venues', 'transport_config_items', 'payroll_runs',
    'sales_opportunities', 'spa_treatments', 'rms_promotions',
    'rms_daily_rate_overrides', 'public_testimonials', 'usali_chart_of_accounts',
    'rooms'
  ];
  v_outlet_tables text[] := ARRAY[
    'fb_table_reservations', 'fb_room_service_orders', 'fb_room_service_menu_items'
  ];
  v_room_type_child_tables text[] := ARRAY[
    'rooms', 'reservations', 'rate_parity_monitor',
    'competitor_rates', 'demand_forecasts', 'pricing_history'
  ];
BEGIN
  -- 2a. Stamp tenant_id on any child rows whose parent belongs to p_tenant_id
  --     but whose own tenant_id is NULL, so the topological sweep below deletes
  --     all children before parents without hitting ON DELETE RESTRICT errors.
  --     Every ID join casts ::text so mixed uuid/text columns never fail.
  FOREACH t IN ARRAY v_prop_tables LOOP
    BEGIN
      EXECUTE format(
        'UPDATE public.%I SET tenant_id = $1
         WHERE tenant_id IS NULL
           AND property_id::text IN (SELECT id::text FROM public.properties WHERE tenant_id = $1)',
        t
      ) USING p_tenant_id;
    EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
    END;
  END LOOP;

  FOREACH t IN ARRAY v_outlet_tables LOOP
    BEGIN
      EXECUTE format(
        'UPDATE public.%I SET tenant_id = $1
         WHERE tenant_id IS NULL
           AND outlet_id::text IN (SELECT id::text FROM public.outlets WHERE tenant_id = $1)',
        t
      ) USING p_tenant_id;
    EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
    END;
  END LOOP;

  FOREACH t IN ARRAY v_room_type_child_tables LOOP
    BEGIN
      EXECUTE format(
        'UPDATE public.%I SET tenant_id = $1
         WHERE tenant_id IS NULL
           AND room_type_id::text IN (SELECT id::text FROM public.room_types WHERE tenant_id = $1)',
        t
      ) USING p_tenant_id;
    EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
    END;
  END LOOP;

  BEGIN
    UPDATE public.channel_room_mapping SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL
      AND (our_room_type_id::text IN (SELECT id::text FROM public.room_types WHERE tenant_id = p_tenant_id)
           OR property_id::text IN (SELECT id::text FROM public.properties WHERE tenant_id = p_tenant_id));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.guest_sessions SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND guest_id::text IN (SELECT id::text FROM public.guests WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.user_sessions SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND active_tenant_id = p_tenant_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.property_users SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND property_id::text IN (SELECT id::text FROM public.properties WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.organization_users SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND organization_id::text IN (SELECT id::text FROM public.organizations WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.folio_lines SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL
      AND (folio_id::text IN (SELECT id::text FROM public.folios WHERE tenant_id = p_tenant_id)
           OR reservation_id::text IN (SELECT id::text FROM public.reservations WHERE tenant_id = p_tenant_id));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.folio_payments SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL
      AND (folio_id::text IN (SELECT id::text FROM public.folios WHERE tenant_id = p_tenant_id)
           OR reservation_id::text IN (SELECT id::text FROM public.reservations WHERE tenant_id = p_tenant_id));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.journal_lines SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL
      AND (journal_entry_id::text IN (SELECT id::text FROM public.journal_entries WHERE tenant_id = p_tenant_id)
           OR property_id::text IN (SELECT id::text FROM public.properties WHERE tenant_id = p_tenant_id));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.role_permissions SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND role_id::text IN (SELECT id::text FROM public.roles WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.user_role_assignments SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL
      AND (property_id::text IN (SELECT id::text FROM public.properties WHERE tenant_id = p_tenant_id)
           OR organization_id::text IN (SELECT id::text FROM public.organizations WHERE tenant_id = p_tenant_id)
           OR role_id::text IN (SELECT id::text FROM public.roles WHERE tenant_id = p_tenant_id));
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.job_runs SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND job_id::text IN (SELECT id::text FROM public.scheduled_jobs WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.job_runs_enhanced SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND job_id::text IN (SELECT id::text FROM public.scheduled_jobs_enhanced WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.job_execution_queue SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND job_id::text IN (SELECT id::text FROM public.scheduled_jobs_enhanced WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    UPDATE public.job_dependencies SET tenant_id = p_tenant_id
    WHERE tenant_id IS NULL AND job_id::text IN (SELECT id::text FROM public.scheduled_jobs_enhanced WHERE tenant_id = p_tenant_id);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  BEGIN
    DELETE FROM public.global_settings
    WHERE tenant_id = p_tenant_id AND id <> 'main';
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;

  -- Keep shared user-identity pointers from blocking deletes when sweeping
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

  -- 2b. Sweep every remaining public table with a tenant_id column
  SELECT COALESCE(array_agg(c.relname::text ORDER BY c.relname), ARRAY[]::text[])
  INTO v_tables
  FROM information_schema.columns col
  JOIN pg_catalog.pg_namespace n ON n.nspname = col.table_schema
  JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = col.table_name
  WHERE col.table_schema = 'public'
    AND col.column_name = 'tenant_id'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relname NOT IN (
      'tenants', 'global_settings', 'tenant_user_assignments',
      'system_users', 'mfa_secrets', 'user_roles'
    );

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

  -- 2c. Final sweep on permission_versions in case log_permission_change() fired during role/permission deletes
  BEGIN
    DELETE FROM public.permission_versions WHERE tenant_id = p_tenant_id;
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_tenant_data(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_tenant_data(uuid) TO service_role;

-- 3. Complete tenant deletion for super-user DELETE /api/admin/tenants/:tenantId:
--    purges all tenant data, removes exclusive users & sessions, preserves
--    super-admins and multi-tenant users, and deletes the tenant record itself.
CREATE OR REPLACE FUNCTION public.delete_tenant_completely(p_tenant_id uuid)
RETURNS TABLE(deleted_user_ids text[], deleted_auth_user_ids text[])
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_candidate_user_ids text[];
  v_exclusive_user_ids text[];
  v_exclusive_auth_ids text[];
BEGIN
  -- Capture all users associated with this tenant before purging rows
  SELECT COALESCE(array_agg(DISTINCT uid), ARRAY[]::text[])
  INTO v_candidate_user_ids
  FROM (
    SELECT tua.user_id::text AS uid
    FROM public.tenant_user_assignments tua
    WHERE tua.tenant_id = p_tenant_id
    UNION
    SELECT su.id::text AS uid
    FROM public.system_users su
    WHERE su.tenant_id = p_tenant_id
  ) candidates;

  -- Only users with NO super-admin privileges and NO assignments in any other tenant
  -- are exclusive to this tenant and safe to delete permanently.
  SELECT
    COALESCE(array_agg(su.id::text), ARRAY[]::text[]),
    COALESCE(array_agg(su.auth_user_id::text) FILTER (WHERE su.auth_user_id IS NOT NULL), ARRAY[]::text[])
  INTO v_exclusive_user_ids, v_exclusive_auth_ids
  FROM public.system_users su
  WHERE su.id::text = ANY(v_candidate_user_ids)
    AND lower(COALESCE(su.role, '')) NOT IN ('super_admin', 'superadmin')
    AND NOT EXISTS (
      SELECT 1 FROM public.tenant_user_assignments tua
      WHERE tua.user_id::text = su.id::text
        AND (tua.tenant_id <> p_tenant_id OR COALESCE(tua.is_super_admin, false) = true)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id::text = su.id::text AND COALESCE(r.is_superuser, false) = true
    );

  -- Purge all tenant-scoped business & operational data
  PERFORM public.purge_tenant_data(p_tenant_id);

  -- Remove tenant memberships & sessions for this tenant
  DELETE FROM public.user_sessions
  WHERE active_tenant_id = p_tenant_id
     OR tenant_id = p_tenant_id;

  DELETE FROM public.tenant_user_assignments
  WHERE tenant_id = p_tenant_id;

  -- Reassign system_users.tenant_id for remaining multi-tenant users
  UPDATE public.system_users su
  SET tenant_id = (
    SELECT tua.tenant_id
    FROM public.tenant_user_assignments tua
    WHERE tua.user_id::text = su.id::text
      AND COALESCE(tua.is_super_admin, false) = false
    ORDER BY tua.is_default DESC, tua.created_at ASC
    LIMIT 1
  )
  WHERE su.id::text = ANY(v_candidate_user_ids)
    AND NOT (su.id::text = ANY(v_exclusive_user_ids));

  -- Delete all rows belonging to exclusive users of the deleted tenant
  IF array_length(v_exclusive_user_ids, 1) IS NOT NULL THEN
    DELETE FROM public.user_sessions WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.mfa_secrets WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.user_roles WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.user_role_assignments WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.organization_users WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.property_users WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.password_reset_requests WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.audit_events WHERE user_id::text = ANY(v_exclusive_user_ids);
    DELETE FROM public.permission_versions
    WHERE tenant_id = p_tenant_id
       OR (entity_type = 'user_role' AND (old_data->>'user_id') = ANY(v_exclusive_user_ids));
    DELETE FROM public.system_users WHERE id::text = ANY(v_exclusive_user_ids);
  END IF;

  -- Finally delete the tenant itself (cascades any remaining tenant_id FKs)
  DELETE FROM public.tenants WHERE id = p_tenant_id;

  RETURN QUERY SELECT v_exclusive_user_ids, v_exclusive_auth_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_tenant_completely(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_tenant_completely(uuid) TO service_role;
