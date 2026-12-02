import { useMemo, useState } from 'react';
import { Printer, ArrowLeft, Edit3, Check, Building2, Mail, Phone, FileText } from 'lucide-react';
import { useERP } from '../../context/ERPContext';
import { ModalSystem } from './ModalSystem';
import { renderDocumentBody, type TemplateVars } from '../../services/documentTemplateService';

export interface UnifiedDocumentTemplateProps {
  title: string;
  docType?: string;
  referenceNumber?: string;
  date?: string;
  department?: string;
  subject?: string;
  recipientName?: string;
  recipientTitle?: string;
  recipientCompany?: string;
  recipientAddress?: string;
  body: string;
  variables?: TemplateVars;
  signatoryName?: string;
  signatoryTitle?: string;
  counterSignatoryLabel?: string;
  footerText?: string;
  editable?: boolean;
  onClose: () => void;
}

/**
 * Shared branded document & letter renderer.
 * Renders any `admin_document_templates` body (or ad-hoc letter/form content)
 * with the active property's letterhead, `{{variable}}` interpolation, optional
 * pre-print editing, and print-ready layout.
 */
export default function UnifiedDocumentTemplate({
  title,
  docType = 'document',
  referenceNumber,
  date,
  department,
  subject,
  recipientName,
  recipientTitle,
  recipientCompany,
  recipientAddress,
  body,
  variables = {},
  signatoryName,
  signatoryTitle,
  counterSignatoryLabel,
  footerText,
  editable = true,
  onClose,
}: UnifiedDocumentTemplateProps) {
  const { globalHotelSettings } = useERP();
  const displayDate = date || new Date().toLocaleDateString();

  const mergedVars = useMemo<TemplateVars>(
    () => ({
      hotelName: globalHotelSettings.customHotelName || 'SELEDA Hotel',
      hotelAddress: globalHotelSettings.customHotelAddress || '',
      hotelPhone: globalHotelSettings.contactPhone || '',
      hotelEmail: globalHotelSettings.contactEmail || '',
      hotelTin: globalHotelSettings.hotelTin || '',
      hotelVatNo: globalHotelSettings.hotelVatNo || '',
      date: displayDate,
      referenceNumber: referenceNumber || '',
      department: department || '',
      recipientName: recipientName || '',
      ...variables,
    }),
    [globalHotelSettings, displayDate, referenceNumber, department, recipientName, variables]
  );

  const initialRendered = useMemo(() => renderDocumentBody(body, mergedVars), [body, mergedVars]);
  const [editing, setEditing] = useState(false);
  const [customBody, setCustomBody] = useState<string | null>(null);
  const [customSubject, setCustomSubject] = useState<string | null>(null);

  const effectiveBody = customBody ?? initialRendered;
  const effectiveSubject = customSubject ?? (subject ? renderDocumentBody(subject, mergedVars) : '');

  const handlePrint = () => {
    setEditing(false);
    setTimeout(() => window.print(), 50);
  };

  return (
    <ModalSystem
      isOpen={true}
      onClose={onClose}
      title={title}
      variant="info"
      size="xl"
      showFooter={false}
    >
      {/* Top Action Bar (hidden during print) */}
      <div className="w-full max-w-3xl mx-auto bg-slate-900 text-white rounded-t-2xl px-6 py-3.5 flex flex-wrap justify-between items-center gap-3 shadow-xl print:hidden border-b border-slate-800">
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition"
            title="Close preview"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <span className="text-[10px] font-mono text-indigo-400 uppercase tracking-widest font-bold block">
              {docType.replace(/[_-]+/g, ' ')}
            </span>
            <span className="text-sm font-sans font-bold tracking-tight">{title}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {editable && (
            <button
              onClick={() => setEditing(e => !e)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                editing
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
              }`}
            >
              {editing ? <Check size={13} /> : <Edit3 size={13} />}
              {editing ? 'Done Editing' : 'Edit Before Print'}
            </button>
          )}
          <button
            onClick={handlePrint}
            className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-md"
          >
            <Printer size={13} />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Printable Document Sheet */}
      <div className="w-full max-w-3xl mx-auto bg-white text-slate-900 p-8 md:p-12 shadow-2xl rounded-b-2xl border-x border-b border-slate-200 print:shadow-none print:border-none print:p-0 print:m-0 print:rounded-none print-area">
        <div className="space-y-6">
          {/* Letterhead */}
          <div className="flex justify-between items-start gap-6 border-b-2 border-slate-900 pb-5">
            <div className="flex items-start gap-4">
              {globalHotelSettings.hotelLogo ? (
                <img
                  src={globalHotelSettings.hotelLogo}
                  alt={globalHotelSettings.customHotelName || 'Hotel Logo'}
                  className="w-14 h-14 object-contain rounded-lg border border-slate-100"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Building2 size={22} />
                </div>
              )}
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 uppercase">
                  {globalHotelSettings.customHotelName || 'SELEDA Hotel'}
                </h1>
                {globalHotelSettings.customHotelAddress && (
                  <p className="text-xs text-slate-500 mt-0.5">{globalHotelSettings.customHotelAddress}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 mt-1.5">
                  {globalHotelSettings.contactPhone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone size={10} /> {globalHotelSettings.contactPhone}
                    </span>
                  )}
                  {globalHotelSettings.contactEmail && (
                    <span className="inline-flex items-center gap-1">
                      <Mail size={10} /> {globalHotelSettings.contactEmail}
                    </span>
                  )}
                </div>
                {(globalHotelSettings.hotelTin || globalHotelSettings.hotelVatNo) && (
                  <div className="text-[10px] text-slate-500 font-mono mt-1 space-x-2">
                    {globalHotelSettings.hotelTin && <span>TIN: <strong>{globalHotelSettings.hotelTin}</strong></span>}
                    {globalHotelSettings.hotelTin && globalHotelSettings.hotelVatNo && <span>|</span>}
                    {globalHotelSettings.hotelVatNo && <span>VAT NO: <strong>{globalHotelSettings.hotelVatNo}</strong></span>}
                  </div>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="inline-flex items-center gap-1 text-indigo-700 font-bold tracking-wider text-xs uppercase">
                <FileText size={13} />
                <span>{department || docType}</span>
              </div>
              {referenceNumber && (
                <>
                  <div className="text-[10px] text-slate-400 mt-1.5 uppercase">Ref No:</div>
                  <div className="font-mono text-xs font-bold text-slate-900">{referenceNumber}</div>
                </>
              )}
              <div className="text-[10px] text-slate-400 mt-1.5 uppercase">Date:</div>
              <div className="text-xs font-mono text-slate-700">{displayDate}</div>
            </div>
          </div>

          {/* Recipient & Subject */}
          {(recipientName || recipientCompany || effectiveSubject) && (
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 space-y-2">
              {(recipientName || recipientCompany) && (
                <div className="text-xs text-slate-700">
                  <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-bold">To</span>
                  {recipientName && <div className="font-bold text-sm text-slate-900">{recipientName}</div>}
                  {recipientTitle && <div className="text-slate-600">{recipientTitle}</div>}
                  {recipientCompany && <div className="text-slate-600">{recipientCompany}</div>}
                  {recipientAddress && <div className="text-slate-500">{recipientAddress}</div>}
                </div>
              )}
              {editing ? (
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-slate-400 block font-bold mb-1">Subject</label>
                  <input
                    type="text"
                    value={effectiveSubject}
                    onChange={e => setCustomSubject(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                </div>
              ) : (
                effectiveSubject && (
                  <div className="pt-1 border-t border-slate-200/70">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mr-2">Subject:</span>
                    <span className="text-sm font-bold text-slate-900">{effectiveSubject}</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Document Body */}
          {editing ? (
            <div>
              <label className="text-[10px] uppercase tracking-wider text-slate-400 block font-bold mb-1.5">
                Document Body (editable before print)
              </label>
              <textarea
                value={effectiveBody}
                onChange={e => setCustomBody(e.target.value)}
                rows={14}
                className="w-full p-4 text-sm leading-relaxed border border-slate-300 rounded-xl bg-white text-slate-900 font-sans focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          ) : (
            <div className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap min-h-[220px]">
              {effectiveBody || 'No template content.'}
            </div>
          )}

          {/* Signatures */}
          {(signatoryName || signatoryTitle || counterSignatoryLabel) && (
            <div className="grid grid-cols-2 gap-10 pt-10 text-xs text-slate-600">
              <div>
                <div className="h-10 border-b border-slate-300 mb-2" />
                <div className="font-bold text-slate-900">{signatoryName || 'Authorized Signatory'}</div>
                {signatoryTitle && <div className="text-[11px] text-slate-500">{signatoryTitle}</div>}
              </div>
              {counterSignatoryLabel && (
                <div>
                  <div className="h-10 border-b border-slate-300 mb-2" />
                  <div className="font-bold text-slate-900">{counterSignatoryLabel}</div>
                  <div className="text-[11px] text-slate-500">Date: _______________</div>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="text-center text-[10px] text-slate-400 pt-6 border-t border-slate-100">
            {footerText ||
              globalHotelSettings.invoiceFooterText ||
              `${globalHotelSettings.customHotelName || 'SELEDA Hotel'} · Official Document`}
          </div>
        </div>
      </div>
    </ModalSystem>
  );
}
