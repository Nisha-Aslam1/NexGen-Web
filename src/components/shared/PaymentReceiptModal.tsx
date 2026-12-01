import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Printer,
  X,
  CheckCircle2,
  Clock,
  XCircle,
  ShieldCheck,
  Building2,
  QrCode,
  ExternalLink
} from 'lucide-react';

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
  merchantTillNumber?: string;
}

interface PaymentReceiptModalProps {
  receipt: PrintablePaymentReceiptData;
  onClose: () => void;
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({ receipt, onClose }) => {
  const isVerified = receipt.status === 'Verified';
  const isRejected = receipt.status === 'Rejected';
  const docTitle = isVerified ? 'Official Paid Receipt' : 'Official Proforma Invoice';
  const docNumber = isVerified ? receipt.receiptNumber || receipt.invoiceNumber : receipt.invoiceNumber;

  const verifyCode = receipt.receiptNumber || receipt.invoiceNumber || receipt.referenceCode || '';
  const verifyUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://nexgencouncil.bond';
    return `${origin}/track?code=${encodeURIComponent(verifyCode)}`;
  }, [verifyCode]);

  const [verifyQrDataUrl, setVerifyQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!verifyCode) return;
    QRCode.toDataURL(verifyUrl, {
      width: 200,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then(url => {
        if (active) setVerifyQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [verifyUrl, verifyCode]);

  const issuedDateFormatted = new Date(receipt.createdAt || new Date().toISOString()).toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const verifiedDateFormatted = receipt.verifiedAt
    ? new Date(receipt.verifiedAt).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  const handlePrint = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const logoUrl = `${origin}/logo.png`;
    const sigUrl = `${origin}/assets/minahil_signature.png`;

    const htmlContent = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeText(docTitle)} — ${escapeText(docNumber)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      margin: 0;
      padding: 18px;
    }
    .sheet {
      max-width: 760px;
      margin: 0 auto;
      background: #ffffff;
      border: 2px solid #1e1b4b;
      border-radius: 16px;
      overflow: hidden;
      position: relative;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
    }
    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: 64px;
      font-weight: 900;
      letter-spacing: 0.14em;
      color: ${isVerified ? 'rgba(16, 185, 129, 0.06)' : 'rgba(245, 158, 11, 0.07)'};
      pointer-events: none;
      white-space: nowrap;
      z-index: 0;
    }
    .header {
      background: #0f172a;
      color: #ffffff;
      padding: 22px 28px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 5px solid #f59e0b;
      position: relative;
      z-index: 1;
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .logo-box {
      width: 58px;
      height: 58px;
      border-radius: 14px;
      background: #ffffff;
      padding: 5px;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 2px solid #fbbf24;
      flex-shrink: 0;
    }
    .logo-box img { width: 100%; height: 100%; object-fit: contain; }
    .org { font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: #fcd34d; font-weight: 700; }
    .title { font-size: 23px; font-family: Georgia, serif; font-weight: 700; margin: 3px 0 2px; color: #ffffff; }
    .sub { font-size: 11px; color: #cbd5e1; }
    .badge {
      display: inline-block;
      padding: 7px 15px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      background: ${isVerified ? '#10b981' : isRejected ? '#ef4444' : '#f59e0b'};
      color: #0f172a;
      flex-shrink: 0;
    }
    .body { padding: 24px 28px; position: relative; z-index: 1; }
    .meta-strip {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 18px;
    }
    .lbl { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; display: block; margin-bottom: 3px; font-weight: 700; }
    .val { font-size: 12.5px; font-weight: 700; color: #0f172a; word-break: break-word; }
    .mono { font-family: 'Consolas', monospace; }
    .payer-box {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 18px;
    }
    table { width: 100%; border-collapse: collapse; margin: 12px 0 20px; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    th, td { padding: 11px 13px; border-bottom: 1px solid #e2e8f0; text-align: left; font-size: 12.5px; }
    th { background: #0f172a; font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #fcd34d; }
    .total-row td {
      font-size: 15px;
      font-weight: 800;
      color: ${isVerified ? '#065f46' : '#78350f'};
      background: ${isVerified ? '#ecfdf5' : '#fffbeb'};
      border-top: 2px solid ${isVerified ? '#10b981' : '#f59e0b'};
      border-bottom: none;
    }
    .bottom-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 20px;
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1.5px dashed #cbd5e1;
    }
    .qr-verify {
      display: flex;
      align-items: center;
      gap: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 10px 14px;
      max-width: 420px;
    }
    .qr-verify img { width: 74px; height: 74px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; padding: 3px; }
    .sig-box { text-align: right; min-width: 190px; }
    .sig-img { height: 42px; object-fit: contain; display: block; margin-left: auto; margin-bottom: 4px; }
    .sig-line { border-top: 1.5px solid #0f172a; padding-top: 5px; font-size: 11px; font-weight: 700; color: #0f172a; }
    .sig-role { font-size: 10px; color: #64748b; }
    .footer-bar {
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      padding: 11px 28px;
      font-size: 10.5px;
      color: #475569;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="watermark">${isVerified ? 'PAID &amp; VERIFIED' : 'PROFORMA INVOICE'}</div>
    <div class="header">
      <div class="brand">
        <div class="logo-box">
          <img src="${escapeText(logoUrl)}" alt="NexGen Council Logo" onerror="this.style.display='none'" />
        </div>
        <div>
          <div class="org">NexGen Women Empowerment &amp; Youth Leadership Council</div>
          <div class="title">${escapeText(docTitle)}</div>
          <div class="sub">Treasury &amp; Credentials Secretariat • Sialkot, Pakistan • nexgencouncil.bond</div>
        </div>
      </div>
      <div class="badge">${isVerified ? 'PAID &amp; VERIFIED' : escapeText(receipt.status.toUpperCase())}</div>
    </div>

    <div class="body">
      <div class="meta-strip">
        <div>
          <span class="lbl">Invoice Number</span>
          <span class="val mono">${escapeText(receipt.invoiceNumber)}</span>
        </div>
        <div>
          <span class="lbl">${isVerified ? 'Official Receipt #' : 'Document Status'}</span>
          <span class="val mono" style="color:${isVerified ? '#065f46' : '#92400e'}">${escapeText(receipt.receiptNumber || receipt.status)}</span>
        </div>
        <div>
          <span class="lbl">Application / Ref ID</span>
          <span class="val mono">${escapeText(receipt.referenceCode || 'Pending Submission')}</span>
        </div>
        <div>
          <span class="lbl">Issued Date</span>
          <span class="val">${escapeText(issuedDateFormatted)}</span>
        </div>
      </div>

      <div class="payer-box">
        <div>
          <span class="lbl">Billed To / Applicant Name</span>
          <span class="val">${escapeText(receipt.payerName)}</span>
        </div>
        <div>
          <span class="lbl">Email Address</span>
          <span class="val">${escapeText(receipt.payerEmail || '—')}</span>
        </div>
        <div>
          <span class="lbl">Contact / Chapter</span>
          <span class="val">${escapeText([receipt.payerPhone, receipt.payerCity].filter(Boolean).join(' • ') || 'Pakistan')}</span>
        </div>
        <div>
          <span class="lbl">Merchant Till / Account</span>
          <span class="val mono">Easypaisa Till ID: ${escapeText(receipt.merchantTillNumber || '992191268')}</span>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Fee Description</th>
            <th>Payment Channel</th>
            <th>Transaction ID (TID)</th>
            <th style="text-align:right">Amount (PKR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeText(receipt.purpose)}</strong></td>
            <td>${escapeText(receipt.channel)}</td>
            <td class="mono">${escapeText(receipt.transactionId || 'Pending TID')}</td>
            <td style="text-align:right"><strong>PKR ${Number(receipt.amountPkr || 0).toLocaleString()}</strong></td>
          </tr>
          <tr class="total-row">
            <td colspan="3">Total Amount (${isVerified ? 'Paid & Settled' : 'Payable'})</td>
            <td style="text-align:right">PKR ${Number(receipt.amountPkr || 0).toLocaleString()}</td>
          </tr>
        </tbody>
      </table>

      <div class="bottom-grid">
        <div class="qr-verify">
          ${verifyQrDataUrl ? `<img src="${verifyQrDataUrl}" alt="Verification QR" />` : ''}
          <div style="font-size:10.5px;line-height:1.45;color:#334155;">
            <div style="font-weight:800;color:#0f172a;text-transform:uppercase;font-size:10px;letter-spacing:0.06em;">QR Authenticity Verification</div>
            <div><strong>Mode:</strong> ${escapeText(receipt.verificationMethod || (isVerified ? 'Email Auto-Match / Secretariat' : 'Merchant QR Verification'))}</div>
            ${verifiedDateFormatted ? `<div><strong>Verified On:</strong> ${escapeText(verifiedDateFormatted)}</div>` : ''}
            <div style="color:#475569;margin-top:2px;">Scan QR or verify online at <strong>/track</strong> using <span class="mono">${escapeText(verifyCode)}</span></div>
          </div>
        </div>

        <div class="sig-box">
          <img class="sig-img" src="${escapeText(sigUrl)}" alt="Authorized Signature" onerror="this.style.display='none'" />
          <div class="sig-line">Authorized Treasury Signatory</div>
          <div class="sig-role">NexGen Council Secretariat</div>
        </div>
      </div>
    </div>

    <div class="footer-bar">
      <span>Computer-generated official document • Valid with online QR verification</span>
      <span>admin@nexgencouncil.bond • nexgencouncil.bond</span>
    </div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=880,height=840');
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
      <div className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200 my-8 relative">
        {/* Top Official Dark Header with Council Logo */}
        <div className="bg-slate-950 text-white px-6 py-5 border-b-4 border-amber-400 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white p-1.5 border-2 border-amber-400 flex items-center justify-center shrink-0 shadow-sm">
              <img
                src="/logo.png"
                alt="NexGen Council Logo"
                className="w-full h-full object-contain"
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
              <p className="text-[10.5px] text-slate-300">
                Treasury &amp; Credentials Secretariat · Sialkot, Pakistan
              </p>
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
          {/* Primary Invoice / Receipt Meta */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Invoice Number</span>
              <strong className="font-mono text-indigo-950 text-sm">{receipt.invoiceNumber}</strong>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                {receipt.receiptNumber ? 'Official Receipt #' : 'Document Status'}
              </span>
              <strong className={`font-mono text-sm ${isVerified ? 'text-emerald-800' : 'text-amber-900'}`}>
                {receipt.receiptNumber || receipt.status}
              </strong>
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Application / Ref ID</span>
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
            <div>
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Issued On</span>
              <strong className="text-slate-900">{issuedDateFormatted}</strong>
            </div>
          </div>

          {/* Itemized Fee Table */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-amber-300 uppercase text-[10px] tracking-wider">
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
                  <td className="py-3 px-4 text-slate-700">
                    <span className="block">{receipt.channel}</span>
                    <span className="text-[10px] font-mono text-slate-500">
                      Till ID: {receipt.merchantTillNumber || '992191268'}
                    </span>
                  </td>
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

          {/* Verification QR Code + Authorized Signature Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="sm:col-span-8 flex items-center gap-3.5">
              {verifyQrDataUrl ? (
                <img
                  src={verifyQrDataUrl}
                  alt="Receipt Verification QR Code"
                  className="w-16 h-16 rounded-xl border border-slate-300 bg-white p-1 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl border border-slate-300 bg-white flex items-center justify-center shrink-0">
                  <QrCode className="w-7 h-7 text-slate-400" />
                </div>
              )}
              <div className="space-y-1 text-[11px] text-slate-600">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <ShieldCheck className={`w-4 h-4 shrink-0 ${isVerified ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <span>QR-Verified Council Document</span>
                </div>
                <p>
                  <strong>Method:</strong>{' '}
                  {receipt.verificationMethod || (isVerified ? 'Verified by Secretariat' : 'Merchant QR & Email Verification')}
                  {verifiedDateFormatted ? ` · ${verifiedDateFormatted}` : ''}
                </p>
                <a
                  href={verifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-indigo-800 font-semibold hover:underline"
                >
                  <span>Verify Code: {verifyCode}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="sm:col-span-4 text-left sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-200">
              <img
                src="/assets/minahil_signature.png"
                alt="Authorized Signature"
                className="h-9 object-contain sm:ml-auto mb-1"
                onError={e => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
              <div className="border-t border-slate-400 pt-1 text-[10.5px] font-bold text-slate-900">
                Authorized Treasury Signatory
              </div>
              <div className="text-[10px] text-slate-500 flex items-center sm:justify-end gap-1">
                <Building2 className="w-3 h-3" />
                <span>NexGen Secretariat</span>
              </div>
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
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
