-- =============================================================================
-- Migration 715: Return all 18 ERP departments from get_module_registry()
-- =============================================================================
-- Previously get_module_registry() only returned 11 departments, omitting
-- security, admin, transportation, concierge, spa-wellness, banquet-events,
-- and revenue. This updates the departments list to match all 18 ERP portals.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_module_registry()
RETURNS JSONB AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'modules', (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id, 'department', m.department, 'label', m.label,
          'icon', m.icon, 'description', m.description,
          'is_active', m.is_active, 'sort_order', m.sort_order
        )
        ORDER BY m.department, m.sort_order
      )
      FROM public.modules m
      WHERE m.is_active = true
    ),
    'permissionCategories', (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pc.id, 'label', pc.label, 'icon', pc.icon,
          'actions', pc.actions, 'sort_order', pc.sort_order
        )
        ORDER BY pc.sort_order
      )
      FROM public.permission_categories pc
    ),
    'departmentPermissionCategories', (
      SELECT jsonb_agg(
        jsonb_build_object(
          'department', dpc.department, 'category_id', dpc.category_id,
          'sort_order', dpc.sort_order
        )
        ORDER BY dpc.department, dpc.sort_order
      )
      FROM public.department_permission_categories dpc
    ),
    'departments', (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d.id, 'label', d.label, 'icon', d.icon, 'color', d.color
        )
      )
      FROM (VALUES
        ('executive', 'Executive', '👑', 'gold'),
        ('fnb', 'Food & Beverage', '🍽️', 'amber'),
        ('frontoffice', 'Front Office', '🏨', 'indigo'),
        ('housekeeping', 'Housekeeping', '🧹', 'sky'),
        ('engineering', 'Engineering', '🔧', 'orange'),
        ('finance', 'Finance', '💰', 'emerald'),
        ('hr', 'Human Resources', '👥', 'violet'),
        ('inventory', 'Inventory', '📦', 'blue'),
        ('procurement', 'Procurement', '🛒', 'teal'),
        ('sales', 'Sales & Marketing', '📈', 'rose'),
        ('operations', 'Operations', '🔄', 'slate'),
        ('security', 'Security', '🛡️', 'red'),
        ('admin', 'System Admin', '⚙️', 'zinc'),
        ('transportation', 'Transportation', '🚐', 'cyan'),
        ('concierge', 'Concierge', '🛎️', 'purple'),
        ('spa-wellness', 'Spa & Wellness', '💆', 'pink'),
        ('banquet-events', 'Banquet & Events', '🎉', 'fuchsia'),
        ('revenue', 'Revenue Management', '📊', 'lime')
      ) AS d(id, label, icon, color)
    )
  ) INTO result;
  RETURN result;
END;
$$ LANGUAGE plpgsql;

GRANT EXECUTE ON FUNCTION public.get_module_registry() TO authenticated;
