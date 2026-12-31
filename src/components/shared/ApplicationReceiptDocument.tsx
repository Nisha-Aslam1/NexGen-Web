import React from 'react';

export interface ReceiptField {
  label: string;
  value: string;
  mono?: boolean;
  fullWidth?: boolean;
}

interface ApplicationReceiptDocumentProps {
  receiptTypeLabel: string; // e.g., "Official Designation Receipt"
  heading: string; // e.g., "Leadership & Designation Application Receipt"
  referenceCode: string;
  applicantName: string;
  statusLabel?: string;
  submittedAt: string;
  fields: ReceiptField[];
  nextStepsNote: string;
  organizationName?: string;
  contactEmail?: string;
  contactPhone?: string;
  officeAddress?: string;
}

export const ApplicationReceiptDocument: React.FC<ApplicationReceiptDocumentProps> = ({
  receiptTypeLabel,
  heading,
  referenceCode,
  applicantName,
  statusLabel = 'Pending Committee Review',
  submittedAt,
  fields,
  nextStepsNote,
  organizationName = 'NexGen Women Empowerment & Youth Leadership Council',
  contactEmail,
  contactPhone,
  officeAddress
}) => {
  const formattedDate = (() => {
    try {
      const dt = new Date(submittedAt);
      if (Number.isNaN(dt.getTime())) return submittedAt;
      return dt.toLocaleString(undefined, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return submittedAt;
    }
  })();

  const verifyUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://nexgencouncil.bond'}/track?code=${encodeURIComponent(referenceCode)}`;

  return (
    <div className="hidden print:block print-receipt-sheet bg-white text-slate-900 w-full max-w-[186mm] mx-auto">
      <div className="rounded-2xl border-2 border-indigo-950/20 overflow-hidden bg-white">
        {/* Official Deep Indigo Letterhead Banner */}
        <div className="bg-indigo-950 text-white px-7 py-6 border-b-4 border-amber-400">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-14 h-14 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0">
                <img
                  src="/logo.png"
                  alt={organizationName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
                  {receiptTypeLabel}
                </p>
                <h1 className="font-serif font-bold text-lg text-white leading-tight mt-0.5">
                  {organizationName}
                </h1>
                {officeAddress && (
                  <p className="text-[10px] text-indigo-200 mt-0.5 truncate">
                    {officeAddress}
                  </p>
                )}
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="inline-block px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[10px] font-bold uppercase tracking-wider">
                Received
              </span>
              <p className="text-[10px] text-indigo-200 mt-1.5">
                {formattedDate}
              </p>
            </div>
          </div>
        </div>

        {/* Receipt Body */}
        <div className="px-7 py-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-serif font-bold text-xl text-indigo-950">
                {heading}
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Issued to <strong className="text-slate-900">{applicantName}</strong> as official confirmation of submission.
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                Current Status
              </p>
              <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-lg mt-0.5">
                {statusLabel}
              </p>
            </div>
          </div>

          {/* Highlighted Reference ID Box */}
          <div className="rounded-xl bg-indigo-950 text-white px-6 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
                Official Application Reference ID
              </p>
              <p className="font-mono text-2xl font-bold tracking-widest text-white mt-0.5">
                {referenceCode}
              </p>
            </div>
            <div className="text-right text-[10px] text-indigo-200 max-w-[200px]">
              <p className="font-semibold text-amber-300">Track Online</p>
              <p className="break-all mt-0.5">{verifyUrl.replace(/^https?:\/\//, '')}</p>
            </div>
          </div>

          {/* Structured Application Details Grid */}
          <div className="grid grid-cols-2 gap-3">
            {fields.map(field => (
              <div
                key={field.label}
                className={`p-3 rounded-xl bg-slate-50 border border-slate-200 ${
                  field.fullWidth ? 'col-span-2' : ''
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {field.label}
                </p>
                <p
                  className={`text-xs font-semibold text-slate-900 mt-0.5 break-words ${
                    field.mono ? 'font-mono' : ''
                  }`}
                >
                  {field.value || '—'}
                </p>
              </div>
            ))}
          </div>

          {/* Next Steps Callout */}
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
            <strong className="text-indigo-950">Important Next Steps:</strong> {nextStepsNote}
          </div>

          {/* Authentication Strip */}
          <div className="pt-4 border-t border-slate-200 flex items-end justify-between gap-4 text-[10px] text-slate-500">
            <div className="space-y-0.5">
              <p className="font-bold text-indigo-950 uppercase tracking-wider text-[10px]">
                Executive Secretariat Verification
              </p>
              <p>This is a system-generated confirmation receipt. Keep your Reference ID safe for status tracking.</p>
              <p className="text-slate-600 font-medium pt-0.5">
                {[contactEmail, contactPhone].filter(Boolean).join('  •  ') || 'nexgencouncil.bond'}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="w-28 border-t border-slate-400 pt-1 text-[9px] font-semibold text-slate-600 uppercase tracking-wider">
                Authorized Portal
              </div>
              <p className="font-mono text-[9px] text-slate-400 mt-0.5">
                REF: {referenceCode}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
