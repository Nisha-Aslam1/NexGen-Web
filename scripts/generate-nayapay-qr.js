import fs from 'fs';
import QRCode from 'qrcode';
import sharp from 'sharp';
import jsQR from 'jsqr';

export async function generateNayaPayCard() {
  const width = 800;
  const height = 980;

  // Read NexGen logo
  const logoBuf = fs.readFileSync('public/logo.png');
  const logoB64 = 'data:image/png;base64,' + logoBuf.toString('base64');

  // Generate QR buffer for minahil2610@nayapay (440x440)
  const qrPngBuf = await QRCode.toBuffer('minahil2610@nayapay', {
    errorCorrectionLevel: 'H',
    margin: 1,
    width: 440,
    color: {
      dark: '#0f0f14',
      light: '#ffffff'
    }
  });

  // Center NayaPay orange icon SVG
  const centerIconSvg = Buffer.from(`
    <svg width="76" height="76" viewBox="0 0 76 76" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="76" height="76" rx="18" fill="#FF5B26" />
      <g fill="#ffffff" transform="translate(18, 18) scale(1.6)">
        <path d="M8.5 2 L13.5 13 L21 13 L16 2 Z" />
        <path d="M2 8 L6 17 L12 17 L8 8 Z" />
      </g>
    </svg>
  `);

  // Composite QR with center icon
  const qrWithCenter = await sharp(qrPngBuf)
    .composite([{ input: centerIconSvg, gravity: 'center' }])
    .png()
    .toBuffer();

  const qrB64 = 'data:image/png;base64,' + qrWithCenter.toString('base64');

  // Full SVG Card layout
  const cardSvg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="cardBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#181422" />
        <stop offset="50%" stop-color="#14111d" />
        <stop offset="100%" stop-color="#0d0b13" />
      </linearGradient>
      <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="12" stdDeviation="16" flood-color="#000000" flood-opacity="0.45" />
      </filter>
    </defs>

    <!-- Background -->
    <rect x="0" y="0" width="${width}" height="${height}" rx="36" fill="url(#cardBg)" />
    <rect x="0" y="0" width="${width}" height="${height}" rx="36" fill="none" stroke="#ffffff" stroke-width="2" stroke-opacity="0.1" />

    <!-- Top Bar: NayaPay Header & NexGen Council Badge -->
    <g transform="translate(50, 48)">
      <!-- NayaPay Brand -->
      <g transform="translate(0, 0)">
        <rect x="0" y="6" width="34" height="34" rx="9" fill="#FF5B26" />
        <path d="M12 14 L17 26 L23 26 L18 14 Z" fill="#ffffff" />
        <path d="M7 19 L10 26 L15 26 L12 19 Z" fill="#ffffff" />
        <text x="44" y="32" fill="#ffffff" font-family="'Inter', -apple-system, sans-serif" font-size="28" font-weight="700" letter-spacing="-0.5">NayaPay</text>
      </g>

      <!-- NexGen Council Badge on Right -->
      <g transform="translate(440, 2)">
        <image href="${logoB64}" x="0" y="-4" width="46" height="46" />
        <text x="54" y="18" fill="#FF5B26" font-family="'Inter', sans-serif" font-size="11" font-weight="700" letter-spacing="1.5">OFFICIAL PORTAL</text>
        <text x="54" y="34" fill="#ffffff" font-family="'Inter', sans-serif" font-size="14" font-weight="600" opacity="0.9">NexGen Council</text>
      </g>
    </g>

    <!-- White QR Box Frame with Rounded Corners -->
    <g transform="translate(135, 130)" filter="url(#cardShadow)">
      <rect x="0" y="0" width="530" height="530" rx="36" fill="#ffffff" />
      <image href="${qrB64}" x="45" y="45" width="440" height="440" />
    </g>

    <!-- Bottom Account Details -->
    <g transform="translate(400, 720)" text-anchor="middle">
      <text y="0" fill="#ffffff" font-family="'Inter', -apple-system, sans-serif" font-size="34" font-weight="800" letter-spacing="1.5">MINAHIL IMRAN</text>
      <text y="42" fill="#ffffff" font-family="'Inter', -apple-system, sans-serif" font-size="24" font-weight="500" opacity="0.85" letter-spacing="0.5">minahil2610@nayapay</text>

      <g transform="translate(0, 85)">
        <rect x="-190" y="-18" width="380" height="36" rx="18" fill="#ffffff" fill-opacity="0.08" stroke="#FF5B26" stroke-opacity="0.4" stroke-width="1.5" />
        <text y="5" fill="#ff916d" font-family="'Inter', sans-serif" font-size="13" font-weight="600" letter-spacing="0.8">SCAN VIA NAYAPAY OR ANY BANK APP</text>
      </g>
    </g>

    <!-- Bottom Footer Subtext -->
    <text x="400" y="910" text-anchor="middle" fill="#8E879E" font-family="'Inter', sans-serif" font-size="12" font-weight="400" letter-spacing="0.3">NexGen Women Empowerment &amp; Youth Leadership Council · Verified Donation</text>
  </svg>
  `;

  const finalPng = await sharp(Buffer.from(cardSvg)).png().toBuffer();
  fs.writeFileSync('public/assets/nayapay-donation-qr.png', finalPng);

  const { data, info } = await sharp(finalPng).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const scanned = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!scanned || scanned.data !== 'minahil2610@nayapay') {
    throw new Error('QR generation verification failed');
  }
}
