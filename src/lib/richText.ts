export function sanitizeSafeUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^www\./i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return null;
}

export function hasRichHtmlTags(raw?: string | null): boolean {
  if (!raw) return false;
  return /<\/?(p|div|br|strong|b|em|i|u|s|strike|del|h[1-6]|ul|ol|li|blockquote|a|span)\b[^>]*>/i.test(raw);
}

export function stripRichTextToPlain(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  if (!hasRichHtmlTags(raw)) {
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
  if (hasRichHtmlTags(raw)) {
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
  'LINK'
]);

export function sanitizeRichHtmlServer(rawHtml?: unknown): string {
  if (typeof rawHtml !== 'string') return '';
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';
  if (!hasRichHtmlTags(trimmed)) {
    return trimmed;
  }

  let cleaned = trimmed
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link)\b[\s\S]*?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (_m, d1, d2) => {
      const candidate = d1 !== undefined ? d1 : d2;
      const safe = sanitizeSafeUrl(candidate);
      return safe ? `href="${escapeHtmlText(safe)}"` : 'href="#"';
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
