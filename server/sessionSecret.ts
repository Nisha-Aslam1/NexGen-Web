import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const KNOWN_WEAK_SECRETS = [
  'nexgen_council_secure_session_secret',
  'nexgen_oracle_secure_production_secret',
  'changeme',
  'secret',
  'default_secret'
];

let cachedSessionSecret: string | null = null;

export function getSessionSecret(): string {
  if (cachedSessionSecret) return cachedSessionSecret;

  const envSecret = (process.env.SESSION_SECRET || '').trim();
  const isWeakEnv = KNOWN_WEAK_SECRETS.some(weak => envSecret.toLowerCase().includes(weak));
  if (envSecret && envSecret.length >= 32 && !isWeakEnv) {
    cachedSessionSecret = envSecret;
    return cachedSessionSecret;
  }

  if (envSecret && isWeakEnv) {
    console.warn('[Security] Ignoring predictable default SESSION_SECRET from environment; generating/loading high-entropy secret.');
  }

  const secretDir = path.join(process.cwd(), 'data');
  const secretFile = path.join(secretDir, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, 'utf-8').trim();
      if (saved.length >= 32) {
        cachedSessionSecret = saved;
        return cachedSessionSecret;
      }
    }
    if (!fs.existsSync(secretDir)) {
      fs.mkdirSync(secretDir, { recursive: true, mode: 0o700 });
    }
    const generated = crypto.randomBytes(64).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedSessionSecret = generated;
    return cachedSessionSecret;
  } catch {
    cachedSessionSecret = crypto.randomBytes(64).toString('hex');
    return cachedSessionSecret;
  }
}
