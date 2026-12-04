import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

export const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAGfx6RuOYb_qscTu';
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TOKEN_REPLAY_TTL_MS = 10 * 60 * 1000;

// In-memory replay guard (defense-in-depth alongside Cloudflare single-use token expiry)
const consumedTurnstileTokens = new Map<string, number>();
let warnedMissingSecret = false;

setInterval(() => {
  const now = Date.now();
  for (const [digest, exp] of consumedTurnstileTokens.entries()) {
    if (exp <= now) consumedTurnstileTokens.delete(digest);
  }
}, 5 * 60 * 1000).unref();

export function getTurnstileSiteKey(): string {
  return (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.VITE_TURNSTILE_SITE_KEY ||
    DEFAULT_TURNSTILE_SITE_KEY
  ).trim();
}

export function getTurnstileSecretKey(): string {
  return (process.env.TURNSTILE_SECRET_KEY || '').trim();
}

export function isTurnstileServerConfigured(): boolean {
  return getTurnstileSecretKey().length > 0;
}

export interface TurnstileVerifyResult {
  ok: boolean;
  skipped?: boolean;
  status: number;
  error?: string;
  errorCodes?: string[];
  hostname?: string;
  action?: string;
}

function hashTokenDigest(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function extractTurnstileToken(req: Request): string {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const candidates = [
    body['cf-turnstile-response'],
    body.cfTurnstileToken,
    body.turnstileToken,
    req.headers['x-turnstile-token']
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return '';
}

export async function verifyTurnstileToken(
  rawToken?: string,
  remoteIp?: string
): Promise<TurnstileVerifyResult> {
  const secret = getTurnstileSecretKey();
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';

  if (!secret) {
    if (process.env.TURNSTILE_REQUIRE_VERIFY === 'true') {
      return {
        ok: false,
        status: 503,
        error: 'Security verification is not configured on the server.'
      };
    }
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        '[Turnstile] TURNSTILE_SECRET_KEY is not configured; skipping remote siteverify check until set in .env.'
      );
    }
    return { ok: true, skipped: true, status: 200 };
  }

  if (!token || token.length > 2048) {
    return {
      ok: false,
      status: 400,
      error: 'Please complete the Cloudflare Turnstile security check before submitting.'
    };
  }

  const digest = hashTokenDigest(token);
  const now = Date.now();
  const seenExp = consumedTurnstileTokens.get(digest);
  if (seenExp && seenExp > now) {
    return {
      ok: false,
      status: 403,
      error: 'This verification token has already been used. Please complete a fresh check.',
      errorCodes: ['timeout-or-duplicate']
    };
  }

  try {
    const formBody = new URLSearchParams();
    formBody.set('secret', secret);
    formBody.set('response', token);
    if (remoteIp && remoteIp !== 'unknown') {
      formBody.set('remoteip', remoteIp);
    }

    const verifyRes = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
      signal: AbortSignal.timeout(8000)
    });

    if (!verifyRes.ok) {
      return {
        ok: false,
        status: 502,
        error: 'Unable to reach Cloudflare Turnstile verification service. Please try again.'
      };
    }

    const data = (await verifyRes.json()) as {
      success?: boolean;
      'error-codes'?: string[];
      hostname?: string;
      action?: string;
    };

    if (!data?.success) {
      return {
        ok: false,
        status: 403,
        error: 'Security verification failed or expired. Please complete the Turnstile check again.',
        errorCodes: Array.isArray(data?.['error-codes']) ? data['error-codes'] : ['invalid-input-response']
      };
    }

    // Mark token consumed locally to prevent immediate replay
    consumedTurnstileTokens.set(digest, now + TOKEN_REPLAY_TTL_MS);

    return {
      ok: true,
      status: 200,
      hostname: data.hostname,
      action: data.action
    };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Turnstile verification timed out. Please retry the security check.'
    };
  }
}

export function createTurnstileMiddleware(options: {
  action: string;
  getClientIp: (req: Request) => string;
  onFailure?: (req: Request, result: TurnstileVerifyResult) => void;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = extractTurnstileToken(req);
    const clientIp = options.getClientIp(req);
    const result = await verifyTurnstileToken(token, clientIp);
    if (!result.ok) {
      options.onFailure?.(req, result);
      return res.status(result.status).json({
        error: result.error || 'Human verification failed.',
        turnstileFailed: true,
        errorCodes: result.errorCodes
      });
    }
    next();
  };
}
