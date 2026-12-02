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

interface EventCertificateModalProps {
  certificate: EventCertificate;
  onClose: () => void;
  isAdmin?: boolean;
  onUpdated?: (updated: EventCertificate) => void;
}

const NAVY = '#162A4D';
const ROYAL = '#1E3A8A';
const GOLD = '#B88A28';
const GOLD_BRIGHT = '#D4AF37';
const IVORY = '#FBF9F5';
const CHARCOAL = '#1C1917';
const MUTED = '#64748B';

const CERTIFICATE_CATEGORIES: EventCertificateCategory[] = [
  'Participation',
  'Leadership',
  'Achievement',
  'Appreciation',
  'Speaker',
  'Organizer'
];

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
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

function loadImage(src?: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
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
  if (imgRatio > boxRatio) {
    dh = w / imgRatio;
  } else {
    dw = h * imgRatio;
  }
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${line} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

async function generateBrandedQrDataUrl(data: string, size = 480): Promise<string> {
  const qrCanvas = document.createElement('canvas');
  qrCanvas.width = size;
  qrCanvas.height = size;

  await QRCode.toCanvas(qrCanvas, data, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: NAVY,
      light: '#FFFFFF'
    }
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

export const EventCertificateModal: React.FC<EventCertificateModalProps> = ({
  certificate: initialCertificate,
  onClose,
  isAdmin = false,
  onUpdated
}) => {
  const { addToast } = useApp();
  const [cert, setCert] = useState<EventCertificate>(initialCertificate);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'pdf' | 'print' | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Admin quick editor state
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [draft, setDraft] = useState({
    recipientName: initialCertificate.recipientName,
    recipientEmail: initialCertificate.recipientEmail || '',
    organization: initialCertificate.organization || '',
    city: initialCertificate.city || '',
    certificateType: initialCertificate.certificateType,
    roleLabel: initialCertificate.roleLabel,
    citationText: initialCertificate.citationText || '',
    signatoryName: initialCertificate.signatoryName || 'Minahil Imran Awan',
    signatoryTitle:
      initialCertificate.signatoryTitle ||
      'Founder & Director, NexGen Women Empowerment & Youth Leadership Council',
    coSignatoryName: initialCertificate.coSignatoryName || '',
    coSignatoryTitle: initialCertificate.coSignatoryTitle || ''
  });

  useEffect(() => {
    setCert(initialCertificate);
    setDraft({
      recipientName: initialCertificate.recipientName,
      recipientEmail: initialCertificate.recipientEmail || '',
      organization: initialCertificate.organization || '',
      city: initialCertificate.city || '',
      certificateType: initialCertificate.certificateType,
      roleLabel: initialCertificate.roleLabel,
      citationText: initialCertificate.citationText || '',
      signatoryName: initialCertificate.signatoryName || 'Minahil Imran Awan',
      signatoryTitle:
        initialCertificate.signatoryTitle ||
        'Founder & Director, NexGen Women Empowerment & Youth Leadership Council',
      coSignatoryName: initialCertificate.coSignatoryName || '',
      coSignatoryTitle: initialCertificate.coSignatoryTitle || ''
    });
  }, [initialCertificate]);

  const verificationUrl = `https://nexgencouncil.bond/track?code=${encodeURIComponent(
    cert.certificateCode
  )}`;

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
    `In recognition of active participation and meaningful engagement as ${cert.roleLabel} during "${cert.eventTitle}", held on ${formattedEventDate} at ${cert.eventLocation}.`;

  const paintCertificateCanvas = async (): Promise<HTMLCanvasElement> => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const [logoImg, sigImg, qrImg] = await Promise.all([
      loadImage('/logo.png'),
      loadImage('/assets/minahil_signature.png'),
      loadImage(qrDataUrl || (await generateBrandedQrDataUrl(verificationUrl, 480)))
    ]);

    const W = 2480;
    const H = 1754;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');

    // 1. Archival Ivory Paper Surface
    ctx.fillStyle = IVORY;
    ctx.fillRect(0, 0, W, H);

    // Subtle radial ambient warmth
    const bgGrad = ctx.createRadialGradient(W / 2, H * 0.45, 120, W / 2, H * 0.45, W * 0.65);
    bgGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    bgGrad.addColorStop(1, 'rgba(235, 226, 206, 0.25)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle watermark crest in center (no ghost text)
    if (logoImg) {
      ctx.save();
      ctx.globalAlpha = 0.045;
      drawContainImage(ctx, logoImg, W / 2 - 420, H / 2 - 400, 840, 840);
      ctx.restore();
    }

    // 2. Multi-Layer Royal Navy & Gold Institutional Border
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 14;
    ctx.strokeRect(56, 56, W - 112, H - 112);

    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 4;
    ctx.strokeRect(86, 86, W - 172, H - 172);

    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 2;
    ctx.strokeRect(102, 102, W - 204, H - 204);

    // Corner Architectural Blocks & Gold Rosettes
    const cornerPoints: Array<[number, number, number, number]> = [
      [56, 56, 1, 1],
      [W - 56, 56, -1, 1],
      [56, H - 56, 1, -1],
      [W - 56, H - 56, -1, -1]
    ];
    for (const [cx, cy, dx, dy] of cornerPoints) {
      ctx.fillStyle = NAVY;
      ctx.fillRect(dx > 0 ? cx : cx - 88, dy > 0 ? cy : cy - 20, 88, 20);
      ctx.fillRect(dx > 0 ? cx : cx - 20, dy > 0 ? cy : cy - 88, 20, 88);

      ctx.fillStyle = GOLD_BRIGHT;
      ctx.fillRect(dx > 0 ? cx + 30 : cx - 64, dy > 0 ? cy + 30 : cy - 42, 34, 12);
      ctx.fillRect(dx > 0 ? cx + 30 : cx - 42, dy > 0 ? cy + 30 : cy - 64, 12, 34);
    }

    // 3. Top Header Crest Logo + Flanking Gold Hairlines
    const logoSize = 215;
    const logoY = 142;
    if (logoImg) {
      drawContainImage(ctx, logoImg, W / 2 - logoSize / 2, logoY, logoSize, logoSize);
    }

    ctx.strokeStyle = 'rgba(184, 138, 40, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(220, logoY + logoSize / 2);
    ctx.lineTo(W / 2 - 150, logoY + logoSize / 2);
    ctx.moveTo(W / 2 + 150, logoY + logoSize / 2);
    ctx.lineTo(W - 220, logoY + logoSize / 2);
    ctx.stroke();

    // Organization Wordmark
    ctx.textAlign = 'center';
    ctx.fillStyle = NAVY;
    ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('NEXGEN WOMEN EMPOWERMENT & YOUTH LEADERSHIP COUNCIL', W / 2, 408);

    ctx.fillStyle = GOLD;
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('SECRETARIAT  ·  SIALKOT, PAKISTAN  ·  OFFICIAL EVENT CREDENTIAL', W / 2, 448);

    // 4. Main Certificate Heading
    ctx.fillStyle = NAVY;
    ctx.font = '700 132px "Playfair Display", Georgia, serif';
    ctx.fillText('CERTIFICATE', W / 2, 594);

    ctx.fillStyle = GOLD;
    ctx.font = '700 38px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(getCertificateSubtitle(cert.certificateType), W / 2, 650);

    // Diamond ornamental rule
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 360, 686);
    ctx.lineTo(W / 2 - 32, 686);
    ctx.moveTo(W / 2 + 32, 686);
    ctx.lineTo(W / 2 + 360, 686);
    ctx.stroke();

    ctx.save();
    ctx.translate(W / 2, 686);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = GOLD;
    ctx.fillRect(-10, -10, 20, 20);
    ctx.restore();

    // 5. Presentation Lead-In + Recipient Full Name
    ctx.fillStyle = MUTED;
    ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('THIS OFFICIAL CREDENTIAL IS PROUDLY PRESENTED TO', W / 2, 756);

    const nameSize = recipientDisplay.length > 30 ? 86 : recipientDisplay.length > 22 ? 98 : 114;
    ctx.fillStyle = NAVY;
    ctx.font = `italic 700 ${nameSize}px "Playfair Display", Georgia, serif`;
    ctx.fillText(recipientDisplay, W / 2, 876, W - 400);

    // Name underline
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 480, 906);
    ctx.lineTo(W / 2 + 480, 906);
    ctx.stroke();

    // Optional Org/City Sub-tag
    let citationStartY = 975;
    if (orgCityLine) {
      ctx.fillStyle = ROYAL;
      ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(orgCityLine.toUpperCase(), W / 2, 954, W - 480);
      citationStartY = 1014;
    }

    // 6. Citation Paragraph
    ctx.fillStyle = CHARCOAL;
    ctx.font = '400 38px "Playfair Display", Georgia, serif';
    const citLines = wrapCanvasLines(ctx, activeCitation, 1680);
    citLines.slice(0, 4).forEach((line, idx) => {
      ctx.fillText(line, W / 2, citationStartY + idx * 54);
    });

    // 7. Event Metadata Ribbon
    const stripY = 1244;
    ctx.strokeStyle = '#DDD5C3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(320, stripY - 38);
    ctx.lineTo(W - 320, stripY - 38);
    ctx.moveTo(320, stripY + 26);
    ctx.lineTo(W - 320, stripY + 26);
    ctx.stroke();

    ctx.fillStyle = NAVY;
    ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `${cert.roleLabel.toUpperCase()}   |   ${formattedEventDate.toUpperCase()}   |   ${cert.eventLocation.toUpperCase()}`,
      W / 2,
      stripY,
      W - 680
    );

    // 8. Footer Three Columns
    const footerBaseY = 1568;

    // Left: Authorized Signatory + Signature PNG
    const leftCx = 490;
    if (sigImg) {
      drawContainImage(ctx, sigImg, leftCx - 170, footerBaseY - 210, 340, 108);
    }
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(leftCx - 230, footerBaseY - 82);
    ctx.lineTo(leftCx + 230, footerBaseY - 82);
    ctx.stroke();

    ctx.fillStyle = NAVY;
    ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(cert.signatoryName || 'Minahil Imran Awan', leftCx, footerBaseY - 40);

    ctx.fillStyle = MUTED;
    ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
    const sigSubLines = wrapCanvasLines(
      ctx,
      cert.signatoryTitle || 'Founder & Director, NexGen Council',
      460
    );
    sigSubLines.slice(0, 2).forEach((line, idx) => {
      ctx.fillText(line, leftCx, footerBaseY - 6 + idx * 28);
    });

    // Center: Gold Embossed Seal + Branded QR Code
    const sealCx = W / 2 - 140;
    const sealCy = footerBaseY - 94;
    const sealR = 88;

    // Serrated starburst seal perimeter
    ctx.save();
    ctx.fillStyle = GOLD_BRIGHT;
    ctx.beginPath();
    const teeth = 28;
    for (let i = 0; i < teeth * 2; i++) {
      const r = i % 2 === 0 ? sealR + 8 : sealR - 3;
      const angle = (i * Math.PI) / teeth;
      const px = sealCx + Math.cos(angle) * r;
      const py = sealCy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, sealR - 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, sealR - 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = NAVY;
    ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('NEXGEN COUNCIL', sealCx, sealCy - 18);
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('VERIFIED', sealCx, sealCy + 10);
    ctx.font = '700 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('OFFICIAL SEAL', sealCx, sealCy + 34);
    ctx.restore();

    // QR Frame Box
    if (qrImg) {
      const qrBoxX = W / 2 + 24;
      const qrBoxY = footerBaseY - 196;
      const qrBoxW = 190;
      const qrBoxH = 222;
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
      ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('SCAN TO VERIFY', qrBoxX + qrBoxW / 2, qrBoxY + 202);
    }

    // Right Column: Co-Signatory OR Credential Registry Block
    const rightCx = W - 490;
    if (cert.coSignatoryName) {
      ctx.strokeStyle = NAVY;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(rightCx - 230, footerBaseY - 82);
      ctx.lineTo(rightCx + 230, footerBaseY - 82);
      ctx.stroke();

      ctx.fillStyle = NAVY;
      ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(cert.coSignatoryName, rightCx, footerBaseY - 40);

      ctx.fillStyle = MUTED;
      ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(cert.coSignatoryTitle || 'Event Directorate', rightCx, footerBaseY - 6);
    } else {
      ctx.fillStyle = MUTED;
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('CERTIFICATE SERIAL NO.', rightCx, footerBaseY - 122);

      ctx.fillStyle = NAVY;
      ctx.font = '700 32px monospace';
      ctx.fillText(cert.certificateCode, rightCx, footerBaseY - 82);

      ctx.fillStyle = MUTED;
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`Issued on ${formattedIssuedDate}`, rightCx, footerBaseY - 40);
      ctx.fillText('Verify at nexgencouncil.bond/track', rightCx, footerBaseY - 8);
    }

    // Revoked watermark stamp if revoked
    if (cert.status === 'Revoked') {
      ctx.save();
      ctx.fillStyle = 'rgba(185, 28, 28, 0.9)';
      ctx.fillRect(104, H - 150, W - 208, 44);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        `REVOKED CREDENTIAL — ${cert.revokedReason || 'Cancelled by Administrator'}`,
        W / 2,
        H - 120
      );
      ctx.restore();
    }

    return canvas;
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
      // Try official server-generated PDF first (includes verification token & download counter)
      const res = await fetch(
        `/api/event-certificates/${encodeURIComponent(cert.id)}/pdf?token=${encodeURIComponent(
          cert.verificationToken
        )}`
      );
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `NexGen-Certificate-${cert.certificateCode}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        addToast('Official A4 Landscape E-Certificate PDF downloaded.', 'success');
        return;
      }

      // Fallback client landscape A4 PDF via canvas
      const canvas = await paintCertificateCanvas();
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });
      pdf.addImage(canvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, 297, 210, undefined, 'FAST');
      pdf.save(`NexGen-Certificate-${cert.certificateCode}.pdf`);
      addToast('E-Certificate PDF downloaded.', 'success');
    } catch {
      addToast('Failed to generate E-Certificate PDF.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handlePrintPdf = async () => {
    setExporting('print');
    try {
      const canvas = await paintCertificateCanvas();
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });
      pdf.addImage(canvas.toDataURL('image/png', 1.0), 'PNG', 0, 0, 297, 210, undefined, 'FAST');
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
        {/* Modal Top Control Bar */}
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

        {/* Optional Admin Quick Customizer Drawer */}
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
              <label className="block text-slate-300 font-semibold mb-1">Co-Signatory (Optional)</label>
              <input
                type="text"
                value={draft.coSignatoryName}
                onChange={e => setDraft(d => ({ ...d, coSignatoryName: e.target.value }))}
                placeholder="Leave blank for Serial Registry block"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={savingEdit}
                className="w-full py-1.5 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-slate-300 font-semibold mb-1">Citation Text</label>
              <textarea
                rows={2}
                value={draft.citationText}
                onChange={e => setDraft(d => ({ ...d, citationText: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white"
              />
            </div>
          </form>
        )}

        {/* Museum Gallery Stage & Live Certificate Preview */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-7 bg-slate-950/70 flex items-center justify-center">
          <div
            className="w-full max-w-[940px] bg-[#FBF9F5] text-stone-900 shadow-[0_24px_80px_rgba(0,0,0,0.6)] relative select-none overflow-hidden"
            style={{ aspectRatio: '297 / 210' }}
          >
            {/* Subtle watermark emblem */}
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[38%] h-auto opacity-[0.045] pointer-events-none select-none"
            />

            {/* Outer Navy Border + Mid Gold Fillet + Inner Hairline */}
            <div className="absolute inset-[2.2%] border-[3px] sm:border-[4px] border-[#162A4D] pointer-events-none" />
            <div className="absolute inset-[3.4%] border border-[#B88A28] pointer-events-none" />
            <div className="absolute inset-[4.1%] border border-[#162A4D]/65 pointer-events-none" />

            {/* Architectural Corner Brackets */}
            <div className="absolute top-[2.2%] left-[2.2%] w-6 h-6 sm:w-8 sm:h-8 border-t-[5px] border-l-[5px] border-[#162A4D] pointer-events-none" />
            <div className="absolute top-[2.2%] right-[2.2%] w-6 h-6 sm:w-8 sm:h-8 border-t-[5px] border-r-[5px] border-[#162A4D] pointer-events-none" />
            <div className="absolute bottom-[2.2%] left-[2.2%] w-6 h-6 sm:w-8 sm:h-8 border-b-[5px] border-l-[5px] border-[#162A4D] pointer-events-none" />
            <div className="absolute bottom-[2.2%] right-[2.2%] w-6 h-6 sm:w-8 sm:h-8 border-b-[5px] border-r-[5px] border-[#162A4D] pointer-events-none" />

            {/* Inner Certificate Composition */}
            <div className="relative z-10 h-full w-full px-[8%] py-[5.6%] flex flex-col justify-between text-center">
              {/* Header: Centered Official NexGen Logo + Wordmark */}
              <div className="space-y-1">
                <div className="flex items-center justify-center gap-4">
                  <div className="h-[1px] flex-1 bg-gradient-to-r from-transparent to-[#B88A28]/70" />
                  <img
                    src="/logo.png"
                    alt="NexGen Council Official Crest"
                    className="w-12 h-12 sm:w-16 sm:h-16 md:w-[74px] md:h-[74px] object-contain shrink-0"
                  />
                  <div className="h-[1px] flex-1 bg-gradient-to-l from-transparent to-[#B88A28]/70" />
                </div>
                <p className="text-[8px] sm:text-[10.5px] md:text-[12px] font-extrabold tracking-[0.14em] text-[#162A4D] uppercase">
                  NexGen Women Empowerment &amp; Youth Leadership Council
                </p>
                <p className="text-[6.5px] sm:text-[8.5px] font-bold tracking-[0.22em] text-[#B88A28] uppercase">
                  Secretariat · Sialkot, Pakistan · Official Event Credential
                </p>
              </div>

              {/* Centerpiece: Certificate Heading, Recipient Name & Citation */}
              <div className="space-y-1.5 sm:space-y-2.5 my-auto py-1">
                <div>
                  <h3 className="font-serif font-bold text-2xl sm:text-4xl md:text-[46px] tracking-[0.06em] text-[#162A4D] leading-none">
                    CERTIFICATE
                  </h3>
                  <p className="text-[8px] sm:text-[11px] md:text-xs font-bold tracking-[0.26em] text-[#B88A28] uppercase mt-1">
                    {getCertificateSubtitle(cert.certificateType)}
                  </p>
                  <div className="flex items-center justify-center gap-2 mt-1.5">
                    <span className="h-[1px] w-16 sm:w-28 bg-[#B88A28]" />
                    <span className="w-1.5 h-1.5 rotate-45 bg-[#B88A28]" />
                    <span className="h-[1px] w-16 sm:w-28 bg-[#B88A28]" />
                  </div>
                </div>

                <p className="text-[7px] sm:text-[9px] font-semibold tracking-[0.2em] text-slate-500 uppercase pt-0.5">
                  This Official Credential Is Proudly Presented To
                </p>

                <div className="px-4">
                  <div className="font-serif italic font-bold text-xl sm:text-3xl md:text-[38px] text-[#162A4D] leading-tight pb-1 border-b border-[#B88A28]/75 inline-block max-w-full truncate px-4 sm:px-8">
                    {recipientDisplay}
                  </div>
                  {orgCityLine && (
                    <p className="text-[7px] sm:text-[9.5px] font-bold tracking-[0.14em] text-indigo-900 uppercase mt-1">
                      {orgCityLine}
                    </p>
                  )}
                </div>

                <p className="font-serif text-[8.5px] sm:text-[11.5px] md:text-[13px] text-stone-800 max-w-[82%] mx-auto leading-relaxed line-clamp-3">
                  {activeCitation}
                </p>

                <div className="border-y border-stone-300/80 py-1 sm:py-1.5 max-w-[86%] mx-auto text-[6.5px] sm:text-[8.5px] md:text-[9.5px] font-bold tracking-[0.12em] text-[#162A4D] uppercase truncate px-2">
                  {cert.roleLabel} &nbsp;|&nbsp; {formattedEventDate} &nbsp;|&nbsp; {cert.eventLocation}
                </div>
              </div>

              {/* Footer: 3 Balanced Columns (Signatory · Gold Seal + QR · Registry/Co-Signatory) */}
              <div className="grid grid-cols-3 items-end gap-2 sm:gap-4 pt-1">
                {/* Left Column: Founder Signature */}
                <div className="flex flex-col items-center text-center">
                  <img
                    src="/assets/minahil_signature.png"
                    alt="Authorized Signature"
                    className="h-6 sm:h-9 md:h-11 w-auto object-contain -mb-1"
                  />
                  <div className="w-28 sm:w-40 md:w-48 border-t border-[#162A4D] pt-1">
                    <p className="text-[7.5px] sm:text-[10px] font-bold text-[#162A4D] leading-tight truncate">
                      {cert.signatoryName || 'Minahil Imran Awan'}
                    </p>
                    <p className="text-[6px] sm:text-[7.5px] text-slate-500 leading-tight line-clamp-2">
                      {cert.signatoryTitle || 'Founder & Director, NexGen Council'}
                    </p>
                  </div>
                </div>

                {/* Center Column: Gold Embossed Seal + QR Verification */}
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                  <svg
                    viewBox="0 0 100 100"
                    className="w-10 h-10 sm:w-14 sm:h-14 md:w-16 md:h-16 shrink-0"
                    aria-label="Official NexGen Council Verification Seal"
                  >
                    <circle cx="50" cy="50" r="46" fill="#D4AF37" />
                    <circle cx="50" cy="50" r="40" fill="#B88A28" stroke="#162A4D" strokeWidth="2.5" />
                    <circle cx="50" cy="50" r="34" fill="none" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="3 2" />
                    <text x="50" y="39" textAnchor="middle" fill="#162A4D" fontSize="8.5" fontWeight="800">
                      NEXGEN
                    </text>
                    <text x="50" y="53" textAnchor="middle" fill="#162A4D" fontSize="11.5" fontWeight="900">
                      VERIFIED
                    </text>
                    <text x="50" y="66" textAnchor="middle" fill="#162A4D" fontSize="7.5" fontWeight="700">
                      OFFICIAL SEAL
                    </text>
                  </svg>

                  <div className="bg-white border border-[#162A4D] rounded-md p-1 flex flex-col items-center shadow-xs shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`Verification QR for ${cert.certificateCode}`}
                        className="w-8 h-8 sm:w-12 sm:h-12 md:w-14 md:h-14 object-contain"
                      />
                    ) : (
                      <div className="w-8 h-8 sm:w-12 sm:h-12 bg-slate-100" />
                    )}
                    <span className="text-[4.5px] sm:text-[6px] font-extrabold text-[#162A4D] tracking-wider mt-0.5">
                      SCAN TO VERIFY
                    </span>
                  </div>
                </div>

                {/* Right Column: Co-Signatory or Serial Registry */}
                <div className="flex flex-col items-center text-center">
                  {cert.coSignatoryName ? (
                    <div className="w-28 sm:w-40 md:w-48 border-t border-[#162A4D] pt-1 mt-6">
                      <p className="text-[7.5px] sm:text-[10px] font-bold text-[#162A4D] leading-tight truncate">
                        {cert.coSignatoryName}
                      </p>
                      <p className="text-[6px] sm:text-[7.5px] text-slate-500 leading-tight">
                        {cert.coSignatoryTitle || 'Event Directorate'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="text-[6px] sm:text-[7.5px] font-bold uppercase tracking-wider text-slate-500">
                        Certificate Serial No.
                      </p>
                      <p className="text-[7.5px] sm:text-[10.5px] font-mono font-bold text-[#162A4D] tabular-nums">
                        {cert.certificateCode}
                      </p>
                      <p className="text-[5.5px] sm:text-[7.5px] text-slate-500">
                        Issued: {formattedIssuedDate}
                      </p>
                      <p className="text-[5px] sm:text-[7px] text-slate-500">
                        nexgencouncil.bond/track
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {cert.status === 'Revoked' && (
              <div className="absolute inset-x-[4.1%] bottom-[4.1%] bg-rose-700/95 text-white text-[8px] sm:text-[10px] font-bold py-1 text-center tracking-wider uppercase z-20">
                REVOKED CREDENTIAL — {cert.revokedReason || 'Cancelled by Administrator'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
