import { PaymentAlertRecord } from '../src/types.ts';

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
  if (hay.includes('easypaisa') || hay.includes('telenor microfinance') || hay.includes('992191268')) {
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

  // Priority 3: Trailing currency ("2,000 PKR" or "2000 Rs")
  const trailingRegex = /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?\s*(?:PKR|Rs\.?)/gi;
  const trailing = trailingRegex.exec(text);
  if (trailing && trailing[1]) {
    return parseAmountValue(trailing[1]);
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
  const isLikely = Boolean(amount || tid || provider !== 'Other');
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
  transactionId?: string;
  verifiedAt?: string;
  verificationMethod?: string;
  siteUrl?: string;
}): {
  subject: string;
  html: string;
  message: string;
} {
  const safeName = escapeHtml(opts.payerName);
  const safeInvoice = escapeHtml(opts.invoiceNumber);
  const safeReceipt = escapeHtml(opts.receiptNumber || opts.invoiceNumber);
  const safeRef = opts.referenceCode ? escapeHtml(opts.referenceCode) : '';
  const descText = opts.purpose || opts.description || 'Official Council Fee';
  const safeDesc = escapeHtml(descText);
  const safeAmount = `PKR ${Number(opts.amountPkr || 0).toLocaleString()}`;
  const safeChannel = escapeHtml(opts.channel);
  const safeTid = escapeHtml(opts.transactionId || 'Verified via Secretariat');
  const safeMethod = escapeHtml(opts.verificationMethod || 'Email Auto-Match');
  const dateDisplay = new Date(opts.verifiedAt || new Date().toISOString()).toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
  const baseUrl = (opts.siteUrl || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  const verifyCode = opts.receiptNumber || opts.invoiceNumber || opts.referenceCode || '';
  const verifyLink = `${baseUrl}/track?code=${encodeURIComponent(verifyCode)}`;

  const subject = `Official Payment Receipt (${safeReceipt}) — ${safeAmount} | NexGen Council`;

  const html = `
    <p style="margin-top:0;">Dear <strong>${safeName}</strong>,</p>
    <p>This is your official payment receipt confirming that your payment of <strong>${safeAmount}</strong> has been verified by <strong>NexGen Women Empowerment &amp; Youth Leadership Council</strong>.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;background:#0f172a;border:2px solid #1e293b;border-radius:14px;overflow:hidden;">
      <tr>
        <td style="padding:18px 20px;border-bottom:3px solid #f59e0b;background:#0f172a;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr>
              <td style="width:52px;vertical-align:middle;">
                <img src="${escapeHtml(baseUrl)}/logo.png" alt="NexGen Council" width="44" height="44" style="display:block;border-radius:10px;background:#ffffff;padding:3px;" />
              </td>
              <td style="padding-left:12px;vertical-align:middle;">
                <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.4px;color:#fbbf24;font-weight:700;">NexGen Council • Official Paid Receipt</div>
                <div style="font-size:19px;font-weight:700;color:#ffffff;margin-top:2px;font-family:monospace;">${safeReceipt}</div>
              </td>
              <td align="right" style="vertical-align:middle;">
                <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#10b981;color:#0f172a;font-size:10px;font-weight:800;text-transform:uppercase;">PAID &amp; VERIFIED</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 20px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" style="font-size:13px;color:#cbd5e1;">
            <tr><td style="color:#94a3b8;width:42%;">Invoice Number:</td><td style="color:#ffffff;font-family:monospace;font-weight:600;">${safeInvoice}</td></tr>
            ${safeRef ? `<tr><td style="color:#94a3b8;">Application Ref:</td><td style="color:#fbbf24;font-family:monospace;font-weight:600;">${safeRef}</td></tr>` : ''}
            <tr><td style="color:#94a3b8;">Purpose:</td><td style="color:#ffffff;font-weight:600;">${safeDesc}</td></tr>
            <tr><td style="color:#94a3b8;">Amount Paid:</td><td style="color:#34d399;font-weight:700;font-size:15px;">${safeAmount}</td></tr>
            <tr><td style="color:#94a3b8;">Payment Channel:</td><td style="color:#ffffff;">${safeChannel}</td></tr>
            <tr><td style="color:#94a3b8;">Transaction ID (TID):</td><td style="color:#ffffff;font-family:monospace;">${safeTid}</td></tr>
            <tr><td style="color:#94a3b8;">Verification Mode:</td><td style="color:#ffffff;">${safeMethod}</td></tr>
            <tr><td style="color:#94a3b8;">Verified On:</td><td style="color:#ffffff;">${escapeHtml(dateDisplay)}</td></tr>
          </table>
        </td>
      </tr>
    </table>
    <p>You can verify authenticity or print your official PDF receipt anytime at: <a href="${escapeHtml(verifyLink)}">${escapeHtml(verifyLink)}</a></p>
    <p style="margin-bottom:0;">Warm regards,<br/><strong>Treasury &amp; Membership Secretariat</strong><br/>NexGen Council • Sialkot, Pakistan</p>
  `.trim();

  const message = [
    `Dear ${opts.payerName},`,
    '',
    `Your payment of ${safeAmount} has been verified by NexGen Council.`,
    `Receipt Number: ${opts.receiptNumber || opts.invoiceNumber}`,
    `Invoice Number: ${opts.invoiceNumber}`,
    opts.referenceCode ? `Application Ref: ${opts.referenceCode}` : '',
    `Purpose: ${descText}`,
    `Channel: ${opts.channel}`,
    `Transaction ID (TID): ${opts.transactionId || 'Verified via Secretariat'}`,
    `Verified On: ${dateDisplay}`,
    '',
    `Verify or print anytime at: ${verifyLink}`
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, message };
}
