import React from 'react';
import { Printer, X, CheckCircle2, Clock, XCircle, ShieldCheck, Building2 } from 'lucide-react';

export interface PrintablePaymentReceiptData {
  invoiceNumber: string;
  receiptNumber?: string;
  referenceCode?: string;
  payerName: string;
  payerEmail?: string;
  payerPhone?: string;
  payerCity?: string;
  purpose: string;
  amountPkr: number;
  channel: string;
  transactionId?: string;
  status: 'Awaiting Payment' | 'Pending Verification' | 'Verified' | 'Rejected' | string;
  verificationMethod?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt?: string;
}

interface PaymentReceiptModalProps {
  receipt: PrintablePaymentReceiptData;
  onClose: () => void;
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({ receipt, onClose }) => {
  const isVerified = receipt.status === 'Verified';
  const isRejected = receipt.status === 'Rejected';
  const docTitle = isVerified ? 'Official Payment Receipt' : 'Official Fee Invoice';

  const handlePrint = () => {
    const htmlContent = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${docTitle} — ${receipt.receiptNumber || receipt.invoiceNumber}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 20px;
    }
    .sheet {
      max-width: 720px;
      margin: 0 auto;
      border: 2px solid #1e1b4b;
      border-radius: 14px;
      overflow: hidden;
    }
    .header {
      background: #0f172a;
      color: #ffffff;
      padding: 22px 28px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 4px solid #f59e0b;
    }
    .org { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #fcd34d; font-weight: 700; }
    .title { font-size: 22px; font-weight: 700; margin: 4px 0 0; }
    .badge {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      background: ${isVerified ? '#10b981' : isRejected ? '#ef4444' : '#f59e0b'};
      color: #0f172a;
    }
    .body { padding: 26px 28px; }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 20px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 16px;
    }
    .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; display: block; margin-bottom: 3px; }
    .val { font-size: 13px; font-weight: 700; color: #0f172a; }
    .mono { font-family: monospace; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0 22px; }
    th, td { padding: 11px 12px; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 13px; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #475569; }
    .total-row td { font-size: 16px; font-weight: 800; color: #065f46; background: #ecfdf5; border-bottom: 2px solid #10b981; }
    .footer {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 1px dashed #cbd5e1;
      font-size: 11px;
      color: #475569;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="org">NexGen Women Empowerment &amp; Youth Leadership Council</div>
        <div class="title">${docTitle}</div>
      </div>
      <div class="badge">${isVerified ? 'PAID &amp; VERIFIED' : receipt.status.toUpperCase()}</div>
    </div>
    <div class="body">
      <div class="grid">
        <div>
          <span class="lbl">Invoice Number</span>
          <span class="val mono">${escapeText(receipt.invoiceNumber)}</span>
        </div>
        <div>
          <span class="lbl">${isVerified ? 'Official Receipt Number' : 'Verification Status'}</span>
          <span class="val mono">${escapeText(receipt.receiptNumber || receipt.status)}</span>
        </div>
        <div>
          <span class="lbl">Applicant / Payer Name</span>
          <span class="val">${escapeText(receipt.payerName)}</span>
        </div>
        <div>
          <span class="lbl">Application / Member Ref</span>
          <span class="val mono">${escapeText(receipt.referenceCode || 'Pending Submission')}</span>
        </div>
        ${receipt.payerEmail ? `<div><span class="lbl">Email Address</span><span class="val">${escapeText(receipt.payerEmail)}</span></div>` : ''}
        ${receipt.payerPhone || receipt.payerCity ? `<div><span class="lbl">Phone / City</span><span class="val">${escapeText([receipt.payerPhone, receipt.payerCity].filter(Boolean).join(' • '))}</span></div>` : ''}
      </div>

      <table>
        <thead>
          <tr>
            <th>Fee Description</th>
            <th>Payment Channel</th>
            <th>Transaction ID (TID)</th>
            <th style="text-align:right">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeText(receipt.purpose)}</strong></td>
            <td>${escapeText(receipt.channel)}</td>
            <td class="mono">${escapeText(receipt.transactionId || 'Pending')}</td>
            <td style="text-align:right"><strong>PKR ${Number(receipt.amountPkr || 0).toLocaleString()}</strong></td>
          </tr>
          <tr class="total-row">
            <td colspan="3">Total Fee (${isVerified ? 'Paid' : 'Payable'})</td>
            <td style="text-align:right">PKR ${Number(receipt.amountPkr || 0).toLocaleString()}</td>
          </tr>
        </tbody>
      </table>

      <div class="footer">
        <div>
          <strong>Verification:</strong> ${escapeText(receipt.verificationMethod || 'Merchant QR & Email / Secretariat Review')}
          ${receipt.verifiedAt ? ` • Verified on ${new Date(receipt.verifiedAt).toLocaleString()}` : ''}
        </div>
        <div>Council Secretariat • Sialkot, Pakistan</div>
      </div>
    </div>
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=860,height=780');
    if (win) {
      win.document.open();
      win.document.write(htmlContent);
      win.document.close();
    } else {
      window.print();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200 my-8">
        {/* Top Official Dark Header */}
        <div className="bg-slate-950 text-white px-6 py-5 border-b-4 border-amber-400 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <img
                src="/logo.png"
                alt="NexGen Council"
                className="w-8 h-8 object-contain"
                onError={e => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
                NexGen Women Empowerment &amp; Youth Leadership Council
              </p>
              <h3 className="font-serif font-bold text-lg text-white leading-tight">{docTitle}</h3>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                isVerified
                  ? 'bg-emerald-400 text-slate-950'
                  : isRejected
                  ? 'bg-rose-400 text-slate-950'
                  : 'bg-amber-300 text-slate-950'
              }`}
            >
              {isVerified ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : isRejected ? (
                <XCircle className="w-3.5 h-3.5" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              <span>{isVerified ? 'PAID & VERIFIED' : receipt.status}</span>
            </span>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close receipt modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt Body */}
        <div className="p-6 space-y-5 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Invoice Number</span>
              <strong className="font-mono text-indigo-950 text-sm">{receipt.invoiceNumber}</strong>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                {receipt.receiptNumber ? 'Official Receipt #' : 'Document Status'}
              </span>
              <strong className="font-mono text-emerald-800 text-sm">
                {receipt.receiptNumber || receipt.status}
              </strong>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Application Ref</span>
              <strong className="font-mono text-slate-900">
                {receipt.referenceCode || 'Pending Submission'}
              </strong>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Applicant / Payer</span>
              <strong className="text-slate-900">{receipt.payerName}</strong>
            </div>
            {receipt.payerEmail && (
              <div>
                <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Email</span>
                <strong className="text-slate-900 truncate block">{receipt.payerEmail}</strong>
              </div>
            )}
            {(receipt.payerPhone || receipt.payerCity) && (
              <div>
                <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Contact / Chapter</span>
                <strong className="text-slate-900">
                  {[receipt.payerPhone, receipt.payerCity].filter(Boolean).join(' · ')}
                </strong>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-2.5 px-4">Fee Item</th>
                  <th className="py-2.5 px-4">Payment Channel</th>
                  <th className="py-2.5 px-4">Transaction ID (TID)</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">{receipt.purpose}</td>
                  <td className="py-3 px-4 text-slate-700">{receipt.channel}</td>
                  <td className="py-3 px-4 font-mono text-slate-900">
                    {receipt.transactionId || 'Pending TID'}
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                    PKR {Number(receipt.amountPkr || 0).toLocaleString()}
                  </td>
                </tr>
                <tr className={isVerified ? 'bg-emerald-50/90' : 'bg-amber-50/70'}>
                  <td colSpan={3} className="py-3 px-4 font-bold text-slate-900">
                    {isVerified ? 'Total Paid & Settled' : 'Total Fee Payable'}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-extrabold text-sm tabular-nums ${
                      isVerified ? 'text-emerald-800' : 'text-amber-900'
                    }`}
                  >
                    PKR {Number(receipt.amountPkr || 0).toLocaleString()}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
            <div className="flex items-center gap-2">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${isVerified ? 'text-emerald-600' : 'text-amber-600'}`} />
              <span>
                <strong>Verification:</strong>{' '}
                {receipt.verificationMethod || (isVerified ? 'Verified by Secretariat' : 'Awaiting Confirmation')}
                {receipt.verifiedAt ? ` • ${new Date(receipt.verifiedAt).toLocaleString()}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-500">
              <Building2 className="w-3.5 h-3.5" />
              <span>Council Secretariat • Sialkot</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-950 hover:bg-indigo-900 text-white font-bold shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4 text-amber-300" />
              <span>Print / Save Official PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function escapeText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
