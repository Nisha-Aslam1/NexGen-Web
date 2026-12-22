import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type {
  CertificateTemplateTheme,
  EventCertificate,
  EventCertificateCategory,
  SignatoryProfile
} from '../src/types.ts';
import { mongoGetMedia } from './mongo.ts';

/**
 * Server-side A4 landscape certificate generator.
 * Supports 5 museum-grade visual themes:
 *   - royal-ivory       (Parchment + Navy + Gold classic crest)
 *   - obsidian-gold     (Midnight navy gala + Champagne gold foil)
 *   - emerald-heritage  (Crisp white + Forest emerald + Antique brass)
 *   - crimson-honor     (Alabaster + Burgundy + Bronze gold)
 *   - modern-editorial  (Pure white + Architectural slate + Amber bar)
 */

const PAGE_W = 297;
const PAGE_H = 210;
const DW = 2480;
const DH = 1754;
const K = PAGE_W / DW;
const M = (px: number) => px * K;
const PT = (px: number) => (px * K * 72) / 25.4;

type RGB = [number, number, number];

interface PdfThemePalette {
  paper: RGB;
  isDark: boolean;
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  accentBright: RGB;
  bodyText: RGB;
  muted: RGB;
  rule: RGB;
  glow: RGB;
  qrBg: RGB;
}

const PDF_THEMES: Record<CertificateTemplateTheme, PdfThemePalette> = {
  'royal-ivory': {
    paper: [251, 249, 245],
    isDark: false,
    primary: [22, 42, 77],
    secondary: [30, 58, 138],
    accent: [184, 138, 40],
    accentBright: [212, 175, 55],
    bodyText: [28, 25, 23],
    muted: [100, 116, 139],
    rule: [217, 207, 184],
    glow: [255, 255, 255],
    qrBg: [255, 255, 255]
  },
  'obsidian-gold': {
    paper: [13, 21, 38],
    isDark: true,
    primary: [248, 244, 234],
    secondary: [226, 198, 117],
    accent: [212, 175, 55],
    accentBright: [243, 220, 138],
    bodyText: [226, 232, 240],
    muted: [148, 163, 184],
    rule: [51, 65, 85],
    glow: [30, 46, 78],
    qrBg: [255, 255, 255]
  },
  'emerald-heritage': {
    paper: [249, 252, 249],
    isDark: false,
    primary: [15, 61, 46],
    secondary: [22, 101, 52],
    accent: [180, 136, 46],
    accentBright: [212, 168, 67],
    bodyText: [31, 41, 55],
    muted: [91, 107, 101],
    rule: [201, 221, 212],
    glow: [255, 255, 255],
    qrBg: [255, 255, 255]
  },
  'crimson-honor': {
    paper: [253, 251, 250],
    isDark: false,
    primary: [88, 28, 36],
    secondary: [127, 29, 29],
    accent: [169, 123, 46],
    accentBright: [207, 160, 73],
    bodyText: [38, 33, 33],
    muted: [110, 95, 95],
    rule: [228, 212, 206],
    glow: [255, 255, 255],
    qrBg: [255, 255, 255]
  },
  'modern-editorial': {
    paper: [255, 255, 255],
    isDark: false,
    primary: [15, 23, 42],
    secondary: [51, 65, 85],
    accent: [180, 83, 9],
    accentBright: [217, 119, 6],
    bodyText: [30, 41, 59],
    muted: [100, 116, 139],
    rule: [203, 213, 225],
    glow: [248, 250, 252],
    qrBg: [255, 255, 255]
  }
};

const RED: RGB = [185, 28, 28];

const mix = (c: RGB, bg: RGB, a: number): RGB => [
  Math.round(c[0] * a + bg[0] * (1 - a)),
  Math.round(c[1] * a + bg[1] * (1 - a)),
  Math.round(c[2] * a + bg[2] * (1 - a))
];

const rgbToHex = (c: RGB): string =>
  `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

/* ───────────────────────── text helpers ───────────────────────── */
function sanitizePdfText(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B7/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizePdfMultilineText(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B7/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .split('\n')
    .map(l => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function formatRecipientName(title?: string, name?: string): string {
  const cleanName = sanitizePdfText(name || '');
  if (!cleanName) return 'Honored Recipient';
  const formattedName = cleanName
    .split(/\s+/)
    .map(w => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
  const cleanTitle = sanitizePdfText(title || '');
  return cleanTitle ? `${cleanTitle} ${formattedName}` : formattedName;
}

function formatReadableDate(raw?: string): string {
  if (!raw || !raw.trim()) return 'Official Session';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(raw);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function getCertificateSubtitle(cat: EventCertificateCategory): string {
  switch (cat) {
    case 'Achievement':
      return 'OF MERIT & ACHIEVEMENT';
    case 'Appreciation':
      return 'OF APPRECIATION';
    case 'Leadership':
      return 'OF LEADERSHIP & CIVIC IMPACT';
    case 'Speaker':
      return 'OF DISTINGUISHED SPEAKING';
    case 'Organizer':
      return 'OF ORGANIZATIONAL EXCELLENCE';
    case 'Volunteer Service':
      return 'OF EXEMPLARY VOLUNTEER SERVICE';
    case 'Recognition':
      return 'OF SPECIAL RECOGNITION';
    case 'Excellence':
      return 'OF EXCELLENCE & DEDICATION';
    case 'Completion':
      return 'OF PROGRAM COMPLETION';
    case 'Honorary':
      return 'OF HONORARY COMMENDATION';
    case 'Membership':
      return 'OF OFFICIAL MEMBERSHIP';
    case 'Participation':
    default:
      return 'OF PARTICIPATION';
  }
}

/* ───────────────────────── assets ───────────────────────── */
function detectImageFormat(buffer: Buffer): 'PNG' | 'JPEG' | null {
  if (buffer.length < 8) return null;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'PNG';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'JPEG';
  }
  return null;
}

function loadPublicAssetDataUrl(relPath: string): string | null {
  const candidates = [path.join(process.cwd(), 'public', relPath), path.join(process.cwd(), 'dist', relPath)];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function loadProtectedAssetDataUrl(filename?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!filename || !filename.trim()) return null;
  const safeName = path.basename(filename.trim());
  const protectedPath = path.join(process.cwd(), 'data', 'protected_assets', safeName);
  try {
    if (fs.existsSync(protectedPath)) {
      const buf = fs.readFileSync(protectedPath);
      const fmt = detectImageFormat(buf);
      if (fmt) {
        const mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
        return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, format: fmt };
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const media = await mongoGetMedia(safeName);
    if (media?.dataUrl) {
      if (/^data:image\/png/i.test(media.dataUrl)) return { dataUrl: media.dataUrl, format: 'PNG' };
      if (/^data:image\/(?:jpeg|jpg)/i.test(media.dataUrl)) return { dataUrl: media.dataUrl, format: 'JPEG' };
    }
  } catch {
    /* ignore */
  }

  return null;
}

async function loadSignatureAsset(rawUrl?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  if (/^data:image\/png(?:;[^;,=]+=[^;,]+)*;base64,/i.test(trimmed)) {
    return { dataUrl: trimmed, format: 'PNG' };
  }
  if (/^data:image\/(?:jpeg|jpg)(?:;[^;,=]+=[^;,]+)*;base64,/i.test(trimmed)) {
    return { dataUrl: trimmed, format: 'JPEG' };
  }

  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    const safeName = path.basename(trimmed);
    const candidates = [
      path.join(process.cwd(), 'public', 'uploads', safeName),
      path.join(process.cwd(), 'data', 'uploads', safeName)
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          const buf = fs.readFileSync(p);
          const fmt = detectImageFormat(buf);
          if (fmt) {
            const mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
            return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, format: fmt };
          }
        }
      } catch {
        /* ignore */
      }
    }
    try {
      const media = await mongoGetMedia(safeName);
      if (media?.dataUrl) {
        if (/^data:image\/png/i.test(media.dataUrl)) return { dataUrl: media.dataUrl, format: 'PNG' };
        if (/^data:image\/(?:jpeg|jpg)/i.test(media.dataUrl)) return { dataUrl: media.dataUrl, format: 'JPEG' };
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  if (trimmed.startsWith('/assets/') || trimmed.startsWith('assets/')) {
    const rel = trimmed.replace(/^\/+/, '');
    const assetData = loadPublicAssetDataUrl(rel);
    if (assetData) return { dataUrl: assetData, format: 'PNG' };
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const resp = await fetch(trimmed, { signal: AbortSignal.timeout(4500) });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        const fmt = detectImageFormat(buf);
        if (fmt) {
          const mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
          return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, format: fmt };
        }
      }
    } catch {
      /* ignore */
    }
  }

  return null;
}

function drawContainPdfImage(
  doc: jsPDF,
  asset: { dataUrl: string; format: 'PNG' | 'JPEG' },
  x: number,
  y: number,
  w: number,
  h: number
) {
  try {
    const props = doc.getImageProperties(asset.dataUrl);
    const imgRatio = (props.width || 1) / (props.height || 1);
    const boxRatio = w / h;
    let dw = w;
    let dh = h;
    if (imgRatio > boxRatio) dh = w / imgRatio;
    else dw = h * imgRatio;
    doc.addImage(asset.dataUrl, asset.format, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh, undefined, 'FAST');
  } catch {
    /* ignore broken image */
  }
}

const FONT_DIRS = [
  path.join(process.cwd(), 'public', 'fonts'),
  path.join(process.cwd(), 'dist', 'fonts'),
  path.join(process.cwd(), 'public', 'assets', 'fonts')
];

function registerFamily(doc: jsPDF, family: string, files: Record<string, string>): boolean {
  try {
    const dir = FONT_DIRS.find(d => Object.values(files).every(f => fs.existsSync(path.join(d, f))));
    if (!dir) return false;
    for (const [style, file] of Object.entries(files)) {
      doc.addFileToVFS(file, fs.readFileSync(path.join(dir, file)).toString('base64'));
      doc.addFont(file, family, style);
    }
    return true;
  } catch {
    return false;
  }
}

/* ───────────────────────── drawing helpers ───────────────────────── */
function withOpacity(doc: jsPDF, opacity: number, fn: () => void) {
  const GState = (doc as any).GState;
  doc.saveGraphicsState();
  try {
    if (GState) doc.setGState(new GState({ opacity }));
    fn();
  } finally {
    doc.restoreGraphicsState();
  }
}

function drawDiamond(doc: jsPDF, x: number, y: number, half: number, color: RGB) {
  doc.setFillColor(...color);
  doc.lines(
    [
      [half, half],
      [-half, half],
      [-half, -half]
    ],
    x,
    y - half,
    [1, 1],
    'F',
    true
  );
}

function drawPolygon(doc: jsPDF, pts: Array<[number, number]>, color: RGB) {
  const [sx, sy] = pts[0];
  const rel: number[][] = [];
  for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
  doc.setFillColor(...color);
  doc.lines(rel, sx, sy, [1, 1], 'F', true);
}

function drawCornerArc(doc: jsPDF, cx: number, cy: number, dx: number, dy: number, r: number) {
  const k = 0.5523 * r;
  const sx = cx + dx * r;
  const sy = cy;
  const ex = cx;
  const ey = cy + dy * r;
  doc.lines(
    [[cx + dx * r - sx, cy + dy * k - sy, cx + dx * k - sx, cy + dy * r - sy, ex - sx, ey - sy]],
    sx,
    sy,
    [1, 1],
    'S',
    false
  );
}

function trackedWidth(doc: jsPDF, text: string, tracking: number): number {
  return doc.getTextWidth(text) + tracking * Math.max(0, text.length - 1);
}

function drawTracked(doc: jsPDF, text: string, cx: number, y: number, tracking: number) {
  const w = trackedWidth(doc, text, tracking);
  doc.text(text, cx - w / 2, y, { charSpace: tracking });
}

function fitFont(doc: jsPDF, text: string, maxW: number, startPx: number, minPx: number, tracking = 0): number {
  let px = startPx;
  doc.setFontSize(PT(px));
  while (px > minPx && trackedWidth(doc, text, tracking) > maxW) {
    px -= 2;
    doc.setFontSize(PT(px));
  }
  return px;
}

/* ───────────────────────── main ───────────────────────── */
export async function generateEventCertificatePdfBuffer(params: {
  certificate: EventCertificate;
  siteUrl?: string;
  signatory?: SignatoryProfile | null;
  coSignatory?: SignatoryProfile | null;
}): Promise<Buffer> {
  const { certificate, signatory, coSignatory } = params;
  const themeId: CertificateTemplateTheme =
    certificate.templateTheme && PDF_THEMES[certificate.templateTheme]
      ? certificate.templateTheme
      : 'royal-ivory';
  const T = PDF_THEMES[themeId];

  const rawBase = (params.siteUrl || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  const verificationBaseUrl = /localhost|127\.0\.0\.1/i.test(rawBase) ? 'https://nexgencouncil.bond' : rawBase;
  const verifyUrl = `${verificationBaseUrl}/track?code=${encodeURIComponent(certificate.certificateCode)}`;

  const showQr = certificate.includeQrVerification !== false;
  const qrDataUrl = showQr
    ? await QRCode.toDataURL(verifyUrl, {
        width: 720,
        margin: 2,
        color: { dark: T.isDark ? '#0D1526' : rgbToHex(T.primary), light: '#FFFFFF' },
        errorCorrectionLevel: 'H'
      })
    : null;

  const logo = loadPublicAssetDataUrl('logo.png');
  const defaultSignature = loadPublicAssetDataUrl(path.join('assets', 'minahil_signature.png'));

  const [primaryFromProfile, coFromProfile, primaryFromUrl, coFromUrl, stampFromProfile] = await Promise.all([
    loadProtectedAssetDataUrl(signatory?.signatureAssetFilename),
    loadProtectedAssetDataUrl(coSignatory?.signatureAssetFilename),
    loadSignatureAsset(certificate.signatorySignatureUrl),
    loadSignatureAsset(certificate.coSignatorySignatureUrl),
    loadProtectedAssetDataUrl(signatory?.stampAssetFilename)
  ]);

  const allowDefaultSig =
    !certificate.signatoryId ||
    certificate.signatoryId === 'sig_exec_default' ||
    /minahil/i.test(certificate.signatoryName || '');

  const resolvedPrimarySignature =
    primaryFromUrl ||
    primaryFromProfile ||
    (allowDefaultSig && defaultSignature ? { dataUrl: defaultSignature, format: 'PNG' as const } : null);

  const resolvedCoSignature = coFromUrl || coFromProfile || null;

  const goldSealDataUrl = loadPublicAssetDataUrl(path.join('assets', 'nexgen_gold_seal.png'));
  const resolvedSeal =
    certificate.includeGoldSeal === false
      ? null
      : stampFromProfile || (goldSealDataUrl ? { dataUrl: goldSealDataUrl, format: 'PNG' as const } : null);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `${sanitizePdfText(certificate.recipientName)} - NexGen Council E-Certificate`,
    subject: `${sanitizePdfText(certificate.eventTitle)} (${certificate.certificateCode})`,
    author: 'NexGen Women Empowerment & Youth Leadership Council',
    creator: 'NexGen Council Secretariat Credential System',
    keywords: `NexGen Council, Certificate, ${certificate.certificateCode}, ${certificate.certificateType}`
  });

  const SERIF = registerFamily(doc, 'PlayfairDisplay', {
    normal: 'PlayfairDisplay-Regular.ttf',
    bold: 'PlayfairDisplay-Bold.ttf',
    bolditalic: 'PlayfairDisplay-BoldItalic.ttf'
  })
    ? 'PlayfairDisplay'
    : 'times';
  const SANS = registerFamily(doc, 'PlusJakartaSans', {
    normal: 'PlusJakartaSans-Medium.ttf',
    bold: 'PlusJakartaSans-Bold.ttf'
  })
    ? 'PlusJakartaSans'
    : 'helvetica';

  const CX = PAGE_W / 2;
  const font = (family: string, style: string, px: number, color: RGB) => {
    doc.setFont(family, style);
    doc.setFontSize(PT(px));
    doc.setTextColor(...color);
  };

  const recipient = formatRecipientName(certificate.recipientTitle, certificate.recipientName);
  const eventDate = formatReadableDate(certificate.eventDate);
  const issuedDate = formatReadableDate(certificate.issueDate || certificate.issuedAt);
  const role = sanitizePdfText(certificate.roleLabel || 'Honored Member');
  const location = sanitizePdfText(certificate.eventLocation || 'National Secretariat');
  const orgCity = [certificate.organization, certificate.city].map(sanitizePdfText).filter(Boolean).join(' - ');
  const awardLabel = sanitizePdfText(certificate.awardLabel || '');

  /* 1. Paper Background */
  doc.setFillColor(...T.paper);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Subtle ambient glow
  withOpacity(doc, T.isDark ? 0.3 : 0.18, () => {
    doc.setFillColor(...T.glow);
    for (let i = 0; i < 6; i++) {
      doc.ellipse(CX, M(DH * 0.46), M(1500 - i * 190), M(930 - i * 115), 'F');
    }
  });

  // Theme-specific subtle guilloche / geometric backdrop
  if (themeId === 'modern-editorial') {
    doc.setFillColor(...T.accent);
    doc.rect(M(54), M(54), M(18), PAGE_H - M(108), 'F');
    doc.setFillColor(...T.primary);
    doc.rect(M(78), M(54), M(5), PAGE_H - M(108), 'F');
    doc.setDrawColor(...mix(T.accent, T.paper, 0.08));
    doc.setLineWidth(M(1.6));
    for (let y = 160; y <= DH - 160; y += 90) {
      doc.line(M(110), M(y), PAGE_W - M(90), M(y));
    }
  } else {
    doc.setDrawColor(...mix(T.accent, T.paper, T.isDark ? 0.1 : 0.09));
    doc.setLineWidth(M(2));
    for (let r = 300; r <= 820; r += 40) {
      doc.ellipse(CX, M(DH / 2 + 10), M(r * 1.35), M(r * 0.82), 'S');
    }
  }

  // Watermark crest
  if (logo) {
    withOpacity(doc, T.isDark ? 0.06 : 0.045, () => {
      doc.addImage(logo, 'PNG', CX - M(400), M(DH / 2 - 380), M(800), M(800), undefined, 'FAST');
    });
  }

  /* 2. Borders */
  if (themeId === 'modern-editorial') {
    doc.setDrawColor(...T.rule);
    doc.setLineWidth(M(3));
    doc.rect(M(54), M(54), PAGE_W - M(108), PAGE_H - M(108));
    doc.setDrawColor(...T.primary);
    doc.setLineWidth(M(2));
    doc.rect(M(96), M(90), PAGE_W - M(166), PAGE_H - M(180));
  } else {
    const outerFrameColor: RGB = T.isDark ? T.accent : T.primary;
    const midFrameColor: RGB = T.accent;
    const innerFrameColor: RGB = T.isDark ? mix(T.accentBright, T.paper, 0.65) : T.primary;

    doc.setDrawColor(...outerFrameColor);
    doc.setLineWidth(M(14));
    doc.rect(M(56), M(56), PAGE_W - M(112), PAGE_H - M(112));
    doc.setDrawColor(...midFrameColor);
    doc.setLineWidth(M(4));
    doc.rect(M(86), M(86), PAGE_W - M(172), PAGE_H - M(172));
    doc.setDrawColor(...innerFrameColor);
    doc.setLineWidth(M(2));
    doc.rect(M(102), M(102), PAGE_W - M(204), PAGE_H - M(204));

    const corners: Array<[number, number, number, number]> = [
      [102, 102, 1, 1],
      [DW - 102, 102, -1, 1],
      [DW - 102, DH - 102, -1, -1],
      [102, DH - 102, 1, -1]
    ];
    for (const [x, y, dx, dy] of corners) {
      doc.setDrawColor(...T.accent);
      doc.setLineWidth(M(3));
      drawCornerArc(doc, M(x), M(y), dx, dy, M(74));
      doc.setLineWidth(M(1.6));
      drawCornerArc(doc, M(x), M(y), dx, dy, M(56));
      drawDiamond(doc, M(x + dx * 36), M(y + dy * 36), M(9), T.accentBright);

      const ox = dx > 0 ? 56 : DW - 56;
      const oy = dy > 0 ? 56 : DH - 56;
      doc.setFillColor(...outerFrameColor);
      doc.rect(M(dx > 0 ? ox : ox - 96), M(dy > 0 ? oy : oy - 22), M(96), M(22), 'F');
      doc.rect(M(dx > 0 ? ox : ox - 22), M(dy > 0 ? oy : oy - 96), M(22), M(96), 'F');
    }
    drawDiamond(doc, M(94), PAGE_H / 2, M(8), T.accent);
    drawDiamond(doc, PAGE_W - M(94), PAGE_H / 2, M(8), T.accent);
  }

  /* 3. Header */
  const logoSize = 196;
  const logoY = 142;
  const logoMid = logoY + logoSize / 2;
  if (logo) {
    if (T.isDark) {
      doc.setFillColor(255, 255, 255);
      doc.circle(CX, M(logoMid), M(logoSize / 2 + 12), 'F');
    }
    doc.addImage(logo, 'PNG', CX - M(logoSize / 2), M(logoY), M(logoSize), M(logoSize), undefined, 'FAST');
  }

  doc.setDrawColor(...mix(T.accent, T.paper, T.isDark ? 0.55 : 0.65));
  doc.setLineWidth(M(2.5));
  doc.line(M(300), M(logoMid), CX - M(160), M(logoMid));
  doc.line(CX + M(160), M(logoMid), PAGE_W - M(300), M(logoMid));
  for (const px of [300, DW / 2 - 160, DW / 2 + 160, DW - 300]) {
    drawDiamond(doc, M(px), M(logoMid), M(6), T.accent);
  }

  const orgText = (
    sanitizePdfText(certificate.organizationHeader) ||
    'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL'
  ).toUpperCase();
  font(SANS, 'bold', 36, T.primary);
  fitFont(doc, orgText, M(1900), 36, 26, M(5));
  drawTracked(doc, orgText, CX, M(398), M(5));

  const subText = (
    sanitizePdfText(certificate.organizationSubheader) ||
    (certificate.isStandalone
      ? 'SECRETARIAT  -  SIALKOT, PAKISTAN  -  OFFICIAL COUNCIL CREDENTIAL'
      : 'SECRETARIAT  -  SIALKOT, PAKISTAN  -  OFFICIAL EVENT CREDENTIAL')
  ).toUpperCase();
  font(SANS, 'bold', 22, T.accent);
  fitFont(doc, subText, M(1760), 22, 16, M(5.5));
  drawTracked(doc, subText, CX, M(440), M(5.5));

  /* 4. Title & Subtitle */
  const titleText = (sanitizePdfText(certificate.customTitle) || 'CERTIFICATE').toUpperCase();
  font(SERIF, 'bold', 124, T.primary);
  fitFont(doc, titleText, M(1900), 124, 68, M(13));
  drawTracked(doc, titleText, CX, M(574), M(13));

  const subtitle = (
    sanitizePdfText(certificate.customSubtitle) || getCertificateSubtitle(certificate.certificateType)
  ).toUpperCase();
  font(SANS, 'bold', 35, T.accent);
  fitFont(doc, subtitle, M(1680), 35, 22, M(11));
  drawTracked(doc, subtitle, CX, M(632), M(11));

  doc.setDrawColor(...T.accent);
  doc.setLineWidth(M(3));
  doc.line(CX - M(380), M(670), CX - M(34), M(670));
  doc.line(CX + M(34), M(670), CX + M(380), M(670));
  drawDiamond(doc, CX, M(670), M(11), T.accent);
  drawDiamond(doc, CX - M(380), M(670), M(5), T.accent);
  drawDiamond(doc, CX + M(380), M(670), M(5), T.accent);

  /* 5. Recipient */
  const kickerText = (
    sanitizePdfText(certificate.customKicker) || 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO'
  ).toUpperCase();
  font(SANS, 'normal', 24, T.muted);
  fitFont(doc, kickerText, M(1800), 24, 16, M(5.5));
  drawTracked(doc, kickerText, CX, M(742), M(5.5));

  font(SERIF, 'bolditalic', 118, T.primary);
  const namePx = fitFont(doc, recipient, M(1760), 118, 56);
  doc.text(recipient, CX, M(864), { align: 'center' });
  const nameW = doc.getTextWidth(recipient);
  const ulHalf = Math.min(M(860), Math.max(M(350), nameW / 2 + M(90)));
  const ulY = M(864 + Math.round(namePx * 0.25));
  doc.setDrawColor(...T.accent);
  doc.setLineWidth(M(3.5));
  doc.line(CX - ulHalf, ulY, CX + ulHalf, ulY);

  let citationTop = 944;
  const subMetaParts = [orgCity, awardLabel ? `AWARD: ${awardLabel}` : ''].filter(Boolean);
  if (subMetaParts.length > 0) {
    const metaLine = subMetaParts.join('   |   ').toUpperCase();
    font(SANS, 'bold', 24, T.secondary);
    fitFont(doc, metaLine, M(1780), 24, 16, M(4.5));
    drawTracked(doc, metaLine, CX, M(950), M(4.5));
    citationTop = 984;
  }

  /* 6. Citation */
  const defaultCitation = certificate.isStandalone
    ? `In sincere appreciation of exemplary dedication, leadership, and valuable service as ${role} in "${sanitizePdfText(
        certificate.eventTitle
      )}". We commend your unwavering commitment to empowering communities, advancing gender equality, and driving positive social impact.`
    : `This official credential is proudly awarded in recognition of exemplary dedication, active participation, and profound civic engagement as ${role} during "${sanitizePdfText(
        certificate.eventTitle
      )}", successfully convened on ${eventDate} at ${location}. We commend your unwavering commitment to empowering communities and driving transformative grassroots impact.`;

  const citation = sanitizePdfMultilineText(certificate.citationText) || defaultCitation;
  const citationParagraphs = citation.split('\n').filter(Boolean);

  const citMaxW = M(1760);
  let citPx = 39;
  let citLines: string[] = [];
  for (const px of [39, 37, 35, 33, 31, 29, 27, 25, 23]) {
    citPx = px;
    font(SERIF, 'normal', px, T.bodyText);
    const wrapped: string[] = [];
    for (const para of citationParagraphs) {
      wrapped.push(...(doc.splitTextToSize(para, citMaxW) as string[]));
    }
    citLines = wrapped;
    if (citLines.length <= 5) break;
  }
  if (citLines.length > 6) {
    citLines = citLines.slice(0, 6);
    let last = citLines[5];
    while (last.length > 1 && doc.getTextWidth(`${last}...`) > citMaxW) last = last.slice(0, -1);
    citLines[5] = `${last.trimEnd()}...`;
  }
  const lh = Math.round(citPx * 1.44);
  const citCenter = (citationTop + 1212) / 2;
  const firstBase = citCenter - ((citLines.length - 1) * lh) / 2 + citPx * 0.3;
  font(SERIF, 'normal', citPx, T.bodyText);
  citLines.forEach((line, i) => doc.text(line, CX, M(firstBase + i * lh), { align: 'center' }));

  /* 7. Ribbon Metadata Bar */
  const ribTop = 1236;
  const ribBottom = 1298;
  doc.setDrawColor(...T.rule);
  doc.setLineWidth(M(2));
  doc.line(M(300), M(ribTop), PAGE_W - M(300), M(ribTop));
  doc.line(M(300), M(ribBottom), PAGE_W - M(300), M(ribBottom));
  for (const y of [ribTop, ribBottom]) {
    drawDiamond(doc, M(300), M(y), M(5), T.accent);
    drawDiamond(doc, PAGE_W - M(300), M(y), M(5), T.accent);
  }
  const customRibbon = sanitizePdfText(certificate.customRibbonText);
  const ribbonParts = [role.toUpperCase(), eventDate.toUpperCase(), location.toUpperCase()].filter(Boolean);
  const ribbonText = (customRibbon || ribbonParts.join('   |   ')).toUpperCase();
  font(SANS, 'bold', 23, T.primary);
  fitFont(doc, ribbonText, M(1820), 23, 15, M(3));
  drawTracked(doc, ribbonText, CX, M((ribTop + ribBottom) / 2 + 8), M(3));

  /* 8. Footer – symmetric columns */
  const footerBase = 1568;
  const ruleY = footerBase - 82;
  const leftCx = M(520);
  const rightCx = PAGE_W - M(520);
  const ruleHalf = M(230);

  // Left – Primary Signatory
  if (resolvedPrimarySignature) {
    drawContainPdfImage(doc, resolvedPrimarySignature, leftCx - M(170), M(ruleY - 116), M(340), M(108));
  }
  doc.setDrawColor(...(T.isDark ? T.accent : T.primary));
  doc.setLineWidth(M(3));
  doc.line(leftCx - ruleHalf, M(ruleY), leftCx + ruleHalf, M(ruleY));

  const sigName = sanitizePdfText(certificate.signatoryName || 'Minahil Imran Awan');
  font(SANS, 'bold', 30, T.primary);
  fitFont(doc, sigName, M(460), 30, 22);
  doc.text(sigName, leftCx, M(footerBase - 38), { align: 'center' });

  font(SANS, 'normal', 20, T.muted);
  (doc.splitTextToSize(
    sanitizePdfText(certificate.signatoryTitle || 'Founder & Director, NexGen Council'),
    M(460)
  ) as string[])
    .slice(0, 2)
    .forEach((line, i) => doc.text(line, leftCx, M(footerBase - 6 + i * 26), { align: 'center' }));

  // Centre – Official Seal + QR Verification
  const midY = footerBase - 94;
  const sealBox = 196;
  const qrW = 190;
  const qrH = 222;
  const gap = 54;

  const hasBothCenter = Boolean(resolvedSeal && qrDataUrl);
  const groupWidth = (resolvedSeal ? sealBox : 0) + (qrDataUrl ? qrW : 0) + (hasBothCenter ? gap : 0);
  let cursorX = DW / 2 - groupWidth / 2;

  if (resolvedSeal) {
    drawContainPdfImage(doc, resolvedSeal, M(cursorX), M(midY - sealBox / 2), M(sealBox), M(sealBox));
    cursorX += sealBox + (qrDataUrl ? gap : 0);
  } else if (certificate.includeGoldSeal !== false) {
    const sealCx = M(DW / 2 - (qrDataUrl ? (qrW + gap) / 2 : 0));
    const sealCy = M(midY);
    const R = M(88);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 56; i++) {
      const r = i % 2 === 0 ? R + M(8) : R - M(3);
      const a = (i * Math.PI) / 28;
      pts.push([sealCx + Math.cos(a) * r, sealCy + Math.sin(a) * r]);
    }
    drawPolygon(doc, pts, T.accentBright);
    doc.setDrawColor(...T.primary);
    doc.setLineWidth(M(3.5));
    doc.circle(sealCx, sealCy, R - M(12), 'S');
    font(SANS, 'bold', 20, T.primary);
    doc.text('VERIFIED', sealCx, sealCy + M(7), { align: 'center' });
    cursorX += sealBox + (qrDataUrl ? gap : 0);
  }

  if (qrDataUrl) {
    const qrX = M(cursorX);
    const qrY = M(midY - qrH / 2);
    doc.setFillColor(...T.qrBg);
    doc.setDrawColor(...(T.isDark ? T.accent : T.primary));
    doc.setLineWidth(M(3));
    doc.roundedRect(qrX, qrY, M(qrW), M(qrH), M(14), M(14), 'FD');
    doc.addImage(qrDataUrl, 'PNG', qrX + M(14), qrY + M(12), M(162), M(162), undefined, 'FAST');

    const qrCx = qrX + M(14 + 81);
    const qrCy = qrY + M(12 + 81);
    const badgeR = M(162 * 0.115);
    doc.setFillColor(255, 255, 255);
    doc.circle(qrCx, qrCy, badgeR, 'F');
    doc.setDrawColor(...(T.isDark ? T.accent : T.primary));
    doc.setLineWidth(M(1.5));
    doc.circle(qrCx, qrCy, badgeR - M(0.75), 'S');
    if (logo) {
      const side = badgeR * 1.45;
      doc.addImage(logo, 'PNG', qrCx - side / 2, qrCy - side / 2, side, side, undefined, 'FAST');
    }
    font(SANS, 'bold', 16, T.isDark ? [15, 23, 42] : T.primary);
    drawTracked(doc, 'SCAN TO VERIFY', qrX + M(qrW) / 2, qrY + M(204), M(1.4));
  }

  // Right – Co-signatory (only when 2 signatures enabled) or Serial Registry
  doc.setDrawColor(...(T.isDark ? T.accent : T.primary));
  doc.setLineWidth(M(3));
  doc.line(rightCx - ruleHalf, M(ruleY), rightCx + ruleHalf, M(ruleY));

  const showTwoSignatures =
    certificate.signatureCount === 2 ||
    (certificate.signatureCount !== 1 && Boolean(certificate.coSignatoryName || resolvedCoSignature));

  const customFootnote = sanitizePdfText(certificate.customFootnote);

  if (showTwoSignatures) {
    if (resolvedCoSignature) {
      drawContainPdfImage(doc, resolvedCoSignature, rightCx - M(170), M(ruleY - 116), M(340), M(108));
    }
    const coName = sanitizePdfText(certificate.coSignatoryName || 'Authorized Co-Signatory');
    font(SANS, 'bold', 30, T.primary);
    fitFont(doc, coName, M(460), 30, 22);
    doc.text(coName, rightCx, M(footerBase - 38), { align: 'center' });

    font(SANS, 'normal', 20, T.muted);
    (doc.splitTextToSize(
      sanitizePdfText(certificate.coSignatoryTitle || 'Executive Committee'),
      M(460)
    ) as string[])
      .slice(0, 2)
      .forEach((line, i) => doc.text(line, rightCx, M(footerBase - 6 + i * 26), { align: 'center' }));

    if (certificate.status !== 'Revoked') {
      font(SANS, 'bold', 16, T.muted);
      const bottomSerial = `SERIAL NO: ${sanitizePdfText(certificate.certificateCode)}   -   ISSUED ${issuedDate.toUpperCase()}   -   NEXGENCOUNCIL.BOND/TRACK`;
      drawTracked(doc, customFootnote ? `${bottomSerial}   -   ${customFootnote.toUpperCase()}` : bottomSerial, CX, M(1632), M(1.8));
    }
  } else {
    font(SANS, 'bold', 18, T.muted);
    drawTracked(doc, 'CERTIFICATE SERIAL NO.', rightCx, M(ruleY - 26), M(4));

    font('courier', 'bold', 30, T.primary);
    doc.text(sanitizePdfText(certificate.certificateCode), rightCx, M(footerBase - 38), { align: 'center' });

    font(SANS, 'normal', 20, T.muted);
    doc.text(`Issued on ${issuedDate}`, rightCx, M(footerBase - 6), { align: 'center' });
    doc.text('Verify at nexgencouncil.bond/track', rightCx, M(footerBase + 22), { align: 'center' });

    if (customFootnote && certificate.status !== 'Revoked') {
      font(SANS, 'bold', 16, T.muted);
      fitFont(doc, customFootnote.toUpperCase(), M(1900), 16, 12, M(1.8));
      drawTracked(doc, customFootnote.toUpperCase(), CX, M(1632), M(1.8));
    }
  }

  /* 9. Revoked overlay */
  if (certificate.status === 'Revoked') {
    withOpacity(doc, 0.14, () => {
      font(SANS, 'bold', 360, RED);
      const w = doc.getTextWidth('REVOKED');
      const th = (20 * Math.PI) / 180;
      const lx = -w / 2;
      const ly = M(120);
      const px = CX + lx * Math.cos(th) + ly * Math.sin(th);
      const py = PAGE_H / 2 - lx * Math.sin(th) + ly * Math.cos(th);
      doc.text('REVOKED', px, py, { angle: 20 });
    });

    doc.setFillColor(...RED);
    doc.rect(M(104), M(DH - 148), PAGE_W - M(208), M(44), 'F');
    font(SANS, 'bold', 22, [255, 255, 255]);
    doc.text(
      `REVOKED CREDENTIAL - ${sanitizePdfText(certificate.revokedReason || 'Cancelled by Administrator')}`.toUpperCase(),
      CX,
      M(DH - 118),
      { align: 'center' }
    );
  }

  return Buffer.from(doc.output('arraybuffer'));
}