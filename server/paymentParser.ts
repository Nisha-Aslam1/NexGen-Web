import type { EmailButton, PaymentAlertRecord } from '../src/types.ts';

export interface ParsedPaymentEmail {
  provider: PaymentAlertRecord['provider'];
  amountPkr?: number;
  tid?: string;
  tidNormalized?: string;
  senderAccount?: string;
  normalizedText: string;
  snippet: string;
  isLikelyPayment: boolean;
}

export function normalizeTid(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .toUpperCase()
    .replace(/[\s#]+/g, '');
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectProvider(fullText: string, sender = ''): PaymentAlertRecord['provider'] {
  const hay = `${sender} ${fullText}`.toLowerCase();
  if (
    hay.includes('easypaisa') ||
    hay.includes('telenor microfinance') ||
    hay.includes('telenorbank') ||
    hay.includes('tmfb') ||
    hay.includes('992191268')
  ) {
    return 'Easypaisa';
  }
  if (hay.includes('jazzcash') || hay.includes('mobilink microfinance')) {
    return 'JazzCash';
  }
  if (hay.includes('raast') || hay.includes('nayapay') || hay.includes('sadapay')) {
    return 'Raast';
  }
  if (
    hay.includes('ibft') ||
    hay.includes('meezan') ||
    hay.includes('hbl') ||
    hay.includes('ubl') ||
    hay.includes('mcb') ||
    hay.includes('alfalah') ||
    hay.includes('allied bank') ||
    hay.includes('faysal') ||
    hay.includes('habib') ||
    hay.includes('bank')
  ) {
    return 'Bank';
  }
  return 'Other';
}

function parseAmountValue(rawNum: string): number | undefined {
  const cleaned = rawNum.replace(/,/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 50_000_000) return undefined;
  return Math.round(parsed);
}

function extractAmountPkr(text: string): number | undefined {
  // Priority 1: Context-rich credit/received phrase ("received Rs. 2,000", "credited with PKR 2,000.00", "payment of Rs 2000")
  const contextPatterns = [
    /(?:received|credited(?:\s+with)?|payment(?:\s+of)?|amount(?:\s+received)?|paid|transferred)\s*(?:is|of|:|=)?\s*(?:PKR|Rs\.?|RS\.?)\s*[:=-]?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?/gi,
    /(?:PKR|Rs\.?|RS\.?)\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?\s*(?:has\s+been\s+)?(?:received|credited|paid)/gi
  ];

  for (const regex of contextPatterns) {
    const match = regex.exec(text);
    if (match && match[1]) {
      const val = parseAmountValue(match[1]);
      if (val) return val;
    }
  }

  // Priority 2: Any PKR / Rs occurrence NOT preceded by "balance" / "avail" / "new balance"
  const currencyRegex = /([a-zA-Z\s]{0,20})(?:PKR|Rs\.?|RS\.?)\s*[:=-]?\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?/gi;
  let m: RegExpExecArray | null;
  while ((m = currencyRegex.exec(text)) !== null) {
    const prefix = (m[1] || '').toLowerCase();
    if (prefix.includes('balance') || prefix.includes('bal') || prefix.includes('limit') || prefix.includes('fee')) {
      continue;
    }
    const val = parseAmountValue(m[2]);
    if (val) return val;
  }

  // Priority 3: Trailing currency ("2,000 PKR" or "2000 Rs" or "Rs.2,000/-")
  const trailingRegex = /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?\s*(?:PKR|Rs\.?|\/-)/gi;
  const trailing = trailingRegex.exec(text);
  if (trailing && trailing[1]) {
    const val = parseAmountValue(trailing[1]);
    if (val) return val;
  }

  // Priority 4: Labeled Amount without currency ("Amount: 2,000" or "Amount = 2000")
  const labeledAmountRegex = /\bAmount\s*[:=-]\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?/gi;
  const labeled = labeledAmountRegex.exec(text);
  if (labeled && labeled[1]) {
    return parseAmountValue(labeled[1]);
  }

  return undefined;
}

function isLikelyPhoneOrTill(token: string, merchantTill?: string): boolean {
  const digits = token.replace(/\D/g, '');
  if (!digits) return false;
  if (merchantTill && digits === merchantTill.replace(/\D/g, '')) return true;
  if (digits === '992191268') return true;
  // Pakistani mobile format 03XXXXXXXXX (11 digits) or 923XXXXXXXXX (12 digits)
  if (/^03\d{9}$/.test(digits)) return true;
  if (/^923\d{9}$/.test(digits)) return true;
  return false;
}

function extractTransactionId(text: string, merchantTill?: string): string | undefined {
  // Priority 1: Labeled TID / Transaction ID / Trx ID / Ref No / STAN / RRN
  const labeledPatterns = [
    /(?:Transaction\s*(?:ID|No|Number|#)|Trx\.?\s*(?:ID|No|#)|Txn\.?\s*(?:ID|No|#)|TID|T\.I\.D|Ref(?:erence)?\s*(?:No|Number|ID|#)?|STAN|RRN|Receipt\s*(?:No|ID|#))\s*[:#=-]?\s*([A-Z0-9][A-Z0-9-]{4,24})/gi,
    /\bID\s*[:#=-]\s*([A-Z0-9][A-Z0-9-]{5,24})/gi
  ];

  for (const regex of labeledPatterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const candidate = normalizeTid(match[1]);
      if (candidate.length >= 6 && !isLikelyPhoneOrTill(candidate, merchantTill)) {
        return candidate;
      }
    }
  }

  // Priority 2: Standalone 8–18 digit numeric transaction reference (excluding phone numbers & merchant till)
  const numericMatches = text.match(/\b[0-9]{8,18}\b/g) || [];
  for (const rawNum of numericMatches) {
    if (!isLikelyPhoneOrTill(rawNum, merchantTill)) {
      return normalizeTid(rawNum);
    }
  }

  return undefined;
}

function extractSenderAccount(text: string): string | undefined {
  const phoneMatch = text.match(/(?:from|by|sender|a\/c)\s*(?:no\.?|number|account)?\s*[:#-]?\s*(\+?92\s*3\d{2}[-\s]?\d{7}|03\d{2}[-\s]?\d{7})/i);
  if (phoneMatch && phoneMatch[1]) {
    return phoneMatch[1].trim();
  }
  const anyPhone = text.match(/\b(03\d{2}[-\s]?\d{7}|\+923\d{9})\b/);
  if (anyPhone && anyPhone[1]) {
    return anyPhone[1].trim();
  }
  return undefined;
}

export function parsePaymentEmailText(input: {
  subject?: string;
  sender?: string;
  text?: string;
  html?: string;
  merchantTill?: string;
}): ParsedPaymentEmail {
  const subject = String(input.subject || '').trim();
  const sender = String(input.sender || '').trim();
  const rawBodyText = String(input.text || '').trim() || stripHtmlToText(String(input.html || ''));
  const combinedText = [subject, rawBodyText].filter(Boolean).join('\n').trim();

  const tid = extractTransactionId(combinedText, input.merchantTill);
  const tidNorm = normalizeTid(tid);
  const amount = extractAmountPkr(combinedText);
  const provider = detectProvider(combinedText, sender);
  const lowCombined = `${sender} ${combinedText}`.toLowerCase();
  const isOutgoingReceipt =
    subject.toLowerCase().includes('official payment receipt') ||
    lowCombined.includes('nexgen council • official paid receipt');
  const hasFinancialSignal =
    /\b(easypaisa|jazzcash|raast|telenorbank|nayapay|sadapay|payment received|funds received|amount received|credited|992191268)\b/i.test(
      lowCombined
    );
  const isLikely = !isOutgoingReceipt && Boolean(amount || tid || provider !== 'Other' || hasFinancialSignal);
  const snippet = combinedText.length > 280 ? `${combinedText.slice(0, 277)}...` : combinedText;

  return {
    provider,
    amountPkr: amount,
    tid,
    tidNormalized: tidNorm,
    senderAccount: extractSenderAccount(combinedText),
    normalizedText: combinedText.slice(0, 4000),
    snippet,
    isLikelyPayment: isLikely
  };
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPaymentReceiptEmail(opts: {
  payerName: string;
  invoiceNumber: string;
  receiptNumber?: string;
  referenceCode?: string;
  description?: string;
  purpose?: string;
  customNote?: string;
  amountPkr: number;
  channel: string;
  merchantTillNumber?: string;
  transactionId?: string;
  verifiedAt?: string;
  verificationMethod?: string;
  siteUrl?: string;
}): {
  subject: string;
  html: string;
  message: string;
  buttons: EmailButton[];
} {
  const rawName = String(opts.payerName || 'Applicant').trim() || 'Applicant';
  const safeName = escapeHtml(rawName);
  const safeInvoice = escapeHtml(opts.invoiceNumber);
  const safeReceipt = escapeHtml(opts.receiptNumber || opts.invoiceNumber);
  const safeRef = opts.referenceCode ? escapeHtml(opts.referenceCode) : '';
  const descText = opts.purpose || opts.description || 'Official Council Fee';
  const safeDesc = escapeHtml(descText);
  const safeAmount = `PKR ${Number(opts.amountPkr || 0).toLocaleString()}`;
  const safeChannel = escapeHtml(opts.channel);
  const safeTill = opts.merchantTillNumber ? escapeHtml(opts.merchantTillNumber) : '';
  const safeTid = escapeHtml(opts.transactionId || 'Verified via Secretariat');
  const safeMethod = escapeHtml(opts.verificationMethod || 'Email Auto-Match');
  const safeCustomNote =
    opts.customNote && opts.customNote.trim()
      ? escapeHtml(opts.customNote.trim()).replace(/\n/g, '<br />')
      : '';
  const dateDisplay = new Date(opts.verifiedAt || new Date().toISOString()).toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  let baseUrl = String(opts.siteUrl || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  if (!baseUrl || /localhost|127\.0\.0\.1/i.test(baseUrl)) {
    baseUrl = 'https://nexgencouncil.bond';
  }
  const verifyCode = opts.receiptNumber || opts.invoiceNumber || opts.referenceCode || '';
  const verifyLink = `${baseUrl}/track?code=${encodeURIComponent(verifyCode)}`;
  const appTrackLink = opts.referenceCode
    ? `${baseUrl}/track?code=${encodeURIComponent(opts.referenceCode)}`
    : verifyLink;

  const subject = `Official Payment Receipt (${opts.receiptNumber || opts.invoiceNumber}) — ${safeAmount} | NexGen Council`;

  const buttons: EmailButton[] = [
    {
      id: 'view_paid_receipt',
      label: 'View & Print Official Paid Receipt →',
      url: verifyLink,
      style: 'amber',
      align: 'center'
    }
  ];

  if (opts.referenceCode && opts.referenceCode !== verifyCode) {
    buttons.push({
      id: 'track_application_status',
      label: 'Track Membership Application Status →',
      url: appTrackLink,
      style: 'primary',
      align: 'center'
    });
  }

  const html = `
    <p style="margin: 0 0 14px 0; font-size: 16px; color: #ffffff; font-weight: 700;">
      Dear ${safeName},
    </p>
    <p style="margin: 0 0 16px 0; color: #e2e8f0; font-size: 14.5px; line-height: 1.65;">
      This is your official Treasury settlement notice confirming that your payment of <strong style="color: #34d399;">${safeAmount}</strong> has been verified and recorded by <strong style="color: #fbbf24;">NexGen Women Empowerment &amp; Youth Leadership Council</strong>.
    </p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 20px 0; background-color: #020617; border: 1px solid #065f46; border-left: 4px solid #10b981; border-radius: 12px;">
      <tr>
        <td style="padding: 16px 18px 12px 18px; border-bottom: 1px solid #1e293b;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td>
                <div style="font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #fbbf24;">
                  Treasury &amp; Secretariat • Official Paid Receipt
                </div>
                <div style="font-size: 19px; font-weight: 800; color: #ffffff; margin-top: 3px; font-family: monospace;">
                  ${safeReceipt}
                </div>
              </td>
              <td align="right" valign="middle">
                <span style="display: inline-block; padding: 5px 12px; border-radius: 999px; background-color: #064e3b; color: #34d399; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em;">
                  PAID &amp; VERIFIED
                </span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding: 14px 18px 16px 18px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="4" border="0" style="font-size: 13px; color: #e2e8f0;">
            <tr><td width="42%" style="color: #94a3b8;">Payer / Applicant:</td><td style="color: #ffffff; font-weight: 700;">${safeName}</td></tr>
            <tr><td style="color: #94a3b8;">Invoice Number:</td><td style="color: #ffffff; font-family: monospace; font-weight: 600;">${safeInvoice}</td></tr>
            ${safeRef ? `<tr><td style="color: #94a3b8;">Application Ref:</td><td style="color: #fbbf24; font-family: monospace; font-weight: 700;">${safeRef}</td></tr>` : ''}
            <tr><td style="color: #94a3b8;">Fee Description:</td><td style="color: #ffffff; font-weight: 600;">${safeDesc}</td></tr>
            <tr><td style="color: #94a3b8;">Amount Settled:</td><td style="color: #34d399; font-weight: 800; font-size: 15px;">${safeAmount}</td></tr>
            <tr><td style="color: #94a3b8;">Payment Channel:</td><td style="color: #ffffff;">${safeChannel}${safeTill ? ` (Till ${safeTill})` : ''}</td></tr>
            <tr><td style="color: #94a3b8;">Transaction ID (TID):</td><td style="color: #fbbf24; font-family: monospace; font-weight: 700;">${safeTid}</td></tr>
            <tr><td style="color: #94a3b8;">Verification Mode:</td><td style="color: #ffffff;">${safeMethod}</td></tr>
            <tr><td style="color: #94a3b8;">Verified Timestamp:</td><td style="color: #ffffff;">${escapeHtml(dateDisplay)}</td></tr>
          </table>
        </td>
      </tr>
    </table>

    ${
      safeCustomNote
        ? `<blockquote style="margin: 16px 0; padding: 12px 16px; border-left: 3px solid #10b981; background-color: #1e293b; color: #f8fafc; border-radius: 8px; font-size: 13.5px;">
            <strong style="color: #34d399;">Treasury &amp; Secretariat Note:</strong><br />
            ${safeCustomNote}
          </blockquote>`
        : ''
    }

    <div style="margin: 16px 0; padding: 14px 16px; background-color: #1e293b; border-radius: 10px; font-size: 13px; color: #e2e8f0; line-height: 1.65;">
      <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #fbbf24; margin-bottom: 6px;">
        Receipt Authenticity &amp; Next Steps
      </div>
      <div>• This receipt carries a verifiable Secretariat Receipt Number (<strong>${safeReceipt}</strong>) tied to your application ledger.</div>
      <div>• You can view, verify, or print your official A4 PDF Paid Receipt anytime via <a href="${escapeHtml(verifyLink)}" style="color: #fbbf24; text-decoration: underline;">${escapeHtml(baseUrl)}/track</a>.</div>
    </div>

    <p style="margin: 16px 0 0 0; color: #cbd5e1; font-size: 13.5px; line-height: 1.6;">
      Warm institutional regards,<br />
      <strong style="color: #ffffff;">Office of Treasury &amp; Membership Secretariat</strong><br />
      <span style="color: #94a3b8;">NexGen Women Empowerment &amp; Youth Leadership Council — Sialkot, Pakistan</span>
    </p>
  `.trim();

  const message = [
    `Dear ${rawName},`,
    '',
    `Your payment of ${safeAmount} has been verified and recorded by NexGen Women Empowerment & Youth Leadership Council.`,
    '',
    `Receipt Number: ${opts.receiptNumber || opts.invoiceNumber}`,
    `Invoice Number: ${opts.invoiceNumber}`,
    opts.referenceCode ? `Application Ref: ${opts.referenceCode}` : '',
    `Purpose: ${descText}`,
    `Channel: ${opts.channel}${opts.merchantTillNumber ? ` (Till ${opts.merchantTillNumber})` : ''}`,
    `Transaction ID (TID): ${opts.transactionId || 'Verified via Secretariat'}`,
    `Verification Mode: ${opts.verificationMethod || 'Email Auto-Match'}`,
    `Verified On: ${dateDisplay}`,
    opts.customNote?.trim() ? `\nTreasury Note: ${opts.customNote.trim()}` : '',
    '',
    `View, verify, or print your official receipt anytime at: ${verifyLink}`,
    '',
    'Office of Treasury & Membership Secretariat',
    'NexGen Women Empowerment & Youth Leadership Council'
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, message, buttons };
}
