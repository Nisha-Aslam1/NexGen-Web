import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { EventCertificate, EventCertificateCategory } from '../src/types.ts';
import { mongoGetMedia } from './mongo.ts';

/**
 * Server-side A4 landscape certificate.
 *
 * Layout is expressed in the SAME 2480 x 1754 "design pixels" as the client-side canvas
 * (EventCertificateModal.tsx), then converted to millimetres, so the server PDF, the
 * browser PDF, the PNG and the on-screen preview all share identical geometry.
 *
 * Optional brand fonts: drop these files into  public/fonts/  (or dist/fonts/) and they are
 * embedded automatically; otherwise the PDF falls back to built-in Times / Helvetica.
 *   PlayfairDisplay-Regular.ttf, PlayfairDisplay-Bold.ttf, PlayfairDisplay-BoldItalic.ttf
 *   PlusJakartaSans-Medium.ttf, PlusJakartaSans-Bold.ttf
 */

const PAGE_W = 297;
const PAGE_H = 210;
const DW = 2480; // design width  (px)
const DH = 1754; // design height (px)
const K = PAGE_W / DW; // mm per design px
const M = (px: number) => px * K;
const PT = (px: number) => (px * K * 72) / 25.4; // design px -> font size in pt

type RGB = [number, number, number];

const IVORY: RGB = [251, 249, 245];
const NAVY: RGB = [22, 42, 77];
const ROYAL: RGB = [30, 58, 138];
const GOLD: RGB = [184, 138, 40];
const GOLD_BRIGHT: RGB = [212, 175, 55];
const CHARCOAL: RGB = [28, 25, 23];
const MUTED: RGB = [100, 116, 139];
const RULE: RGB = [217, 207, 184];
const RED: RGB = [185, 28, 28];

const mix = (c: RGB, bg: RGB, a: number): RGB => [
  Math.round(c[0] * a + bg[0] * (1 - a)),
  Math.round(c[1] * a + bg[1] * (1 - a)),
  Math.round(c[2] * a + bg[2] * (1 - a))
];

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

function toTitleCase(raw?: string): string {
  if (!raw || !raw.trim()) return 'Honored Participant';
  return sanitizePdfText(raw)
    .split(/\s+/)
    .map(w => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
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

/** Quarter-circle arc (cubic Bézier) hugging a frame corner. dx/dy = ±1 give the corner direction. */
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

/** Letter-spaced text, centred exactly on cx. tracking in mm. */
function drawTracked(doc: jsPDF, text: string, cx: number, y: number, tracking: number) {
  const w = trackedWidth(doc, text, tracking);
  doc.text(text, cx - w / 2, y, { charSpace: tracking });
}

/** Shrinks the font (in design px) until the text fits maxW (mm). */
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
}): Promise<Buffer> {
  const { certificate } = params;
  const rawBase = (params.siteUrl || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  const verificationBaseUrl = /localhost|127\.0\.0\.1/i.test(rawBase) ? 'https://nexgencouncil.bond' : rawBase;
  const verifyUrl = `${verificationBaseUrl}/track?code=${encodeURIComponent(certificate.certificateCode)}`;

  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 720,
    margin: 2,
    color: { dark: '#162A4D', light: '#FFFFFF' },
    errorCorrectionLevel: 'H'
  });

  const logo = loadPublicAssetDataUrl('logo.png');
  const defaultSignature = loadPublicAssetDataUrl(path.join('assets', 'minahil_signature.png'));
  const [primarySignature, coSignature] = await Promise.all([
    loadSignatureAsset(certificate.signatorySignatureUrl),
    loadSignatureAsset(certificate.coSignatorySignatureUrl)
  ]);
  const resolvedPrimarySignature =
    primarySignature || (defaultSignature ? { dataUrl: defaultSignature, format: 'PNG' as const } : null);
  const goldSeal = loadPublicAssetDataUrl(path.join('assets', 'nexgen_gold_seal.png'));

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `${sanitizePdfText(certificate.recipientName)} - NexGen Council E-Certificate`,
    subject: `${sanitizePdfText(certificate.eventTitle)} (${certificate.certificateCode})`,
    author: 'NexGen Women Empowerment & Youth Leadership Council',
    creator: 'NexGen Council Secretariat Credential System',
    keywords: `NexGen Council, Certificate, ${certificate.certificateCode}`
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

  const recipient = toTitleCase(certificate.recipientName);
  const eventDate = formatReadableDate(certificate.eventDate);
  const issuedDate = formatReadableDate(certificate.issuedAt);
  const role = sanitizePdfText(certificate.roleLabel);
  const location = sanitizePdfText(certificate.eventLocation);
  const orgCity = [certificate.organization, certificate.city].map(sanitizePdfText).filter(Boolean).join(' - ');

  /* 1. Paper */
  doc.setFillColor(...IVORY);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Soft warm centre glow (stacked translucent ellipses)
  withOpacity(doc, 0.16, () => {
    doc.setFillColor(255, 255, 255);
    for (let i = 0; i < 6; i++) {
      doc.ellipse(CX, M(DH * 0.46), M(1500 - i * 190), M(930 - i * 115), 'F');
    }
  });

  // Faint guilloche rings
  doc.setDrawColor(...mix(GOLD, IVORY, 0.09));
  doc.setLineWidth(M(2));
  for (let r = 300; r <= 820; r += 40) {
    doc.ellipse(CX, M(DH / 2 + 10), M(r * 1.35), M(r * 0.82), 'S');
  }

  // Watermark crest
  if (logo) {
    withOpacity(doc, 0.05, () => {
      doc.addImage(logo, 'PNG', CX - M(400), M(DH / 2 - 380), M(800), M(800), undefined, 'FAST');
    });
  }

  /* 2. Triple border */
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(14));
  doc.rect(M(56), M(56), PAGE_W - M(112), PAGE_H - M(112));
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(M(4));
  doc.rect(M(86), M(86), PAGE_W - M(172), PAGE_H - M(172));
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(2));
  doc.rect(M(102), M(102), PAGE_W - M(204), PAGE_H - M(204));

  const corners: Array<[number, number, number, number]> = [
    [102, 102, 1, 1],
    [DW - 102, 102, -1, 1],
    [DW - 102, DH - 102, -1, -1],
    [102, DH - 102, 1, -1]
  ];
  for (const [x, y, dx, dy] of corners) {
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(M(3));
    drawCornerArc(doc, M(x), M(y), dx, dy, M(74));
    doc.setLineWidth(M(1.6));
    drawCornerArc(doc, M(x), M(y), dx, dy, M(56));
    drawDiamond(doc, M(x + dx * 36), M(y + dy * 36), M(9), GOLD_BRIGHT);

    const ox = dx > 0 ? 56 : DW - 56;
    const oy = dy > 0 ? 56 : DH - 56;
    doc.setFillColor(...NAVY);
    doc.rect(M(dx > 0 ? ox : ox - 96), M(dy > 0 ? oy : oy - 22), M(96), M(22), 'F');
    doc.rect(M(dx > 0 ? ox : ox - 22), M(dy > 0 ? oy : oy - 96), M(22), M(96), 'F');
  }
  drawDiamond(doc, M(94), PAGE_H / 2, M(8), GOLD);
  drawDiamond(doc, PAGE_W - M(94), PAGE_H / 2, M(8), GOLD);

  /* 3. Header */
  const logoSize = 200;
  const logoY = 146;
  const logoMid = logoY + logoSize / 2;
  if (logo) doc.addImage(logo, 'PNG', CX - M(logoSize / 2), M(logoY), M(logoSize), M(logoSize), undefined, 'FAST');

  doc.setDrawColor(...mix(GOLD, IVORY, 0.65));
  doc.setLineWidth(M(2.5));
  doc.line(M(300), M(logoMid), CX - M(160), M(logoMid));
  doc.line(CX + M(160), M(logoMid), PAGE_W - M(300), M(logoMid));
  for (const px of [300, DW / 2 - 160, DW / 2 + 160, DW - 300]) drawDiamond(doc, M(px), M(logoMid), M(6), GOLD);

  const orgText = 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL';
  font(SANS, 'bold', 38, NAVY);
  fitFont(doc, orgText, M(1900), 38, 28, M(5));
  drawTracked(doc, orgText, CX, M(400), M(5));

  const subText = 'SECRETARIAT  -  SIALKOT, PAKISTAN  -  OFFICIAL EVENT CREDENTIAL';
  font(SANS, 'bold', 23, GOLD);
  fitFont(doc, subText, M(1700), 23, 18, M(6));
  drawTracked(doc, subText, CX, M(442), M(6));

  /* 4. Title */
  font(SERIF, 'bold', 128, NAVY);
  drawTracked(doc, 'CERTIFICATE', CX, M(578), M(14));

  const subtitle = getCertificateSubtitle(certificate.certificateType);
  font(SANS, 'bold', 36, GOLD);
  fitFont(doc, subtitle, M(1500), 36, 24, M(12));
  drawTracked(doc, subtitle, CX, M(636), M(12));

  doc.setDrawColor(...GOLD);
  doc.setLineWidth(M(3));
  doc.line(CX - M(380), M(676), CX - M(34), M(676));
  doc.line(CX + M(34), M(676), CX + M(380), M(676));
  drawDiamond(doc, CX, M(676), M(11), GOLD);
  drawDiamond(doc, CX - M(380), M(676), M(5), GOLD);
  drawDiamond(doc, CX + M(380), M(676), M(5), GOLD);

  /* 5. Recipient */
  font(SANS, 'normal', 25, MUTED);
  drawTracked(doc, 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO', CX, M(750), M(6));

  font(SERIF, 'bolditalic', 122, NAVY);
  const namePx = fitFont(doc, recipient, M(1700), 122, 58);
  doc.text(recipient, CX, M(874), { align: 'center' });
  const nameW = doc.getTextWidth(recipient);
  const ulHalf = Math.min(M(850), Math.max(M(350), nameW / 2 + M(90)));
  const ulY = M(874 + Math.round(namePx * 0.26));
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(M(3.5));
  doc.line(CX - ulHalf, ulY, CX + ulHalf, ulY);

  let citationTop = 960;
  if (orgCity) {
    const orgLine = orgCity.toUpperCase();
    font(SANS, 'bold', 26, ROYAL);
    fitFont(doc, orgLine, M(1700), 26, 18, M(5));
    drawTracked(doc, orgLine, CX, M(964), M(5));
    citationTop = 990;
  }

  /* 6. Citation – largest size that fits 4 lines, centred between name block and ribbon */
  const citation =
    sanitizePdfText(certificate.citationText) ||
    `This official credential is proudly awarded in recognition of exemplary dedication, active participation, and profound civic engagement as ${role} during the prestigious leadership session "${sanitizePdfText(
      certificate.eventTitle
    )}", successfully convened on ${eventDate} at ${location}. We commend your unwavering commitment to empowering communities, advancing gender equality, and driving transformative grassroots impact.`;

  const citMaxW = M(1720);
  let citPx = 40;
  let citLines: string[] = [];
  for (const px of [40, 38, 36, 34, 32, 30]) {
    citPx = px;
    font(SERIF, 'normal', px, CHARCOAL);
    citLines = doc.splitTextToSize(citation, citMaxW) as string[];
    if (citLines.length <= 4) break;
  }
  if (citLines.length > 4) {
    citLines = citLines.slice(0, 4);
    let last = citLines[3];
    while (last.length > 1 && doc.getTextWidth(`${last}...`) > citMaxW) last = last.slice(0, -1);
    citLines[3] = `${last.trimEnd()}...`;
  }
  const lh = Math.round(citPx * 1.5);
  const citCenter = (citationTop + 1206) / 2;
  const firstBase = citCenter - ((citLines.length - 1) * lh) / 2 + citPx * 0.3;
  font(SERIF, 'normal', citPx, CHARCOAL);
  citLines.forEach((line, i) => doc.text(line, CX, M(firstBase + i * lh), { align: 'center' }));

  /* 7. Ribbon */
  const ribTop = 1236;
  const ribBottom = 1300;
  doc.setDrawColor(...RULE);
  doc.setLineWidth(M(2));
  doc.line(M(320), M(ribTop), PAGE_W - M(320), M(ribTop));
  doc.line(M(320), M(ribBottom), PAGE_W - M(320), M(ribBottom));
  for (const y of [ribTop, ribBottom]) {
    drawDiamond(doc, M(320), M(y), M(5), GOLD);
    drawDiamond(doc, PAGE_W - M(320), M(y), M(5), GOLD);
  }
  const ribbonText = `${role.toUpperCase()}   |   ${eventDate.toUpperCase()}   |   ${location.toUpperCase()}`;
  font(SANS, 'bold', 24, NAVY);
  fitFont(doc, ribbonText, M(1800), 24, 16, M(3));
  drawTracked(doc, ribbonText, CX, M((ribTop + ribBottom) / 2 + 8), M(3));

  /* 8. Footer – symmetric columns */
  const footerBase = 1568;
  const ruleY = footerBase - 82;
  const leftCx = M(520);
  const rightCx = PAGE_W - M(520);
  const ruleHalf = M(230);

  // Left – signatory
  if (resolvedPrimarySignature) {
    drawContainPdfImage(doc, resolvedPrimarySignature, leftCx - M(170), M(ruleY - 116), M(340), M(108));
  }
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(3));
  doc.line(leftCx - ruleHalf, M(ruleY), leftCx + ruleHalf, M(ruleY));

  const sigName = sanitizePdfText(certificate.signatoryName || 'Minahil Imran Awan');
  font(SANS, 'bold', 30, NAVY);
  fitFont(doc, sigName, M(460), 30, 22);
  doc.text(sigName, leftCx, M(footerBase - 38), { align: 'center' });

  font(SANS, 'normal', 21, MUTED);
  (doc.splitTextToSize(
    sanitizePdfText(certificate.signatoryTitle || 'Founder & Director, NexGen Council'),
    M(460)
  ) as string[])
    .slice(0, 2)
    .forEach((line, i) => doc.text(line, leftCx, M(footerBase - 6 + i * 28), { align: 'center' }));

  // Centre – seal + QR (group centred on the page, shared vertical axis)
  const midY = footerBase - 94;
  const sealBox = 196;
  const qrW = 190;
  const qrH = 222;
  const gap = 54;
  const groupX = DW / 2 - (sealBox + gap + qrW) / 2;
  const sealCx = M(groupX + sealBox / 2);
  const sealCy = M(midY);

  if (goldSeal) {
    doc.addImage(goldSeal, 'PNG', M(groupX), M(midY - sealBox / 2), M(sealBox), M(sealBox), undefined, 'FAST');
  } else {
    const R = M(88);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 56; i++) {
      const r = i % 2 === 0 ? R + M(8) : R - M(3);
      const a = (i * Math.PI) / 28;
      pts.push([sealCx + Math.cos(a) * r, sealCy + Math.sin(a) * r]);
    }
    drawPolygon(doc, pts, GOLD_BRIGHT);
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(M(3.5));
    doc.circle(sealCx, sealCy, R - M(12), 'S');
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(M(2));
    doc.circle(sealCx, sealCy, R - M(22), 'S');
    font(SANS, 'bold', 17, NAVY);
    doc.text('NEXGEN COUNCIL', sealCx, sealCy - M(18), { align: 'center' });
    font(SANS, 'bold', 24, NAVY);
    doc.text('VERIFIED', sealCx, sealCy + M(10), { align: 'center' });
    font(SANS, 'bold', 15, NAVY);
    doc.text('OFFICIAL SEAL', sealCx, sealCy + M(34), { align: 'center' });
  }

  const qrX = M(groupX + sealBox + gap);
  const qrY = M(midY - qrH / 2);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(3));
  doc.roundedRect(qrX, qrY, M(qrW), M(qrH), M(14), M(14), 'FD');
  doc.addImage(qrDataUrl, 'PNG', qrX + M(14), qrY + M(12), M(162), M(162), undefined, 'FAST');
  // Branded centre badge on the QR (error-correction H keeps it scannable)
  const qrCx = qrX + M(14 + 81);
  const qrCy = qrY + M(12 + 81);
  const badgeR = M(162 * 0.115);
  doc.setFillColor(255, 255, 255);
  doc.circle(qrCx, qrCy, badgeR, 'F');
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(1.5));
  doc.circle(qrCx, qrCy, badgeR - M(0.75), 'S');
  if (logo) {
    const side = badgeR * 1.45;
    doc.addImage(logo, 'PNG', qrCx - side / 2, qrCy - side / 2, side, side, undefined, 'FAST');
  }
  font(SANS, 'bold', 17, NAVY);
  drawTracked(doc, 'SCAN TO VERIFY', qrX + M(qrW) / 2, qrY + M(204), M(1.5));

  // Right – co-signatory or serial registry (same rule line as the left column)
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(M(3));
  doc.line(rightCx - ruleHalf, M(ruleY), rightCx + ruleHalf, M(ruleY));

  if (certificate.coSignatoryName || coSignature) {
    if (coSignature) {
      drawContainPdfImage(doc, coSignature, rightCx - M(170), M(ruleY - 116), M(340), M(108));
    }
    const coName = sanitizePdfText(certificate.coSignatoryName || 'Guest Speaker');
    font(SANS, 'bold', 30, NAVY);
    fitFont(doc, coName, M(460), 30, 22);
    doc.text(coName, rightCx, M(footerBase - 38), { align: 'center' });

    font(SANS, 'normal', 21, MUTED);
    (doc.splitTextToSize(
      sanitizePdfText(certificate.coSignatoryTitle || 'Distinguished Guest Speaker'),
      M(460)
    ) as string[])
      .slice(0, 2)
      .forEach((line, i) => doc.text(line, rightCx, M(footerBase - 6 + i * 28), { align: 'center' }));

    if (certificate.status !== 'Revoked') {
      font(SANS, 'bold', 17, MUTED);
      drawTracked(
        doc,
        `SERIAL NO: ${sanitizePdfText(certificate.certificateCode)}   -   ISSUED ${issuedDate.toUpperCase()}   -   VERIFY AT NEXGENCOUNCIL.BOND/TRACK`,
        CX,
        M(1628),
        M(2.2)
      );
    }
  } else {
    font(SANS, 'bold', 19, MUTED);
    drawTracked(doc, 'CERTIFICATE SERIAL NO.', rightCx, M(ruleY - 26), M(4));

    font('courier', 'bold', 30, NAVY);
    doc.text(sanitizePdfText(certificate.certificateCode), rightCx, M(footerBase - 38), { align: 'center' });

    font(SANS, 'normal', 21, MUTED);
    doc.text(`Issued on ${issuedDate}`, rightCx, M(footerBase - 6), { align: 'center' });
    doc.text('Verify at nexgencouncil.bond/track', rightCx, M(footerBase + 22), { align: 'center' });
  }

  /* 9. Revoked overlay */
  if (certificate.status === 'Revoked') {
    withOpacity(doc, 0.12, () => {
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