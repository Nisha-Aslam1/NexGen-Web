import fs from 'fs';
import path from 'path';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { EventCertificate, EventCertificateCategory } from '../src/types.ts';

const PAGE_W = 297; // A4 Landscape width in mm
const PAGE_H = 210; // A4 Landscape height in mm

const IVORY_BG: [number, number, number] = [251, 249, 245];
const NAVY: [number, number, number] = [22, 42, 77];
const ROYAL: [number, number, number] = [30, 58, 138];
const GOLD: [number, number, number] = [184, 138, 40];
const GOLD_LIGHT: [number, number, number] = [228, 198, 120];
const SLATE_DARK: [number, number, number] = [28, 25, 23];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];

function sanitizePdfText(raw?: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(raw?: string): string {
  if (!raw || !raw.trim()) return 'Honored Participant';
  return sanitizePdfText(raw)
    .split(/\s+/)
    .map(word => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

function formatReadableDate(raw?: string): string {
  if (!raw || !raw.trim()) return 'Issued by Secretariat';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(raw);
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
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

function loadPublicAssetDataUrl(relPath: string): string | null {
  const candidates = [
    path.join(process.cwd(), 'public', relPath),
    path.join(process.cwd(), 'dist', relPath)
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        return `data:image/png;base64,${buf.toString('base64')}`;
      }
    } catch {
      // ignore missing asset
    }
  }
  return null;
}

export async function generateEventCertificatePdfBuffer(params: {
  certificate: EventCertificate;
  siteUrl?: string;
}): Promise<Buffer> {
  const { certificate } = params;
  const rawBase = (params.siteUrl || 'https://nexgencouncil.bond').trim().replace(/\/+$/, '');
  const verificationBaseUrl = /localhost|127\.0\.0\.1/i.test(rawBase)
    ? 'https://nexgencouncil.bond'
    : rawBase;

  const verifyUrl = `${verificationBaseUrl}/track?code=${encodeURIComponent(
    certificate.certificateCode
  )}`;

  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 260,
    margin: 1,
    color: { dark: '#162A4D', light: '#FFFFFF' },
    errorCorrectionLevel: 'H'
  });

  const logoDataUrl = loadPublicAssetDataUrl('logo.png');
  const signatureDataUrl = loadPublicAssetDataUrl(path.join('assets', 'minahil_signature.png'));
  const goldSealDataUrl = loadPublicAssetDataUrl(path.join('assets', 'nexgen_gold_seal.png'));

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  doc.setProperties({
    title: `${certificate.recipientName} - NexGen Council E-Certificate`,
    subject: `${certificate.eventTitle} (${certificate.certificateCode})`,
    creator: 'NexGen Council Secretariat Credential System',
    keywords: `NexGen Council, Certificate, ${certificate.certificateCode}`
  });

  // Archival Ivory Background
  doc.setFillColor(...IVORY_BG);
  doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

  // Subtle background watermark emblem
  if (logoDataUrl) {
    try {
      doc.saveGraphicsState();
      const GState = (doc as any).GState;
      if (GState) {
        doc.setGState(new GState({ opacity: 0.045 }));
      }
      doc.addImage(logoDataUrl, 'PNG', PAGE_W / 2 - 48, PAGE_H / 2 - 46, 96, 96, undefined, 'FAST');
      doc.restoreGraphicsState();
    } catch {
      // ignore GState fallback
    }
  }

  // Outer Royal Navy Frame
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(1.4);
  doc.rect(8, 8, PAGE_W - 16, PAGE_H - 16);

  // Mid Hairline Gold Fillet
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.rect(11.5, 11.5, PAGE_W - 23, PAGE_H - 23);

  // Inner Hairline Navy Frame
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.25);
  doc.rect(13.2, 13.2, PAGE_W - 26.4, PAGE_H - 26.4);

  // Corner Geometric Architectural Accents (Navy + Gold blocks)
  const corners: Array<[number, number, number, number]> = [
    [8, 8, 1, 1],
    [PAGE_W - 8, 8, -1, 1],
    [8, PAGE_H - 8, 1, -1],
    [PAGE_W - 8, PAGE_H - 8, -1, -1]
  ];
  for (const [cx, cy, dx, dy] of corners) {
    doc.setFillColor(...NAVY);
    doc.rect(dx > 0 ? cx : cx - 10, dy > 0 ? cy : cy - 2.2, 10, 2.2, 'F');
    doc.rect(dx > 0 ? cx : cx - 2.2, dy > 0 ? cy : cy - 10, 2.2, 10, 'F');

    doc.setFillColor(...GOLD);
    doc.rect(dx > 0 ? cx + 3.2 : cx - 7.5, dy > 0 ? cy + 3.2 : cy - 4.4, 4.3, 1.2, 'F');
  }

  // Top Header Crest & Institution Title
  let y = 18;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', PAGE_W / 2 - 12.5, y, 25, 25, undefined, 'FAST');
  }

  // Flanking hairline gold rules beside logo
  doc.setDrawColor(...GOLD_LIGHT);
  doc.setLineWidth(0.4);
  doc.line(28, y + 12.5, PAGE_W / 2 - 18, y + 12.5);
  doc.line(PAGE_W / 2 + 18, y + 12.5, PAGE_W - 28, y + 12.5);

  y += 28.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text('NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL', PAGE_W / 2, y, {
    align: 'center'
  });

  y += 4.3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...GOLD);
  doc.text('SECRETARIAT  ·  SIALKOT, PAKISTAN  ·  OFFICIAL EVENT CREDENTIAL', PAGE_W / 2, y, {
    align: 'center'
  });

  // Main Certificate Heading
  y += 12.5;
  doc.setFont('times', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(...NAVY);
  doc.text('CERTIFICATE', PAGE_W / 2, y, { align: 'center' });

  y += 6.2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...GOLD);
  doc.text(getCertificateSubtitle(certificate.certificateType), PAGE_W / 2, y, {
    align: 'center'
  });

  // Center Gold Diamond Rule
  y += 4;
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.45);
  doc.line(PAGE_W / 2 - 48, y, PAGE_W / 2 - 4, y);
  doc.line(PAGE_W / 2 + 4, y, PAGE_W / 2 + 48, y);
  doc.setFillColor(...GOLD);
  doc.circle(PAGE_W / 2, y, 1.1, 'F');

  // Lead-in
  y += 8.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_MUTED);
  doc.text('THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO', PAGE_W / 2, y, {
    align: 'center'
  });

  // Recipient Name (Dramatic Serif)
  const recipientDisplay = toTitleCase(certificate.recipientName);
  y += 13;
  doc.setFont('times', 'bolditalic');
  const nameFontSize = recipientDisplay.length > 30 ? 23 : recipientDisplay.length > 22 ? 26 : 30;
  doc.setFontSize(nameFontSize);
  doc.setTextColor(...NAVY);
  doc.text(recipientDisplay, PAGE_W / 2, y, { align: 'center' });

  // Elegant Gold Underline under Name
  y += 3;
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.line(PAGE_W / 2 - 64, y, PAGE_W / 2 + 64, y);

  // Optional Organization / Chapter line
  const orgCity = [certificate.organization, certificate.city].filter(Boolean).join(' · ');
  if (orgCity) {
    y += 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...ROYAL);
    doc.text(sanitizePdfText(orgCity).toUpperCase(), PAGE_W / 2, y, { align: 'center' });
  }

  // Citation Paragraph
  y += orgCity ? 7.5 : 9;
  const citation =
    sanitizePdfText(certificate.citationText) ||
    `This official credential is proudly awarded in recognition of exemplary dedication, active participation, and profound civic engagement as ${sanitizePdfText(
      certificate.roleLabel
    )} during the prestigious leadership session "${sanitizePdfText(certificate.eventTitle)}", successfully convened on ${formatReadableDate(
      certificate.eventDate
    )} at ${sanitizePdfText(certificate.eventLocation)}. We commend your unwavering commitment to empowering communities, advancing gender equality, and driving transformative grassroots impact.`;

  doc.setFont('times', 'normal');
  doc.setFontSize(11.4);
  doc.setTextColor(...SLATE_DARK);
  const lines = doc.splitTextToSize(citation, 206);
  doc.text(lines.slice(0, 4), PAGE_W / 2, y, { align: 'center', lineHeightFactor: 1.45 });

  // Event Highlight Pill Line (Clean typographic strip without rounded pill bloat)
  const metaStripY = 148;
  doc.setDrawColor(218, 212, 198);
  doc.setLineWidth(0.3);
  doc.line(42, metaStripY - 4.5, PAGE_W - 42, metaStripY - 4.5);
  doc.line(42, metaStripY + 3.5, PAGE_W - 42, metaStripY + 3.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...NAVY);
  const stripText = `${sanitizePdfText(certificate.roleLabel).toUpperCase()}   |   ${formatReadableDate(
    certificate.eventDate
  ).toUpperCase()}   |   ${sanitizePdfText(certificate.eventLocation).toUpperCase()}`;
  doc.text(stripText.slice(0, 115), PAGE_W / 2, metaStripY, { align: 'center' });

  // Bottom Footer Section (3 Columns)
  const footerBaseY = 185;

  // Left Column: Founder / Authorized Signatory
  const sigCenterX = 58;
  if (signatureDataUrl) {
    doc.addImage(signatureDataUrl, 'PNG', sigCenterX - 21, footerBaseY - 21, 42, 12, undefined, 'FAST');
  }
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.line(sigCenterX - 30, footerBaseY - 7, sigCenterX + 30, footerBaseY - 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text(sanitizePdfText(certificate.signatoryName || 'Minahil Imran Awan'), sigCenterX, footerBaseY - 2.5, {
    align: 'center'
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...SLATE_MUTED);
  const sigTitleLines = doc.splitTextToSize(
    sanitizePdfText(certificate.signatoryTitle || 'Founder & Director, NexGen Council'),
    66
  );
  doc.text(sigTitleLines.slice(0, 2), sigCenterX, footerBaseY + 1.5, { align: 'center' });

  // Center Column: Embossed Gold Seal + Scannable QR Box
  const centerX = PAGE_W / 2;

  // Gold Seal Badge on left of QR
  const sealX = centerX - 18;
  const sealY = footerBaseY - 9;
  if (goldSealDataUrl) {
    doc.addImage(goldSealDataUrl, 'PNG', sealX - 11.5, sealY - 11.5, 23, 23, undefined, 'FAST');
  } else {
    doc.setFillColor(...GOLD);
    doc.circle(sealX, sealY, 10.5, 'F');
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(0.45);
    doc.circle(sealX, sealY, 9.2, 'S');
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.25);
    doc.circle(sealX, sealY, 7.6, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6);
    doc.setTextColor(...NAVY);
    doc.text('NEXGEN COUNCIL', sealX, sealY - 2.2, { align: 'center' });
    doc.setFontSize(5.4);
    doc.text('VERIFIED', sealX, sealY + 1.2, { align: 'center' });
    doc.setFontSize(4.4);
    doc.text('OFFICIAL SEAL', sealX, sealY + 4.2, { align: 'center' });
  }

  // QR Box
  const qrX = centerX + 4;
  const qrY = footerBaseY - 21;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.roundedRect(qrX, qrY, 22, 26, 1.5, 1.5, 'FD');
  doc.addImage(qrDataUrl, 'PNG', qrX + 1.5, qrY + 1.5, 19, 19, undefined, 'FAST');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.1);
  doc.setTextColor(...NAVY);
  doc.text('SCAN TO VERIFY', qrX + 11, qrY + 23.6, { align: 'center' });

  // Right Column: Co-Signatory OR Registry Metadata
  const rightCenterX = PAGE_W - 58;
  if (certificate.coSignatoryName) {
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(0.35);
    doc.line(rightCenterX - 30, footerBaseY - 7, rightCenterX + 30, footerBaseY - 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...NAVY);
    doc.text(sanitizePdfText(certificate.coSignatoryName), rightCenterX, footerBaseY - 2.5, {
      align: 'center'
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(
      sanitizePdfText(certificate.coSignatoryTitle || 'Program Directorate'),
      rightCenterX,
      footerBaseY + 1.5,
      { align: 'center' }
    );
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text('CERTIFICATE SERIAL NO.', rightCenterX, footerBaseY - 14, { align: 'center' });

    doc.setFont('courier', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...NAVY);
    doc.text(sanitizePdfText(certificate.certificateCode), rightCenterX, footerBaseY - 9.5, {
      align: 'center'
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(`Issued: ${formatReadableDate(certificate.issuedAt)}`, rightCenterX, footerBaseY - 4.5, {
      align: 'center'
    });
    doc.text('Verify at nexgencouncil.bond/track', rightCenterX, footerBaseY - 0.5, {
      align: 'center'
    });
  }

  // Bottom Status / Revocation Banner if Revoked
  if (certificate.status === 'Revoked') {
    doc.setFillColor(185, 28, 28);
    doc.rect(13.2, PAGE_H - 18, PAGE_W - 26.4, 5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    doc.text(
      `NOTICE: THIS CERTIFICATE WAS REVOKED (${sanitizePdfText(certificate.revokedReason || 'Cancelled by Administrator')})`,
      PAGE_W / 2,
      PAGE_H - 14.7,
      { align: 'center' }
    );
  }

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}
