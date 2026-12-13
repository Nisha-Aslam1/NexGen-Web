import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import {
  X,
  Download,
  FileDown,
  Award,
  Copy,
  Check,
  Mail,
  Edit3,
  ShieldCheck,
  ShieldAlert,
  Save,
  Printer
} from 'lucide-react';
import { EventCertificate, EventCertificateCategory } from '../../types.ts';
import { authFetch } from '../../lib/api.ts';
import { useApp } from '../../context/AppContext.tsx';
import { GuestSignatureInput } from './GuestSignatureInput.tsx';

interface EventCertificateModalProps {
  certificate: EventCertificate;
  onClose: () => void;
  isAdmin?: boolean;
  onUpdated?: (updated: EventCertificate) => void;
}

/* ───────────────────────── Design tokens ───────────────────────── */
const NAVY = '#162A4D';
const ROYAL = '#1E3A8A';
const GOLD = '#B88A28';
const GOLD_BRIGHT = '#D4AF37';
const IVORY = '#FBF9F5';
const CHARCOAL = '#1C1917';
const MUTED = '#64748B';

const SERIF = '"Playfair Display", Georgia, "Times New Roman", serif';
const SANS = '"Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';

// A4 landscape @ 300 DPI
const W = 2480;
const H = 1754;

const CERTIFICATE_CATEGORIES: EventCertificateCategory[] = [
  'Participation',
  'Leadership',
  'Achievement',
  'Appreciation',
  'Speaker',
  'Organizer'
];

/* ───────────────────────── Helpers ───────────────────────── */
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

function toTitleCaseName(name?: string): string {
  if (!name || !name.trim()) return 'Honored Participant';
  return name
    .trim()
    .split(/\s+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function formatReadableDate(raw?: string): string {
  if (!raw || !raw.trim()) return 'Official Session';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function loadImage(src?: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.naturalWidth / (img.naturalHeight || 1);
  const boxRatio = w / h;
  let dw = w;
  let dh = h;
  if (imgRatio > boxRatio) dh = w / imgRatio;
  else dw = h * imgRatio;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${line} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) line = candidate;
    else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

/** Letter-spaced text, perfectly centred (canvas letterSpacing is not reliable across browsers). */
function measureTracked(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  const chars = Array.from(text);
  return chars.reduce((sum, c) => sum + ctx.measureText(c).width, 0) + tracking * Math.max(0, chars.length - 1);
}

function drawTracked(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, tracking: number) {
  const chars = Array.from(text);
  const total = measureTracked(ctx, text, tracking);
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  let x = cx - total / 2;
  for (const c of chars) {
    ctx.fillText(c, x, y);
    x += ctx.measureText(c).width + tracking;
  }
  ctx.textAlign = prev;
}

/** Shrinks font until the (tracked) text fits maxW. Returns the final size. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  start: number,
  min: number,
  tracking: number,
  fontFor: (size: number) => string
): number {
  let s = start;
  ctx.font = fontFor(s);
  while (s > min && measureTracked(ctx, text, tracking) > maxW) {
    s -= 2;
    ctx.font = fontFor(s);
  }
  return s;
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Picks the largest citation font size that fits within maxLines. */
function layoutCitation(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const sizes = [40, 38, 36, 34, 32, 30];
  for (const size of sizes) {
    ctx.font = `400 ${size}px ${SERIF}`;
    const lines = wrapCanvasLines(ctx, text, maxW);
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  ctx.font = `400 ${size}px ${SERIF}`;
  const all = wrapCanvasLines(ctx, text, maxW);
  const lines = all.slice(0, maxLines);
  lines[maxLines - 1] = truncateToWidth(ctx, lines[maxLines - 1], maxW);
  return { size, lines };
}

/* Web-fonts: canvas never triggers font downloads, so load them explicitly. */
let fontsPromise: Promise<void> | null = null;
function ensureCertificateFonts(): Promise<void> {
  if (fontsPromise) return fontsPromise;
  fontsPromise = (async () => {
    try {
      if (!document.getElementById('nexgen-cert-fonts')) {
        await new Promise<void>(resolve => {
          const link = document.createElement('link');
          link.id = 'nexgen-cert-fonts';
          link.rel = 'stylesheet';
          link.href =
            'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;1,700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
          link.onload = () => resolve();
          link.onerror = () => resolve();
          document.head.appendChild(link);
          setTimeout(resolve, 4000);
        });
      }
      if (document.fonts) {
        await Promise.all([
          document.fonts.load(`400 38px "Playfair Display"`),
          document.fonts.load(`700 38px "Playfair Display"`),
          document.fonts.load(`italic 700 38px "Playfair Display"`),
          document.fonts.load(`500 22px "Plus Jakarta Sans"`),
          document.fonts.load(`700 22px "Plus Jakarta Sans"`),
          document.fonts.load(`800 22px "Plus Jakarta Sans"`)
        ]);
        await document.fonts.ready;
      }
    } catch {
      /* fall back to system fonts */
    }
  })();
  return fontsPromise;
}

async function generateBrandedQrDataUrl(data: string, size = 480): Promise<string> {
  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = size;
  qrCanvas.height = size;

  await QRCode.toCanvas(qrCanvas, data, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: NAVY, light: '#FFFFFF' }
  });

  const ctx = qrCanvas.getContext('2d');
  const logoImg = await loadImage('/logo.png');
  if (ctx && logoImg) {
    const cx = size / 2;
    const cy = size / 2;
    const badgeRadius = size * 0.115;

    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = NAVY;
    ctx.lineWidth = Math.max(2, size * 0.0075);
    ctx.beginPath();
    ctx.arc(cx, cy, badgeRadius - ctx.lineWidth * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    const innerRadius = badgeRadius * 0.84;
    ctx.beginPath();
    ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
    ctx.clip();
    drawContainImage(ctx, logoImg, cx - innerRadius, cy - innerRadius, innerRadius * 2, innerRadius * 2);
    ctx.restore();
  }

  return qrCanvas.toDataURL('image/png', 1.0);
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = color;
  ctx.fillRect(-half, -half, half * 2, half * 2);
  ctx.restore();
}

/* ───────────────────────── Component ───────────────────────── */
export const EventCertificateModal: React.FC<EventCertificateModalProps> = ({
  certificate: initialCertificate,
  onClose,
  isAdmin = false,
  onUpdated
}) => {
  const { addToast } = useApp();
  const [cert, setCert] = useState<EventCertificate>(initialCertificate);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'pdf' | 'print' | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Admin quick editor state
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const buildDraft = (c: EventCertificate) => ({
    recipientName: c.recipientName,
    recipientEmail: c.recipientEmail || '',
    organization: c.organization || '',
    city: c.city || '',
    certificateType: c.certificateType,
    roleLabel: c.roleLabel,
    citationText: c.citationText || '',
    signatoryName: c.signatoryName || 'Minahil Imran Awan',
    signatoryTitle:
      c.signatoryTitle || 'Founder & Director, NexGen Women Empowerment & Youth Leadership Council',
    signatorySignatureUrl: c.signatorySignatureUrl || '',
    coSignatoryName: c.coSignatoryName || '',
    coSignatoryTitle: c.coSignatoryTitle || '',
    coSignatorySignatureUrl: c.coSignatorySignatureUrl || ''
  });
  const [draft, setDraft] = useState(buildDraft(initialCertificate));

  useEffect(() => {
    setCert(initialCertificate);
    setDraft(buildDraft(initialCertificate));
  }, [initialCertificate]);

  const verificationUrl = `https://nexgencouncil.bond/track?code=${encodeURIComponent(cert.certificateCode)}`;

  useEffect(() => {
    let active = true;
    generateBrandedQrDataUrl(verificationUrl, 480)
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [verificationUrl]);

  const recipientDisplay = toTitleCaseName(cert.recipientName);
  const formattedEventDate = formatReadableDate(cert.eventDate);
  const formattedIssuedDate = formatReadableDate(cert.issuedAt);
  const orgCityLine = [cert.organization, cert.city].filter(Boolean).join(' · ');
  const activeCitation =
    cert.citationText?.trim() ||
    `This official credential is proudly awarded in recognition of exemplary dedication, active participation, and profound civic engagement as ${cert.roleLabel} during the prestigious leadership session "${cert.eventTitle}", successfully convened on ${formattedEventDate} at ${cert.eventLocation}. We commend your unwavering commitment to empowering communities, advancing gender equality, and driving transformative grassroots impact.`;

  /* ───────────── The single source of truth: preview, PNG and PDF all use this ───────────── */
  const paintCertificateCanvas = async (): Promise<HTMLCanvasElement> => {
    await ensureCertificateFonts();

    const [logoImg, sigImg, coSigImg, goldSealImg, qrImg] = await Promise.all([
      loadImage('/logo.png'),
      loadImage(cert.signatorySignatureUrl || '/assets/minahil_signature.png'),
      cert.coSignatorySignatureUrl ? loadImage(cert.coSignatorySignatureUrl) : Promise.resolve(null),
      loadImage('/assets/nexgen_gold_seal.png'),
      loadImage(qrDataUrl || (await generateBrandedQrDataUrl(verificationUrl, 480)))
    ]);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';

    const CX = W / 2;

    /* 1. Paper surface */
    ctx.fillStyle = IVORY;
    ctx.fillRect(0, 0, W, H);
    const bgGrad = ctx.createRadialGradient(CX, H * 0.46, 120, CX, H * 0.46, W * 0.66);
    bgGrad.addColorStop(0, 'rgba(255,255,255,0.78)');
    bgGrad.addColorStop(1, 'rgba(232,222,198,0.30)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Fine guilloche-style rings behind the content (very faint)
    ctx.save();
    ctx.beginPath();
    ctx.rect(102, 102, W - 204, H - 204);
    ctx.clip();
    ctx.strokeStyle = 'rgba(184,138,40,0.07)';
    ctx.lineWidth = 2;
    for (let r = 300; r <= 820; r += 40) {
      ctx.beginPath();
      ctx.ellipse(CX, H / 2 + 10, r * 1.35, r * 0.82, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Watermark crest
    if (logoImg) {
      ctx.save();
      ctx.globalAlpha = 0.05;
      drawContainImage(ctx, logoImg, CX - 400, H / 2 - 380, 800, 800);
      ctx.restore();
    }

    /* 2. Triple institutional border */
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 14;
    ctx.strokeRect(56, 56, W - 112, H - 112);

    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 4;
    ctx.strokeRect(86, 86, W - 172, H - 172);

    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 2;
    ctx.strokeRect(102, 102, W - 204, H - 204);

    // Corner ornaments: concentric gold arcs + diamond, mirrored on all 4 corners
    const corners: Array<[number, number, number, number, number]> = [
      [102, 102, 1, 1, 0], // TL
      [W - 102, 102, -1, 1, Math.PI / 2], // TR
      [W - 102, H - 102, -1, -1, Math.PI], // BR
      [102, H - 102, 1, -1, Math.PI * 1.5] // BL
    ];
    for (const [x, y, dx, dy, start] of corners) {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 74, start, start + Math.PI / 2);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, 56, start, start + Math.PI / 2);
      ctx.stroke();
      drawDiamond(ctx, x + dx * 36, y + dy * 36, 9, GOLD_BRIGHT);

      // navy corner blocks on the outer frame
      ctx.fillStyle = NAVY;
      const ox = dx > 0 ? 56 : W - 56;
      const oy = dy > 0 ? 56 : H - 56;
      ctx.fillRect(dx > 0 ? ox : ox - 96, dy > 0 ? oy : oy - 22, 96, 22);
      ctx.fillRect(dx > 0 ? ox : ox - 22, dy > 0 ? oy : oy - 96, 22, 96);
    }
    // Side-centre accents
    drawDiamond(ctx, 94, H / 2, 8, GOLD);
    drawDiamond(ctx, W - 94, H / 2, 8, GOLD);

    /* 3. Header: crest + flanking rules */
    const logoSize = 200;
    const logoY = 146;
    const logoMidY = logoY + logoSize / 2;
    if (logoImg) drawContainImage(ctx, logoImg, CX - logoSize / 2, logoY, logoSize, logoSize);

    ctx.strokeStyle = 'rgba(184,138,40,0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(300, logoMidY);
    ctx.lineTo(CX - 160, logoMidY);
    ctx.moveTo(CX + 160, logoMidY);
    ctx.lineTo(W - 300, logoMidY);
    ctx.stroke();
    drawDiamond(ctx, 300, logoMidY, 6, GOLD);
    drawDiamond(ctx, W - 300, logoMidY, 6, GOLD);
    drawDiamond(ctx, CX - 160, logoMidY, 6, GOLD);
    drawDiamond(ctx, CX + 160, logoMidY, 6, GOLD);

    // Organisation wordmark
    const orgText = 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL';
    ctx.fillStyle = NAVY;
    fitFont(ctx, orgText, 1900, 38, 28, 5, s => `800 ${s}px ${SANS}`);
    drawTracked(ctx, orgText, CX, 400, 5);

    const subText = 'SECRETARIAT  ·  SIALKOT, PAKISTAN  ·  OFFICIAL EVENT CREDENTIAL';
    ctx.fillStyle = GOLD;
    fitFont(ctx, subText, 1700, 23, 18, 6, s => `700 ${s}px ${SANS}`);
    drawTracked(ctx, subText, CX, 442, 6);

    /* 4. Title block */
    ctx.fillStyle = NAVY;
    ctx.font = `700 128px ${SERIF}`;
    drawTracked(ctx, 'CERTIFICATE', CX, 578, 14);

    const subtitle = getCertificateSubtitle(cert.certificateType);
    ctx.fillStyle = GOLD;
    fitFont(ctx, subtitle, 1500, 36, 24, 12, s => `700 ${s}px ${SANS}`);
    drawTracked(ctx, subtitle, CX, 636, 12);

    // Ornamental divider
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(CX - 380, 676);
    ctx.lineTo(CX - 34, 676);
    ctx.moveTo(CX + 34, 676);
    ctx.lineTo(CX + 380, 676);
    ctx.stroke();
    drawDiamond(ctx, CX, 676, 11, GOLD);
    drawDiamond(ctx, CX - 380, 676, 5, GOLD);
    drawDiamond(ctx, CX + 380, 676, 5, GOLD);

    /* 5. Presented-to + recipient */
    ctx.fillStyle = MUTED;
    ctx.font = `600 25px ${SANS}`;
    drawTracked(ctx, 'THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO', CX, 750, 6);

    ctx.fillStyle = NAVY;
    const nameSize = fitFont(
      ctx,
      recipientDisplay,
      1700,
      122,
      58,
      0,
      s => `italic 700 ${s}px ${SERIF}`
    );
    ctx.textAlign = 'center';
    ctx.fillText(recipientDisplay, CX, 874);

    // Name underline sized to the name (min 700, max 1700)
    const nameW = ctx.measureText(recipientDisplay).width;
    const ulHalf = Math.min(850, Math.max(350, nameW / 2 + 90));
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(CX - ulHalf, 874 + Math.round(nameSize * 0.26));
    ctx.lineTo(CX + ulHalf, 874 + Math.round(nameSize * 0.26));
    ctx.stroke();

    let citationTop = 960;
    if (orgCityLine) {
      ctx.fillStyle = ROYAL;
      const orgLine = orgCityLine.toUpperCase();
      fitFont(ctx, orgLine, 1700, 26, 18, 5, s => `700 ${s}px ${SANS}`);
      drawTracked(ctx, orgLine, CX, 964, 5);
      citationTop = 990;
    }

    /* 6. Citation – auto-sized and vertically centred between name block and ribbon */
    const citBottom = 1206;
    const { size: citSize, lines: citLines } = layoutCitation(ctx, activeCitation, 1720, 4);
    const lh = Math.round(citSize * 1.5);
    const citCenter = (citationTop + citBottom) / 2;
    const firstBaseline = citCenter - ((citLines.length - 1) * lh) / 2 + citSize * 0.3;
    ctx.fillStyle = CHARCOAL;
    ctx.font = `400 ${citSize}px ${SERIF}`;
    ctx.textAlign = 'center';
    citLines.forEach((line, i) => ctx.fillText(line, CX, firstBaseline + i * lh));

    /* 7. Event metadata ribbon */
    const ribbonTop = 1236;
    const ribbonBottom = 1300;
    ctx.strokeStyle = '#D9CFB8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(320, ribbonTop);
    ctx.lineTo(W - 320, ribbonTop);
    ctx.moveTo(320, ribbonBottom);
    ctx.lineTo(W - 320, ribbonBottom);
    ctx.stroke();
    drawDiamond(ctx, 320, ribbonTop, 5, GOLD);
    drawDiamond(ctx, W - 320, ribbonTop, 5, GOLD);
    drawDiamond(ctx, 320, ribbonBottom, 5, GOLD);
    drawDiamond(ctx, W - 320, ribbonBottom, 5, GOLD);

    const ribbonText = `${cert.roleLabel.toUpperCase()}   |   ${formattedEventDate.toUpperCase()}   |   ${cert.eventLocation.toUpperCase()}`;
    ctx.fillStyle = NAVY;
    fitFont(ctx, ribbonText, 1800, 24, 16, 3, s => `700 ${s}px ${SANS}`);
    drawTracked(ctx, ribbonText, CX, (ribbonTop + ribbonBottom) / 2 + 8, 3);

    /* 8. Footer – three perfectly symmetric columns */
    const footerBaseY = 1568;
    const ruleY = footerBaseY - 82;
    const COL_OFFSET = 520;
    const leftCx = COL_OFFSET;
    const rightCx = W - COL_OFFSET;
    const ruleHalf = 230;

    // Left: primary signatory
    if (sigImg) drawContainImage(ctx, sigImg, leftCx - 170, ruleY - 116, 340, 108);
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(leftCx - ruleHalf, ruleY);
    ctx.lineTo(leftCx + ruleHalf, ruleY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = NAVY;
    fitFont(ctx, cert.signatoryName || 'Minahil Imran Awan', 460, 30, 22, 0, s => `700 ${s}px ${SANS}`);
    ctx.fillText(cert.signatoryName || 'Minahil Imran Awan', leftCx, footerBaseY - 38);

    ctx.fillStyle = MUTED;
    ctx.font = `500 21px ${SANS}`;
    wrapCanvasLines(ctx, cert.signatoryTitle || 'Founder & Director, NexGen Council', 460)
      .slice(0, 2)
      .forEach((line, idx) => ctx.fillText(line, leftCx, footerBaseY - 6 + idx * 28));

    // Centre: seal + QR (group is centred on the page and on a shared vertical axis)
    const centreMidY = footerBaseY - 94;
    const sealBox = 196;
    const qrBoxW = 190;
    const qrBoxH = 222;
    const gap = 54;
    const groupW = sealBox + gap + qrBoxW;
    const groupX = CX - groupW / 2;
    const sealCx = groupX + sealBox / 2;

    if (goldSealImg) {
      drawContainImage(ctx, goldSealImg, groupX, centreMidY - sealBox / 2, sealBox, sealBox);
    } else {
      const sealR = 88;
      ctx.save();
      ctx.fillStyle = GOLD_BRIGHT;
      ctx.beginPath();
      const teeth = 28;
      for (let i = 0; i < teeth * 2; i++) {
        const r = i % 2 === 0 ? sealR + 8 : sealR - 3;
        const angle = (i * Math.PI) / teeth;
        const px = sealCx + Math.cos(angle) * r;
        const py = centreMidY + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(sealCx, centreMidY, sealR - 12, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sealCx, centreMidY, sealR - 22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = NAVY;
      ctx.font = `800 17px ${SANS}`;
      ctx.fillText('NEXGEN COUNCIL', sealCx, centreMidY - 18);
      ctx.font = `800 24px ${SANS}`;
      ctx.fillText('VERIFIED', sealCx, centreMidY + 10);
      ctx.font = `700 15px ${SANS}`;
      ctx.fillText('OFFICIAL SEAL', sealCx, centreMidY + 34);
      ctx.restore();
    }

    if (qrImg) {
      const qrBoxX = groupX + sealBox + gap;
      const qrBoxY = centreMidY - qrBoxH / 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(qrBoxX, qrBoxY, qrBoxW, qrBoxH, 14);
      ctx.fill();
      ctx.stroke();

      drawContainImage(ctx, qrImg, qrBoxX + 14, qrBoxY + 12, 162, 162);
      ctx.textAlign = 'center';
      ctx.fillStyle = NAVY;
      ctx.font = `800 17px ${SANS}`;
      drawTracked(ctx, 'SCAN TO VERIFY', qrBoxX + qrBoxW / 2, qrBoxY + 204, 1.5);
    }

    // Right: co-signatory OR serial registry (same rule line as the left column)
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(rightCx - ruleHalf, ruleY);
    ctx.lineTo(rightCx + ruleHalf, ruleY);
    ctx.stroke();
    ctx.textAlign = 'center';

    if (cert.coSignatoryName || coSigImg) {
      if (coSigImg) {
        drawContainImage(ctx, coSigImg, rightCx - 170, ruleY - 116, 340, 108);
      }
      const coName = cert.coSignatoryName || 'Guest Speaker';
      ctx.fillStyle = NAVY;
      fitFont(ctx, coName, 460, 30, 22, 0, s => `700 ${s}px ${SANS}`);
      ctx.fillText(coName, rightCx, footerBaseY - 38);

      ctx.fillStyle = MUTED;
      ctx.font = `500 21px ${SANS}`;
      wrapCanvasLines(ctx, cert.coSignatoryTitle || 'Distinguished Guest Speaker', 460)
        .slice(0, 2)
        .forEach((line, idx) => ctx.fillText(line, rightCx, footerBaseY - 6 + idx * 28));

      if (cert.status !== 'Revoked') {
        ctx.fillStyle = MUTED;
        ctx.font = `700 17px ${SANS}`;
        drawTracked(
          ctx,
          `SERIAL NO: ${cert.certificateCode}   ·   ISSUED ${formattedIssuedDate.toUpperCase()}   ·   VERIFY AT NEXGENCOUNCIL.BOND/TRACK`,
          CX,
          1628,
          2.2
        );
      }
    } else {
      ctx.fillStyle = MUTED;
      ctx.font = `700 19px ${SANS}`;
      drawTracked(ctx, 'CERTIFICATE SERIAL NO.', rightCx, ruleY - 26, 4);

      ctx.fillStyle = NAVY;
      ctx.font = `700 30px "Courier New", monospace`;
      ctx.fillText(cert.certificateCode, rightCx, footerBaseY - 38);

      ctx.fillStyle = MUTED;
      ctx.font = `500 21px ${SANS}`;
      ctx.fillText(`Issued on ${formattedIssuedDate}`, rightCx, footerBaseY - 6);
      ctx.fillText('Verify at nexgencouncil.bond/track', rightCx, footerBaseY + 22);
    }

    /* 9. Revoked overlay */
    if (cert.status === 'Revoked') {
      ctx.save();
      ctx.translate(CX, H / 2);
      ctx.rotate(-Math.PI / 9);
      ctx.fillStyle = 'rgba(185,28,28,0.12)';
      ctx.font = `800 360px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.fillText('REVOKED', 0, 120);
      ctx.restore();

      ctx.save();
      ctx.fillStyle = 'rgba(185,28,28,0.92)';
      ctx.fillRect(104, H - 148, W - 208, 44);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 22px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `REVOKED CREDENTIAL — ${cert.revokedReason || 'Cancelled by Administrator'}`.toUpperCase(),
        CX,
        H - 118
      );
      ctx.restore();
    }

    return canvas;
  };

  /* Live preview = exact same canvas that gets exported (true WYSIWYG) */
  useEffect(() => {
    let active = true;
    paintCertificateCanvas()
      .then(full => {
        if (!active) return;
        const small = document.createElement('canvas');
        small.width = 1488;
        small.height = Math.round((1488 * H) / W);
        const sctx = small.getContext('2d');
        if (!sctx) return;
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(full, 0, 0, small.width, small.height);
        setPreviewUrl(small.toDataURL('image/jpeg', 0.93));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cert, qrDataUrl]);

  const buildPdf = async () => {
    const canvas = await paintCertificateCanvas();
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({
      title: `NexGen Certificate — ${recipientDisplay}`,
      subject: `Official E-Certificate ${cert.certificateCode}`,
      author: 'NexGen Women Empowerment & Youth Leadership Council',
      creator: 'NexGen Council'
    });
    pdf.addImage(canvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, 297, 210, undefined, 'FAST');
    return pdf;
  };

  const handleDownloadPng = async () => {
    setExporting('png');
    try {
      const canvas = await paintCertificateCanvas();
      const safeName = recipientDisplay.replace(/[^a-z0-9]+/gi, '_');
      const link = document.createElement('a');
      link.download = `${safeName}_NexGen_Certificate_${cert.certificateCode}.png`;
      link.href = canvas.toDataURL('image/png', 1.0);
      link.click();
      addToast('High-resolution E-Certificate PNG downloaded.', 'success');
    } catch {
      addToast('Could not render certificate image.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async () => {
    setExporting('pdf');
    try {
      // Always use the designed client PDF so what you see is what you get.
      const pdf = await buildPdf();
      pdf.save(`NexGen-Certificate-${cert.certificateCode}.pdf`);

      // Keep the server-side download counter working (result is ignored).
      // Remove this block if you do not need the counter.
      fetch(
        `/api/event-certificates/${encodeURIComponent(cert.id)}/pdf?token=${encodeURIComponent(
          cert.verificationToken
        )}`
      ).catch(() => {});

      addToast('Official A4 Landscape E-Certificate PDF downloaded.', 'success');
    } catch {
      addToast('Failed to generate E-Certificate PDF.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handlePrintPdf = async () => {
    setExporting('print');
    try {
      const pdf = await buildPdf();
      pdf.autoPrint();
      const blobUrl = URL.createObjectURL(pdf.output('blob'));
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch {
      window.print();
    } finally {
      setExporting(null);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(verificationUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      addToast('Copy not supported — use code ' + cert.certificateCode, 'info');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingEdit(true);
    try {
      const res = await authFetch(`/api/admin/event-certificates/${encodeURIComponent(cert.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft)
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || 'Could not save certificate changes.');
      setCert(updated);
      setIsEditing(false);
      onUpdated?.(updated);
      addToast('Certificate details updated.', 'success');
    } catch (err: any) {
      addToast(err.message || 'Update failed.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSendEmail = async () => {
    if (!isAdmin) return;
    if (!cert.recipientEmail) {
      addToast('No email address on file for this recipient — edit certificate to add one first.', 'error');
      setIsEditing(true);
      return;
    }
    setSendingEmail(true);
    try {
      const res = await authFetch(`/api/admin/event-certificates/${encodeURIComponent(cert.id)}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cert.recipientEmail })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Email delivery failed.');
      if (data.certificate) {
        setCert(data.certificate);
        onUpdated?.(data.certificate);
      }
      addToast(`Official E-Certificate emailed to ${cert.recipientEmail}.`, 'success');
    } catch (err: any) {
      addToast(err.message || 'Failed to send E-Certificate email.', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Top control bar */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-mono font-bold text-amber-300">{cert.certificateCode}</span>
                <span className="text-slate-600">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    cert.status === 'Active' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {cert.status === 'Active' ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  )}
                  {cert.status === 'Active' ? 'Verified Active' : 'Revoked'}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-serif font-bold text-white truncate">
                {recipientDisplay} — Official E-Certificate
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setIsEditing(v => !v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isEditing
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEditing ? 'Close Editor' : 'Customize'}</span>
                </button>
                <button
                  type="button"
                  disabled={sendingEmail || cert.status === 'Revoked'}
                  onClick={handleSendEmail}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{sendingEmail ? 'Sending...' : 'Email Participant'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleCopyLink}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copied' : 'Verify Link'}</span>
            </button>

            <button
              type="button"
              disabled={exporting !== null}
              onClick={handleDownloadPng}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting === 'png' ? 'Rendering PNG...' : 'Download PNG'}</span>
            </button>

            <button
              type="button"
              disabled={exporting !== null || (!isAdmin && cert.status === 'Revoked')}
              onClick={handleDownloadPdf}
              className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exporting === 'pdf' ? 'Building PDF...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              disabled={exporting !== null}
              onClick={handlePrintPdf}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold items-center gap-1.5 cursor-pointer"
              title="Open Print-Ready PDF"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close certificate viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Admin quick editor */}
        {isAdmin && isEditing && (
          <form
            onSubmit={handleSaveEdit}
            className="px-5 py-4 bg-slate-800/90 border-b border-slate-700 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs shrink-0"
          >
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Recipient Full Name</label>
              <input
                type="text"
                required
                value={draft.recipientName}
                onChange={e => setDraft(d => ({ ...d, recipientName: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Certificate Type</label>
              <select
                value={draft.certificateType}
                onChange={e =>
                  setDraft(d => ({ ...d, certificateType: e.target.value as EventCertificateCategory }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              >
                {CERTIFICATE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>
                    Certificate of {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Role / Distinction Label</label>
              <input
                type="text"
                required
                value={draft.roleLabel}
                onChange={e => setDraft(d => ({ ...d, roleLabel: e.target.value }))}
                placeholder="e.g. Official Delegate, Keynote Speaker"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Recipient Email</label>
              <input
                type="email"
                value={draft.recipientEmail}
                onChange={e => setDraft(d => ({ ...d, recipientEmail: e.target.value }))}
                placeholder="delegate@example.com"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Organization / Institution</label>
              <input
                type="text"
                value={draft.organization}
                onChange={e => setDraft(d => ({ ...d, organization: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Primary Signatory Name</label>
              <input
                type="text"
                value={draft.signatoryName}
                onChange={e => setDraft(d => ({ ...d, signatoryName: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">Primary Signatory Title</label>
              <input
                type="text"
                value={draft.signatoryTitle}
                onChange={e => setDraft(d => ({ ...d, signatoryTitle: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Guest Speaker / Co-Signatory Name (Optional)
              </label>
              <input
                type="text"
                value={draft.coSignatoryName}
                onChange={e => setDraft(d => ({ ...d, coSignatoryName: e.target.value }))}
                placeholder="e.g. Prof. Shazia Waheed (blank = Serial block)"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Guest Speaker Title / Designation
              </label>
              <input
                type="text"
                value={draft.coSignatoryTitle}
                onChange={e => setDraft(d => ({ ...d, coSignatoryTitle: e.target.value }))}
                placeholder="e.g. Keynote Speaker & Mentor"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 bg-slate-900/60 border border-slate-700 rounded-xl p-3">
              <GuestSignatureInput
                dark
                label="Guest Speaker / Co-Signatory Signature (2nd Signature)"
                value={draft.coSignatorySignatureUrl}
                onChange={url => setDraft(d => ({ ...d, coSignatorySignatureUrl: url }))}
                suggestedName={draft.coSignatoryName || cert.eventTitle || 'guest-speaker'}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-slate-300 font-semibold mb-1">Citation Text</label>
              <textarea
                rows={2}
                value={draft.citationText}
                onChange={e => setDraft(d => ({ ...d, citationText: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={savingEdit}
                className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Gallery stage: preview is the exact rendered output (same as PNG / PDF) */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-7 bg-slate-950/70 flex items-center justify-center">
          <div
            className="w-full max-w-[1000px] bg-[#FBF9F5] shadow-[0_24px_80px_rgba(0,0,0,0.6)] relative select-none overflow-hidden"
            style={{ aspectRatio: `${W} / ${H}` }}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={`Certificate for ${recipientDisplay}`}
                className="absolute inset-0 w-full h-full object-contain"
                draggable={false}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-slate-500">
                Rendering certificate…
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};