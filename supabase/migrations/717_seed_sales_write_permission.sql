-- Seed Sales & Marketing write permission so RBAC UI and role_permissions
-- queries recognize `sales:write` alongside department role defaults.

INSERT INTO permissions (id, code, module, description) VALUES
  ('perm_sales_write', 'sales:write', 'sales', 'Create, update, and publish Sales, CRM, Marketing, and Public Profile records')
ON CONFLICT (id) DO UPDATE SET
  code = excluded.code,
  module = excluded.module,
  description = excluded.description;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'sales:write'
WHERE (
  r.is_superuser = true
  OR lower(r.name) IN (
    'admin', 'system_admin', 'executive', 'general_manager', 'gm', 'owner',
    'sales', 'sales_manager', 'sales_director',
    'operations', 'ops_manager', 'operations_manager'
  )
)
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
