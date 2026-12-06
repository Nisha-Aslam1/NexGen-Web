import fs from 'fs';
import QRCode from 'qrcode';
import sharp from 'sharp';
import jsQR from 'jsqr';

function computeEmvCrc16(payloadWithoutChecksum) {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutChecksum.length; i++) {
    crc ^= payloadWithoutChecksum.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function buildRaastP2PQrPayload(rawIban) {
  const iban = String(rawIban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^PK\d{2}[A-Z0-9]{20}$/.test(iban)) {
    throw new Error('Expected a valid 24-character Pakistani IBAN (PKxxNAYA...).');
  }
  const body = `0002020102110202000424${iban}1004`;
  return `${body}${computeEmvCrc16(body)}`;
}

/**
 * Generates a scannable NayaPay + NexGen Council branded QR PNG from a real
 * SBP Raast / NayaPay TLV payload (`NAYAPAY_QR_PAYLOAD` or `NAYAPAY_IBAN` env var).
 * Never encodes plain text handles like `minahil2610@nayapay` because NayaPay/banking apps reject them.
 */
export async function generateNayaPayCard({
  payload = process.env.NAYAPAY_QR_PAYLOAD || '',
  iban = process.env.NAYAPAY_IBAN || '',
  accountName = 'MINAHIL IMRAN',
  nayapayId = 'minahil2610@nayapay'
} = {}) {
  const qrPayload = payload.trim() || (iban.trim() ? buildRaastP2PQrPayload(iban) : '');
  if (!qrPayload || (!qrPayload.startsWith('000202') && !qrPayload.startsWith('000201'))) {
    throw new Error(
      'Missing valid NAYA/Raast TLV QR payload. Provide a 24-char NayaPay IBAN or decoded NayaPay QR payload.'
    );
  }

  const width = 800;
  const height = 980;
  const logoBuf = fs.readFileSync('public/logo.png');
  const logoB64 = 'data:image/png;base64,' + logoBuf.toString('base64');

  const qrPngBuf = await QRCode.toBuffer(qrPayload, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 440,
    color: {
      dark: '#0f0f14',
      light: '#ffffff'
    }
  });

  const centerIconSvg = Buffer.from(`
    <svg width="76" height="76" viewBox="0 0 76 76" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="76" height="76" rx="18" fill="#FF5B26" />
      <g fill="#ffffff" transform="translate(18, 18) scale(1.6)">
        <path d="M8.5 2 L13.5 13 L21 13 L16 2 Z" />
        <path d="M2 8 L6 17 L12 17 L8 8 Z" />
      </g>
    </svg>
  `);

  const qrWithCenter = await sharp(qrPngBuf)
    .composite([{ input: centerIconSvg, gravity: 'center' }])
    .png()
    .toBuffer();

  const qrB64 = 'data:image/png;base64,' + qrWithCenter.toString('base64');

  const cardSvg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="cardBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#181422" />
        <stop offset="50%" stop-color="#14111d" />
        <stop offset="100%" stop-color="#0d0b13" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="${width}" height="${height}" rx="36" fill="url(#cardBg)" />
    <rect x="0" y="0" width="${width}" height="${height}" rx="36" fill="none" stroke="#ffffff" stroke-width="2" stroke-opacity="0.1" />
    <g transform="translate(50, 48)">
      <rect x="0" y="6" width="34" height="34" rx="9" fill="#FF5B26" />
      <path d="M12 14 L17 26 L23 26 L18 14 Z" fill="#ffffff" />
      <path d="M7 19 L10 26 L15 26 L12 19 Z" fill="#ffffff" />
      <text x="44" y="32" fill="#ffffff" font-family="Arial, sans-serif" font-size="28" font-weight="700">NayaPay</text>
      <g transform="translate(440, 2)">
        <image href="${logoB64}" x="0" y="-4" width="46" height="46" />
        <text x="54" y="18" fill="#FF5B26" font-family="Arial, sans-serif" font-size="11" font-weight="700">OFFICIAL PORTAL</text>
        <text x="54" y="34" fill="#ffffff" font-family="Arial, sans-serif" font-size="14" font-weight="600">NexGen Council</text>
      </g>
    </g>
    <rect x="135" y="130" width="530" height="530" rx="36" fill="#ffffff" />
    <image href="${qrB64}" x="180" y="175" width="440" height="440" />
    <g transform="translate(400, 720)" text-anchor="middle">
      <text y="0" fill="#ffffff" font-family="Arial, sans-serif" font-size="34" font-weight="800">${accountName.toUpperCase()}</text>
      <text y="42" fill="#ffffff" font-family="Arial, sans-serif" font-size="24" font-weight="500" opacity="0.85">${nayapayId}</text>
      <g transform="translate(0, 85)">
        <rect x="-190" y="-18" width="380" height="36" rx="18" fill="#ffffff" fill-opacity="0.08" stroke="#FF5B26" stroke-opacity="0.4" stroke-width="1.5" />
        <text y="5" fill="#ff916d" font-family="Arial, sans-serif" font-size="13" font-weight="600">SCAN VIA NAYAPAY OR ANY BANK APP</text>
      </g>
    </g>
    <text x="400" y="910" text-anchor="middle" fill="#8E879E" font-family="Arial, sans-serif" font-size="12">NexGen Women Empowerment &amp; Youth Leadership Council · Verified Raast QR</text>
  </svg>
  `;

  const finalPng = await sharp(Buffer.from(cardSvg)).png().toBuffer();
  fs.writeFileSync('public/assets/nayapay-donation-qr.png', finalPng);

  const { data, info } = await sharp(finalPng).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const scanned = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!scanned || scanned.data !== qrPayload) {
    throw new Error('QR generation verification failed');
  }
}
