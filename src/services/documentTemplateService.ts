/**
 * Runtime client for Admin Document Templates (`admin_document_templates`).
 * Fetches active templates from `/api/admin/control/runtime/document-templates`
 * and interpolates `{{variable}}` placeholders.
 */

export interface RuntimeDocumentTemplate {
  id: string;
  propertyId: string | null;
  code: string;
  name: string;
  docType: string;
  body: string;
  version: number;
  active: boolean;
}

export type TemplateVars = Record<string, string | number | null | undefined>;

function runtimeHeaders(): Record<string, string> {
  const token =
    typeof window !== 'undefined'
      ? localStorage.getItem('auth_token') || localStorage.getItem('erp_token')
      : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchRuntimeDocumentTemplates(
  docType?: string,
  propertyId?: string | null
): Promise<RuntimeDocumentTemplate[]> {
  const params = new URLSearchParams();
  if (docType) params.set('docType', docType);
  if (propertyId) params.set('propertyId', propertyId);
  const qs = params.toString();
  const res = await fetch(
    `/api/admin/control/runtime/document-templates${qs ? `?${qs}` : ''}`,
    { headers: runtimeHeaders(), credentials: 'include' }
  );
  if (!res.ok) return [];
  const json = await res.json().catch(() => ({}));
  return Array.isArray(json.templates) ? json.templates : [];
}

export async function fetchRuntimeDocumentTemplate(
  code: string,
  propertyId?: string | null
): Promise<RuntimeDocumentTemplate | null> {
  const params = new URLSearchParams();
  if (propertyId) params.set('propertyId', propertyId);
  const qs = params.toString();
  const res = await fetch(
    `/api/admin/control/runtime/document-templates/${encodeURIComponent(code)}${qs ? `?${qs}` : ''}`,
    { headers: runtimeHeaders(), credentials: 'include' }
  );
  if (!res.ok) return null;
  const json = await res.json().catch(() => ({}));
  return json.template ?? null;
}

/** Replace `{{variable}}` placeholders using the same syntax as `adminConfigService.renderTemplate`. */
export function renderDocumentBody(templateBody: string, vars: TemplateVars): string {
  return String(templateBody || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const val = vars[key];
    return val === null || val === undefined ? '' : String(val);
  });
}

/** Extract unique `{{variable}}` names from a template body in order of appearance. */
export function extractTemplateVariables(templateBody: string): string[] {
  const seen = new Set<string>();
  const re = /\{\{\s*([\w.]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(String(templateBody || ''))) !== null) {
    seen.add(match[1]);
  }
  return [...seen];
}
