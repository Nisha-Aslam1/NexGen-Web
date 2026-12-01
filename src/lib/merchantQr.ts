import QRCode from 'qrcode';

/**
 * Verified NexGen Council SBP Raast / Easypaisa Merchant EMVCo base QR payload.
 * Extracted from the official merchant standee QR (Till 992191268 / TMICFBPK).
 */
export const OFFICIAL_MERCHANT_STATIC_QR_PAYLOAD =
  '000201010211287600322bolJIjJaguYFgosBaYB1Vq7CKQf1T7m0108TMICFBPK0224PK86TMFB00000000974492575204513753035865802PK5914NexGen Council6007Sialkot6243030717610250506OPS2.007099921912680805Other64340002EN0113MANAHAL IMRAN0207Sialkot6304A9FD';

export interface MobileWalletAppOption {
  id: string;
  name: string;
  subtitle: string;
  accentClass: string;
  androidPackage?: string;
  iosFallbackNote?: string;
  supportsDirectQrGallery: boolean;
}

export const PAKISTAN_PAYMENT_APPS: MobileWalletAppOption[] = [
  {
    id: 'easypaisa',
    name: 'easypaisa',
    subtitle: 'Till Pay / Scan QR from Gallery',
    accentClass: 'bg-emerald-600 text-white border-emerald-700',
    androidPackage: 'pk.com.telenor.phoenix',
    supportsDirectQrGallery: true
  },
  {
    id: 'jazzcash',
    name: 'JazzCash',
    subtitle: 'Raast QR / Scan from Gallery',
    accentClass: 'bg-rose-700 text-white border-rose-800',
    androidPackage: 'com.techlogix.mobilinkcustomer',
    supportsDirectQrGallery: true
  },
  {
    id: 'nayapay',
    name: 'NayaPay',
    subtitle: 'Raast Merchant QR Scan',
    accentClass: 'bg-orange-600 text-white border-orange-700',
    androidPackage: 'com.nayapay.app',
    supportsDirectQrGallery: true
  },
  {
    id: 'sadapay',
    name: 'SadaPay',
    subtitle: 'Raast QR / Bank Transfer',
    accentClass: 'bg-teal-700 text-white border-teal-800',
    androidPackage: 'com.sadapay.app',
    supportsDirectQrGallery: true
  },
  {
    id: 'meezan',
    name: 'Meezan Bank',
    subtitle: 'Raast QR Scan & Pay',
    accentClass: 'bg-purple-900 text-white border-purple-950',
    androidPackage: 'com.meezanbank.mb',
    supportsDirectQrGallery: true
  },
  {
    id: 'hbl',
    name: 'HBL Mobile',
    subtitle: 'Raast / QR Pay',
    accentClass: 'bg-emerald-900 text-white border-emerald-950',
    androidPackage: 'com.hbl.android.hblmobilebanking',
    supportsDirectQrGallery: true
  },
  {
    id: 'ubl',
    name: 'UBL Digital',
    subtitle: 'Raast QR Pay',
    accentClass: 'bg-sky-700 text-white border-sky-800',
    androidPackage: 'app.com.brd',
    supportsDirectQrGallery: true
  },
  {
    id: 'alfalah',
    name: 'Alfa (Alfalah)',
    subtitle: 'QR Pay / Raast',
    accentClass: 'bg-red-700 text-white border-red-800',
    androidPackage: 'com.base.bankalfalah',
    supportsDirectQrGallery: true
  },
  {
    id: 'mcb',
    name: 'MCB Live',
    subtitle: 'Raast QR Payment',
    accentClass: 'bg-indigo-800 text-white border-indigo-900',
    androidPackage: 'com.mcb.mcblive',
    supportsDirectQrGallery: true
  },
  {
    id: 'abl',
    name: 'myABL (Allied)',
    subtitle: 'Raast QR Payment',
    accentClass: 'bg-blue-900 text-white border-blue-950',
    androidPackage: 'com.abl.myabl',
    supportsDirectQrGallery: true
  }
];

function formatTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function computeEmvCrc16(payloadWithoutChecksumValue: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutChecksumValue.length; i++) {
    crc ^= payloadWithoutChecksumValue.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTlvTags(raw: string): Array<{ tag: string; value: string }> {
  const tags: Array<{ tag: string; value: string }> = [];
  let idx = 0;
  while (idx + 4 <= raw.length) {
    const tag = raw.slice(idx, idx + 2);
    const len = Number.parseInt(raw.slice(idx + 2, idx + 4), 10);
    if (!Number.isFinite(len) || len < 0 || idx + 4 + len > raw.length) break;
    const value = raw.slice(idx + 4, idx + 4 + len);
    tags.push({ tag, value });
    idx += 4 + len;
  }
  return tags;
}

/**
 * Rebuilds the static EMVCo / SBP Raast Merchant QR string (Tag 01 = '11', no fixed amount)
 * with updated Merchant Till ID / Title + recomputed CRC-16 checksum (Tag 63).
 */
export function buildStaticMerchantQrPayload(opts?: {
  merchantTillNumber?: string;
  merchantTitle?: string;
}): string {
  const baseTags = parseTlvTags(OFFICIAL_MERCHANT_STATIC_QR_PAYLOAD).filter(
    t => t.tag !== '63' && t.tag !== '54'
  );
  const cleanTill = (opts?.merchantTillNumber || '').replace(/\s+/g, '').trim();
  const cleanTitle = (opts?.merchantTitle || '').trim();

  const updatedTags: Array<{ tag: string; value: string }> = [];
  for (const entry of baseTags) {
    if (entry.tag === '01') {
      updatedTags.push({ tag: '01', value: '11' });
      continue;
    }
    if (entry.tag === '59' && cleanTitle && cleanTitle.length <= 25 && !cleanTitle.includes('/')) {
      updatedTags.push({ tag: '59', value: cleanTitle });
      continue;
    }
    if (entry.tag === '62' && cleanTill) {
      const subTags = parseTlvTags(entry.value).map(sub =>
        sub.tag === '07' ? { tag: '07', value: cleanTill } : sub
      );
      updatedTags.push({
        tag: '62',
        value: subTags.map(s => formatTlv(s.tag, s.value)).join('')
      });
      continue;
    }
    updatedTags.push(entry);
  }

  const bodyWithCrcPrefix = updatedTags.map(t => formatTlv(t.tag, t.value)).join('') + '6304';
  const crc = computeEmvCrc16(bodyWithCrcPrefix);
  return `${bodyWithCrcPrefix}${crc}`;
}

/**
 * Rebuilds the EMVCo / SBP Raast Merchant QR string with Tag 01 = '12' (dynamic)
 * and Tag 54 = Transaction Amount (e.g. "2000") + recomputed CRC-16 checksum (Tag 63),
 * so wallet/banking scanners automatically pre-fill the Membership Fee amount!
 */
export function buildPrefilledMerchantQrPayload(opts: {
  amountPkr: number;
  merchantTillNumber?: string;
  merchantTitle?: string;
}): string {
  const baseTags = parseTlvTags(OFFICIAL_MERCHANT_STATIC_QR_PAYLOAD).filter(t => t.tag !== '63');
  const cleanAmount = Math.max(1, Math.round(Number(opts.amountPkr) || 2000));
  const cleanTill = (opts.merchantTillNumber || '').replace(/\s+/g, '').trim();
  const cleanTitle = (opts.merchantTitle || '').trim();

  const updatedTags: Array<{ tag: string; value: string }> = [];
  let insertedAmount = false;

  for (const entry of baseTags) {
    if (entry.tag === '01') {
      // '12' tells EMVCo / Raast scanners the transaction amount is pre-filled
      updatedTags.push({ tag: '01', value: '12' });
      continue;
    }

    if (entry.tag === '59' && cleanTitle && cleanTitle.length <= 25 && !cleanTitle.includes('/')) {
      updatedTags.push({ tag: '59', value: cleanTitle });
      continue;
    }

    if (entry.tag === '62' && cleanTill) {
      const subTags = parseTlvTags(entry.value).map(sub =>
        sub.tag === '07' ? { tag: '07', value: cleanTill } : sub
      );
      updatedTags.push({
        tag: '62',
        value: subTags.map(s => formatTlv(s.tag, s.value)).join('')
      });
      continue;
    }

    updatedTags.push(entry);

    if (entry.tag === '53' && !insertedAmount) {
      // Tag 54: Transaction Amount right after Currency 53 ("586" = PKR)
      updatedTags.push({ tag: '54', value: String(cleanAmount) });
      insertedAmount = true;
    }
  }

  if (!insertedAmount) {
    updatedTags.push({ tag: '54', value: String(cleanAmount) });
  }

  const bodyWithCrcPrefix = updatedTags.map(t => formatTlv(t.tag, t.value)).join('') + '6304';
  const crc = computeEmvCrc16(bodyWithCrcPrefix);
  return `${bodyWithCrcPrefix}${crc}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || !src) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    if (/^https?:\/\//i.test(src) && typeof window !== 'undefined' && !src.startsWith(window.location.origin)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function generateQrDataUrl(
  payload: string,
  width = 440,
  opts?: { logoUrl?: string | null }
): Promise<string> {
  // Use High ('H' = 30% damage recovery) so centered Council logo badge never breaks QR scanning
  const baseQrUrl = await QRCode.toDataURL(payload, {
    width,
    margin: 3,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0f172a',
      light: '#ffffff'
    }
  });

  const logoSrc = opts?.logoUrl === undefined ? '/logo.png' : opts.logoUrl;
  if (!logoSrc || typeof document === 'undefined') {
    return baseQrUrl;
  }

  const [qrImg, logoImg] = await Promise.all([loadImageSafe(baseQrUrl), loadImageSafe(logoSrc)]);
  if (!qrImg || !logoImg) {
    return baseQrUrl;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return baseQrUrl;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(qrImg, 0, 0, width, width);

  // Badge occupies ~23% of width (~5.3% of canvas area), leaving huge safety margin under 30% Level H recovery
  const badgeSize = Math.round(width * 0.23);
  const badgeX = Math.round((width - badgeSize) / 2);
  const badgeY = Math.round((width - badgeSize) / 2);
  const badgeRadius = Math.round(badgeSize * 0.22);

  // Crisp pure-white shield so surrounding QR modules maintain sharp quiet contrast
  ctx.save();
  drawRoundedRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, badgeRadius);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Subtle inset institutional frame inside the white shield
  const frameInset = Math.max(3, Math.round(width * 0.008));
  drawRoundedRectPath(
    ctx,
    badgeX + frameInset,
    badgeY + frameInset,
    badgeSize - frameInset * 2,
    badgeSize - frameInset * 2,
    Math.max(4, badgeRadius - frameInset)
  );
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(1.5, Math.round(width * 0.004));
  ctx.stroke();

  // Draw Council logo centered cleanly inside the shield
  const logoPadding = frameInset + Math.max(4, Math.round(width * 0.01));
  const maxLogoW = badgeSize - logoPadding * 2;
  const maxLogoH = badgeSize - logoPadding * 2;
  const aspect = logoImg.naturalWidth && logoImg.naturalHeight ? logoImg.naturalWidth / logoImg.naturalHeight : 1;
  let drawW = maxLogoW;
  let drawH = maxLogoH;
  if (aspect > 1) {
    drawH = drawW / aspect;
  } else {
    drawW = drawH * aspect;
  }
  const drawX = Math.round((width - drawW) / 2);
  const drawY = Math.round((width - drawH) / 2);
  ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

/**
 * Generates a high-contrast branded PNG card with wide white quiet zone around the QR code
 * and the NexGen Council emblem in both the header and center of the QR code,
 * so "Save to Gallery" & "Share QR to Payment App" scan reliably inside Easypaisa / JazzCash / Bank apps.
 */
export async function generateBrandedMerchantQrPng(opts: {
  payload: string;
  amountPkr: number;
  tillNumber: string;
  merchantTitle: string;
  invoiceNumber?: string;
  logoUrl?: string | null;
}): Promise<{ dataUrl: string; file: File }> {
  const logoSrc = opts.logoUrl === undefined ? '/logo.png' : opts.logoUrl;
  const qrDataUrl = await generateQrDataUrl(opts.payload, 520, { logoUrl: logoSrc });

  const canvas = document.createElement('canvas');
  const W = 720;
  const H = 880;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    const res = await fetch(qrDataUrl);
    const blob = await res.blob();
    return {
      dataUrl: qrDataUrl,
      file: new File([blob], `NexGen-Till-${opts.tillNumber}-PKR${opts.amountPkr}-QR.png`, { type: 'image/png' })
    };
  }

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Header bar (Easypaisa Emerald + Navy)
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, 138);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(0, 138, W, 8);

  const headerLogo = logoSrc ? await loadImageSafe(logoSrc) : null;
  if (headerLogo) {
    const badgeX = 36;
    const badgeY = 27;
    const badgeSize = 84;
    ctx.save();
    drawRoundedRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#fcd34d';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const pad = 6;
    ctx.drawImage(headerLogo, badgeX + pad, badgeY + pad, badgeSize - pad * 2, badgeSize - pad * 2);
    ctx.restore();
  }

  const textCenterX = headerLogo ? 416 : W / 2;

  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NEXGEN COUNCIL • OFFICIAL MERCHANT QR', textCenterX, 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText(`Payable Fee: PKR ${Number(opts.amountPkr).toLocaleString()}`, textCenterX, 102);

  // Draw QR with wide white quiet zone
  const qrImg = await loadImageSafe(qrDataUrl);
  if (qrImg) {
    ctx.drawImage(qrImg, 100, 180, 520, 520);
  }

  // Footer info box
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(48, 722, W - 96, 118);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 722, W - 96, 118);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`Merchant Till ID: ${opts.tillNumber}`, W / 2, 766);

  ctx.fillStyle = '#475569';
  ctx.font = '20px Arial, sans-serif';
  ctx.fillText(
    `${opts.merchantTitle}${opts.invoiceNumber ? `  •  ${opts.invoiceNumber}` : ''}`,
    W / 2,
    804
  );

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], `NexGen-Till-${opts.tillNumber}-PKR${opts.amountPkr}-QR.png`, {
    type: 'image/png'
  });
  return { dataUrl, file };
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function buildAndroidPackageIntentUrl(androidPackage: string): string {
  const playFallback = encodeURIComponent(`https://play.google.com/store/apps/details?id=${androidPackage}`);
  return `intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${androidPackage};S.browser_fallback_url=${playFallback};end`;
}
