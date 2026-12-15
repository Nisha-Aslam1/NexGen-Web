import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { RecommendationLetter, SignatoryProfile } from '../src/types.ts';
import { mongoGetMedia } from './mongo.ts';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = PAGE_H - 18;

const NAVY: [number, number, number] = [15, 35, 70];
const ROYAL: [number, number, number] = [30, 58, 138];
const GOLD: [number, number, number] = [196, 148, 45];
const SLATE_DARK: [number, number, number] = [30, 41, 59];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];
const LIGHT_BG: [number, number, number] = [248, 250, 252];
const BORDER_SOFT: [number, number, number] = [203, 213, 225];

function sanitizePdfText(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B7/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function formatDateReadable(raw?: string): string {
  if (!raw || !raw.trim()) {
    return new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(raw);
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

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
  const candidates = [
    path.join(process.cwd(), 'public', relPath),
    path.join(process.cwd(), 'dist', relPath)
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        const fmt = detectImageFormat(buf);
        const mime = fmt === 'JPEG' ? 'image/jpeg' : 'image/png';
        return `data:${mime};base64,${buf.toString('base64')}`;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function loadProtectedAssetDataUrl(filename?: string): Promise<string | null> {
  if (!filename || !filename.trim()) return null;
  const safeName = path.basename(filename.trim());
  const protectedPath = path.join(process.cwd(), 'data', 'protected_assets', safeName);
  try {
    if (fs.existsSync(protectedPath)) {
      const buf = fs.readFileSync(protectedPath);
      const fmt = detectImageFormat(buf);
      if (fmt === 'PNG') {
        return `data:image/png;base64,${buf.toString('base64')}`;
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const media = await mongoGetMedia(safeName);
    if (media && media.dataUrl && media.dataUrl.startsWith('data:image/png')) {
      return media.dataUrl;
    }
  } catch {
    /* ignore */
  }

  return null;
}

function drawContainImage(doc: jsPDF, dataUrl: string, x: number, y: number, w: number, h: number) {
  try {
    const props = doc.getImageProperties(dataUrl);
    const ratio = (props.width || 1) / (props.height || 1);
    const boxRatio = w / h;
    let dw = w;
    let dh = h;
    if (ratio > boxRatio) dh = w / ratio;
    else dw = h * ratio;
    const fmt = /^data:image\/jpeg/i.test(dataUrl) ? 'JPEG' : 'PNG';
    doc.addImage(dataUrl, fmt, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh, undefined, 'FAST');
  } catch {
    /* ignore malformed image */
  }
}

function drawPageChrome(
  doc: jsPDF,
  logoDataUrl: string | null,
  letter: RecommendationLetter,
  effectiveStatus: string,
  pageNumber: number
) {
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  if (logoDataUrl) {
    try {
      doc.saveGraphicsState();
      const GState = (doc as any).GState;
      if (GState) {
        doc.setGState(new GState({ opacity: 0.045 }));
      }
      doc.addImage(logoDataUrl, 'PNG', 55, 98, 100, 100, undefined, 'FAST');
      doc.restoreGraphicsState();
    } catch {
      /* ignore */
    }
  }

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.75);
  doc.rect(8, 8, PAGE_W - 16, PAGE_H - 16);

  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.35);
  doc.rect(10.2, 10.2, PAGE_W - 20.4, PAGE_H - 20.4);

  doc.setFillColor(...NAVY);
  doc.rect(8, 8, 5, 1.4, 'F');
  doc.rect(8, 8, 1.4, 5, 'F');
  doc.rect(PAGE_W - 13, 8, 5, 1.4, 'F');
  doc.rect(PAGE_W - 9.4, 8, 1.4, 5, 'F');

  if (effectiveStatus === 'REVOKED') {
    try {
      doc.saveGraphicsState();
      const GState = (doc as any).GState;
      if (GState) {
        doc.setGState(new GState({ opacity: 0.1 }));
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(58);
      doc.setTextColor(185, 28, 28);
      doc.text('REVOKED', PAGE_W / 2, PAGE_H / 2 + 12, { align: 'center', angle: 28 });
      doc.restoreGraphicsState();
    } catch {
      /* ignore */
    }
  }

  doc.setDrawColor(...BORDER_SOFT);
  doc.setLineWidth(0.25);
  doc.line(MARGIN, FOOTER_Y - 2, PAGE_W - MARGIN, FOOTER_Y - 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...NAVY);
  doc.text(
    sanitizePdfText(letter.organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL').toUpperCase(),
    MARGIN,
    FOOTER_Y + 2.2
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MUTED);
  const websiteClean = sanitizePdfText(letter.organizationWebsite || 'https://nexgencouncil.bond').replace(/^https?:\/\//i, '');
  doc.text(
    `Official Letter of Recommendation  |  Ref: ${sanitizePdfText(letter.letterNumber)}  |  Verify: ${websiteClean}/track`,
    MARGIN,
    FOOTER_Y + 5.6
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...GOLD);
  doc.text(`PAGE ${pageNumber}`, PAGE_W - MARGIN, FOOTER_Y + 3.5, { align: 'right' });
}

export async function generateRecommendationLetterPdfBuffer(params: {
  letter: RecommendationLetter;
  signatory: SignatoryProfile | null;
  siteUrl?: string;
}): Promise<Buffer> {
  const { letter, signatory } = params;
  const rawBase = (params.siteUrl || letter.organizationWebsite || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  const verificationBaseUrl = /localhost|127\.0\.0\.1/i.test(rawBase) ? 'https://nexgencouncil.bond' : rawBase;
  const websiteClean = verificationBaseUrl.replace(/^https?:\/\//i, '');

  const verifyUrl = `${verificationBaseUrl}/track?code=${encodeURIComponent(
    letter.letterNumber
  )}&token=${encodeURIComponent(letter.verificationToken)}`;

  const qrDataUrl =
    letter.includeQrVerification !== false
      ? await QRCode.toDataURL(verifyUrl, {
          width: 260,
          margin: 1,
          color: { dark: '#0F2346', light: '#FFFFFF' },
          errorCorrectionLevel: 'M'
        })
      : null;

  const logoDataUrl = loadPublicAssetDataUrl('logo.png');
  const uploadedSig = await loadProtectedAssetDataUrl(signatory?.signatureAssetFilename);
  const uploadedStamp = await loadProtectedAssetDataUrl(signatory?.stampAssetFilename);

  const allowDefaultSignature =
    !letter.signatoryId ||
    letter.signatoryId === 'sig_exec_default' ||
    /minahil/i.test(letter.signatoryName || '');
  const signaturePngDataUrl =
    uploadedSig || (allowDefaultSignature ? loadPublicAssetDataUrl(path.join('assets', 'minahil_signature.png')) : null);

  const stampPngDataUrl =
    letter.includeOfficialSeal !== false
      ? uploadedStamp || loadPublicAssetDataUrl(path.join('assets', 'nexgen_gold_seal.png'))
      : null;

  const effectiveStatus = letter.effectiveStatus || (letter.status === 'Revoked' ? 'REVOKED' : 'ACTIVE');

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  doc.setProperties({
    title: `${sanitizePdfText(letter.recipientName)} - Official Letter of Recommendation (${letter.letterNumber})`,
    subject: sanitizePdfText(letter.subjectLine || `Recommendation for ${letter.recipientName}`),
    author: sanitizePdfText(letter.organizationName || 'NexGen Women Empowerment & Youth Leadership Council'),
    creator: 'NexGen Council Secretariat Credential System',
    keywords: `NexGen Council, Recommendation Letter, ${letter.letterNumber}`
  });

  let pageNumber = 1;
  drawPageChrome(doc, logoDataUrl, letter, effectiveStatus, pageNumber);

  // Page 1 Official Letterhead
  let y = 15.5;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', MARGIN, y, 22, 22, undefined, 'FAST');
  }

  const textStartX = logoDataUrl ? MARGIN + 25.5 : MARGIN;
  const headerTextMaxW = CONTENT_W - (logoDataUrl ? 25.5 : 0) - 58;

  const orgNameLines = doc.splitTextToSize(
    sanitizePdfText(letter.organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL').toUpperCase(),
    headerTextMaxW
  ) as string[];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...NAVY);
  orgNameLines.slice(0, 2).forEach((ln, idx) => {
    doc.text(ln, textStartX, y + 4.4 + idx * 4.4);
  });

  let headerMetaY = y + 4.4 + Math.min(2, orgNameLines.length) * 4.3;
  if (letter.registrationNumber) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...GOLD);
    doc.text(sanitizePdfText(letter.registrationNumber).toUpperCase(), textStartX, headerMetaY);
    headerMetaY += 3.6;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(...SLATE_DARK);
  const addrLines = doc.splitTextToSize(sanitizePdfText(letter.organizationAddress), headerTextMaxW) as string[];
  addrLines.slice(0, 2).forEach((ln, idx) => {
    doc.text(ln, textStartX, headerMetaY + idx * 3.3);
  });
  headerMetaY += Math.min(2, addrLines.length) * 3.3 + 0.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.setTextColor(...ROYAL);
  doc.text(
    `${sanitizePdfText(letter.organizationEmail)}  |  ${sanitizePdfText(letter.organizationPhone)}`,
    textStartX,
    headerMetaY
  );

  // Top-right classification & reference card
  const badgeX = PAGE_W - MARGIN - 54;
  doc.setFillColor(...NAVY);
  doc.roundedRect(badgeX, y + 0.3, 54, 6.2, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(255, 255, 255);
  doc.text('OFFICIAL RECOMMENDATION', PAGE_W - MARGIN - 27, y + 4.4, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('LETTER NO.', badgeX, y + 10.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(letter.letterNumber), PAGE_W - MARGIN, y + 10.8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('ISSUE DATE', badgeX, y + 15.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...SLATE_DARK);
  doc.text(formatDateReadable(letter.issueDate || letter.issuedAt), PAGE_W - MARGIN, y + 15.2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('STATUS', badgeX, y + 19.6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  if (effectiveStatus === 'REVOKED') {
    doc.setTextColor(185, 28, 28);
  } else if (effectiveStatus === 'EXPIRED') {
    doc.setTextColor(180, 83, 9);
  } else {
    doc.setTextColor(5, 122, 85);
  }
  doc.text(effectiveStatus === 'ACTIVE' ? 'ACTIVE / VERIFIED' : effectiveStatus, PAGE_W - MARGIN, y + 19.6, {
    align: 'right'
  });

  y = Math.max(y + 24.5, headerMetaY + 3.5);

  // Dual institutional header divider
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.75);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.45);
  doc.line(MARGIN, y + 1.2, PAGE_W - MARGIN, y + 1.2);

  y += 7;

  // Title & Purpose Banner
  doc.setFont('times', 'bold');
  doc.setFontSize(16.2);
  doc.setTextColor(...NAVY);
  doc.text('OFFICIAL LETTER OF RECOMMENDATION', PAGE_W / 2, y, { align: 'center' });

  y += 4.6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...ROYAL);
  doc.text(`For ${sanitizePdfText(letter.programOrPurpose)}`, PAGE_W / 2, y, { align: 'center' });

  y += 3.0;
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.55);
  doc.line(PAGE_W / 2 - 36, y, PAGE_W / 2 + 36, y);

  y += 5.5;

  // Applicant Information Structured Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...NAVY);
  doc.text('APPLICANT INFORMATION', MARGIN, y);
  y += 2.2;

  const displayFullName = [letter.recipientTitle, letter.recipientName].map(sanitizePdfText).filter(Boolean).join(' ');
  const infoRows: Array<[string, string]> = [
    ['Full Name:', sanitizePdfText(letter.recipientName)],
    ...(letter.recipientEmail ? [['Email Address:', sanitizePdfText(letter.recipientEmail)] as [string, string]] : []),
    ...(letter.recipientPhone ? [['Phone Number:', sanitizePdfText(letter.recipientPhone)] as [string, string]] : []),
    ['Location:', sanitizePdfText(letter.location)],
    ['Nationality:', sanitizePdfText(letter.nationality)],
    ['Organizational Position:', sanitizePdfText(letter.organizationRole)],
    ['Scholarship / Program:', sanitizePdfText(letter.scholarshipDetail || letter.programOrPurpose)]
  ];

  const rowH = 5.6;
  const labelColW = 48;
  const tableH = infoRows.length * rowH;

  doc.setFillColor(...LIGHT_BG);
  doc.setDrawColor(...BORDER_SOFT);
  doc.setLineWidth(0.3);
  doc.rect(MARGIN, y, CONTENT_W, tableH, 'FD');

  infoRows.forEach(([label, value], index) => {
    const ry = y + index * rowH;
    if (index > 0) {
      doc.setDrawColor(...BORDER_SOFT);
      doc.setLineWidth(0.2);
      doc.line(MARGIN, ry, PAGE_W - MARGIN, ry);
    }
    doc.setFillColor(241, 245, 249);
    doc.rect(MARGIN, ry, labelColW, rowH, 'F');
    doc.setDrawColor(...BORDER_SOFT);
    doc.line(MARGIN + labelColW, ry, MARGIN + labelColW, ry + rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...NAVY);
    doc.text(label, MARGIN + 2.8, ry + 3.9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...SLATE_DARK);
    const valText = doc.splitTextToSize(value || '—', CONTENT_W - labelColW - 5) as string[];
    doc.text(valText[0] || '—', MARGIN + labelColW + 3, ry + 3.9);
  });

  y += tableH + 5.5;

  // Pagination Helper
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > FOOTER_Y - 5) {
      doc.addPage();
      pageNumber += 1;
      drawPageChrome(doc, logoDataUrl, letter, effectiveStatus, pageNumber);
      y = 20;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(...NAVY);
      doc.text(
        `OFFICIAL LETTER OF RECOMMENDATION — ${sanitizePdfText(letter.recipientName).toUpperCase()} (${sanitizePdfText(letter.letterNumber)})`,
        MARGIN,
        y
      );
      doc.setDrawColor(...GOLD);
      doc.setLineWidth(0.35);
      doc.line(MARGIN, y + 2, PAGE_W - MARGIN, y + 2);
      y += 8;
    }
  };

  // Addressee Block ("To:")
  const addresseeLines = sanitizePdfText(letter.addressee || 'To Whom It May Concern')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  ensureSpace(6 + addresseeLines.length * 4.1 + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(...NAVY);
  doc.text('To:', MARGIN, y);
  y += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.0);
  doc.setTextColor(...SLATE_DARK);
  addresseeLines.forEach(line => {
    doc.text(line, MARGIN, y);
    y += 4.1;
  });

  y += 2.2;

  // Subject Line
  const subjectText = `Subject: ${sanitizePdfText(letter.subjectLine || `Official Recommendation for ${displayFullName}`)}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.4);
  const subjectWrapped = doc.splitTextToSize(subjectText, CONTENT_W) as string[];
  ensureSpace(subjectWrapped.length * 4.2 + 8);
  doc.setTextColor(...NAVY);
  doc.text(subjectWrapped, MARGIN, y);
  y += subjectWrapped.length * 4.2 + 3.2;

  // Salutation
  doc.setFont('times', 'bold');
  doc.setFontSize(10.0);
  doc.setTextColor(...SLATE_DARK);
  doc.text(sanitizePdfText(letter.salutation || 'Dear Members of the Selection Committee,'), MARGIN, y);
  y += 5.2;

  // Recommendation Body Paragraphs
  const paragraphs = (letter.bodyParagraphs || []).map(p => sanitizePdfText(p)).filter(Boolean);
  for (const para of paragraphs) {
    doc.setFont('times', 'normal');
    doc.setFontSize(9.8);
    const wrapped = doc.splitTextToSize(para, CONTENT_W) as string[];
    const blockH = wrapped.length * 4.35 + 2.6;
    ensureSpace(blockH);
    doc.setTextColor(...SLATE_DARK);
    doc.text(wrapped, MARGIN, y, { lineHeightFactor: 1.24 });
    y += blockH;
  }

  // Atomic Executive Signatory, Official Stamp & QR Authentication Block
  ensureSpace(58);
  y += 2;

  doc.setFont('times', 'bold');
  doc.setFontSize(10.0);
  doc.setTextColor(...SLATE_DARK);
  doc.text('Sincerely,', MARGIN, y);
  y += 4.5;

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.4);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 4.5;

  const sigBlockTopY = y;

  // LEFT COLUMN: Authorized Digital Signature + Signatory & Organization Contact Details
  const leftSigX = MARGIN;
  if (signaturePngDataUrl) {
    drawContainImage(doc, signaturePngDataUrl, leftSigX + 1, sigBlockTopY, 44, 15);
  } else {
    doc.setDrawColor(...BORDER_SOFT);
    doc.setLineWidth(0.25);
    doc.roundedRect(leftSigX, sigBlockTopY + 1, 48, 13, 1, 1);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('Authorized Representative Signature', leftSigX + 24, sigBlockTopY + 8.5, { align: 'center' });
  }

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.4);
  doc.line(leftSigX, sigBlockTopY + 17.5, leftSigX + 64, sigBlockTopY + 17.5);

  let sigTextY = sigBlockTopY + 21.8;
  doc.setFont('times', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(letter.signatoryName), leftSigX, sigTextY);
  sigTextY += 3.8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...ROYAL);
  const titleLines = doc.splitTextToSize(sanitizePdfText(letter.signatoryTitle), 74) as string[];
  titleLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += 3.4;
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...SLATE_DARK);
  const orgSmallLines = doc.splitTextToSize(sanitizePdfText(letter.organizationName), 76) as string[];
  orgSmallLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += 3.2;
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(`Official Email: ${sanitizePdfText(letter.organizationEmail)}`, leftSigX, sigTextY);
  sigTextY += 3.2;
  doc.text(`Contact Number: ${sanitizePdfText(letter.organizationPhone)}`, leftSigX, sigTextY);
  sigTextY += 3.2;
  const officeLines = doc.splitTextToSize(`Office Address: ${sanitizePdfText(letter.organizationAddress)}`, 76) as string[];
  officeLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += 3.2;
  });

  // CENTER COLUMN: Official Organization Stamp
  const stampCenterX = letter.includeQrVerification !== false ? PAGE_W / 2 + 2 : PAGE_W - MARGIN - 28;
  const stampCenterY = sigBlockTopY + 18;
  if (letter.includeOfficialSeal !== false) {
    if (stampPngDataUrl) {
      drawContainImage(doc, stampPngDataUrl, stampCenterX - 16, sigBlockTopY + 2, 32, 32);
    } else {
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.55);
      doc.circle(stampCenterX, stampCenterY, 14.5);
      doc.setDrawColor(...GOLD);
      doc.setLineWidth(0.3);
      doc.circle(stampCenterX, stampCenterY, 12.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(...NAVY);
      doc.text('NEXGEN COUNCIL', stampCenterX, stampCenterY - 4.2, { align: 'center' });
      doc.setFontSize(5);
      doc.setTextColor(...ROYAL);
      doc.text('OFFICIAL SEAL', stampCenterX, stampCenterY + 0.5, { align: 'center' });
      doc.setTextColor(...GOLD);
      doc.text('VERIFIED DOCUMENT', stampCenterX, stampCenterY + 5, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('OFFICIAL ORGANIZATION STAMP', stampCenterX, sigBlockTopY + 37.5, { align: 'center' });
  }

  // RIGHT COLUMN: QR Verification Block
  if (qrDataUrl) {
    const qrBoxX = PAGE_W - MARGIN - 54;
    doc.setFillColor(...LIGHT_BG);
    doc.setDrawColor(...BORDER_SOFT);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrBoxX, sigBlockTopY, 54, 38.5, 1.5, 1.5, 'FD');

    doc.addImage(qrDataUrl, 'PNG', qrBoxX + 3, sigBlockTopY + 3, 24, 24, undefined, 'FAST');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...NAVY);
    doc.text('SCAN TO VERIFY', qrBoxX + 29, sigBlockTopY + 7.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.7);
    doc.setTextColor(...SLATE_MUTED);
    const qrNote = doc.splitTextToSize(
      `Online verification at ${websiteClean}/track`,
      22.5
    ) as string[];
    doc.text(qrNote, qrBoxX + 29, sigBlockTopY + 11.2, { lineHeightFactor: 1.25 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.0);
    doc.setTextColor(...ROYAL);
    doc.text(sanitizePdfText(letter.letterNumber), qrBoxX + 3, sigBlockTopY + 32.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(`Issued: ${formatDateReadable(letter.issueDate || letter.issuedAt)}`, qrBoxX + 3, sigBlockTopY + 36);
  }

  return Buffer.from(doc.output('arraybuffer'));
}
