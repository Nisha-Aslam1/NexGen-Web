export function sanitizeSafeUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  // Decode basic HTML entities and strip ASCII control chars/whitespace tricks
  const decoded = rawUrl
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16) || 0))
    .replace(/&#([0-9]+);?/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10) || 0))
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  if (!decoded) return null;
  if (decoded.startsWith('#')) {
    return decoded;
  }
  if (decoded.startsWith('/') && !decoded.startsWith('//') && !decoded.startsWith('/\\')) {
    return decoded;
  }
  if (/^(https?:|mailto:|tel:)/i.test(decoded)) {
    return decoded;
  }
  if (/^www\./i.test(decoded)) {
    return `https://${decoded}`;
  }
  return null;
}

export function hasRichHtmlTags(raw?: string | null): boolean {
  if (!raw) return false;
  return /<\/?(p|div|br|strong|b|em|i|u|s|strike|del|h[1-6]|ul|ol|li|blockquote|a|span)\b[^>]*>/i.test(raw);
}

export function stripRichTextToPlain(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  if (!/<[a-zA-Z!/]/.test(raw)) {
    return raw.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  }

  const withSpacing = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|ul|ol)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ');

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(withSpacing, 'text/html');
      const text = doc.body?.textContent || '';
      return text
        .replace(/\u00A0/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    } catch {
      // Fallback below
    }
  }

  return withSpacing
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function plainTextToRichHtml(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  if (/<[a-zA-Z!/]/.test(raw)) {
    return sanitizeRichHtmlClient(raw);
  }
  const paragraphs = raw.replace(/\r\n/g, '\n').split(/\n{2,}/);
  return paragraphs
    .map(p => `<p>${escapeHtmlText(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'H1',
  'H2',
  'H3',
  'H4',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'A',
  'DIV',
  'SPAN'
]);

const STRIP_COMPLETELY_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'FORM',
  'INPUT',
  'TEXTAREA',
  'BUTTON',
  'SELECT',
  'SVG',
  'MATH',
  'META',
  'LINK',
  'NOSCRIPT',
  'TEMPLATE',
  'BASE',
  'APPLET'
]);

const VOID_ALLOWED_TAGS = new Set(['BR']);

function extractAttrValue(attrString: string, attrName: string): string | null {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const match = attrString.match(re);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? null;
}

export function sanitizeRichHtmlServer(rawHtml?: unknown): string {
  if (typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';

  // Remove HTML comments completely
  let working = trimmed.replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous container tags along with all inner content (repeat to catch nested payloads)
  const dangerousBlockRe =
    /<(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link|noscript|template|base|applet)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  for (let i = 0; i < 4; i++) {
    const next = working.replace(dangerousBlockRe, '');
    if (next === working) break;
    working = next;
  }
  // Also strip unclosed or self-closing dangerous tags
  working = working.replace(
    /<\/?(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link|noscript|template|base|applet)\b[^>]*>/gi,
    ''
  );

  // If no HTML-like tags remain, return sanitized plain text
  if (!/<\/?[a-zA-Z]/.test(working)) {
    return working.replace(/[<>]/g, '').trim();
  }

  // Strict allowlist tag-by-tag serializer: drop disallowed tags & strip all untrusted attributes
  const cleaned = working
    .replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g, (_full, slash: string, rawTag: string, attrsRaw: string) => {
      const upperTag = rawTag.toUpperCase();
      if (STRIP_COMPLETELY_TAGS.has(upperTag) || !ALLOWED_TAGS.has(upperTag)) {
        return '';
      }

      const mappedTag = upperTag === 'H1' ? 'h2' : upperTag.toLowerCase();
      if (slash) {
        return VOID_ALLOWED_TAGS.has(upperTag) ? '' : `</${mappedTag}>`;
      }

      const safeAttrs: string[] = [];

      // Allow only safe text-align style
      const styleVal = extractAttrValue(attrsRaw, 'style');
      if (styleVal) {
        const alignMatch = styleVal.match(/\btext-align\s*:\s*(left|center|right)\b/i);
        if (alignMatch) {
          safeAttrs.push(`style="text-align: ${alignMatch[1].toLowerCase()}"`);
        }
      }

      if (mappedTag === 'a') {
        const hrefVal = extractAttrValue(attrsRaw, 'href');
        const safeHref = sanitizeSafeUrl(hrefVal);
        if (safeHref) {
          safeAttrs.push(`href="${escapeHtmlText(safeHref)}"`);
          if (!safeHref.startsWith('/')) {
            safeAttrs.push('target="_blank"');
            safeAttrs.push('rel="noopener noreferrer"');
          }
        }
        const ctaBtn = (extractAttrValue(attrsRaw, 'data-cta-btn') || '').toLowerCase();
        if (ctaBtn === 'primary' || ctaBtn === 'gold' || ctaBtn === 'outline') {
          safeAttrs.push(`data-cta-btn="${ctaBtn}"`);
        }
      }

      const attrJoin = safeAttrs.length > 0 ? ` ${safeAttrs.join(' ')}` : '';
      return VOID_ALLOWED_TAGS.has(upperTag) ? `<${mappedTag}${attrJoin}>` : `<${mappedTag}${attrJoin}>`;
    })
    .trim();

  if (!stripRichTextToPlain(cleaned)) {
    return '';
  }
  return cleaned;
}

export function sanitizeRichHtmlClient(rawHtml?: string | null): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  if (typeof DOMParser === 'undefined') {
    return sanitizeRichHtmlServer(rawHtml);
  }

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  const sanitizeNode = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (STRIP_COMPLETELY_TAGS.has(tag)) {
      return null;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      Array.from(el.childNodes).forEach(child => {
        const cleanChild = sanitizeNode(child);
        if (cleanChild) frag.appendChild(cleanChild);
      });
      return frag;
    }

    const mappedTag = tag === 'H1' ? 'h2' : tag.toLowerCase();
    const cleanEl = document.createElement(mappedTag);

    if (mappedTag === 'a') {
      const safeHref = sanitizeSafeUrl(el.getAttribute('href'));
      if (safeHref) {
        cleanEl.setAttribute('href', safeHref);
        if (!safeHref.startsWith('/')) {
          cleanEl.setAttribute('target', '_blank');
          cleanEl.setAttribute('rel', 'noopener noreferrer');
        }
      }
      const ctaBtn = (el.getAttribute('data-cta-btn') || '').toLowerCase();
      if (ctaBtn === 'primary' || ctaBtn === 'gold' || ctaBtn === 'outline') {
        cleanEl.setAttribute('data-cta-btn', ctaBtn);
      }
    }

    const align = (el.style?.textAlign || '').toLowerCase();
    if (align === 'left' || align === 'center' || align === 'right') {
      cleanEl.style.textAlign = align;
    }

    Array.from(el.childNodes).forEach(child => {
      const cleanChild = sanitizeNode(child);
      if (cleanChild) cleanEl.appendChild(cleanChild);
    });

    return cleanEl;
  };

  const container = document.createElement('div');
  Array.from(doc.body.childNodes).forEach(child => {
    const cleanChild = sanitizeNode(child);
    if (cleanChild) container.appendChild(cleanChild);
  });

  const result = container.innerHTML.trim();
  if (!stripRichTextToPlain(result)) {
    return '';
  }
  return result;
}

export interface ConfirmationTemplateVars {
  id?: string;
  registrationCode?: string;
  name?: string;
  fullName?: string;
  email?: string;
  eventTitle?: string;
  eventDate?: string;
  eventTime?: string;
  eventLocation?: string;
  programTitle?: string;
  startDate?: string;
  endDate?: string;
}

export function resolveConfirmationMessageTemplate(
  template?: string | null,
  vars: ConfirmationTemplateVars = {}
): string {
  if (!template || typeof template !== 'string') return '';
  const isHtml = hasRichHtmlTags(template);
  const encodeVal = (v?: string): string => {
    const clean = (v || '').trim();
    return isHtml ? escapeHtmlText(clean) : clean;
  };

  const passId = vars.registrationCode || vars.id || '';
  const delegateName = vars.fullName || vars.name || '';

  const replacements: Record<string, string> = {
    id: encodeVal(passId),
    registrationcode: encodeVal(passId),
    passcode: encodeVal(passId),
    code: encodeVal(passId),
    name: encodeVal(delegateName),
    fullname: encodeVal(delegateName),
    email: encodeVal(vars.email),
    eventtitle: encodeVal(vars.eventTitle),
    event: encodeVal(vars.eventTitle),
    eventdate: encodeVal(vars.eventDate),
    eventtime: encodeVal(vars.eventTime),
    eventlocation: encodeVal(vars.eventLocation),
    programtitle: encodeVal(vars.programTitle),
    program: encodeVal(vars.programTitle),
    startdate: encodeVal(vars.startDate),
    enddate: encodeVal(vars.endDate)
  };

  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const normalizedKey = key.trim().toLowerCase();
    return normalizedKey in replacements ? replacements[normalizedKey] : match;
  });
}
