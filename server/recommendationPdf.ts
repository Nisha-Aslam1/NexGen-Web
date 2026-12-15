import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { RecommendationLetter, SignatoryProfile } from '../src/types.ts';
import { mongoGetMedia } from './mongo.ts';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = PAGE_H - 14.5;
const CONTENT_BOTTOM_MAX = FOOTER_Y - 4.0;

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
  const footerDocLabel = sanitizePdfText(letter.documentTitle || 'Official Letter of Recommendation')
    .toLowerCase()
    .replace(/\b\w/g, c => c.toUpperCase());
  doc.text(
    `${footerDocLabel}  |  Ref: ${sanitizePdfText(letter.letterNumber)}  |  Verify: ${websiteClean}/track`,
    MARGIN,
    FOOTER_Y + 5.6
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.setTextColor(...GOLD);
  doc.text(`PAGE ${pageNumber} OF 1`, PAGE_W - MARGIN, FOOTER_Y + 3.5, { align: 'right' });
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

  const docTitleText = sanitizePdfText(letter.documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION').toUpperCase();
  doc.setProperties({
    title: `${sanitizePdfText(letter.recipientName)} - ${docTitleText} (${letter.letterNumber})`,
    subject: sanitizePdfText(letter.subjectLine || `${docTitleText} for ${letter.recipientName}`),
    author: sanitizePdfText(letter.organizationName || 'NexGen Women Empowerment & Youth Leadership Council'),
    creator: 'NexGen Council Secretariat Credential System',
    keywords: `NexGen Council, ${sanitizePdfText(letter.letterCategory || 'Official Letter')}, ${letter.letterNumber}`
  });

  let pageNumber = 1;
  drawPageChrome(doc, logoDataUrl, letter, effectiveStatus, pageNumber);

  // Page 1 Official Letterhead
  const headerTopY = 13.5;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', MARGIN, headerTopY, 20, 20, undefined, 'FAST');
  }

  const textStartX = logoDataUrl ? MARGIN + 23.5 : MARGIN;
  const headerTextMaxW = CONTENT_W - (logoDataUrl ? 23.5 : 0) - 55;

  const orgNameLines = doc.splitTextToSize(
    sanitizePdfText(letter.organizationName || 'NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL').toUpperCase(),
    headerTextMaxW
  ) as string[];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  orgNameLines.slice(0, 2).forEach((ln, idx) => {
    doc.text(ln, textStartX, headerTopY + 4.0 + idx * 4.1);
  });

  let headerMetaY = headerTopY + 4.0 + Math.min(2, orgNameLines.length) * 4.0;
  if (letter.registrationNumber) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...GOLD);
    doc.text(sanitizePdfText(letter.registrationNumber).toUpperCase(), textStartX, headerMetaY);
    headerMetaY += 3.3;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...SLATE_DARK);
  const addrLines = doc.splitTextToSize(sanitizePdfText(letter.organizationAddress), headerTextMaxW) as string[];
  addrLines.slice(0, 2).forEach((ln, idx) => {
    doc.text(ln, textStartX, headerMetaY + idx * 3.1);
  });
  headerMetaY += Math.min(2, addrLines.length) * 3.1 + 0.4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...ROYAL);
  doc.text(
    `${sanitizePdfText(letter.organizationEmail)}  |  ${sanitizePdfText(letter.organizationPhone)}`,
    textStartX,
    headerMetaY
  );

  // Top-right classification & reference card
  const badgeX = PAGE_W - MARGIN - 52;
  doc.setFillColor(...NAVY);
  doc.roundedRect(badgeX, headerTopY + 0.2, 52, 5.8, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.0);
  doc.setTextColor(255, 255, 255);
  const categoryUpper = sanitizePdfText(letter.letterCategory || 'Recommendation Letter').toUpperCase();
  const badgeLabel = categoryUpper.includes('DESIGNATION')
    ? 'OFFICIAL DESIGNATION'
    : categoryUpper.includes('EXPERIENCE') || categoryUpper.includes('SERVICE')
    ? 'SERVICE VERIFICATION'
    : categoryUpper.includes('APPRECIATION')
    ? 'OFFICIAL COMMENDATION'
    : categoryUpper.includes('VISA') || categoryUpper.includes('DELEGATION')
    ? 'DELEGATION SUPPORT'
    : categoryUpper.includes('EMPLOYMENT')
    ? 'CAREER REFERENCE'
    : 'OFFICIAL RECOMMENDATION';
  doc.text(badgeLabel, PAGE_W - MARGIN - 26, headerTopY + 4.1, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('LETTER NO.', badgeX, headerTopY + 10.0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(letter.letterNumber), PAGE_W - MARGIN, headerTopY + 10.0, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('ISSUE DATE', badgeX, headerTopY + 14.1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...SLATE_DARK);
  doc.text(formatDateReadable(letter.issueDate || letter.issuedAt), PAGE_W - MARGIN, headerTopY + 14.1, {
    align: 'right'
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('STATUS', badgeX, headerTopY + 18.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  if (effectiveStatus === 'REVOKED') {
    doc.setTextColor(185, 28, 28);
  } else if (effectiveStatus === 'EXPIRED') {
    doc.setTextColor(180, 83, 9);
  } else {
    doc.setTextColor(5, 122, 85);
  }
  doc.text(effectiveStatus === 'ACTIVE' ? 'ACTIVE / VERIFIED' : effectiveStatus, PAGE_W - MARGIN, headerTopY + 18.2, {
    align: 'right'
  });

  const dividerY = Math.max(headerTopY + 22.0, headerMetaY + 2.8);

  // Dual institutional header divider
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.7);
  doc.line(MARGIN, dividerY, PAGE_W - MARGIN, dividerY);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.4);
  doc.line(MARGIN, dividerY + 1.1, PAGE_W - MARGIN, dividerY + 1.1);

  const afterDividerY = dividerY + 1.5;

  // Prepare structured content strings once for accurate single-page auto-fit calculation
  const displayFullName = [letter.recipientTitle, letter.recipientName].map(sanitizePdfText).filter(Boolean).join(' ');
  const purposeRowLabel = sanitizePdfText(letter.purposeLabel || 'Scholarship / Program:').trim();
  const normalizedPurposeLabel = purposeRowLabel.endsWith(':') ? purposeRowLabel : `${purposeRowLabel}:`;
  const infoRows: Array<[string, string]> = [
    ['Full Name:', displayFullName],
    ...(letter.referenceCode ? [['Council Ref Code:', sanitizePdfText(letter.referenceCode)] as [string, string]] : []),
    ...(letter.recipientEmail ? [['Email Address:', sanitizePdfText(letter.recipientEmail)] as [string, string]] : []),
    ...(letter.recipientPhone ? [['Phone Number:', sanitizePdfText(letter.recipientPhone)] as [string, string]] : []),
    ['Location:', sanitizePdfText(letter.location)],
    ['Nationality:', sanitizePdfText(letter.nationality)],
    ['Organizational Position:', sanitizePdfText(letter.organizationRole)],
    [normalizedPurposeLabel, sanitizePdfText(letter.scholarshipDetail || letter.programOrPurpose)]
  ];

  const addresseeLines = sanitizePdfText(letter.addressee || 'To Whom It May Concern')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const subjectText = `Subject: ${sanitizePdfText(letter.subjectLine || `Official Document for ${displayFullName}`)}`;
  const salutationText = sanitizePdfText(letter.salutation || 'Dear Members of the Selection Committee,');
  const paragraphs = (letter.bodyParagraphs || []).map(p => sanitizePdfText(p)).filter(Boolean);

  interface SinglePagePreset {
    bannerTopGap: number;
    bannerFontOffset: number;
    bannerSubGap: number;
    tableTopGap: number;
    rowH: number;
    tableAfterGap: number;
    addresseeFont: number;
    addresseeLineH: number;
    subjectFont: number;
    subjectLineH: number;
    salutationFont: number;
    salutationGap: number;
    bodyFont: number;
    bodyLineH: number;
    paraGap: number;
    sigCompact: 0 | 1 | 2;
  }

  const PRESETS: SinglePagePreset[] = [
    {
      bannerTopGap: 5.5,
      bannerFontOffset: 0,
      bannerSubGap: 4.5,
      tableTopGap: 4.8,
      rowH: 5.1,
      tableAfterGap: 4.6,
      addresseeFont: 8.8,
      addresseeLineH: 3.8,
      subjectFont: 9.2,
      subjectLineH: 4.0,
      salutationFont: 9.8,
      salutationGap: 4.6,
      bodyFont: 9.5,
      bodyLineH: 4.05,
      paraGap: 2.3,
      sigCompact: 0
    },
    {
      bannerTopGap: 4.8,
      bannerFontOffset: -0.4,
      bannerSubGap: 4.2,
      tableTopGap: 4.2,
      rowH: 4.7,
      tableAfterGap: 4.0,
      addresseeFont: 8.5,
      addresseeLineH: 3.55,
      subjectFont: 8.9,
      subjectLineH: 3.75,
      salutationFont: 9.4,
      salutationGap: 4.1,
      bodyFont: 9.0,
      bodyLineH: 3.75,
      paraGap: 1.9,
      sigCompact: 0
    },
    {
      bannerTopGap: 4.2,
      bannerFontOffset: -0.8,
      bannerSubGap: 3.9,
      tableTopGap: 3.8,
      rowH: 4.35,
      tableAfterGap: 3.4,
      addresseeFont: 8.2,
      addresseeLineH: 3.35,
      subjectFont: 8.6,
      subjectLineH: 3.55,
      salutationFont: 9.0,
      salutationGap: 3.7,
      bodyFont: 8.55,
      bodyLineH: 3.45,
      paraGap: 1.55,
      sigCompact: 1
    },
    {
      bannerTopGap: 3.8,
      bannerFontOffset: -1.1,
      bannerSubGap: 3.6,
      tableTopGap: 3.4,
      rowH: 4.0,
      tableAfterGap: 3.0,
      addresseeFont: 7.9,
      addresseeLineH: 3.15,
      subjectFont: 8.3,
      subjectLineH: 3.35,
      salutationFont: 8.6,
      salutationGap: 3.3,
      bodyFont: 8.1,
      bodyLineH: 3.2,
      paraGap: 1.25,
      sigCompact: 1
    },
    {
      bannerTopGap: 3.5,
      bannerFontOffset: -1.4,
      bannerSubGap: 3.4,
      tableTopGap: 3.0,
      rowH: 3.75,
      tableAfterGap: 2.6,
      addresseeFont: 7.6,
      addresseeLineH: 3.0,
      subjectFont: 8.0,
      subjectLineH: 3.15,
      salutationFont: 8.2,
      salutationGap: 3.0,
      bodyFont: 7.65,
      bodyLineH: 2.95,
      paraGap: 1.0,
      sigCompact: 2
    },
    {
      bannerTopGap: 3.2,
      bannerFontOffset: -1.6,
      bannerSubGap: 3.2,
      tableTopGap: 2.8,
      rowH: 3.55,
      tableAfterGap: 2.4,
      addresseeFont: 7.3,
      addresseeLineH: 2.85,
      subjectFont: 7.7,
      subjectLineH: 3.0,
      salutationFont: 7.8,
      salutationGap: 2.8,
      bodyFont: 7.15,
      bodyLineH: 2.75,
      paraGap: 0.85,
      sigCompact: 2
    },
    {
      bannerTopGap: 3.0,
      bannerFontOffset: -1.8,
      bannerSubGap: 3.0,
      tableTopGap: 2.5,
      rowH: 3.4,
      tableAfterGap: 2.2,
      addresseeFont: 7.0,
      addresseeLineH: 2.75,
      subjectFont: 7.4,
      subjectLineH: 2.85,
      salutationFont: 7.5,
      salutationGap: 2.6,
      bodyFont: 6.7,
      bodyLineH: 2.58,
      paraGap: 0.7,
      sigCompact: 2
    }
  ];

  const baseTitleFont = docTitleText.length > 36 ? 13.4 : docTitleText.length > 28 ? 14.5 : 15.6;
  const sigTitleLines = doc.splitTextToSize(sanitizePdfText(letter.signatoryTitle), 74) as string[];
  const sigOrgSmallLines = doc.splitTextToSize(sanitizePdfText(letter.organizationName), 76) as string[];
  const sigOfficeLines = doc.splitTextToSize(
    `Office Address: ${sanitizePdfText(letter.organizationAddress)}`,
    76
  ) as string[];

  const measureLayout = (cfg: SinglePagePreset) => {
    let cursorY = afterDividerY + cfg.bannerTopGap;

    const titleFontSize = Math.max(10.5, baseTitleFont + cfg.bannerFontOffset);
    doc.setFont('times', 'bold');
    doc.setFontSize(titleFontSize);
    const bannerLines = (doc.splitTextToSize(docTitleText, CONTENT_W) as string[]).slice(0, 2);
    cursorY += (bannerLines.length - 1) * 4.8 + cfg.bannerSubGap;
    cursorY += 2.6 + cfg.tableTopGap;

    // Table heading + rows
    cursorY += 2.0 + infoRows.length * cfg.rowH + cfg.tableAfterGap;

    // Addressee
    cursorY += 3.8 + addresseeLines.length * cfg.addresseeLineH + 1.8;

    // Subject
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(cfg.subjectFont);
    const subjectWrapped = doc.splitTextToSize(subjectText, CONTENT_W) as string[];
    cursorY += subjectWrapped.length * cfg.subjectLineH + 2.4;

    // Salutation
    cursorY += cfg.salutationGap;

    // Body paragraphs
    doc.setFont('times', 'normal');
    doc.setFontSize(cfg.bodyFont);
    const wrappedParagraphs = paragraphs.map(p => doc.splitTextToSize(p, CONTENT_W) as string[]);
    for (const wrapped of wrappedParagraphs) {
      cursorY += wrapped.length * cfg.bodyLineH + cfg.paraGap;
    }

    // Bottom Signature + Stamp + QR Block exact height
    const sigTopLead = cfg.sigCompact === 2 ? 6.2 : cfg.sigCompact === 1 ? 7.0 : 8.0; // "Sincerely," + rule
    const sigImgDrop = cfg.sigCompact === 2 ? 12.8 : cfg.sigCompact === 1 ? 14.5 : 16.0;
    const sigLineGap = cfg.sigCompact === 2 ? 2.75 : cfg.sigCompact === 1 ? 2.95 : 3.2;
    const leftTextH =
      sigImgDrop +
      3.8 + // name
      Math.min(2, sigTitleLines.length) * sigLineGap +
      Math.min(2, sigOrgSmallLines.length) * sigLineGap +
      sigLineGap * 2 + // email & phone
      Math.min(2, sigOfficeLines.length) * sigLineGap;
    const qrBoxH = cfg.sigCompact === 2 ? 32.5 : cfg.sigCompact === 1 ? 35.0 : 37.0;
    const stampH = letter.includeOfficialSeal !== false ? (cfg.sigCompact === 2 ? 31.0 : 34.5) : 0;
    const sigColumnsH = Math.max(leftTextH, qrDataUrl ? qrBoxH : 0, stampH);
    const totalSigH = sigTopLead + sigColumnsH;

    return {
      titleFontSize,
      bannerLines,
      subjectWrapped,
      wrappedParagraphs,
      sigTopLead,
      sigImgDrop,
      sigLineGap,
      qrBoxH,
      totalSigH,
      totalEndY: cursorY + totalSigH
    };
  };

  let chosenCfg = PRESETS[PRESETS.length - 1];
  let chosenMetrics = measureLayout(chosenCfg);

  for (const preset of PRESETS) {
    const m = measureLayout(preset);
    if (m.totalEndY <= CONTENT_BOTTOM_MAX) {
      chosenCfg = preset;
      chosenMetrics = m;
      break;
    }
  }

  // Final safety net: if an extraordinarily long custom body still slightly exceeds CONTENT_BOTTOM_MAX,
  // tighten bodyLineH slightly so signature/stamp/QR stay pinned cleanly on Page 1.
  if (chosenMetrics.totalEndY > CONTENT_BOTTOM_MAX) {
    const excess = chosenMetrics.totalEndY - CONTENT_BOTTOM_MAX;
    const totalBodyLines = Math.max(1, chosenMetrics.wrappedParagraphs.reduce((s, l) => s + l.length, 0));
    const adjustedLineH = Math.max(2.1, chosenCfg.bodyLineH - (excess + 1.5) / totalBodyLines);
    chosenCfg = {
      ...chosenCfg,
      bodyLineH: adjustedLineH,
      paraGap: Math.max(0.4, chosenCfg.paraGap - 0.3)
    };
    chosenMetrics = measureLayout(chosenCfg);
  }

  // Render Title & Purpose Banner
  let y = afterDividerY + chosenCfg.bannerTopGap;
  doc.setFont('times', 'bold');
  doc.setFontSize(chosenMetrics.titleFontSize);
  doc.setTextColor(...NAVY);
  chosenMetrics.bannerLines.forEach((ln, idx) => {
    doc.text(ln, PAGE_W / 2, y + idx * 4.8, { align: 'center' });
  });

  y += (chosenMetrics.bannerLines.length - 1) * 4.8 + chosenCfg.bannerSubGap;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...ROYAL);
  doc.text(`For ${sanitizePdfText(letter.programOrPurpose)}`, PAGE_W / 2, y, { align: 'center' });

  y += 2.6;
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.line(PAGE_W / 2 - 34, y, PAGE_W / 2 + 34, y);

  y += chosenCfg.tableTopGap;

  // Structured Holder / Applicant Information Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(letter.tableHeading || 'APPLICANT INFORMATION').toUpperCase(), MARGIN, y);
  y += 2.0;

  const rowH = chosenCfg.rowH;
  const labelColW = 46;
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

    const textOffsetY = rowH * 0.68;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rowH <= 3.9 ? 7.0 : 7.4);
    doc.setTextColor(...NAVY);
    doc.text(label, MARGIN + 2.6, ry + textOffsetY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(rowH <= 3.9 ? 7.2 : 7.6);
    doc.setTextColor(...SLATE_DARK);
    const valText = doc.splitTextToSize(value || '-', CONTENT_W - labelColW - 5) as string[];
    doc.text(valText[0] || '-', MARGIN + labelColW + 2.8, ry + textOffsetY);
  });

  y += tableH + chosenCfg.tableAfterGap;

  // Addressee Block ("To:")
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(chosenCfg.addresseeFont - 0.3);
  doc.setTextColor(...NAVY);
  doc.text('To:', MARGIN, y);
  y += 3.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(chosenCfg.addresseeFont);
  doc.setTextColor(...SLATE_DARK);
  addresseeLines.forEach(line => {
    doc.text(line, MARGIN, y);
    y += chosenCfg.addresseeLineH;
  });

  y += 1.8;

  // Subject Line
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(chosenCfg.subjectFont);
  doc.setTextColor(...NAVY);
  chosenMetrics.subjectWrapped.forEach((ln, idx) => {
    doc.text(ln, MARGIN, y + idx * chosenCfg.subjectLineH);
  });
  y += chosenMetrics.subjectWrapped.length * chosenCfg.subjectLineH + 2.4;

  // Salutation
  doc.setFont('times', 'bold');
  doc.setFontSize(chosenCfg.salutationFont);
  doc.setTextColor(...SLATE_DARK);
  doc.text(salutationText, MARGIN, y);
  y += chosenCfg.salutationGap;

  // Body Paragraphs (strictly single-page)
  const bodyLineFactor = chosenMetrics.wrappedParagraphs.length > 0
    ? chosenCfg.bodyLineH / (chosenCfg.bodyFont * 0.352778)
    : 1.2;
  for (const wrapped of chosenMetrics.wrappedParagraphs) {
    doc.setFont('times', 'normal');
    doc.setFontSize(chosenCfg.bodyFont);
    doc.setTextColor(...SLATE_DARK);
    doc.text(wrapped, MARGIN, y, { lineHeightFactor: Math.max(1.02, bodyLineFactor) });
    y += wrapped.length * chosenCfg.bodyLineH + chosenCfg.paraGap;
  }

  // Anchor bottom Executive Signatory, Official Stamp & QR Verification Block gracefully on Page 1
  const remainingGap = CONTENT_BOTTOM_MAX - (y + chosenMetrics.totalSigH);
  if (remainingGap > 4) {
    y += Math.min(12, remainingGap * 0.45);
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(chosenCfg.salutationFont);
  doc.setTextColor(...SLATE_DARK);
  doc.text('Sincerely,', MARGIN, y);
  y += chosenCfg.sigCompact === 2 ? 3.2 : 3.8;

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.4);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += chosenCfg.sigCompact === 2 ? 3.0 : 4.2;

  const sigBlockTopY = y;
  const sigImgH = chosenCfg.sigCompact === 2 ? 11.5 : chosenCfg.sigCompact === 1 ? 13.0 : 14.5;

  // LEFT COLUMN: Authorized Digital Signature + Signatory & Organization Contact Details
  const leftSigX = MARGIN;
  if (signaturePngDataUrl) {
    drawContainImage(doc, signaturePngDataUrl, leftSigX + 1, sigBlockTopY, 42, sigImgH);
  } else {
    doc.setDrawColor(...BORDER_SOFT);
    doc.setLineWidth(0.25);
    doc.roundedRect(leftSigX, sigBlockTopY + 0.5, 46, sigImgH - 1.5, 1, 1);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.2);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('Authorized Representative Signature', leftSigX + 23, sigBlockTopY + sigImgH / 2 + 1, {
      align: 'center'
    });
  }

  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.38);
  doc.line(leftSigX, sigBlockTopY + chosenMetrics.sigImgDrop, leftSigX + 62, sigBlockTopY + chosenMetrics.sigImgDrop);

  let sigTextY = sigBlockTopY + chosenMetrics.sigImgDrop + 3.6;
  doc.setFont('times', 'bold');
  doc.setFontSize(chosenCfg.sigCompact === 2 ? 9.0 : 9.6);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(letter.signatoryName), leftSigX, sigTextY);
  sigTextY += chosenMetrics.sigLineGap + 0.4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(chosenCfg.sigCompact === 2 ? 7.0 : 7.4);
  doc.setTextColor(...ROYAL);
  sigTitleLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += chosenMetrics.sigLineGap;
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(chosenCfg.sigCompact === 2 ? 6.6 : 7.0);
  doc.setTextColor(...SLATE_DARK);
  sigOrgSmallLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += chosenMetrics.sigLineGap;
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(chosenCfg.sigCompact === 2 ? 6.3 : 6.7);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(`Official Email: ${sanitizePdfText(letter.organizationEmail)}`, leftSigX, sigTextY);
  sigTextY += chosenMetrics.sigLineGap;
  doc.text(`Contact Number: ${sanitizePdfText(letter.organizationPhone)}`, leftSigX, sigTextY);
  sigTextY += chosenMetrics.sigLineGap;
  sigOfficeLines.slice(0, 2).forEach(ln => {
    doc.text(ln, leftSigX, sigTextY);
    sigTextY += chosenMetrics.sigLineGap;
  });

  // CENTER COLUMN: Official Organization Stamp
  const stampSize = chosenCfg.sigCompact === 2 ? 27 : chosenCfg.sigCompact === 1 ? 29 : 31;
  const stampCenterX = letter.includeQrVerification !== false ? PAGE_W / 2 + 2 : PAGE_W - MARGIN - 28;
  const stampCenterY = sigBlockTopY + stampSize / 2 + 1.5;
  if (letter.includeOfficialSeal !== false) {
    if (stampPngDataUrl) {
      drawContainImage(doc, stampPngDataUrl, stampCenterX - stampSize / 2, sigBlockTopY + 1, stampSize, stampSize);
    } else {
      const rOuter = stampSize / 2 - 1.5;
      const rInner = rOuter - 2.2;
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.55);
      doc.circle(stampCenterX, stampCenterY, rOuter);
      doc.setDrawColor(...GOLD);
      doc.setLineWidth(0.3);
      doc.circle(stampCenterX, stampCenterY, rInner);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.3);
      doc.setTextColor(...NAVY);
      doc.text('NEXGEN COUNCIL', stampCenterX, stampCenterY - 4.0, { align: 'center' });
      doc.setFontSize(4.8);
      doc.setTextColor(...ROYAL);
      doc.text('OFFICIAL SEAL', stampCenterX, stampCenterY + 0.5, { align: 'center' });
      doc.setTextColor(...GOLD);
      doc.text('VERIFIED DOCUMENT', stampCenterX, stampCenterY + 4.8, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('OFFICIAL ORGANIZATION STAMP', stampCenterX, sigBlockTopY + stampSize + 3.2, { align: 'center' });
  }

  // RIGHT COLUMN: QR Verification Block
  if (qrDataUrl) {
    const qrBoxW = 54;
    const qrBoxH = chosenMetrics.qrBoxH;
    const qrBoxX = PAGE_W - MARGIN - qrBoxW;
    const qrImgSize = chosenCfg.sigCompact === 2 ? 20.5 : 23.0;
    doc.setFillColor(...LIGHT_BG);
    doc.setDrawColor(...BORDER_SOFT);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrBoxX, sigBlockTopY, qrBoxW, qrBoxH, 1.5, 1.5, 'FD');

    doc.addImage(qrDataUrl, 'PNG', qrBoxX + 2.8, sigBlockTopY + 2.5, qrImgSize, qrImgSize, undefined, 'FAST');

    const qrTextX = qrBoxX + qrImgSize + 5.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...NAVY);
    doc.text('SCAN TO VERIFY', qrTextX, sigBlockTopY + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(...SLATE_MUTED);
    const qrNote = doc.splitTextToSize(
      `Online verification at ${websiteClean}/track`,
      qrBoxW - qrImgSize - 7.5
    ) as string[];
    doc.text(qrNote, qrTextX, sigBlockTopY + 10.3, { lineHeightFactor: 1.22 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(...ROYAL);
    doc.text(sanitizePdfText(letter.letterNumber), qrBoxX + 2.8, sigBlockTopY + qrBoxH - 5.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.3);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(`Issued: ${formatDateReadable(letter.issueDate || letter.issuedAt)}`, qrBoxX + 2.8, sigBlockTopY + qrBoxH - 2.4);
  }

  return Buffer.from(doc.output('arraybuffer'));
}
