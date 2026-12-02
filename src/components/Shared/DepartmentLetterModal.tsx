import { useEffect, useMemo, useState } from 'react';
import { FileText, Printer, Loader2 } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { ModalSystem } from './ModalSystem';
import UnifiedDocumentTemplate from './UnifiedDocumentTemplate';
import {
  extractTemplateVariables,
  fetchRuntimeDocumentTemplates,
  type RuntimeDocumentTemplate,
} from '../../services/documentTemplateService';

export interface DepartmentLetterModalProps {
  isOpen: boolean;
  onClose: () => void;
  department: string;
  defaultRecipientName?: string;
  defaultSubject?: string;
  defaultVars?: Record<string, string>;
}

const BUILTIN_FALLBACK_TEMPLATES: RuntimeDocumentTemplate[] = [
  {
    id: 'fallback-fo-welcome',
    propertyId: null,
    code: 'fo_welcome_letter',
    name: 'Guest Welcome Letter',
    docType: 'letter',
    version: 1,
    active: true,
    body: 'Dear {{guestName}},\n\nWelcome to {{hotelName}}! We are delighted to host you in Room {{roomNumber}} ({{roomType}}) from {{checkInDate}} to {{checkOutDate}}.\n\nOur Front Desk and Concierge teams are available 24/7 should you need anything during your stay.\n\nWarm regards,\n{{signatoryName}}\n{{hotelName}}',
  },
  {
    id: 'fallback-hr-offer',
    propertyId: null,
    code: 'hr_offer_letter',
    name: 'Employment Offer Letter',
    docType: 'letter',
    version: 1,
    active: true,
    body: 'Dear {{employeeName}},\n\nWe are pleased to offer you the position of {{position}} in the {{department}} department at {{hotelName}}, effective {{startDate}}.\n\nYour starting compensation will be {{salary}}, subject to standard statutory deductions and company policies.\n\nPlease sign and return a copy of this letter to confirm your acceptance.\n\nSincerely,\nHuman Resources\n{{hotelName}}',
  },
  {
    id: 'fallback-hr-warning',
    propertyId: null,
    code: 'hr_warning_letter',
    name: 'Official Disciplinary Warning Letter',
    docType: 'letter',
    version: 1,
    active: true,
    body: 'Dear {{employeeName}},\n\nThis letter serves as an official {{warningLevel}} written warning regarding {{subject}} in the {{department}} department, recorded on {{date}}.\n\nDetails:\n{{details}}\n\nYou are expected to adhere strictly to {{hotelName}} policies and performance standards going forward.\n\nIssued by:\n{{signatoryName}}\nHuman Resources · {{hotelName}}',
  },
  {
    id: 'fallback-hr-experience',
    propertyId: null,
    code: 'hr_experience_letter',
    name: 'Certificate of Employment / Experience',
    docType: 'letter',
    version: 1,
    active: true,
    body: 'TO WHOM IT MAY CONCERN\n\nThis is to certify that {{employeeName}} was employed with {{hotelName}} in the capacity of {{position}} ({{department}} department) from {{startDate}} to {{endDate}}.\n\nDuring this period, {{employeeName}} demonstrated professionalism, dedication, and integrity in carrying out assigned duties.\n\nSincerely,\nHuman Resources\n{{hotelName}}',
  },
  {
    id: 'fallback-dept-memo',
    propertyId: null,
    code: 'dept_official_memo',
    name: 'Departmental Official Memo',
    docType: 'memo',
    version: 1,
    active: true,
    body: 'INTERNAL MEMORANDUM\n\nDepartment: {{department}}\nDate: {{date}}\nReference: {{referenceNumber}}\n\n{{details}}\n\nPlease ensure all team members acknowledge and action this notice accordingly.\n\nIssued by:\n{{signatoryName}}',
  },
];

const AUTO_PROVIDED_VARS = new Set([
  'hotelName',
  'hotelAddress',
  'hotelPhone',
  'hotelEmail',
  'hotelTin',
  'hotelVatNo',
  'date',
  'referenceNumber',
  'department',
  'recipientName',
  'signatoryName',
]);

const inputCls =
  'w-full px-3 py-2 text-sm border border-gray-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500';
const labelCls = 'text-xs font-semibold text-gray-600 dark:text-gray-300 block mb-1';

export default function DepartmentLetterModal({
  isOpen,
  onClose,
  department,
  defaultRecipientName = '',
  defaultSubject = '',
  defaultVars = {},
}: DepartmentLetterModalProps) {
  const { currentPropertyId, userProfile } = useERP();
  const [templates, setTemplates] = useState<RuntimeDocumentTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [recipientName, setRecipientName] = useState(defaultRecipientName);
  const [recipientTitle, setRecipientTitle] = useState('');
  const [recipientCompany, setRecipientCompany] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [subject, setSubject] = useState(defaultSubject);
  const [referenceNumber, setReferenceNumber] = useState(() => `LTR-${Date.now().toString().slice(-6)}`);
  const [signatoryName, setSignatoryName] = useState(userProfile?.name || 'Department Manager');
  const [signatoryTitle, setSignatoryTitle] = useState(`${department} Department`);
  const [body, setBody] = useState('');
  const [varValues, setVarValues] = useState<Record<string, string>>(defaultVars);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    setLoading(true);
    Promise.all([
      fetchRuntimeDocumentTemplates('letter', currentPropertyId),
      fetchRuntimeDocumentTemplates('memo', currentPropertyId),
    ])
      .then(([letters, memos]) => {
        if (!alive) return;
        const combined = [...letters, ...memos];
        const list = combined.length > 0 ? combined : BUILTIN_FALLBACK_TEMPLATES;
        setTemplates(list);

        // Pick a sensible default matching the department if possible
        const deptLower = department.toLowerCase();
        const preferred =
          list.find(t =>
            deptLower.includes('hr') || deptLower.includes('human')
              ? t.code.startsWith('hr_')
              : deptLower.includes('front')
                ? t.code.startsWith('fo_')
                : t.code === 'dept_official_memo'
          ) || list[0];

        if (preferred) {
          setSelectedCode(preferred.code);
          setBody(preferred.body);
          if (!subject) setSubject(preferred.name);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isOpen, currentPropertyId, department]);

  const handleTemplateChange = (code: string) => {
    setSelectedCode(code);
    if (code === '__custom__') {
      setBody('Dear {{recipientName}},\n\n\n\nSincerely,\n{{signatoryName}}');
      return;
    }
    const tpl = templates.find(t => t.code === code);
    if (tpl) {
      setBody(tpl.body);
      setSubject(tpl.name);
    }
  };

  const detectedVars = useMemo(
    () => extractTemplateVariables(body).filter(v => !AUTO_PROVIDED_VARS.has(v)),
    [body]
  );

  if (!isOpen) return null;

  if (showPreview) {
    return (
      <UnifiedDocumentTemplate
        title={subject || 'Official Department Letter'}
        docType="letter"
        department={department}
        referenceNumber={referenceNumber}
        subject={subject}
        recipientName={recipientName}
        recipientTitle={recipientTitle}
        recipientCompany={recipientCompany}
        recipientAddress={recipientAddress}
        body={body}
        variables={{
          ...varValues,
          recipientName,
          signatoryName,
          department,
          subject,
        }}
        signatoryName={signatoryName}
        signatoryTitle={signatoryTitle}
        onClose={() => setShowPreview(false)}
      />
    );
  }

  return (
    <ModalSystem
      isOpen={isOpen}
      onClose={onClose}
      title={`Generate ${department} Letter`}
      subtitle="Select an admin template or compose a branded letterhead document"
      icon={<FileText size={20} className="text-indigo-600" />}
      size="xl"
      showFooter={false}
    >
      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
          <Loader2 size={16} className="animate-spin" /> Loading letter templates…
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Template</label>
              <select
                value={selectedCode}
                onChange={e => handleTemplateChange(e.target.value)}
                className={inputCls}
              >
                {templates.map(t => (
                  <option key={t.code} value={t.code}>
                    {t.name} ({t.docType})
                  </option>
                ))}
                <option value="__custom__">Blank Custom Letter</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Reference No.</label>
              <input
                value={referenceNumber}
                onChange={e => setReferenceNumber(e.target.value)}
                className={`${inputCls} font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Recipient Name</label>
              <input
                value={recipientName}
                onChange={e => setRecipientName(e.target.value)}
                placeholder="e.g. Abebe Kebede"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Recipient Title / Role</label>
              <input
                value={recipientTitle}
                onChange={e => setRecipientTitle(e.target.value)}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Recipient Company / Org</label>
              <input
                value={recipientCompany}
                onChange={e => setRecipientCompany(e.target.value)}
                placeholder="Optional"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Subject</label>
              <input
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder="Letter subject…"
                className={inputCls}
              />
            </div>
          </div>

          {detectedVars.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Template Fields
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {detectedVars.map(v => (
                  <div key={v}>
                    <label className={labelCls}>{v}</label>
                    <input
                      value={varValues[v] ?? ''}
                      onChange={e => setVarValues(prev => ({ ...prev, [v]: e.target.value }))}
                      placeholder={`Enter ${v}…`}
                      className={inputCls}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className={labelCls}>Letter Body</label>
            <textarea
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={7}
              className={`${inputCls} font-sans leading-relaxed`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Signatory Name</label>
              <input
                value={signatoryName}
                onChange={e => setSignatoryName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Signatory Title</label>
              <input
                value={signatoryTitle}
                onChange={e => setSignatoryTitle(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow"
            >
              <Printer size={15} />
              Preview & Print Letter
            </button>
          </div>
        </div>
      )}
    </ModalSystem>
  );
}
