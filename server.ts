import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import compression from 'compression';
import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import * as webpush from 'web-push';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.ts';
import type {
  Role,
  EventRegistrationStatus,
  EventCertificate,
  EventCertificateCategory,
  EventCertificateStatus,
  DonationStatus,
  PaymentRecord,
  PaymentStatus,
  PaymentSourceType,
  AdminChatRoom,
  AdminChatMessage,
  AdminPushSubscription,
  DraftContentType
} from './src/types.ts';
import { resolveEventRegistrationForm } from './src/lib/eventFormDefaults.ts';
import { sanitizeRichHtmlServer, resolveConfirmationMessageTemplate } from './src/lib/richText.ts';
import {
  RESTRICTED_DESIGNATION_TITLES,
  isRestrictedDesignationTitle,
  normalizeDesignationTitle,
  designationApplicationSchema,
  createDesignationConfigSchema,
  updateDesignationConfigSchema,
  updateDesignationApplicationSchema
} from './src/lib/designations.ts';
import {
  initMongo,
  getMongoStatus,
  testMongoConnection,
  isMongoConnected,
  reconnectMongo,
  getCurrentMongoUri,
  recordAnalyticsEvent,
  recordVisitorHeartbeat,
  getRealtimeInsights,
  type AnalyticsRange,
  mongoSaveMedia,
  mongoGetMedia,
  mongoDeleteMedia,
  mongoRestoreAllMediaToDisk,
  ensureMongoIndexes,
  getMongoCollectionsDiagnostics,
  listMongoMediaMetadata,
  mongoQueryActivityLogs
} from './server/mongo.ts';
import {
  getSiteBaseUrl,
  getRouteMetadata,
  generateSitemapXml,
  generateImageSitemapXml,
  generateRobotsTxt,
  injectSeoIntoHtml
} from './server/seo.ts';
import {
  buildEntityImageBaseName,
  cleanRawFilenameStem,
  type MediaEntityType,
  resolveUniqueUploadFilename,
  slugifyImageFilename,
  syncAllEntityImageFilenames,
  syncEntityImageFilename
} from './server/mediaNaming.ts';

import { meetingsRouter } from './server/meetings.ts';
import { getSessionSecret } from './server/sessionSecret.ts';
import {
  sendCouncilEmail,
  parseRecipientList,
  buildVolunteerApprovalEmail,
  buildMembershipApplicationReceivedEmail,
  buildMembershipApprovalEmail,
  buildAppointmentLetterEmail,
  buildRecommendationLetterEmail,
  buildEventCertificateEmail,
  sanitizeSenderName,
  isValidEmailAddress,
  isValidImageUrl
} from './server/email.ts';
import { generateAppointmentLetterPdfBuffer } from './server/appointmentPdf.ts';
import { generateRecommendationLetterPdfBuffer } from './server/recommendationPdf.ts';
import { generateEventCertificatePdfBuffer } from './server/certificatePdf.ts';
import { handleSupportAiChat, SUPPORT_AI_MODEL } from './server/supportAi.ts';
import { handleAdminAiChat, consumePendingAdminAiAction, executeAdminAiAction } from './server/adminAi.ts';
import {
  canRoleManageDraftType,
  deleteAdminDraft,
  duplicateAdminDraft,
  getAdminDraftById,
  isValidDraftType,
  isValidRecordId,
  listAdminDrafts,
  publishAdminDraft,
  updateAdminDraft
} from './server/drafts.ts';
import { parsePaymentEmailText, normalizeTid, buildPaymentReceiptEmail } from './server/paymentParser.ts';
import {
  createTurnstileMiddleware,
  getTurnstileSiteKey,
  isTurnstileServerConfigured
} from './server/turnstile.ts';
// android download zip packaging handled dynamically or via prebuilt assets

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (
      req.headers['x-no-compression'] ||
      req.path.startsWith('/uploads/meetings/') ||
      req.path.includes('/captures/upload')
    ) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

function safeErrorMessage(err: unknown, fallback: string): string {
  if (process.env.NODE_ENV === 'production') {
    return fallback;
  }
  const msg = (err as any)?.message;
  return typeof msg === 'string' && msg.trim() ? msg : fallback;
}

function maskPhoneNumber(phone?: string): string {
  if (!phone || typeof phone !== 'string') return '';
  const clean = phone.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
}

function pickAllowed<T extends Record<string, any>>(obj: unknown, allowedKeys: readonly string[]): Partial<T> {
  const out: Record<string, any> = {};
  if (!obj || typeof obj !== 'object') return out as Partial<T>;
  const src = obj as Record<string, any>;
  for (const key of allowedKeys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Object.prototype.hasOwnProperty.call(src, key) && src[key] !== undefined) {
      out[key] = src[key];
    }
  }
  return out as Partial<T>;
}

const SESSION_SECRET = getSessionSecret();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// In-memory revoked token JTIs (for instant logout invalidation)
const revokedTokenJtis = new Map<string, number>();

// Cleanup expired revoked JTIs periodically
setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenJtis.entries()) {
    if (exp < now) revokedTokenJtis.delete(jti);
  }
}, 30 * 60 * 1000).unref();

// Helper: Extract client IP accurately behind Nginx / Cloudflare
function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers['x-forwarded-proto'] as string || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  const reqHost = (req.headers['x-forwarded-host'] as string || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const isAiStudioOrLocal =
    !reqHost ||
    reqHost.includes('localhost') ||
    reqHost.includes('127.0.0.1') ||
    reqHost.endsWith('.run.app') ||
    process.env.NODE_ENV !== 'production';

  if (isAiStudioOrLocal) {
    // Permit AI Studio preview iframe while blocking arbitrary third-party framing & plugin/base injection
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.usercontent.goog; object-src 'none'; base-uri 'self'; form-action 'self'"
    );
  } else {
    // Strict clickjacking protection & directive hardening on live custom production domain
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://nexgencouncil.bond https://www.nexgencouncil.bond; object-src 'none'; base-uri 'self'; form-action 'self'"
    );
  }

  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self "https://meet.nexgencouncil.bond"), microphone=(self "https://meet.nexgencouncil.bond"), display-capture=(self "https://meet.nexgencouncil.bond"), geolocation=(), payment=()'
  );
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api/') || req.path === '/admin' || req.path.startsWith('/admin/') || req.path === '/admin-login') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
});

// General Sliding-Window API Rate Limiter
interface RateLimitBucket {
  count: number;
  resetAt: number;
}
const apiRateMap = new Map<string, RateLimitBucket>();

function rateLimit(maxRequests: number, windowMs: number, keyPrefix = 'api') {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = apiRateMap.get(key);

    if (!bucket || bucket.resetAt <= now) {
      apiRateMap.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: `Too many requests. Please try again in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds
      });
    }
    next();
  };
}

// Clean up stale rate-limit buckets every 10 mins
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of apiRateMap.entries()) {
    if (b.resetAt <= now) apiRateMap.delete(k);
  }
}, 10 * 60 * 1000).unref();

// Login Brute-Force Shield
interface BruteForceRecord {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}
const loginAttempts = new Map<string, BruteForceRecord>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
let blockedAttemptsCount = 0;

function getBruteForceKeys(req: Request, username: string): string[] {
  const ip = getClientIp(req);
  const normUser = username.toLowerCase().trim();
  return [`ip:${ip}`, ...(normUser ? [`acct:${ip}:${normUser}`] : [])];
}

function checkLoginLockout(req: Request, username: string): { locked: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  let maxLockedUntil = 0;
  for (const key of getBruteForceKeys(req, username)) {
    const rec = loginAttempts.get(key);
    if (rec && rec.lockedUntil > now) {
      maxLockedUntil = Math.max(maxLockedUntil, rec.lockedUntil);
    }
  }
  if (maxLockedUntil > now) {
    return { locked: true, retryAfterSeconds: Math.ceil((maxLockedUntil - now) / 1000) };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

function recordLoginFailure(req: Request, username: string): { locked: boolean; attemptsRemaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  let lockedNow = false;
  let minRemaining = MAX_LOGIN_FAILURES;
  let retryAfter = 0;

  for (const key of getBruteForceKeys(req, username)) {
    const existing = loginAttempts.get(key);
    if (!existing || (now - existing.firstFailureAt > LOGIN_WINDOW_MS && existing.lockedUntil <= now)) {
      loginAttempts.set(key, { failures: 1, firstFailureAt: now, lockedUntil: 0 });
      minRemaining = Math.min(minRemaining, MAX_LOGIN_FAILURES - 1);
    } else {
      existing.failures += 1;
      const limit = key.startsWith('ip:') ? MAX_LOGIN_FAILURES * 2 : MAX_LOGIN_FAILURES;
      if (existing.failures >= limit) {
        existing.lockedUntil = now + LOGIN_LOCKOUT_MS;
        lockedNow = true;
        retryAfter = Math.ceil(LOGIN_LOCKOUT_MS / 1000);
        minRemaining = 0;
      } else {
        minRemaining = Math.min(minRemaining, Math.max(0, limit - existing.failures));
      }
    }
  }

  return { locked: lockedNow, attemptsRemaining: minRemaining, retryAfterSeconds: retryAfter };
}

function clearLoginFailures(req: Request, username: string) {
  for (const key of getBruteForceKeys(req, username)) {
    loginAttempts.delete(key);
  }
}

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Global NoSQL Operator & Prototype-Pollution Input Sanitizer
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeIncomingPayload(value: unknown, depth = 0): boolean {
  if (depth > 20 || value === null || typeof value !== 'object') return false;
  let strippedAny = false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (sanitizeIncomingPayload(item, depth + 1)) strippedAny = true;
    }
    return strippedAny;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || FORBIDDEN_OBJECT_KEYS.has(key)) {
      delete obj[key];
      strippedAny = true;
      continue;
    }
    if (sanitizeIncomingPayload(obj[key], depth + 1)) strippedAny = true;
  }
  return strippedAny;
}

const DEFAULT_ALLOWED_CORS_ORIGINS = [
  'https://nexgencouncil.bond',
  'https://www.nexgencouncil.bond',
  'https://meet.nexgencouncil.bond'
];

function isCorsOriginAllowed(origin: string, reqHost: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const originHost = parsed.host.toLowerCase();
    if (reqHost && originHost === reqHost) return true;

    const envList = (process.env.ALLOWED_CORS_ORIGINS || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    const allowlist = envList.length > 0 ? envList : DEFAULT_ALLOWED_CORS_ORIGINS;
    if (allowlist.includes(parsed.origin.toLowerCase())) return true;

    const hostname = parsed.hostname.toLowerCase();
    const isLocalOrPreview =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.run.app') ||
      hostname === 'aistudio.google.com' ||
      hostname.endsWith('.usercontent.goog');
    if (isLocalOrPreview && (process.env.NODE_ENV !== 'production' || reqHost.endsWith('.run.app') || reqHost.includes('localhost'))) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

app.use('/api', (req, res, next) => {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const reqHost = (req.headers['x-forwarded-host'] as string || req.headers.host || '').split(',')[0].trim().toLowerCase();

  if (originHeader) {
    res.setHeader('Vary', 'Origin');
    if (!isCorsOriginAllowed(originHeader, reqHost)) {
      return res.status(403).json({ error: 'Cross-origin API request blocked by CORS policy.' });
    }
    res.setHeader('Access-Control-Allow-Origin', originHeader);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-Auth-Token, X-Turnstile-Token, X-Meeting-Token, X-Webhook-Secret'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
  }

  const strippedBody = sanitizeIncomingPayload(req.body);
  const strippedQuery = sanitizeIncomingPayload(req.query);
  if (strippedBody || strippedQuery) {
    db.logActivity({
      userId: 'security_shield',
      userName: 'Security Shield',
      userRole: 'SYSTEM',
      action: 'NOSQL_OPERATOR_STRIPPED',
      entityType: 'Security',
      details: `Stripped disallowed operator/prototype key(s) on ${req.method} ${req.path}`,
      ipAddress: getClientIp(req)
    });
  }
  next();
});

const generalApiLimiter = rateLimit(240, 60 * 1000, 'global_api');
const meetingRealtimeLimiter = rateLimit(2400, 60 * 1000, 'meetings_live_api');
const authLoginLimiter = rateLimit(20, 15 * 60 * 1000, 'auth_login');
const auth2faLimiter = rateLimit(25, 15 * 60 * 1000, 'auth_2fa');
const passwordChangeLimiter = rateLimit(15, 15 * 60 * 1000, 'pwd_change');
const appointmentVerifyLimiter = rateLimit(30, 5 * 60 * 1000, 'apt_verify');
const publicIntakeLimiter = rateLimit(20, 15 * 60 * 1000, 'public_intake');
const verifyLookupLimiter = rateLimit(60, 5 * 60 * 1000, 'verify_lookup');
const ticketLookupLimiter = rateLimit(40, 5 * 60 * 1000, 'ticket_lookup');
const supportChatLimiter = rateLimit(40, 5 * 60 * 1000, 'support_chat');
const supportTypingLimiter = rateLimit(120, 60 * 1000, 'support_typing');
const telemetryLimiter = rateLimit(120, 60 * 1000, 'analytics_telemetry');
const meetingJoinLimiter = rateLimit(30, 5 * 60 * 1000, 'meeting_join');

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/meetings')) {
    return meetingRealtimeLimiter(req, res, next);
  }
  return generalApiLimiter(req, res, next);
});

const PRIVILEGED_CSRF_PREFIXES = [
  '/admin',
  '/users',
  '/system',
  '/settings',
  '/auth/change-password',
  '/auth/2fa/setup',
  '/auth/2fa/verify-setup',
  '/auth/2fa/disable',
  '/auth/revoke-all',
  '/volunteers',
  '/programs',
  '/events',
  '/news',
  '/team',
  '/gallery',
  '/faqs',
  '/upload',
  '/send-email',
  '/email',
  '/donations',
  '/short-links',
  '/event-registrations',
  '/event-certificates',
  '/program-registrations',
  '/signatories',
  '/appointment-letters',
  '/recommendation-letters',
  '/payments',
  '/contacts',
  '/support-live/conversations',
  '/support-ai/conversations'
];

// Origin / Referer / Custom-Header CSRF guard for cookie-authenticated state-changing requests
app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  // Machine-to-machine Apps Script webhook authenticates via timing-safe webhook secret
  if (req.path === '/payments/email-webhook') return next();
  // Skip check for explicit Bearer header API clients (including mobile APK & in-memory web header)
  if (req.headers.authorization?.startsWith('Bearer ')) return next();

  const host = (req.headers['x-forwarded-host'] as string || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost !== host) {
        return res.status(403).json({ error: 'Cross-site request blocked for security.' });
      }
      return next();
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }

  if (referer && host) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (refererHost !== host) {
        return res.status(403).json({ error: 'Cross-site referer blocked for security.' });
      }
      return next();
    } catch {
      return res.status(403).json({ error: 'Invalid request referer.' });
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const isPrivilegedRoute =
    PRIVILEGED_CSRF_PREFIXES.some(prefix => req.path.startsWith(prefix)) ||
    (req.path.startsWith('/applications') && req.method !== 'POST');

  if (cookies['ng_session'] && isPrivilegedRoute) {
    const xrw = String(req.headers['x-requested-with'] || '').toLowerCase();
    if (xrw !== 'xmlhttprequest') {
      return res.status(403).json({ error: 'Missing same-origin verification header.' });
    }
  }

  next();
});

// Populate optional auth session on req.user for all API routes
app.use((req, res, next) => {
  (req as any).user = getSession(req);
  next();
});

app.post('/api/meetings/:code/join', meetingJoinLimiter);
app.use('/api', meetingsRouter);

// Helper: Simple Cookie and Auth Token Parser
function parseCookies(cookieHeader?: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    if (parts.length >= 2) {
      list[parts[0].trim()] = decodeURIComponent(parts.slice(1).join('=').trim());
    }
  });
  return list;
}

interface AuthSession {
  userId: string;
  username: string;
  role: Role;
  name: string;
  jti: string;
  iat: number;
  tv: number;
  exp: number;
}

function signToken(payload: AuthSession): string {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${signature}`;
}

function verifyToken(token?: string): AuthSession | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, signature] = parts;
  if (!data || !signature) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as AuthSession;
    if (!payload.userId || !payload.exp || payload.exp < Date.now()) return null;
    if (payload.jti && revokedTokenJtis.has(payload.jti)) return null;
    if (payload.iat && payload.iat < db.getMinValidTokenIssuedAt()) return null;

    // Live DB user & tokenVersion validation (prevents deleted/demoted user reuse)
    const liveUser = db.getUserById(payload.userId);
    if (!liveUser) return null;
    const liveVersion = db.getUserTokenVersion(payload.userId);
    if (Number(payload.tv || 0) !== liveVersion) return null;

    return {
      ...payload,
      role: liveUser.role,
      name: liveUser.name,
      username: liveUser.username
    };
  } catch {
    return null;
  }
}

function extractRawToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }
  if (typeof req.headers['x-auth-token'] === 'string') {
    return req.headers['x-auth-token'].trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies['ng_session'];
}

function getSession(req: Request): AuthSession | null {
  return verifyToken(extractRawToken(req));
}

function buildSessionCookie(req: Request, token: string, maxAgeSeconds: number): string {
  const encoded = encodeURIComponent(token);
  if (isHttpsRequest(req)) {
    return `ng_session=${encoded}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${maxAgeSeconds}`;
  }
  return `ng_session=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 200) {
    return 'Password exceeds maximum allowed length.';
  }
  if (!/[a-zA-Z]/.test(password) || !/[\d\W_]/.test(password)) {
    return 'Password must include letters and at least one number or symbol.';
  }
  if (/^(admin123|password|12345678|qwerty123)$/i.test(password)) {
    return 'Please choose a stronger, non-trivial password.';
  }
  return null;
}

function normalizeRole(r?: string): string {
  if (!r) return '';
  const s = r.toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'SUPERADMIN') return 'SUPER_ADMIN';
  if (s === 'EDITOR') return 'CONTENT_MANAGER';
  return s;
}

function requireAuth(allowedRoles?: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const session = getSession(req);
    if (!session) {
      return res.status(401).json({ error: 'Authentication required. Please log in again.' });
    }
    const sessionRole = normalizeRole(session.role);
    if (allowedRoles && allowedRoles.length > 0) {
      const normalizedAllowed = allowedRoles.map(r => normalizeRole(r));
      if (sessionRole !== 'SUPER_ADMIN' && !normalizedAllowed.includes(sessionRole)) {
        return res.status(403).json({ error: 'Access denied. You do not have permission to perform this action.' });
      }
    }
    (req as any).user = session;
    next();
  };
}

// Live Human Support WebSocket Registry (real-time bidirectional chat + agent alerts)
const SUPPORT_AGENT_ROLES: Role[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'VOLUNTEER_MANAGER',
  'CONTENT_MANAGER',
  'COMMUNICATIONS_OFFICER'
];
const visitorSupportSockets = new Map<string, Set<WebSocket>>();
const agentSupportSockets = new Set<WebSocket>();

function safeWsSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {}
  }
}

function broadcastToSupportAgents(payload: unknown) {
  for (const ws of agentSupportSockets) {
    safeWsSend(ws, payload);
  }
}

function broadcastToSupportVisitor(sessionId: string, payload: unknown) {
  const set = visitorSupportSockets.get(sessionId);
  if (!set) return;
  for (const ws of set) {
    safeWsSend(ws, payload);
  }
}

// Live Admin Team Chat WebSocket Registry (real-time rooms, DMs, presence & desktop alerts)
const ALL_STAFF_ROLES: Role[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'VOLUNTEER_MANAGER',
  'CONTENT_MANAGER',
  'COMMUNICATIONS_OFFICER',
  'EVENT_COORDINATOR',
  'MEETING_HOST',
  'VIEWER'
];
const adminChatSocketsByUser = new Map<string, Set<WebSocket>>();

function getOnlineAdminChatUserIds(): Set<string> {
  const online = new Set<string>();
  for (const [uid, sockets] of adminChatSocketsByUser.entries()) {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        online.add(uid);
        break;
      }
    }
  }
  return online;
}

function broadcastAdminChatToUser(userId: string, payload: unknown) {
  const sockets = adminChatSocketsByUser.get(userId);
  if (!sockets) return;
  for (const ws of sockets) {
    safeWsSend(ws, payload);
  }
}

function broadcastAdminChatToRoomMembers(room: AdminChatRoom, payload: unknown, excludeUserId?: string) {
  for (const [uid, sockets] of adminChatSocketsByUser.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    if (room.type === 'public' || (Array.isArray(room.memberIds) && room.memberIds.includes(uid))) {
      for (const ws of sockets) {
        safeWsSend(ws, payload);
      }
    }
  }
}

function broadcastAdminChatPresence() {
  const onlineIds = Array.from(getOnlineAdminChatUserIds());
  for (const sockets of adminChatSocketsByUser.values()) {
    for (const ws of sockets) {
      safeWsSend(ws, { type: 'chat:presence', onlineUserIds: onlineIds });
    }
  }
}

// ----------------------------------------------------
// BACKGROUND WEB PUSH & LIVE ADMIN NOTIFICATIONS
// ----------------------------------------------------

let vapidConfiguredForPubKey: string | null = null;

function ensureVapidConfigured(): { publicKey: string; privateKey: string } {
  const keys = db.getOrCreateVapidKeys();
  if (vapidConfiguredForPubKey !== keys.publicKey) {
    const contactEmail = db.getSettings()?.contactEmail || 'admin@nexgencouncil.bond';
    const subject = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)
      ? `mailto:${contactEmail}`
      : 'mailto:admin@nexgencouncil.bond';
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
    vapidConfiguredForPubKey = keys.publicKey;
  }
  return keys;
}

async function sendWebPushToSubscriptions(
  subscriptions: AdminPushSubscription[],
  payload: {
    title: string;
    body: string;
    url: string;
    adminTab: string;
    roomId?: string;
    kind: 'volunteer' | 'membership' | 'program' | 'team-chat' | 'system' | 'designation';
    tag?: string;
  }
): Promise<{ sent: number; failed: number }> {
  if (!subscriptions || subscriptions.length === 0) {
    return { sent: 0, failed: 0 };
  }
  ensureVapidConfigured();
  const jsonPayload = JSON.stringify({
    ...payload,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png'
  });

  const results = await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys
          },
          jsonPayload,
          { TTL: 86400, urgency: 'high' }
        );
        return true;
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0);
        if (statusCode === 404 || statusCode === 410 || statusCode === 401) {
          db.removePushSubscriptionByEndpoint(sub.endpoint);
        }
        throw err;
      }
    })
  );

  let sent = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}

function broadcastAdminNotificationEvent(allowedRoles: Role[], payload: unknown, excludeUserId?: string) {
  const normAllowed = new Set(allowedRoles.map(r => normalizeRole(r)));
  for (const [uid, sockets] of adminChatSocketsByUser.entries()) {
    if (excludeUserId && uid === excludeUserId) continue;
    const u = db.getUserById(uid);
    if (!u) continue;
    const roleNorm = normalizeRole(u.role);
    if (roleNorm !== 'SUPER_ADMIN' && !normAllowed.has(roleNorm)) continue;
    for (const ws of sockets) {
      safeWsSend(ws, payload);
    }
  }
}

function notifyAdminsNewApplication(opts: {
  kind: 'volunteer' | 'membership' | 'program' | 'designation';
  title: string;
  body: string;
  adminTab: string;
  applicationId: string;
  referenceCode: string;
  createdAt: string;
}) {
  const targetRoles: Role[] =
    opts.kind === 'program'
      ? ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']
      : ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER'];

  const stats = db.getDashboardStats();
  const targetUrl =
    opts.adminTab === 'memberships'
      ? '/admin/memberships'
      : opts.adminTab === 'designation-applications'
        ? '/admin/designations'
        : '/admin';

  broadcastAdminNotificationEvent(targetRoles, {
    type: 'admin:new_application',
    id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    applicationKind: opts.kind,
    title: opts.title,
    body: opts.body,
    adminTab: opts.adminTab,
    applicationId: opts.applicationId,
    referenceCode: opts.referenceCode,
    pendingApplications: stats.pendingApplications,
    pendingMembershipApplications: stats.pendingMembershipApplications,
    createdAt: opts.createdAt
  });

  const subs = db
    .getPushSubscriptionsForRoles(targetRoles)
    .filter(s => s.notifyApplications !== false);

  if (subs.length > 0) {
    void sendWebPushToSubscriptions(subs, {
      kind: opts.kind,
      title: opts.title,
      body: opts.body,
      url: targetUrl,
      adminTab: opts.adminTab,
      tag: `nx_app_${opts.kind}_${opts.applicationId}`
    }).catch(() => {});
  }
}

function notifyTeamChatPush(room: AdminChatRoom, message: AdminChatMessage) {
  const allUsers = db.getUsers();
  const eligibleUserIds =
    room.type === 'public'
      ? allUsers.map(u => u.id).filter(uid => uid !== message.senderId)
      : (room.memberIds || []).filter(uid => uid !== message.senderId);

  if (eligibleUserIds.length === 0) return;

  const mentionSet = new Set(Array.isArray(message.mentions) ? message.mentions : []);
  const subs = db.getPushSubscriptionsForUsers(eligibleUserIds).filter(sub => {
    const mode = sub.notifyMode || 'all';
    if (mode === 'muted') return false;
    if (mode === 'mentions') {
      return room.type === 'dm' || mentionSet.has(sub.userId);
    }
    return true;
  });

  if (subs.length === 0) return;

  const isDm = room.type === 'dm';
  const title = isDm ? `Direct Message · ${message.senderName}` : `${message.senderName} in #${room.name}`;
  const preview = message.text
    ? message.text.slice(0, 140)
    : message.attachments?.length
    ? `Sent ${message.attachments.length} attachment${message.attachments.length > 1 ? 's' : ''}`
    : 'New message in Team Chat';

  void sendWebPushToSubscriptions(subs, {
    kind: 'team-chat',
    title,
    body: preview,
    url: '/admin/team-chat',
    adminTab: 'team-chat',
    roomId: room.id,
    tag: `nx_chat_${room.id}`
  }).catch(() => {});
}

// ----------------------------------------------------
// API ROUTES
// ----------------------------------------------------

// 1. Health check & Turnstile public configuration
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api/turnstile/config', (_req, res) => {
  res.json({
    siteKey: getTurnstileSiteKey(),
    serverConfigured: isTurnstileServerConfigured()
  });
});

const requireTurnstile = (action: string) =>
  createTurnstileMiddleware({
    action,
    getClientIp,
    onFailure: (req, resInfo) => {
      db.logActivity({
        userId: 'security_shield',
        userName: 'Security Shield',
        userRole: 'SYSTEM',
        action: 'TURNSTILE_FAILED',
        entityType: 'Security',
        details: `Turnstile verification failed for ${action} (${(resInfo.errorCodes || []).join(', ') || resInfo.error || 'missing/invalid'}).`,
        ipAddress: getClientIp(req)
      });
    }
  });

// 2. First-Run Super Admin Setup & Authentication (Protected by Brute-Force Lockout Shield + Rate Limiter)
app.get('/api/auth/setup-status', (_req, res) => {
  res.json({ needsSetup: db.needsInitialAdminSetup() });
});

app.post('/api/auth/setup-admin', authLoginLimiter, (req, res) => {
  if (!db.needsInitialAdminSetup()) {
    return res.status(403).json({ error: 'Initial administrator setup has already been completed.' });
  }
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '').trim();
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : undefined;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;

  if (!username || username.length < 3 || username.length > 60) {
    return res.status(400).json({ error: 'Administrator username must be 3-60 characters.' });
  }
  const strengthErr = validatePasswordStrength(password);
  if (strengthErr) {
    return res.status(400).json({ error: strengthErr });
  }
  if (email && !isValidEmailAddress(email)) {
    return res.status(400).json({ error: 'Please provide a valid administrator email address.' });
  }

  try {
    const created = db.setupInitialSuperAdmin({ username, password, email, name });
    db.logActivity({
      userId: created.id,
      userName: created.name,
      userRole: created.role,
      action: 'INITIAL_ADMIN_SETUP',
      entityType: 'Security',
      entityId: created.id,
      details: `Completed first-run Super Admin provisioning for @${created.username}.`,
      ipAddress: getClientIp(req)
    });
    return issueFullSessionResponse(req, res, created, 'First-run Super Admin account provisioned and signed in.');
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Unable to complete administrator setup.' });
  }
});

app.post('/api/auth/login', authLoginLimiter, requireTurnstile('admin_login'), async (req, res) => {
  const username = String(req.body?.username || req.body?.usernameOrEmail || '').trim();
  const password = String(req.body?.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  if (username.length > 150 || password.length > 200) {
    return res.status(400).json({ error: 'Invalid credential input length.' });
  }

  const lockStatus = checkLoginLockout(req, username);
  if (lockStatus.locked) {
    blockedAttemptsCount += 1;
    res.setHeader('Retry-After', String(lockStatus.retryAfterSeconds));
    return res.status(429).json({
      error: `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(lockStatus.retryAfterSeconds / 60)} minute(s).`,
      retryAfterSeconds: lockStatus.retryAfterSeconds
    });
  }

  const user = db.authenticate(username, password);
  if (!user) {
    const failState = recordLoginFailure(req, username);
    // Artificial delay on failed attempt to hinder automated credential stuffing
    await new Promise(r => setTimeout(r, 350));

    const clientIp = getClientIp(req);
    if (failState.locked) {
      blockedAttemptsCount += 1;
      db.logActivity({
        userId: 'security_shield',
        userName: 'Security Shield',
        userRole: 'SYSTEM',
        action: 'LOGIN_BRUTEFORCE_BLOCKED',
        entityType: 'Auth',
        details: `Blocked brute-force login attempts for identifier "${username.slice(0, 40)}" from IP ${clientIp} (15m lockout).`,
        ipAddress: clientIp
      });
      res.setHeader('Retry-After', String(failState.retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many failed login attempts. Access temporarily locked for 15 minutes.',
        retryAfterSeconds: failState.retryAfterSeconds
      });
    }

    db.logActivity({
      userId: 'security_shield',
      userName: 'Security Shield',
      userRole: 'SYSTEM',
      action: 'LOGIN_FAILED',
      entityType: 'Auth',
      details: `Failed admin login attempt for "${username.slice(0, 40)}" from IP ${clientIp} (${failState.attemptsRemaining} attempts left before lockout).`,
      ipAddress: clientIp
    });

    return res.status(401).json({
      error: failState.attemptsRemaining <= 2
        ? `Invalid credentials. ${failState.attemptsRemaining} attempt(s) remaining before temporary lockout.`
        : 'Invalid credentials. Please verify username and password.',
      attemptsRemaining: failState.attemptsRemaining
    });
  }

  clearLoginFailures(req, username);

  // Check if Two-Factor Authentication (Google Authenticator) is active on this user
  const user2fa = db.getUser2faInternal(user.id);
  if (user2fa?.twoFactorEnabled && user2fa.twoFactorSecret) {
    const temp2faToken = signTemp2faToken(user.id, db.getUserTokenVersion(user.id));
    db.logActivity({
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'LOGIN_2FA_CHALLENGE',
      entityType: 'Auth',
      entityId: user.id,
      details: `Password verified for ${user.username}; awaiting Google Authenticator 2FA code.`,
      ipAddress: getClientIp(req)
    });
    return res.json({
      ok: true,
      requires2FA: true,
      temp2faToken,
      userPreview: {
        name: user.name,
        email: user.email
      }
    });
  }

  return issueFullSessionResponse(req, res, user, 'User authenticated cleanly.');
});

// 2FA Temp Token Helpers & Brute-Force Tracking
const TEMP_2FA_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_2FA_ATTEMPTS = 5;
const consumedTemp2faJtis = new Map<string, number>();
const temp2faAttempts = new Map<string, number>();

setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of consumedTemp2faJtis.entries()) {
    if (exp < now) {
      consumedTemp2faJtis.delete(jti);
      temp2faAttempts.delete(jti);
    }
  }
}, 5 * 60 * 1000).unref();

interface Temp2faPayload {
  typ: 'temp_2fa';
  userId: string;
  jti: string;
  tv: number;
  iat: number;
  exp: number;
}

function signTemp2faToken(userId: string, tv: number): string {
  const now = Date.now();
  const payload: Temp2faPayload = {
    typ: 'temp_2fa',
    userId,
    jti: crypto.randomBytes(16).toString('hex'),
    tv,
    iat: now,
    exp: now + TEMP_2FA_TTL_MS
  };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', `${SESSION_SECRET}:2fa`).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyTemp2faToken(token?: string): Temp2faPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, signature] = parts;
  if (!data || !signature) return null;

  const expected = crypto.createHmac('sha256', `${SESSION_SECRET}:2fa`).update(data).digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as Temp2faPayload;
    if (payload.typ !== 'temp_2fa' || !payload.userId || !payload.jti) return null;
    if (!payload.exp || payload.exp < Date.now()) return null;
    if (consumedTemp2faJtis.has(payload.jti)) return null;
    if (payload.iat && payload.iat < db.getMinValidTokenIssuedAt()) return null;

    const liveVersion = db.getUserTokenVersion(payload.userId);
    if (payload.tv !== liveVersion) return null;
    return payload;
  } catch {
    return null;
  }
}

function hashBackupCode(userId: string, code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`${userId}:${normalized}`).digest('hex');
}

function generateBackupCodes(count = 6): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

function issueFullSessionResponse(
  req: Request,
  res: Response,
  user: ReturnType<typeof db.getUserById> & object,
  activityDetails: string,
  extraPayload: Record<string, unknown> = {}
) {
  const now = Date.now();
  const tokenPayload: AuthSession = {
    userId: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    tv: db.getUserTokenVersion(user.id),
    exp: now + SESSION_TTL_MS
  };

  const token = signToken(tokenPayload);

  res.setHeader(
    'Set-Cookie',
    buildSessionCookie(req, token, Math.floor(SESSION_TTL_MS / 1000))
  );

  db.logActivity({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'USER_LOGIN',
    entityType: 'User',
    entityId: user.id,
    details: activityDetails,
    ipAddress: getClientIp(req)
  });

  return res.json({
    ok: true,
    token,
    user,
    ...extraPayload
  });
}

// Per-user brute-force tracking for authenticated 2FA setup / disable actions
const twoFactorActionFailures = new Map<string, { count: number; lockedUntil: number }>();

function check2faActionLock(userId: string): number {
  const rec = twoFactorActionFailures.get(userId);
  if (rec && rec.lockedUntil > Date.now()) {
    return Math.ceil((rec.lockedUntil - Date.now()) / 1000);
  }
  return 0;
}

function record2faActionFailure(userId: string): { locked: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = twoFactorActionFailures.get(userId);
  const nextCount = (!existing || existing.lockedUntil <= now - LOGIN_WINDOW_MS) ? 1 : existing.count + 1;
  if (nextCount >= MAX_2FA_ATTEMPTS) {
    const lockedUntil = now + LOGIN_LOCKOUT_MS;
    twoFactorActionFailures.set(userId, { count: nextCount, lockedUntil });
    return { locked: true, remaining: 0, retryAfterSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000) };
  }
  twoFactorActionFailures.set(userId, { count: nextCount, lockedUntil: 0 });
  return { locked: false, remaining: MAX_2FA_ATTEMPTS - nextCount, retryAfterSeconds: 0 };
}

// 2FA Step 2: Verify TOTP or single-use Backup Code
app.post('/api/auth/2fa/verify-login', auth2faLimiter, async (req, res) => {
  const temp2faToken = String(req.body?.temp2faToken || '').trim();
  const rawCode = String(req.body?.code || '').trim();

  if (!temp2faToken || !rawCode) {
    return res.status(400).json({ error: 'Verification token and 2FA code are required.' });
  }

  const payload = verifyTemp2faToken(temp2faToken);
  if (!payload) {
    db.logActivity({
      userId: 'security_shield',
      userName: 'Security Shield',
      userRole: 'SYSTEM',
      action: 'LOGIN_2FA_FAILED',
      entityType: 'Auth',
      details: `Rejected expired or invalid 2FA temporary challenge token from IP ${getClientIp(req)}.`,
      ipAddress: getClientIp(req)
    });
    return res.status(401).json({
      error: 'Your 2FA verification session expired or is invalid. Please sign in with your password again.',
      expired: true
    });
  }

  const currentFails = temp2faAttempts.get(payload.jti) || 0;
  if (currentFails >= MAX_2FA_ATTEMPTS) {
    consumedTemp2faJtis.set(payload.jti, payload.exp);
    return res.status(429).json({
      error: 'Too many invalid 2FA attempts. Please restart login with your username and password.',
      expired: true
    });
  }

  const user2fa = db.getUser2faInternal(payload.userId);
  const liveUser = db.getUserById(payload.userId);
  if (!user2fa || !liveUser || !user2fa.twoFactorEnabled || !user2fa.twoFactorSecret) {
    return res.status(401).json({ error: '2FA configuration is unavailable for this account.' });
  }

  const normalizedDigits = rawCode.replace(/\s+/g, '');
  let verifiedViaTotp = false;
  let usedBackupCode = false;

  if (/^\d{6}$/.test(normalizedDigits)) {
    try {
      const check = verifySync({
        token: normalizedDigits,
        secret: user2fa.twoFactorSecret,
        epochTolerance: 30
      });
      verifiedViaTotp = check.valid;
    } catch {
      verifiedViaTotp = false;
    }
  }

  if (!verifiedViaTotp) {
    const cleanAlphaNum = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanAlphaNum.length >= 6) {
      const candidateHash = hashBackupCode(user2fa.id, cleanAlphaNum);
      const result = db.consumeUserBackupCode(user2fa.id, candidateHash);
      if (result.consumed) {
        usedBackupCode = true;
      }
    }
  }

  if (!verifiedViaTotp && !usedBackupCode) {
    const nextFails = currentFails + 1;
    temp2faAttempts.set(payload.jti, nextFails);
    await new Promise(r => setTimeout(r, 350));

    const clientIp = getClientIp(req);
    const remaining = Math.max(0, MAX_2FA_ATTEMPTS - nextFails);

    if (nextFails >= MAX_2FA_ATTEMPTS) {
      consumedTemp2faJtis.set(payload.jti, payload.exp);
      blockedAttemptsCount += 1;
      db.logActivity({
        userId: user2fa.id,
        userName: user2fa.name,
        userRole: user2fa.role,
        action: 'LOGIN_2FA_BLOCKED',
        entityType: 'Auth',
        entityId: user2fa.id,
        details: `Blocked 2FA login challenge for ${user2fa.username} after ${MAX_2FA_ATTEMPTS} invalid codes from IP ${clientIp}.`,
        ipAddress: clientIp
      });
      return res.status(429).json({
        error: 'Too many invalid 2FA codes. Temporary challenge invalidated — please sign in again.',
        expired: true,
        attemptsRemaining: 0
      });
    }

    db.logActivity({
      userId: user2fa.id,
      userName: user2fa.name,
      userRole: user2fa.role,
      action: 'LOGIN_2FA_FAILED',
      entityType: 'Auth',
      entityId: user2fa.id,
      details: `Invalid 2FA verification code entered for ${user2fa.username} from IP ${clientIp} (${remaining} attempt(s) left).`,
      ipAddress: clientIp
    });

    return res.status(401).json({
      error: `Invalid authenticator or backup code. ${remaining} attempt(s) remaining.`,
      attemptsRemaining: remaining
    });
  }

  // Consume temp token single-use so it cannot be replayed
  consumedTemp2faJtis.set(payload.jti, payload.exp);
  temp2faAttempts.delete(payload.jti);

  const refreshedUser = db.getUserById(user2fa.id) || liveUser;
  const note = usedBackupCode
    ? `User ${refreshedUser.username} authenticated via one-time 2FA backup code (${refreshedUser.twoFactorBackupCodesRemaining ?? 0} remaining).`
    : `User ${refreshedUser.username} authenticated cleanly with Google Authenticator 2FA.`;

  return issueFullSessionResponse(req, res, refreshedUser, note, {
    usedBackupCode,
    backupCodesRemaining: refreshedUser.twoFactorBackupCodesRemaining ?? 0
  });
});

// 2FA Setup: Generate unique secret & QR Code for authenticated user
app.post('/api/auth/2fa/setup', auth2faLimiter, requireAuth(), async (req, res) => {
  const session = (req as any).user as AuthSession;
  const liveUser = db.getUserById(session.userId);
  if (!liveUser) {
    return res.status(404).json({ error: 'User account not found.' });
  }

  try {
    const secret = generateSecret();
    const accountLabel = liveUser.email || liveUser.username;
    const otpauthUrl = generateURI({
      issuer: 'NextGen Council Admin',
      label: accountLabel,
      secret
    });
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' }
    });

    db.setUserPending2faSecret(liveUser.id, secret);

    res.json({
      qrCodeDataUrl,
      secret,
      otpauthUrl
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to generate 2FA setup QR code.') });
  }
});

// 2FA Verify Setup: Confirm 6-digit code, activate 2FA, and issue 6 one-time backup codes
app.post('/api/auth/2fa/verify-setup', auth2faLimiter, requireAuth(), (req, res) => {
  const session = (req as any).user as AuthSession;
  const lockRetry = check2faActionLock(session.userId);
  if (lockRetry > 0) {
    res.setHeader('Retry-After', String(lockRetry));
    return res.status(429).json({
      error: `Too many invalid 2FA verification attempts. Please try again in ${Math.ceil(lockRetry / 60)} minute(s).`
    });
  }

  const token = String(req.body?.token || req.body?.code || '').replace(/\s+/g, '');

  if (!/^\d{6}$/.test(token)) {
    return res.status(400).json({ error: 'Please enter the 6-digit code shown in Google Authenticator.' });
  }

  const user2fa = db.getUser2faInternal(session.userId);
  if (!user2fa || !user2fa.twoFactorSecret) {
    return res.status(400).json({ error: 'No pending 2FA setup found. Please click Enable Google Authenticator first.' });
  }

  let isValid = false;
  try {
    const check = verifySync({
      token,
      secret: user2fa.twoFactorSecret,
      epochTolerance: 30
    });
    isValid = check.valid;
  } catch {
    isValid = false;
  }

  if (!isValid) {
    const fail = record2faActionFailure(session.userId);
    if (fail.locked) {
      blockedAttemptsCount += 1;
      db.logActivity({
        userId: session.userId,
        userName: session.name,
        userRole: session.role,
        action: 'TWO_FACTOR_ACTION_LOCKED',
        entityType: 'Security',
        entityId: session.userId,
        details: `Locked 2FA setup verification for ${session.username} after ${MAX_2FA_ATTEMPTS} invalid codes.`,
        ipAddress: getClientIp(req)
      });
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many invalid 2FA attempts. Temporarily locked for 15 minutes.'
      });
    }
    return res.status(400).json({
      error: `Invalid 6-digit code. Make sure your device clock is synced and try the latest code (${fail.remaining} attempt(s) left).`
    });
  }

  twoFactorActionFailures.delete(session.userId);
  const backupCodes = generateBackupCodes(6);
  const hashedCodes = backupCodes.map(c => hashBackupCode(session.userId, c));
  const updatedUser = db.enableUser2fa(session.userId, hashedCodes);

  db.logActivity({
    userId: session.userId,
    userName: session.name,
    userRole: session.role,
    action: 'TWO_FACTOR_ENABLED',
    entityType: 'Security',
    entityId: session.userId,
    details: `${session.username} enabled Google Authenticator (TOTP 2FA) with 6 recovery backup codes.`,
    ipAddress: getClientIp(req)
  });

  res.json({
    success: true,
    backupCodes,
    user: updatedUser
  });
});

// 2FA Disable: Requires valid current password OR valid 6-digit TOTP code
app.post('/api/auth/2fa/disable', auth2faLimiter, requireAuth(), (req, res) => {
  const session = (req as any).user as AuthSession;
  const lockRetry = check2faActionLock(session.userId);
  if (lockRetry > 0) {
    res.setHeader('Retry-After', String(lockRetry));
    return res.status(429).json({
      error: `Too many invalid verification attempts. Please try again in ${Math.ceil(lockRetry / 60)} minute(s).`
    });
  }

  const password = String(req.body?.password || '').trim();
  const code = String(req.body?.code || req.body?.token || '').replace(/\s+/g, '');

  const user2fa = db.getUser2faInternal(session.userId);
  if (!user2fa || !user2fa.twoFactorEnabled) {
    return res.status(400).json({ error: 'Two-Factor Authentication is not currently enabled on your account.' });
  }

  let authorized = false;
  if (password && db.verifyUserPassword(session.userId, password)) {
    authorized = true;
  } else if (/^\d{6}$/.test(code) && user2fa.twoFactorSecret) {
    try {
      const check = verifySync({
        token: code,
        secret: user2fa.twoFactorSecret,
        epochTolerance: 30
      });
      authorized = check.valid;
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    const fail = record2faActionFailure(session.userId);
    if (fail.locked) {
      blockedAttemptsCount += 1;
      db.logActivity({
        userId: session.userId,
        userName: session.name,
        userRole: session.role,
        action: 'TWO_FACTOR_ACTION_LOCKED',
        entityType: 'Security',
        entityId: session.userId,
        details: `Locked 2FA disable verification for ${session.username} after repeated failed checks.`,
        ipAddress: getClientIp(req)
      });
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many invalid verification attempts. Temporarily locked for 15 minutes.'
      });
    }
    return res.status(401).json({
      error: `Verification failed. Enter your current password or a valid 6-digit Google Authenticator code (${fail.remaining} attempt(s) left).`
    });
  }

  twoFactorActionFailures.delete(session.userId);
  const updatedUser = db.disableUser2fa(session.userId);
  db.logActivity({
    userId: session.userId,
    userName: session.name,
    userRole: session.role,
    action: 'TWO_FACTOR_DISABLED',
    entityType: 'Security',
    entityId: session.userId,
    details: `${session.username} disabled Google Authenticator 2FA on their account.`,
    ipAddress: getClientIp(req)
  });

  res.json({
    success: true,
    user: updatedUser
  });
});

app.post('/api/auth/logout', (req, res) => {
  const session = getSession(req);
  if (session?.jti) {
    revokedTokenJtis.set(session.jti, session.exp);
  }
  res.setHeader('Set-Cookie', buildSessionCookie(req, '', 0));
  res.json({ ok: true });
});

app.post('/api/auth/revoke-all', passwordChangeLimiter, requireAuth(['SUPER_ADMIN']), (req, res) => {
  const cutoff = db.revokeAllSessions();
  const user = (req as any).user as AuthSession;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'REVOKE_ALL_SESSIONS',
    entityType: 'Security',
    details: 'Super Admin invalidated all active authentication sessions across all devices.',
    ipAddress: getClientIp(req)
  });
  res.setHeader('Set-Cookie', buildSessionCookie(req, '', 0));
  res.json({ ok: true, revokedAt: cutoff, message: 'All active admin sessions have been signed out immediately.' });
});

app.put('/api/auth/change-password', passwordChangeLimiter, requireAuth(), (req, res) => {
  const session = (req as any).user as AuthSession;
  const currentPassword = String(req.body?.currentPassword || '').trim();
  const newPassword = String(req.body?.newPassword || '').trim();

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required.' });
  }
  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) {
    return res.status(400).json({ error: strengthErr });
  }
  if (!db.verifyUserPassword(session.userId, currentPassword)) {
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'PASSWORD_CHANGE_FAILED',
      entityType: 'Security',
      entityId: session.userId,
      details: `Rejected password change for @${session.username}: incorrect current password from IP ${getClientIp(req)}.`,
      ipAddress: getClientIp(req)
    });
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  try {
    const updatedUser = db.updateUser(session.userId, { password: newPassword });
    if (session.jti) {
      revokedTokenJtis.set(session.jti, session.exp);
    }

    const now = Date.now();
    const refreshedPayload: AuthSession = {
      userId: session.userId,
      username: updatedUser?.username || session.username,
      name: updatedUser?.name || session.name,
      role: updatedUser?.role || session.role,
      jti: crypto.randomBytes(16).toString('hex'),
      iat: now,
      tv: db.getUserTokenVersion(session.userId),
      exp: now + SESSION_TTL_MS
    };
    const freshToken = signToken(refreshedPayload);
    res.setHeader('Set-Cookie', buildSessionCookie(req, freshToken, Math.floor(SESSION_TTL_MS / 1000)));

    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'User',
      entityId: session.userId,
      details: `${session.username} updated their own account password.`,
      ipAddress: getClientIp(req)
    });
    res.json({
      ok: true,
      token: freshToken,
      user: updatedUser,
      message: 'Password updated cleanly. Other active sessions were invalidated.'
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/system/security-status', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const now = Date.now();
  let activeLockouts = 0;
  for (const [k, v] of loginAttempts.entries()) {
    if (k.startsWith('acct:') && v.lockedUntil > now) activeLockouts++;
  }
  res.json({
    pbkdf2Iterations: 120000,
    sessionTtlHours: 12,
    bruteForceShieldActive: true,
    maxLoginAttempts: MAX_LOGIN_FAILURES,
    activeLockouts,
    blockedAttemptsCount,
    csrfOriginProtection: true,
    httpsSecureCookies: isHttpsRequest(req),
    httpOnlyPartitionedCookies: isHttpsRequest(req),
    inMemoryWebTokens: true,
    passwordPolicyMinLength: 8,
    twoFactorBruteForceProtection: true,
    svgUploadBlocked: true,
    nosqlOperatorSanitizerActive: true,
    corsAllowlistActive: true,
    turnstileConfigured: isTurnstileServerConfigured()
  });
});

app.get('/api/auth/session', (req, res) => {
  const session = getSession(req);
  if (!session) {
    return res.status(200).json({ authenticated: false, user: null });
  }
  const user = db.getUserById(session.userId);
  if (!user) {
    return res.status(200).json({ authenticated: false, user: null });
  }
  const existingToken = extractRawToken(req);
  const now = Date.now();
  const token = existingToken && verifyToken(existingToken)
    ? existingToken
    : signToken({
        userId: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        jti: crypto.randomBytes(16).toString('hex'),
        iat: now,
        tv: db.getUserTokenVersion(user.id),
        exp: now + SESSION_TTL_MS
      });
  res.json({
    authenticated: true,
    user,
    token
  });
});

// Shared handler for Designation & Leadership Applications (strict exclusion + Zod validation)
function handleDesignationApplicationSubmission(req: Request, res: Response) {
  const rawBody = req.body && typeof req.body === 'object' ? (req.body as Record<string, any>) : {};

  // Anti-spam honeypot: if hidden "website" field is populated by a bot, silently pretend success
  if (typeof rawBody.website === 'string' && rawBody.website.trim().length > 0) {
    return res.status(201).json({
      ok: true,
      referenceCode: `NGX-${new Date().getFullYear()}-0000`,
      message: 'Your designation application has been submitted!'
    });
  }

  // Strict upfront exclusion check (even before full schema parsing)
  if (typeof rawBody.designation === 'string' && isRestrictedDesignationTitle(rawBody.designation)) {
    return res.status(403).json({
      error: 'This designation is not currently open for public applications.',
      restricted: true
    });
  }

  const parsed = designationApplicationSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return res.status(400).json({
      error: firstIssue?.message || 'Please check the application form and try again.',
      fieldErrors: parsed.error.flatten().fieldErrors
    });
  }

  const data = parsed.data;

  // Verify the selected role exists in active, non-restricted catalog
  const activeDesignations = db.getPublicDesignations();
  const matchedRole = activeDesignations.find(
    d => normalizeDesignationTitle(d.title) === normalizeDesignationTitle(data.designation) && d.track === data.track
  );
  if (!matchedRole) {
    return res.status(400).json({
      error: 'The selected designation is not currently open for public applications on this track.'
    });
  }

  // Prevent duplicate active applications for the exact same designation
  const dupMatch = db.findDuplicateDesignationApplication(data.email, data.phone, matchedRole.title);
  if (dupMatch) {
    const { application: existing, matchedBy } = dupMatch;
    const fieldLabel =
      matchedBy === 'both'
        ? 'email address and phone number'
        : matchedBy === 'email'
          ? 'email address'
          : 'phone number';
    const includeRef = matchedBy === 'both';
    return res.status(409).json({
      error: includeRef
        ? `An active application for "${matchedRole.title}" already exists under this ${fieldLabel} (Reference: ${existing.referenceCode}). Check your status below instead of resubmitting.`
        : `An active application for "${matchedRole.title}" already exists under this ${fieldLabel}. Please check your application status with your reference code or use a different ${fieldLabel}.`,
      duplicate: true,
      matchedBy,
      ...(includeRef ? { referenceCode: existing.referenceCode } : {})
    });
  }

  const application = db.createDesignationApplication({
    fullName: data.fullName,
    phone: data.phone,
    email: data.email,
    city: data.city,
    socialProfile: data.socialProfile || '',
    track: data.track,
    designation: matchedRole.title,
    yearsExperience: data.yearsExperience ?? null,
    experienceDetails: data.experienceDetails,
    reasons: data.reasons,
    proposedChanges: data.proposedChanges,
    teamLeadershipPlan: data.teamLeadershipPlan,
    additionalDetails: data.additionalDetails || '',
    consentAccepted: true
  });

  db.logActivity({
    userId: 'public_applicant',
    userName: application.fullName,
    userRole: 'APPLICANT',
    action: 'DESIGNATION_APPLICATION_SUBMITTED',
    entityType: 'DesignationApplication',
    entityId: application.id,
    details: `New ${application.track === 'city' ? 'City-Wise' : 'Core'} designation application for "${application.designation}" by ${application.fullName} (${application.referenceCode}) from ${application.city}.`,
    ipAddress: getClientIp(req)
  });

  notifyAdminsNewApplication({
    kind: 'designation',
    title: `New Designation Application: ${application.designation}`,
    body: `${application.fullName} (${application.city}) applied for ${application.designation} — Ref: ${application.referenceCode}.`,
    adminTab: 'designation-applications',
    applicationId: application.id,
    referenceCode: application.referenceCode,
    createdAt: application.createdAt
  });

  // Send confirmation email asynchronously if email service is configured
  if (isValidEmailAddress(application.email)) {
    void (async () => {
      try {
        const settings = db.getSettings();
        const emailConfig = db.getEmailSenderConfig();
        const siteUrl = settings.siteUrl || 'https://nexgencouncil.bond';
        const esc = (s: string) =>
          String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        await sendCouncilEmail({
          to: application.email,
          fromName: emailConfig.senderName || 'NexGen Council',
          fromEmail: 'admin@nexgencouncil.bond',
          replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
          subject: `Application Received — ${application.designation} (${application.referenceCode})`,
          html: `<p>Dear <strong>${esc(application.fullName)}</strong>,</p><p>Thank you for applying for the <strong>${esc(application.designation)}</strong> (${application.track === 'city' ? 'City-Wise' : 'Organizational / Core'}) designation at <strong>NexGen Women Empowerment &amp; Youth Leadership Council</strong>.</p><p>Your official Application Reference ID is: <strong>${esc(application.referenceCode)}</strong></p><p><strong>Chapter / City:</strong> ${esc(application.city)}<br/><strong>Status:</strong> Pending Review</p><p>Our executive review panel will evaluate your submission and contact you via email or WhatsApp regarding next steps.</p>`,
          message: `Dear ${application.fullName}, thank you for applying for ${application.designation} (${application.city}). Your Application Reference ID is ${application.referenceCode}. Our review panel will contact you regarding next steps.`,
          logoUrl: emailConfig.logoUrl || '/logo.png',
          siteUrl
        });
      } catch (err) {
        console.warn('[DesignationApplication] Confirmation email skipped:', (err as any)?.message);
      }
    })();
  }

  return res.status(201).json({
    ok: true,
    id: application.id,
    referenceCode: application.referenceCode,
    designation: application.designation,
    track: application.track,
    city: application.city,
    createdAt: application.createdAt,
    message: 'Your leadership designation application has been successfully submitted!'
  });
}

// 2b. Public Active & Eligible Designations Catalog
app.get('/api/designations', (_req, res) => {
  const designations = db.getPublicDesignations();
  res.json({
    designations,
    cityCount: designations.filter(d => d.track === 'city').length,
    coreCount: designations.filter(d => d.track === 'core').length
  });
});

// 2b-ii. Public Non-PII Designation Application Status Lookup
app.get('/api/designation-applications/track/:refCode', verifyLookupLimiter, (req, res) => {
  const rawCode = String(req.params.refCode || '').trim().toUpperCase();
  if (!/^NGX-\d{4}-[A-Z0-9]{4,6}$/.test(rawCode)) {
    return res.status(400).json({ error: 'Enter a valid reference code (e.g., NGX-2026-1234).' });
  }
  const found = db.getDesignationApplicationByRefCode(rawCode);
  if (!found) {
    return res.status(404).json({ error: 'No designation application found with that reference code.' });
  }
  return res.json({
    referenceCode: found.referenceCode,
    designation: found.designation,
    track: found.track,
    city: found.city,
    status: found.status,
    createdAt: found.createdAt,
    updatedAt: found.updatedAt
  });
});

// 2c. Dedicated Public Designation Application Submission Endpoint
app.post('/api/designation-applications', publicIntakeLimiter, requireTurnstile('designation_application'), handleDesignationApplicationSubmission);

// 3. Public Volunteer Application Submission (also forwards designation payloads seamlessly)
app.post('/api/applications', publicIntakeLimiter, requireTurnstile('volunteer_application'), (req, res) => {
  const body = req.body || {};
  if (
    body.designation !== undefined ||
    body.experienceDetails !== undefined ||
    body.proposedChanges !== undefined ||
    body.teamLeadershipPlan !== undefined ||
    body.track === 'city' ||
    body.track === 'core'
  ) {
    return handleDesignationApplicationSubmission(req, res);
  }

  // Server-side validations
  if (!body.fullName || body.fullName.trim().length < 2) {
    return res.status(400).json({ error: 'Full name is required (at least 2 characters).' });
  }
  if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  if (!body.phone || body.phone.replace(/[^0-9]/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid phone number is required.' });
  }
  if (!body.city || body.city.trim().length < 2) {
    return res.status(400).json({ error: 'City is required.' });
  }
  if (!body.whyJoin || body.whyJoin.trim().length < 15) {
    return res.status(400).json({ error: 'Please explain in at least 15 characters why you wish to join.' });
  }
  if (!body.agreedToTerms) {
    return res.status(400).json({ error: 'You must agree to the organizational terms and code of conduct.' });
  }
  if (!body.confirmedAccurate) {
    return res.status(400).json({ error: 'Please confirm that the submitted information is accurate.' });
  }

  // Prevent multiple application submissions for the same user identification (email or phone)
  const dupCheck = db.findDuplicateApplicationByIdentity(body.email, body.phone);
  if (dupCheck.duplicate) {
    const fieldLabel =
      dupCheck.matchedBy === 'both'
        ? 'email address and phone number'
        : dupCheck.matchedBy === 'email'
          ? 'email address'
          : 'phone number';
    const includeRef = dupCheck.matchedBy === 'both' && Boolean(dupCheck.referenceCode);
    return res.status(409).json({
      error: includeRef
        ? `An application with this ${fieldLabel} has already been submitted (Reference: ${dupCheck.referenceCode}). Please use Track Application (/track) to check your review status.`
        : `An application with this ${fieldLabel} has already been submitted. Please use Track Application (/track) with your reference code to check your review status.`,
      duplicate: true,
      matchedBy: dupCheck.matchedBy,
      ...(includeRef ? { referenceCode: dupCheck.referenceCode } : {})
    });
  }

  const application = db.createApplication({
    fullName: body.fullName.trim(),
    email: body.email.trim().toLowerCase(),
    phone: body.phone.trim(),
    dateOfBirth: body.dateOfBirth || '',
    gender: body.gender || 'Prefer not to say',
    city: body.city.trim(),
    address: body.address || '',
    educationLevel: body.educationLevel || '',
    profession: body.profession || '',
    skills: Array.isArray(body.skills) ? body.skills : (body.skills ? [body.skills] : []),
    previousVolunteerExperience: body.previousVolunteerExperience || '',
    whyJoin: body.whyJoin.trim(),
    interestAreas: Array.isArray(body.interestAreas) ? body.interestAreas : [],
    availableDays: Array.isArray(body.availableDays) ? body.availableDays : [],
    availableHours: body.availableHours || '',
    preferredRole: body.preferredRole || '',
    previousOrganization: body.previousOrganization || '',
    emergencyContactName: body.emergencyContactName || '',
    emergencyContactPhone: body.emergencyContactPhone || '',
    additionalMessage: body.additionalMessage || '',
    agreedToTerms: true,
    confirmedAccurate: true
  });

  db.logActivity({
    userId: 'public_applicant',
    userName: application.fullName,
    userRole: 'APPLICANT',
    action: 'APPLICATION_SUBMITTED',
    entityType: 'VolunteerApplication',
    entityId: application.id,
    details: `New volunteer application submitted by ${application.fullName} (${application.referenceCode}) from ${application.city}.`,
    ipAddress: req.ip || 'unknown'
  });

  notifyAdminsNewApplication({
    kind: 'volunteer',
    title: 'New Volunteer Application',
    body: `${application.fullName} (${application.city}) submitted application ${application.referenceCode}.`,
    adminTab: 'applications',
    applicationId: application.id,
    referenceCode: application.referenceCode,
    createdAt: application.createdAt
  });

  res.status(201).json({
    ok: true,
    referenceCode: application.referenceCode,
    applicationId: application.id,
    message: 'Your volunteer application has been successfully submitted!'
  });
});

// 3b. Public Official Membership Application Submission
app.post('/api/memberships/apply', publicIntakeLimiter, requireTurnstile('membership_application'), async (req, res) => {
  if (db.getSettings()?.membershipPortalEnabled === false) {
    return res.status(403).json({ error: 'The membership system is currently turned off.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  if (!body.fullName || String(body.fullName).trim().length < 2) {
    return res.status(400).json({ error: 'Full legal name is required (at least 2 characters).' });
  }
  if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.email))) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  if (!body.phone || String(body.phone).replace(/[^0-9]/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid phone or WhatsApp number is required.' });
  }
  if (!body.city || String(body.city).trim().length < 2) {
    return res.status(400).json({ error: 'City or district is required.' });
  }
  if (!body.institutionOrOrg || String(body.institutionOrOrg).trim().length < 2) {
    return res.status(400).json({ error: 'University, organization, or institution name is required.' });
  }
  if (!body.profession || String(body.profession).trim().length < 2) {
    return res.status(400).json({ error: 'Current profession or field of study is required.' });
  }
  if (!body.membershipTier || String(body.membershipTier).trim().length < 2) {
    return res.status(400).json({ error: 'Please select a membership category / tier.' });
  }
  if (!body.preferredCommittee || String(body.preferredCommittee).trim().length < 2) {
    return res.status(400).json({ error: 'Please select your preferred council wing or committee.' });
  }
  if (!body.whyJoin || String(body.whyJoin).trim().length < 20) {
    return res.status(400).json({ error: 'Please explain your statement of purpose in at least 20 characters.' });
  }
  if (!body.contributionPlan || String(body.contributionPlan).trim().length < 15) {
    return res.status(400).json({ error: 'Please describe how you plan to contribute in at least 15 characters.' });
  }
  if (!body.agreedToTerms) {
    return res.status(400).json({ error: 'You must agree to the NexGen Council Membership Charter & Code of Conduct.' });
  }
  if (!body.confirmedAccurate) {
    return res.status(400).json({ error: 'Please confirm that all submitted membership details are accurate.' });
  }

  const payCfg = db.getPaymentConfig();
  const paymentIdInput = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
  const paymentTidInput = typeof body.paymentTransactionId === 'string' ? body.paymentTransactionId.trim().slice(0, 100) : '';
  const paymentChannelInput = typeof body.paymentChannel === 'string' && body.paymentChannel.trim()
    ? body.paymentChannel.trim().slice(0, 120)
    : 'Easypaisa Merchant QR';
  const paymentProofInput =
    typeof body.paymentProofUrl === 'string' && body.paymentProofUrl.trim().startsWith('/uploads/payment-proof-')
      ? body.paymentProofUrl.trim().slice(0, 300)
      : '';
  const paymentNoteInput = typeof body.paymentNote === 'string' ? body.paymentNote.trim().slice(0, 500) : '';

  let existingPayment = paymentIdInput ? db.getPaymentById(paymentIdInput) : null;
  if (payCfg.membershipFeeEnabled) {
    const hasTid = paymentTidInput.length >= 5;
    const hasProof = paymentProofInput.length > 0;
    const isAlreadyVerifiedInvoice = existingPayment?.status === 'Verified';
    if (!hasTid && !hasProof && !isAlreadyVerifiedInvoice && !(existingPayment?.transactionId && existingPayment.transactionId.length >= 5)) {
      return res.status(400).json({
        error: `Please pay the PKR ${payCfg.membershipFeePkr.toLocaleString()} membership fee via QR and enter your Transaction ID (TID) or upload payment screenshot before submitting.`
      });
    }
    const effectiveTid = paymentTidInput || existingPayment?.transactionId || '';
    if (effectiveTid) {
      const tidUsed = db.isTidAlreadyConsumed(effectiveTid, existingPayment?.id);
      if (tidUsed.used) {
        return res.status(409).json({ error: tidUsed.reason || 'This Transaction ID has already been used.' });
      }
    }
  }

  const dupCheck = db.findDuplicateMembershipByIdentity(body.email, body.phone);
  if (dupCheck.duplicate) {
    const fieldLabel =
      dupCheck.matchedBy === 'both'
        ? 'email address and phone number'
        : dupCheck.matchedBy === 'email'
          ? 'email address'
          : 'phone number';
    const includeRef = dupCheck.matchedBy === 'both' && Boolean(dupCheck.referenceCode);
    return res.status(409).json({
      error: includeRef
        ? `A membership application or active member record with this ${fieldLabel} already exists (Reference: ${dupCheck.referenceCode}). Please use Track Application (/track) to check your membership review status.`
        : `A membership application or active member record with this ${fieldLabel} already exists. Please use Track Application (/track) with your reference code to check your membership review status.`,
      duplicate: true,
      matchedBy: dupCheck.matchedBy,
      ...(includeRef ? { referenceCode: dupCheck.referenceCode } : {})
    });
  }

  let application = db.createMembershipApplication({
    fullName: String(body.fullName).trim(),
    email: String(body.email).trim().toLowerCase(),
    phone: String(body.phone).trim(),
    cnicOrId: body.cnicOrId ? String(body.cnicOrId).trim() : '',
    dateOfBirth: body.dateOfBirth ? String(body.dateOfBirth).trim() : '',
    gender: body.gender ? String(body.gender).trim() : 'Prefer not to say',
    country: body.country ? String(body.country).trim() : 'Pakistan',
    city: String(body.city).trim(),
    address: body.address ? String(body.address).trim() : '',
    linkedinUrl: body.linkedinUrl ? String(body.linkedinUrl).trim() : '',
    educationLevel: body.educationLevel ? String(body.educationLevel).trim() : '',
    institutionOrOrg: String(body.institutionOrOrg).trim(),
    profession: String(body.profession).trim(),
    experienceLevel: body.experienceLevel ? String(body.experienceLevel).trim() : '1 - 3 Years',
    competencies: Array.isArray(body.competencies) ? body.competencies : [],
    leadershipTrackRecord: body.leadershipTrackRecord ? String(body.leadershipTrackRecord).trim() : '',
    membershipTier: String(body.membershipTier).trim(),
    preferredCommittee: String(body.preferredCommittee).trim(),
    whyJoin: String(body.whyJoin).trim(),
    contributionPlan: String(body.contributionPlan).trim(),
    soughtBenefits: Array.isArray(body.soughtBenefits) ? body.soughtBenefits : [],
    engagementMode: body.engagementMode ? String(body.engagementMode).trim() : 'Hybrid (In-Person & Virtual)',
    monthlyCommitment: body.monthlyCommitment ? String(body.monthlyCommitment).trim() : '5 - 10 hours/month',
    referralSource: body.referralSource ? String(body.referralSource).trim() : '',
    referredBy: body.referredBy ? String(body.referredBy).trim() : '',
    emergencyContactName: body.emergencyContactName ? String(body.emergencyContactName).trim() : '',
    emergencyContactPhone: body.emergencyContactPhone ? String(body.emergencyContactPhone).trim() : '',
    additionalMessage: body.additionalMessage ? String(body.additionalMessage).trim() : '',
    agreedToTerms: true,
    confirmedAccurate: true
  });

  let linkedPayment: PaymentRecord | null = null;
  if (payCfg.membershipFeeEnabled) {
    const effectiveTid = paymentTidInput || existingPayment?.transactionId || undefined;
    const effectiveProof = paymentProofInput || existingPayment?.proofImageUrl || undefined;
    if (existingPayment) {
      linkedPayment = db.updatePayment(existingPayment.id, {
        referenceId: application.id,
        referenceCode: application.referenceCode,
        payerName: application.fullName,
        payerEmail: application.email,
        payerPhone: application.phone,
        payerCity: application.city,
        purpose: `Official Membership Fee — ${application.membershipTier}`,
        channel: paymentChannelInput || existingPayment.channel,
        transactionId: effectiveTid,
        proofImageUrl: effectiveProof,
        payerNote: paymentNoteInput || existingPayment.payerNote,
        status: existingPayment.status === 'Verified' ? 'Verified' : 'Pending Verification'
      });
    } else {
      linkedPayment = db.createPayment({
        sourceType: 'membership',
        referenceId: application.id,
        referenceCode: application.referenceCode,
        payerName: application.fullName,
        payerEmail: application.email,
        payerPhone: application.phone,
        payerCity: application.city,
        purpose: `Official Membership Fee — ${application.membershipTier}`,
        amountPkr: payCfg.membershipFeePkr,
        channel: paymentChannelInput,
        transactionId: effectiveTid,
        proofImageUrl: effectiveProof,
        payerNote: paymentNoteInput || undefined,
        status: 'Pending Verification'
      });
    }

    if (linkedPayment && linkedPayment.status !== 'Verified' && linkedPayment.transactionId) {
      const recRes = db.reconcileTidForPayment(linkedPayment.id);
      if (recRes.payment) linkedPayment = recRes.payment;
    }

    if (linkedPayment) {
      application =
        db.updateMembershipApplication(application.id, {
          paymentId: linkedPayment.id,
          paymentInvoiceNumber: linkedPayment.invoiceNumber,
          paymentReceiptNumber: linkedPayment.receiptNumber,
          paymentAmountPkr: linkedPayment.amountPkr,
          paymentChannel: linkedPayment.channel,
          paymentTransactionId: linkedPayment.transactionId,
          paymentProofUrl: linkedPayment.proofImageUrl,
          paymentStatus: linkedPayment.status,
          paymentVerificationMethod: linkedPayment.verificationMethod,
          paymentVerifiedAt: linkedPayment.verifiedAt
        }) || application;

      if (linkedPayment.status === 'Verified' && !linkedPayment.receiptEmailSentAt) {
        dispatchPaymentReceiptEmail(linkedPayment).catch(() => {});
      }
    }
  }

  if (isValidEmailAddress(application.email)) {
    void (async () => {
      try {
        const settings = db.getSettings();
        const emailConfig = db.getEmailSenderConfig();
        const siteUrl = settings.siteUrl || 'https://nexgencouncil.bond';
        const tpl = buildMembershipApplicationReceivedEmail({
          memberName: application.fullName,
          referenceCode: application.referenceCode,
          membershipTier: application.membershipTier,
          committee: application.preferredCommittee,
          city: application.city,
          invoiceNumber: linkedPayment?.invoiceNumber,
          receiptNumber: linkedPayment?.receiptNumber,
          amountPkr: linkedPayment?.amountPkr,
          paymentChannel: linkedPayment?.channel,
          transactionId: linkedPayment?.transactionId,
          paymentStatus: linkedPayment?.status,
          merchantTillNumber: payCfg.merchantTillNumber,
          siteUrl
        });
        const result = await sendCouncilEmail({
          to: application.email,
          fromName: emailConfig.senderName || 'NexGen Council',
          fromEmail: 'admin@nexgencouncil.bond',
          replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
          subject: tpl.subject,
          html: tpl.html,
          message: tpl.message,
          buttons: tpl.buttons,
          logoUrl: emailConfig.logoUrl || '/logo.png',
          siteUrl
        });
        if (result.attemptedDispatch && result.resolvedMeta) {
          db.addEmailLog({
            resendId: result.data?.id,
            fromName: result.resolvedMeta.fromName,
            fromEmail: result.resolvedMeta.fromEmail,
            to: result.resolvedMeta.recipients,
            replyTo: result.resolvedMeta.replyTo,
            subject: result.resolvedMeta.subject,
            message: result.resolvedMeta.message,
            html: result.resolvedMeta.html,
            logoUrl: result.resolvedMeta.logoUrl,
            buttons: result.resolvedMeta.buttons,
            status: result.success ? 'Sent' : 'Failed',
            error: result.success ? undefined : result.error || 'Failed to send membership confirmation email.',
            sentByUserId: 'system_membership_intake',
            sentByName: 'Membership Secretariat System',
            sentAt: result.data?.sentAt
          });
        }
      } catch {}
    })();
  }

  db.logActivity({
    userId: 'public_applicant',
    userName: application.fullName,
    userRole: 'MEMBERSHIP_APPLICANT',
    action: 'MEMBERSHIP_APPLICATION_SUBMITTED',
    entityType: 'MembershipApplication',
    entityId: application.id,
    details: `New ${application.membershipTier} membership application submitted by ${application.fullName} (${application.referenceCode}) from ${application.city}.${linkedPayment ? ` Invoice ${linkedPayment.invoiceNumber} — ${linkedPayment.status} (PKR ${linkedPayment.amountPkr.toLocaleString()}).` : ''}`,
    ipAddress: req.ip || 'unknown'
  });

  notifyAdminsNewApplication({
    kind: 'membership',
    title: 'New Membership Application',
    body: `${application.fullName} (${application.city}) applied for ${application.membershipTier} (${application.referenceCode}).`,
    adminTab: 'memberships',
    applicationId: application.id,
    referenceCode: application.referenceCode,
    createdAt: application.createdAt
  });

  res.status(201).json({
    ok: true,
    referenceCode: application.referenceCode,
    applicationId: application.id,
    membershipTier: application.membershipTier,
    preferredCommittee: application.preferredCommittee,
    payment: linkedPayment
      ? {
          id: linkedPayment.id,
          invoiceNumber: linkedPayment.invoiceNumber,
          receiptNumber: linkedPayment.receiptNumber,
          amountPkr: linkedPayment.amountPkr,
          channel: linkedPayment.channel,
          transactionId: linkedPayment.transactionId,
          status: linkedPayment.status,
          verificationMethod: linkedPayment.verificationMethod,
          verifiedAt: linkedPayment.verifiedAt,
          createdAt: linkedPayment.createdAt
        }
      : null,
    message: 'Your official membership application has been submitted!'
  });
});

// Rate limiter & in-flight concurrency lock for public ID card upload/issuance
const publicIdCardRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const inFlightIdCardOps = new Set<string>();

function checkPublicIdCardRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = publicIdCardRateLimitMap.get(ip);
  if (!entry || entry.resetAt < now) {
    publicIdCardRateLimitMap.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count++;
  return true;
}

function saveIdCardRasterImage(
  photoDataUrl: string,
  canonicalCode: string
): { ok: true; photoUrl: string } | { ok: false; status: number; error: string } {
  const matches = photoDataUrl.match(
    /^data:image\/(png|jpeg|jpg|webp)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i
  );
  if (!matches) {
    return { ok: false, status: 400, error: 'Only PNG, JPG, and WEBP portrait photos are permitted.' };
  }
  const rawExt = matches[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const mimeType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const base64Data = matches[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length > 5 * 1024 * 1024) {
    return { ok: false, status: 413, error: 'Portrait image exceeds the 5MB maximum size limit.' };
  }
  if (!isImageBufferValid(buffer)) {
    return { ok: false, status: 400, error: 'Uploaded file signature does not match a valid PNG, JPG, or WEBP image.' };
  }

  const publicUploadsDir = path.join(process.cwd(), 'public', 'uploads');
  const persistentUploadsDir = path.join(process.cwd(), 'data', 'uploads');
  if (!fs.existsSync(publicUploadsDir)) fs.mkdirSync(publicUploadsDir, { recursive: true });
  if (!fs.existsSync(persistentUploadsDir)) fs.mkdirSync(persistentUploadsDir, { recursive: true });

  const safeCode = canonicalCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  const finalName = `idcard_${Date.now()}_${safeCode}.${ext}`;
  fs.writeFileSync(path.join(publicUploadsDir, finalName), buffer);
  try {
    fs.writeFileSync(path.join(persistentUploadsDir, finalName), buffer);
  } catch (err) {
    console.warn('[Storage] Could not write ID card photo to data/uploads:', err);
  }

  mongoSaveMedia(finalName, photoDataUrl, mimeType, buffer.length).catch(mErr => {
    console.warn('[MongoDB] Background ID card photo persistence notice:', mErr?.message);
  });

  return { ok: true, photoUrl: `/uploads/${finalName}` };
}

// Applicant & Credential public status lookup
app.get('/api/applications/verify/:refCode', verifyLookupLimiter, (req, res) => {
  const isStaff = Boolean(getSession(req));
  const maybeMaskPhone = (raw?: string) => (isStaff ? raw : maskPhoneNumber(raw));
  const refCode = req.params.refCode.trim();
  const { appItem, volMatch, memAppItem, memberMatch, canonicalCode } = db.resolveHolderByRefCode(refCode);
  const idRecord = db.getIdCardRecordByCode(refCode);

  const buildAppointmentSummary = (lookupCode: string, isApproved: boolean) => {
    if (!isApproved) return null;
    const apt = db.getAppointmentLetterByRefCode(lookupCode);
    if (!apt) return null;
    const effStatus = db.getEffectiveAppointmentStatus(apt);
    return {
      id: apt.id,
      letterNumber: apt.letterNumber,
      referenceCode: apt.referenceCode,
      appointeeName: apt.appointeeName,
      designation: apt.designation,
      department: apt.department,
      chapter: apt.chapter,
      appointmentType: apt.appointmentType,
      issueDate: apt.issuedAt,
      effectiveDate: apt.effectiveDate,
      expiryDate: apt.expiryDate,
      status: effStatus,
      issuingAuthority: apt.signatoryName,
      issuingAuthorityTitle: apt.signatoryTitle,
      verificationToken: effStatus !== 'REVOKED' ? apt.verificationToken : undefined,
      revocationReason: effStatus === 'REVOKED' ? apt.revocationReason : undefined
    };
  };

  if (appItem) {
    const resolvedAvatar =
      idRecord?.photoUrl ||
      volMatch?.idCardPhotoUrl ||
      appItem.idCardPhotoUrl ||
      volMatch?.avatar ||
      appItem.avatar;
    const isIssuedLocked = Boolean(
      idRecord ? idRecord.locked : volMatch?.idCardIssued || appItem.idCardIssued
    );
    const isPhotoLocked = Boolean(
      isIssuedLocked ||
        idRecord?.photoLocked ||
        volMatch?.idCardPhotoLocked ||
        appItem.idCardPhotoLocked
    );
    return res.json({
      id: appItem.id,
      referenceCode: appItem.referenceCode,
      fullName: volMatch?.fullName || appItem.fullName,
      city: idRecord?.city || volMatch?.city || appItem.city,
      phone: maybeMaskPhone(idRecord?.phone || volMatch?.phone || appItem.phone),
      status: appItem.status,
      volunteerStatus: volMatch?.status,
      submittedAt: appItem.createdAt,
      preferredRole: appItem.preferredRole,
      assignedRole: volMatch?.assignedRole || appItem.preferredRole,
      assignedProgram: volMatch?.assignedProgram,
      membershipTier: volMatch?.membershipTier,
      hoursContributed: volMatch?.hoursContributed ?? volMatch?.hoursLogged ?? 0,
      avatar: resolvedAvatar,
      idCardIssued: isIssuedLocked,
      idCardIssuedAt: idRecord?.issuedAt || volMatch?.idCardIssuedAt || appItem.idCardIssuedAt,
      idCardPhotoUrl: idRecord?.photoUrl || volMatch?.idCardPhotoUrl || appItem.idCardPhotoUrl || resolvedAvatar,
      idCardPhotoLocked: isPhotoLocked,
      appointmentLetter: buildAppointmentSummary(appItem.referenceCode, appItem.status === 'Approved')
    });
  }

  if (volMatch) {
    const volRecord = idRecord || db.getIdCardRecordByCode(canonicalCode);
    const resolvedAvatar = volRecord?.photoUrl || volMatch.idCardPhotoUrl || volMatch.avatar;
    const isIssuedLocked = Boolean(volRecord ? volRecord.locked : volMatch.idCardIssued);
    const isPhotoLocked = Boolean(isIssuedLocked || volRecord?.photoLocked || volMatch.idCardPhotoLocked);
    return res.json({
      id: volMatch.id,
      referenceCode: canonicalCode,
      fullName: volMatch.fullName,
      city: volRecord?.city || volMatch.city,
      phone: maybeMaskPhone(volRecord?.phone || volMatch.phone),
      status: 'Approved',
      volunteerStatus: volMatch.status,
      submittedAt: volMatch.joinedDate,
      preferredRole: volMatch.assignedRole,
      assignedRole: volMatch.assignedRole,
      assignedProgram: volMatch.assignedProgram,
      membershipTier: volMatch.membershipTier,
      hoursContributed: volMatch.hoursContributed ?? volMatch.hoursLogged ?? 0,
      avatar: resolvedAvatar,
      idCardIssued: isIssuedLocked,
      idCardIssuedAt: volRecord?.issuedAt || volMatch.idCardIssuedAt,
      idCardPhotoUrl: volRecord?.photoUrl || volMatch.idCardPhotoUrl || resolvedAvatar,
      idCardPhotoLocked: isPhotoLocked,
      appointmentLetter: buildAppointmentSummary(canonicalCode, true)
    });
  }

  const resolvePaymentSummary = (appRec: typeof memAppItem | null, refLookup?: string) => {
    const payRec =
      (appRec?.paymentId ? db.getPaymentById(appRec.paymentId) : null) ||
      (refLookup ? db.getPaymentByInvoiceOrRef(refLookup) : null);
    if (payRec) {
      return {
        invoiceNumber: payRec.invoiceNumber,
        receiptNumber: payRec.receiptNumber,
        referenceCode: payRec.referenceCode,
        amountPkr: payRec.amountPkr,
        channel: payRec.channel,
        transactionId: payRec.transactionId,
        status: payRec.status,
        verificationMethod: payRec.verificationMethod,
        verifiedAt: payRec.verifiedAt,
        createdAt: payRec.createdAt
      };
    }
    if (appRec?.paymentInvoiceNumber || appRec?.paymentStatus) {
      return {
        invoiceNumber: appRec.paymentInvoiceNumber,
        receiptNumber: appRec.paymentReceiptNumber,
        amountPkr: appRec.paymentAmountPkr,
        channel: appRec.paymentChannel,
        transactionId: appRec.paymentTransactionId,
        status: appRec.paymentStatus,
        verificationMethod: appRec.paymentVerificationMethod,
        verifiedAt: appRec.paymentVerifiedAt,
        createdAt: appRec.createdAt
      };
    }
    return null;
  };

  if (memAppItem) {
    const resolvedAvatar =
      idRecord?.photoUrl ||
      memberMatch?.idCardPhotoUrl ||
      memAppItem.idCardPhotoUrl ||
      memberMatch?.avatar ||
      memAppItem.avatar;
    const isIssuedLocked = Boolean(
      idRecord ? idRecord.locked : memberMatch?.idCardIssued || memAppItem.idCardIssued
    );
    const isPhotoLocked = Boolean(
      isIssuedLocked ||
        idRecord?.photoLocked ||
        memberMatch?.idCardPhotoLocked ||
        memAppItem.idCardPhotoLocked
    );
    return res.json({
      id: memAppItem.id,
      applicationType: 'membership',
      referenceCode: memAppItem.referenceCode,
      membershipNumber: memberMatch?.membershipNumber,
      fullName: memberMatch?.fullName || memAppItem.fullName,
      city: idRecord?.city || memberMatch?.city || memAppItem.city,
      phone: maybeMaskPhone(idRecord?.phone || memberMatch?.phone || memAppItem.phone),
      status: memAppItem.status,
      memberStatus: memberMatch?.status,
      submittedAt: memAppItem.createdAt,
      preferredRole: memberMatch?.committee || memAppItem.preferredCommittee,
      assignedRole: memberMatch?.committee || memAppItem.preferredCommittee,
      assignedProgram: memberMatch?.institutionOrOrg || memAppItem.institutionOrOrg,
      membershipTier: memberMatch?.membershipTier || memAppItem.membershipTier,
      hoursContributed: 0,
      avatar: resolvedAvatar,
      idCardIssued: isIssuedLocked,
      idCardIssuedAt: idRecord?.issuedAt || memberMatch?.idCardIssuedAt || memAppItem.idCardIssuedAt,
      idCardPhotoUrl: idRecord?.photoUrl || memberMatch?.idCardPhotoUrl || memAppItem.idCardPhotoUrl || resolvedAvatar,
      idCardPhotoLocked: isPhotoLocked,
      payment: resolvePaymentSummary(memAppItem, memAppItem.referenceCode),
      appointmentLetter: buildAppointmentSummary(memAppItem.referenceCode, memAppItem.status === 'Approved')
    });
  }

  if (memberMatch) {
    const mbrRecord = idRecord || db.getIdCardRecordByCode(canonicalCode);
    const resolvedAvatar = mbrRecord?.photoUrl || memberMatch.idCardPhotoUrl || memberMatch.avatar;
    const isIssuedLocked = Boolean(mbrRecord ? mbrRecord.locked : memberMatch.idCardIssued);
    const isPhotoLocked = Boolean(isIssuedLocked || mbrRecord?.photoLocked || memberMatch.idCardPhotoLocked);
    const linkedMemApp = memberMatch.applicationId ? db.getMembershipApplicationById(memberMatch.applicationId) : null;
    return res.json({
      id: memberMatch.id,
      applicationType: 'membership',
      referenceCode: canonicalCode,
      membershipNumber: memberMatch.membershipNumber,
      fullName: memberMatch.fullName,
      city: mbrRecord?.city || memberMatch.city,
      phone: maybeMaskPhone(mbrRecord?.phone || memberMatch.phone),
      status: 'Approved',
      memberStatus: memberMatch.status,
      submittedAt: memberMatch.joinedDate,
      preferredRole: memberMatch.committee,
      assignedRole: memberMatch.committee,
      assignedProgram: memberMatch.institutionOrOrg,
      membershipTier: memberMatch.membershipTier,
      hoursContributed: 0,
      avatar: resolvedAvatar,
      idCardIssued: isIssuedLocked,
      idCardIssuedAt: mbrRecord?.issuedAt || memberMatch.idCardIssuedAt,
      idCardPhotoUrl: mbrRecord?.photoUrl || memberMatch.idCardPhotoUrl || resolvedAvatar,
      idCardPhotoLocked: isPhotoLocked,
      payment: resolvePaymentSummary(linkedMemApp, memberMatch.referenceCode || canonicalCode),
      appointmentLetter: buildAppointmentSummary(canonicalCode, true)
    });
  }

  if (idRecord) {
    return res.json({
      id: idRecord.id,
      referenceCode: idRecord.referenceCode,
      fullName: idRecord.fullName,
      city: idRecord.city,
      phone: maybeMaskPhone(idRecord.phone),
      status: 'Approved',
      volunteerStatus: 'Active',
      submittedAt: idRecord.issuedAt,
      preferredRole: idRecord.assignedRole,
      assignedRole: idRecord.assignedRole,
      membershipTier: 'Active Volunteer Scholar',
      hoursContributed: 0,
      avatar: idRecord.photoUrl,
      idCardIssued: Boolean(idRecord.locked),
      idCardIssuedAt: idRecord.issuedAt,
      idCardPhotoUrl: idRecord.photoUrl,
      idCardPhotoLocked: Boolean(idRecord.photoLocked || idRecord.locked),
      appointmentLetter: buildAppointmentSummary(idRecord.referenceCode, true)
    });
  }

  // Fallback: Verify Invoice (INV-NG-...) or Official Paid Receipt (RCPT-NG-...)
  const payRec = db.getPaymentByInvoiceOrRef(canonicalCode) || db.getPaymentByInvoiceOrRef(refCode);
  if (payRec) {
    const linkedMemApp = payRec.referenceCode
      ? db.resolveHolderByRefCode(payRec.referenceCode).memAppItem
      : null;
    if (linkedMemApp) {
      return res.json({
        id: linkedMemApp.id,
        applicationType: 'membership',
        referenceCode: linkedMemApp.referenceCode,
        fullName: linkedMemApp.fullName,
        city: linkedMemApp.city,
        phone: maybeMaskPhone(linkedMemApp.phone),
        status: linkedMemApp.status,
        submittedAt: linkedMemApp.createdAt,
        preferredRole: linkedMemApp.preferredCommittee,
        assignedRole: linkedMemApp.preferredCommittee,
        assignedProgram: linkedMemApp.institutionOrOrg,
        membershipTier: linkedMemApp.membershipTier,
        hoursContributed: 0,
        avatar: linkedMemApp.idCardPhotoUrl || linkedMemApp.avatar,
        idCardIssued: Boolean(linkedMemApp.idCardIssued),
        idCardIssuedAt: linkedMemApp.idCardIssuedAt,
        idCardPhotoUrl: linkedMemApp.idCardPhotoUrl || linkedMemApp.avatar,
        idCardPhotoLocked: Boolean(linkedMemApp.idCardPhotoLocked || linkedMemApp.idCardIssued),
        payment: {
          invoiceNumber: payRec.invoiceNumber,
          receiptNumber: payRec.receiptNumber,
          referenceCode: payRec.referenceCode,
          amountPkr: payRec.amountPkr,
          channel: payRec.channel,
          transactionId: payRec.transactionId,
          status: payRec.status,
          verificationMethod: payRec.verificationMethod,
          verifiedAt: payRec.verifiedAt,
          createdAt: payRec.createdAt
        },
        appointmentLetter: buildAppointmentSummary(linkedMemApp.referenceCode, linkedMemApp.status === 'Approved')
      });
    }

    return res.json({
      id: payRec.id,
      applicationType: 'payment_receipt',
      referenceCode: payRec.receiptNumber || payRec.invoiceNumber,
      fullName: payRec.payerName,
      city: payRec.payerCity || 'Pakistan',
      phone: maybeMaskPhone(payRec.payerPhone),
      status: payRec.status === 'Verified' ? 'Approved' : payRec.status === 'Rejected' ? 'Rejected' : 'Pending',
      submittedAt: payRec.createdAt,
      preferredRole: payRec.purpose,
      membershipTier: payRec.purpose,
      payment: {
        invoiceNumber: payRec.invoiceNumber,
        receiptNumber: payRec.receiptNumber,
        referenceCode: payRec.referenceCode,
        amountPkr: payRec.amountPkr,
        channel: payRec.channel,
        transactionId: payRec.transactionId,
        status: payRec.status,
        verificationMethod: payRec.verificationMethod,
        verifiedAt: payRec.verifiedAt,
        createdAt: payRec.createdAt
      }
    });
  }

  // Fallback: Verify Event E-Certificate (NXG-CERT-...) or Event Delegate Pass (NXG-EVT-...)
  const eventCert = db.getEventCertificateByCode(refCode);
  if (eventCert) {
    const linkedReg = eventCert.registrationId
      ? db.getEventRegistrationById(eventCert.registrationId)
      : eventCert.registrationCode
      ? db.getEventRegistrationByCode(eventCert.registrationCode)
      : null;
    return res.json({
      id: eventCert.id,
      applicationType: 'event_certificate',
      referenceCode: eventCert.certificateCode,
      fullName: eventCert.recipientName,
      city: eventCert.city || eventCert.eventLocation || 'National Secretariat',
      status: eventCert.status === 'Active' ? 'Approved' : 'Rejected',
      submittedAt: eventCert.issuedAt,
      preferredRole: `${eventCert.certificateType} · ${eventCert.roleLabel}`,
      assignedRole: eventCert.roleLabel,
      assignedProgram: eventCert.eventTitle,
      eventCertificate: eventCert,
      eventRegistration: linkedReg || undefined
    });
  }

  const eventReg = db.getEventRegistrationByCode(refCode);
  if (eventReg) {
    const linkedCert =
      (eventReg.certificateId ? db.getEventCertificateById(eventReg.certificateId) : null) ||
      db.getEventCertificateByRegistrationId(eventReg.id);
    const linkedMtg = db.getMeetingLinkedToEvent(eventReg.eventId);
    return res.json({
      id: eventReg.id,
      applicationType: 'event_registration',
      referenceCode: eventReg.registrationCode,
      fullName: eventReg.fullName,
      city: eventReg.city || eventReg.eventLocation || 'National Secretariat',
      phone: maybeMaskPhone(eventReg.phone),
      status:
        eventReg.status === 'Cancelled'
          ? 'Rejected'
          : eventReg.status === 'Waitlisted'
          ? 'Under Review'
          : 'Approved',
      submittedAt: eventReg.createdAt,
      preferredRole: 'Event Delegate',
      assignedRole: `Event Delegate (${eventReg.status})`,
      assignedProgram: eventReg.eventTitle,
      eventCertificate: linkedCert || undefined,
      eventRegistration: eventReg,
      ...(linkedMtg && linkedMtg.status !== 'Ended' && linkedMtg.status !== 'Cancelled'
        ? {
            linkedMeeting: {
              meetingCode: linkedMtg.meetingCode,
              title: linkedMtg.title,
              scheduledStart: linkedMtg.scheduledStart,
              status: linkedMtg.status,
              minAttendanceMinutes: linkedMtg.minAttendanceMinutes ?? 5
            }
          }
        : {})
    });
  }

  // Fallback: Verify Official Letter of Recommendation (NXG-REC-...)
  const recLetter = db.getRecommendationLetterById(refCode);
  if (recLetter) {
    const effStatus = db.getEffectiveRecommendationStatus(recLetter);
    return res.json({
      id: recLetter.id,
      applicationType: 'recommendation_letter',
      referenceCode: recLetter.letterNumber,
      fullName: [recLetter.recipientTitle, recLetter.recipientName].filter(Boolean).join(' '),
      city: recLetter.location,
      status: effStatus === 'ACTIVE' ? 'Approved' : effStatus === 'EXPIRED' ? 'Under Review' : 'Rejected',
      submittedAt: recLetter.issuedAt,
      preferredRole: recLetter.organizationRole,
      assignedRole: recLetter.organizationRole,
      assignedProgram: recLetter.programOrPurpose,
      recommendationLetter: {
        ...recLetter,
        effectiveStatus: effStatus,
        verificationToken: effStatus !== 'REVOKED' ? recLetter.verificationToken : undefined
      }
    });
  }

  // Fallback: Verify Designation & Leadership Application (NGX-YYYY-XXXX) — strictly non-PII
  const designationApp = db.getDesignationApplicationByRefCode(refCode);
  if (designationApp) {
    const statusMap: Record<string, string> = {
      pending: 'Pending',
      under_review: 'Under Review',
      shortlisted: 'Shortlisted',
      approved: 'Approved',
      rejected: 'Rejected'
    };
    return res.json({
      applicationType: 'designation',
      referenceCode: designationApp.referenceCode,
      fullName: `${designationApp.designation} Application`,
      city: designationApp.city,
      status: statusMap[designationApp.status] || 'Pending',
      rawStatus: designationApp.status,
      submittedAt: designationApp.createdAt,
      updatedAt: designationApp.updatedAt,
      designation: designationApp.designation,
      track: designationApp.track,
      preferredRole: designationApp.designation,
      assignedRole: designationApp.designation
    });
  }

  return res.status(404).json({ error: 'Application or credential reference code not found.' });
});

// Public Single-Portrait Upload Lock (restricts user to exactly 1 uploaded photo)
app.post('/api/applications/verify/:refCode/upload-photo', async (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkPublicIdCardRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
  }

  const refCode = req.params.refCode.trim();
  const { photoDataUrl } = req.body || {};

  const eligibility = db.canUploadMemberIdPhoto(refCode);
  if (!eligibility.allowed) {
    if (eligibility.reason === 'not_found') {
      return res.status(404).json({ error: 'Application or credential reference code not found.' });
    }
    if (eligibility.reason === 'not_approved') {
      return res.status(403).json({ error: 'Portrait upload is only available for Approved applications.' });
    }
    if (eligibility.reason === 'already_issued') {
      return res.status(409).json({
        error: 'Your Official Member ID Card has already been issued. Photo uploads are locked.',
        idCardIssued: true,
        photoLocked: true,
        photoUrl: eligibility.existingPhotoUrl
      });
    }
    if (eligibility.reason === 'photo_already_uploaded') {
      return res.status(409).json({
        error: 'Only one portrait photo upload is permitted per member. Your uploaded portrait is already locked.',
        photoLocked: true,
        photoUrl: eligibility.existingPhotoUrl
      });
    }
  }

  if (!photoDataUrl || typeof photoDataUrl !== 'string' || !photoDataUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Please select a valid PNG, JPG, or WEBP portrait image.' });
  }

  const lockKey = `photo:${(eligibility.canonicalCode || refCode).toUpperCase()}`;
  if (inFlightIdCardOps.has(lockKey)) {
    return res.status(409).json({ error: 'Your portrait upload is already being processed. Please wait.' });
  }
  inFlightIdCardOps.add(lockKey);

  try {
    const saved = saveIdCardRasterImage(photoDataUrl, eligibility.canonicalCode || refCode);
    if ('error' in saved) {
      return res.status(saved.status).json({ error: saved.error });
    }

    const result = db.lockMemberIdCardPhoto({ refCode, photoUrl: saved.photoUrl });
    if (!result.ok) {
      return res.status(409).json({
        error: 'Only one portrait photo upload is permitted per member.',
        photoLocked: true,
        photoUrl: result.photoUrl
      });
    }

    db.logActivity({
      userId: 'public_member',
      userName: eligibility.canonicalCode || refCode,
      userRole: 'MEMBER',
      action: 'ID_CARD_PHOTO_UPLOADED',
      entityType: 'IdCardPhoto',
      entityId: eligibility.canonicalCode || refCode,
      details: `Single ID card portrait uploaded and locked for ${eligibility.canonicalCode || refCode}: ${saved.photoUrl}.`,
      ipAddress: clientIp
    });

    return res.json({
      ok: true,
      photoLocked: true,
      photoUrl: saved.photoUrl
    });
  } catch (err) {
    console.error('Error locking single portrait upload:', err);
    return res.status(500).json({ error: 'Failed to save uploaded portrait photograph.' });
  } finally {
    inFlightIdCardOps.delete(lockKey);
  }
});

// Public One-Time ID Card Issuance (saves uploaded portrait & locks record in official registry)
app.post('/api/applications/verify/:refCode/issue-id-card', async (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkPublicIdCardRateLimit(clientIp)) {
    return res.status(429).json({ error: 'Too many ID card requests. Please wait a few minutes and try again.' });
  }

  const refCode = req.params.refCode.trim();
  const { photoDataUrl, city, phone, format } = req.body || {};

  const eligibility = db.canIssueMemberIdCard(refCode, typeof phone === 'string' ? phone : undefined);
  if (!eligibility.allowed) {
    if (eligibility.reason === 'not_found') {
      return res.status(404).json({ error: 'Application or credential reference code not found.' });
    }
    if (eligibility.reason === 'not_approved') {
      return res.status(403).json({ error: 'Official ID Card issuance is only available for Approved applications.' });
    }
    if (eligibility.reason === 'already_issued') {
      return res.status(409).json({
        error: 'An Official NexGen Member ID Card has already been submitted and issued for this identification. Multiple submissions are not permitted.',
        idCardIssued: true,
        photoLocked: true,
        issuedAt: eligibility.existingRecord?.issuedAt,
        photoUrl: eligibility.existingRecord?.photoUrl
      });
    }
  }

  const lockKey = `issue:${(eligibility.canonicalCode || refCode).toUpperCase()}`;
  if (inFlightIdCardOps.has(lockKey)) {
    return res.status(409).json({ error: 'Your ID card submission is already being recorded. Please wait.' });
  }
  inFlightIdCardOps.add(lockKey);

  try {
    let savedPhotoUrl = '';

    // If user already uploaded and locked their single image, strictly reuse that locked photo
    if (eligibility.isPhotoLocked && eligibility.lockedPhotoUrl) {
      savedPhotoUrl = eligibility.lockedPhotoUrl;
    } else {
      if (!photoDataUrl || typeof photoDataUrl !== 'string') {
        return res.status(400).json({ error: 'A portrait photograph is required before issuing your Official ID Card.' });
      }
      if (photoDataUrl.startsWith('data:image/')) {
        const saved = saveIdCardRasterImage(photoDataUrl, eligibility.canonicalCode || refCode);
        if ('error' in saved) {
          return res.status(saved.status).json({ error: saved.error });
        }
        savedPhotoUrl = saved.photoUrl;
      } else if (
        photoDataUrl.startsWith('/uploads/') &&
        eligibility.existingRecord?.photoUrl === photoDataUrl
      ) {
        savedPhotoUrl = photoDataUrl;
      } else {
        return res.status(400).json({ error: 'Please upload a valid portrait photo file (PNG, JPG, or WEBP).' });
      }
    }

    const cleanPhoneInput = typeof phone === 'string' && !phone.includes('•') ? phone.slice(0, 40) : undefined;
    const allowedFormat = ['pdf', 'dual', 'front', 'print'].includes(format) ? format : 'pdf';
    const result = db.issueMemberIdCard({
      refCode,
      photoUrl: savedPhotoUrl,
      city: typeof city === 'string' ? city.slice(0, 120) : undefined,
      phone: cleanPhoneInput,
      format: allowedFormat
    });

    if (!result.ok || !result.record) {
      if (result.reason === 'already_issued') {
        return res.status(409).json({
          error: 'An Official ID Card has already been issued for this user identification.',
          idCardIssued: true,
          photoLocked: true
        });
      }
      return res.status(400).json({ error: 'Unable to complete ID card issuance.' });
    }

    db.logActivity({
      userId: 'public_member',
      userName: result.record.fullName,
      userRole: 'MEMBER',
      action: 'ID_CARD_ISSUED_PUBLIC',
      entityType: 'IdCardRecord',
      entityId: result.record.id,
      details: `Official Member ID Card issued once for ${result.record.fullName} (${result.record.referenceCode}) via ${allowedFormat.toUpperCase()} with saved portrait ${savedPhotoUrl}.`,
      ipAddress: clientIp
    });

    return res.json({
      ok: true,
      idCardIssued: true,
      photoLocked: true,
      issuedAt: result.record.issuedAt,
      photoUrl: result.record.photoUrl,
      record: result.record
    });
  } catch (err) {
    console.error('Error processing ID card issuance:', err);
    return res.status(500).json({ error: 'Failed to process ID card issuance.' });
  } finally {
    inFlightIdCardOps.delete(lockKey);
  }
});

// Admin Official ID Card Registry Endpoints
app.get('/api/id-card-records', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const { search } = req.query as Record<string, string>;
  res.json(db.getIdCardRecords(search));
});

app.get('/api/id-card-records/export/csv', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const records = db.getIdCardRecords();
  const headers = [
    'Reference Code',
    'Full Name',
    'Email',
    'Phone',
    'City',
    'Assigned Role',
    'Membership Tier',
    'Issued At',
    'Format',
    'Downloads',
    'Claim Lock',
    'Photo URL'
  ];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = records.map(r => [
    esc(r.referenceCode),
    esc(r.fullName),
    esc(r.email || ''),
    esc(r.phone),
    esc(r.city),
    esc(r.assignedRole),
    esc(r.membershipTier || ''),
    esc(r.issuedAt),
    esc((r.issuedFormat || 'pdf').toUpperCase()),
    esc(r.downloadCount),
    esc(r.locked ? 'Locked (Issued)' : 'Unlocked for Re-issue'),
    esc(r.photoUrl)
  ]);
  const csv = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexgen-official-id-card-records.csv"');
  res.send(csv);
});

app.post('/api/id-card-records/:id/reset-lock', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const user = (req as any).user;
  const updated = db.resetIdCardLock(req.params.id, user.name || 'Admin');
  if (!updated) {
    return res.status(404).json({ error: 'ID Card record not found.' });
  }
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'ID_CARD_REISSUE_UNLOCKED',
    entityType: 'IdCardRecord',
    entityId: updated.id,
    details: `Secretariat unlocked one-time ID Card re-issuance for ${updated.fullName} (${updated.referenceCode}).`,
    ipAddress: getClientIp(req)
  });
  res.json(updated);
});

app.delete('/api/id-card-records/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const existing = db.getIdCardRecordById(req.params.id);
  const ok = db.deleteIdCardRecord(req.params.id);
  if (!ok) {
    return res.status(404).json({ error: 'ID Card record not found.' });
  }
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'ID_CARD_RECORD_DELETED',
    entityType: 'IdCardRecord',
    entityId: req.params.id,
    details: `Deleted official ID Card record for ${existing?.fullName || req.params.id} (${existing?.referenceCode || ''}).`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// ----------------------------------------------------
// OFFICIAL APPOINTMENT LETTERS, SIGNATORIES & PUBLIC VERIFICATION
// ----------------------------------------------------

function isImageBufferValid(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 12) return false;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isGif =
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38;
  const isWebp =
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50;
  return isPng || isJpg || isGif || isWebp;
}

app.get(
  '/api/admin/signatories',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const activeOnly = req.query.activeOnly === 'true';
    const forIssuance = req.query.forIssuance === 'true';
    const list = db.getSignatories({
      activeOnly,
      userRole: forIssuance ? user.role : undefined
    });
    res.json(list);
  }
);

app.post(
  '/api/admin/signatories',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const { name, title, roleType, department, active, isDefault, allowedRoles, signatureAssetFilename, stampAssetFilename } =
      req.body || {};

    if (!name || typeof name !== 'string' || !name.trim() || !title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Signatory name and official title are required.' });
    }

    const created = db.createSignatory(
      {
        name: name.trim(),
        title: title.trim(),
        roleType,
        department,
        active: typeof active === 'boolean' ? active : true,
        isDefault: Boolean(isDefault),
        allowedRoles,
        signatureAssetFilename,
        stampAssetFilename
      },
      user.name
    );

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'SIGNATORY_CREATED',
      entityType: 'SignatoryProfile',
      entityId: created.id,
      details: `Added authorized signatory ${created.name} (${created.title}).`,
      ipAddress: getClientIp(req)
    });

    res.status(201).json(created);
  }
);

app.put(
  '/api/admin/signatories/:id',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const updated = db.updateSignatory(req.params.id, req.body || {}, user.name);
    if (!updated) {
      return res.status(404).json({ error: 'Signatory profile not found.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'SIGNATORY_UPDATED',
      entityType: 'SignatoryProfile',
      entityId: updated.id,
      details: `Updated signatory configuration for ${updated.name} (${updated.title}).`,
      ipAddress: getClientIp(req)
    });

    res.json(updated);
  }
);

app.delete(
  '/api/admin/signatories/:id',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const target = db.getSignatoryById(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Signatory profile not found.' });
    }
    const ok = db.deleteSignatory(req.params.id);
    if (!ok) {
      return res.status(400).json({ error: 'Cannot delete the last remaining signatory profile.' });
    }

    for (const assetName of [target.signatureAssetFilename, target.stampAssetFilename]) {
      if (!assetName) continue;
      try {
        fs.unlinkSync(path.join(process.cwd(), 'data', 'protected_assets', path.basename(assetName)));
      } catch {}
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'SIGNATORY_DELETED',
      entityType: 'SignatoryProfile',
      entityId: req.params.id,
      details: `Removed signatory profile ${target.name} (${target.title}).`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true });
  }
);

app.post(
  '/api/admin/appointment-letters/upload-asset',
  requireAuth(['ADMIN']),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const { dataUrl, kind, signatoryId } = req.body || {};

    if (!['signature', 'stamp'].includes(kind)) {
      return res.status(400).json({ error: 'Asset kind must be either "signature" or "stamp".' });
    }
    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'PNG image dataUrl is required.' });
    }

    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are allowed for signatures and stamps.' });
    }

    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'Asset exceeds maximum 2MB file size limit.' });
    }
    if (!isImageBufferValid(buffer)) {
      return res.status(400).json({ error: 'Invalid image file header. Please upload a genuine PNG, JPEG, or WebP image.' });
    }

    const protectedDir = path.join(process.cwd(), 'data', 'protected_assets');
    if (!fs.existsSync(protectedDir)) {
      fs.mkdirSync(protectedDir, { recursive: true });
    }

    const filename = `sigasset_${kind}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.png`;
    fs.writeFileSync(path.join(protectedDir, filename), buffer);

    mongoSaveMedia(filename, dataUrl, 'image/png', buffer.length).catch(err => {
      console.warn('[Storage] Background protected asset Mongo sync notice:', err?.message);
    });

    let updatedSignatory = null;
    if (signatoryId && typeof signatoryId === 'string') {
      const prev = db.getSignatoryById(signatoryId);
      const oldName = kind === 'signature' ? prev?.signatureAssetFilename : prev?.stampAssetFilename;

      updatedSignatory = db.updateSignatory(
        signatoryId,
        kind === 'signature'
          ? { signatureAssetFilename: filename }
          : { stampAssetFilename: filename },
        user.name
      );

      // Only delete the previous file after the new one is saved successfully
      if (updatedSignatory && oldName && oldName !== filename) {
        try {
          fs.unlinkSync(path.join(protectedDir, path.basename(oldName)));
        } catch {}
      }
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'SIGNATORY_ASSET_UPLOADED',
      entityType: 'SignatoryAsset',
      entityId: updatedSignatory?.id || filename,
      details: `Uploaded protected ${kind} PNG asset (${filename})${updatedSignatory ? ` for signatory ${updatedSignatory.name}` : ''}.`,
      ipAddress: getClientIp(req)
    });

    res.json({
      ok: true,
      filename,
      kind,
      signatory: updatedSignatory
    });
  }
);

app.get(
  '/api/admin/signatories/:id/asset/:kind',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  async (req, res) => {
    const { id, kind } = req.params;
    if (!['signature', 'stamp'].includes(kind)) {
      return res.status(400).json({ error: 'Invalid asset type.' });
    }
    const sig = db.getSignatoryById(id);
    if (!sig) {
      return res.status(404).json({ error: 'Signatory not found.' });
    }
    const filename = kind === 'signature' ? sig.signatureAssetFilename : sig.stampAssetFilename;
    if (!filename) {
      return res.status(404).json({ error: 'Asset not uploaded yet.' });
    }

    const safeName = path.basename(filename);
    const protectedPath = path.join(process.cwd(), 'data', 'protected_assets', safeName);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Content-Type', 'image/png');

    if (fs.existsSync(protectedPath)) {
      return res.sendFile(protectedPath);
    }

    const mediaDoc = await mongoGetMedia(safeName);
    if (mediaDoc?.dataUrl) {
      const m = mediaDoc.dataUrl.match(/^data:image\/png(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i);
      if (m) {
        const buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64');
        try {
          fs.mkdirSync(path.dirname(protectedPath), { recursive: true });
          fs.writeFileSync(protectedPath, buf);
        } catch {}
        return res.send(buf);
      }
    }

    return res.status(404).json({ error: 'Protected PNG asset file not found.' });
  }
);

app.delete(
  '/api/admin/signatories/:id/asset/:kind',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const { id, kind } = req.params;
    if (!['signature', 'stamp'].includes(kind)) {
      return res.status(400).json({ error: 'Invalid asset type.' });
    }
    const sig = db.getSignatoryById(id);
    if (!sig) {
      return res.status(404).json({ error: 'Signatory not found.' });
    }

    const filename = kind === 'signature' ? sig.signatureAssetFilename : sig.stampAssetFilename;
    if (filename) {
      const protectedPath = path.join(process.cwd(), 'data', 'protected_assets', path.basename(filename));
      try {
        if (fs.existsSync(protectedPath)) fs.unlinkSync(protectedPath);
      } catch {}
    }

    const patch: any = {};
    if (kind === 'signature') {
      patch.signatureAssetFilename = undefined;
      patch.hasSignatureImage = false;
    } else {
      patch.stampAssetFilename = undefined;
      patch.hasStampImage = false;
    }

    const updated = db.updateSignatory(id, patch, user.name);
    res.json({ ok: true, signatory: updated });
  }
);

app.get(
  '/api/admin/appointment-letters/eligible',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    res.json(db.getEligibleApprovedApplications());
  }
);

app.get(
  '/api/admin/appointment-letters',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    const { search, status, fromDate, toDate } = req.query as Record<string, string>;
    res.json(
      db.getAppointmentLetters({
        search,
        status,
        fromDate,
        toDate
      })
    );
  }
);

app.get(
  '/api/admin/appointment-letters/:id',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    const letter = db.getAppointmentLetterById(req.params.id);
    if (!letter) return res.status(404).json({ error: 'Appointment letter not found.' });
    res.json(letter);
  }
);

app.post(
  '/api/admin/appointment-letters',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body || {};

    if (!body.referenceCode && !body.applicationId && !body.volunteerId) {
      return res.status(400).json({ error: 'Approved application referenceCode or applicationId is required.' });
    }
    if (!body.designation || !String(body.designation).trim()) {
      return res.status(400).json({ error: 'Official designation is required.' });
    }
    if (!body.department || !String(body.department).trim()) {
      return res.status(400).json({ error: 'Department / division is required.' });
    }

    const result = db.createAppointmentLetter({
      ...body,
      issuer: {
        userId: user.userId,
        name: user.name,
        role: user.role
      }
    });

    if (!('letter' in result)) {
      return res.status(result.status).json({ error: result.error });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'APPOINTMENT_LETTER_ISSUED',
      entityType: 'AppointmentLetter',
      entityId: result.letter.id,
      details: `Issued official appointment letter ${result.letter.letterNumber} to ${result.letter.appointeeName} (${result.letter.designation}, ${result.letter.department}) signed by ${result.letter.signatoryName}.`,
      ipAddress: getClientIp(req)
    });

    res.status(201).json(result.letter);
  }
);

app.post(
  '/api/admin/appointment-letters/batch-issue',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body || {};
    const applicationIds = Array.isArray(body.applicationIds) ? body.applicationIds : [];
    if (applicationIds.length === 0) {
      return res.status(400).json({ error: 'Please select at least one applicant for batch issuance.' });
    }

    const defaultDesignation = String(body.designation || 'Council Youth Ambassador & Volunteer Scholar').trim();
    const defaultDepartment = String(body.department || 'Community Leadership & Outreach').trim();
    const defaultChapter = String(body.chapter || 'Sialkot').trim();
    const defaultAppointmentType = body.appointmentType || 'Volunteer';
    const defaultMembershipTier = String(body.membershipTier || 'Active Volunteer Scholar').trim();
    const defaultTenure = String(body.tenure || '12 Months (Renewable)').trim();
    const defaultRenewalEligibility = String(body.renewalEligibility || 'Eligible for renewal upon annual performance review').trim();
    const defaultReportingAuthority = String(body.reportingAuthority || 'Director of Operations & Council Secretariat').trim();

    const results: { success: boolean; referenceCode?: string; name?: string; letterNumber?: string; error?: string }[] = [];

    for (const appId of applicationIds) {
      const app = db.getApplicationById(appId);
      if (!app || app.status !== 'Approved') {
        results.push({ success: false, error: `Application ID ${appId} not found or not approved.` });
        continue;
      }
      const existingLetter = db.getAppointmentLetterByRefCode(app.referenceCode);
      if (existingLetter && db.getEffectiveAppointmentStatus(existingLetter) === 'ACTIVE') {
        results.push({
          success: false,
          referenceCode: app.referenceCode,
          name: app.fullName,
          error: `Skipped: Active letter ${existingLetter.letterNumber} already exists for ${app.fullName} (${app.referenceCode}).`
        });
        continue;
      }

      const createRes = db.createAppointmentLetter({
        applicationId: app.id,
        referenceCode: app.referenceCode,
        appointeeName: app.fullName,
        appointeeEmail: app.email,
        appointeePhone: app.phone,
        appointeePhotoUrl: app.idCardPhotoUrl || app.avatar,
        chapter: app.city || defaultChapter,
        designation: defaultDesignation,
        department: defaultDepartment,
        appointmentType: defaultAppointmentType,
        membershipTier: defaultMembershipTier,
        effectiveDate: new Date().toISOString().split('T')[0],
        tenure: defaultTenure,
        renewalEligibility: defaultRenewalEligibility,
        reportingAuthority: defaultReportingAuthority,
        issuer: { userId: user.userId, name: user.name, role: user.role }
      });

      if (!('letter' in createRes)) {
        results.push({ success: false, referenceCode: app.referenceCode, name: app.fullName, error: createRes.error });
        continue;
      }

      const letter = createRes.letter;
      results.push({ success: true, referenceCode: app.referenceCode, name: app.fullName, letterNumber: letter.letterNumber });

      if (app.email && isValidEmailAddress(app.email)) {
        try {
          const settings = db.getSettings();
          const emailConfig = db.getEmailSenderConfig();
          const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';
          const template = buildAppointmentLetterEmail({
            appointeeName: letter.appointeeName,
            designation: letter.designation,
            department: letter.department,
            chapter: letter.chapter,
            letterNumber: letter.letterNumber,
            referenceCode: letter.referenceCode,
            effectiveDate: letter.effectiveDate,
            verificationToken: letter.verificationToken,
            letterId: letter.id,
            siteUrl
          });
          await sendCouncilEmail({
            to: app.email,
            subject: template.subject,
            html: template.html,
            message: template.message,
            buttons: template.buttons,
            fromName: emailConfig.senderName || 'NexGen Council',
            fromEmail: 'admin@nexgencouncil.bond',
            replyTo: emailConfig.replyTo,
            logoUrl: emailConfig.logoUrl,
            siteUrl
          });
          db.markAppointmentEmailSent(letter.id);
        } catch {}
      }
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'BATCH_APPOINTMENT_LETTERS_ISSUED',
      entityType: 'AppointmentLetter',
      details: `Executed batch issuance for ${applicationIds.length} applicants. Results: ${results.filter(r => r.success).length} successful, ${results.filter(r => !r.success).length} skipped/failed.`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true, results });
  }
);

app.patch(
  '/api/admin/appointment-letters/:id',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const result = db.updateAppointmentLetter(req.params.id, req.body || {}, user.role);
    if (!('letter' in result)) {
      return res.status(result.status).json({ error: result.error });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'APPOINTMENT_LETTER_UPDATED',
      entityType: 'AppointmentLetter',
      entityId: result.letter.id,
      details: `Updated appointment letter ${result.letter.letterNumber} for ${result.letter.appointeeName}.`,
      ipAddress: getClientIp(req)
    });

    res.json(result.letter);
  }
);

app.patch(
  '/api/admin/appointment-letters/:id/status',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const { status, reason } = req.body || {};
    if (status !== 'Active' && status !== 'Revoked') {
      return res.status(400).json({ error: 'Status must be "Active" or "Revoked".' });
    }

    const updated = db.updateAppointmentLetterStatus(
      req.params.id,
      status,
      { userId: user.userId, name: user.name },
      typeof reason === 'string' ? reason : undefined
    );
    if (!updated) {
      return res.status(404).json({ error: 'Appointment letter not found.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: status === 'Revoked' ? 'APPOINTMENT_LETTER_REVOKED' : 'APPOINTMENT_LETTER_REISSUED',
      entityType: 'AppointmentLetter',
      entityId: updated.id,
      details:
        status === 'Revoked'
          ? `Revoked appointment letter ${updated.letterNumber} (${updated.appointeeName}). Reason: ${updated.revocationReason}`
          : `Reissued / reactivated appointment letter ${updated.letterNumber} (${updated.appointeeName}).`,
      ipAddress: getClientIp(req)
    });

    res.json(updated);
  }
);

app.delete(
  '/api/admin/appointment-letters/:id',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const letter = db.getAppointmentLetterById(req.params.id);
    if (!letter) {
      return res.status(404).json({ error: 'Appointment letter not found.' });
    }

    if (typeof (db as any).deleteAppointmentLetter !== 'function') {
      return res.status(501).json({
        error: 'db.deleteAppointmentLetter(id) is not implemented yet in server/db.ts.'
      });
    }

    const ok = (db as any).deleteAppointmentLetter(req.params.id);
    if (!ok) {
      return res.status(500).json({ error: 'Could not delete appointment letter.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'APPOINTMENT_LETTER_DELETED',
      entityType: 'AppointmentLetter',
      entityId: req.params.id,
      details: `Permanently deleted appointment letter ${letter.letterNumber} (${letter.appointeeName}, ${letter.referenceCode}).`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true });
  }
);

app.post(
  '/api/admin/appointment-letters/:id/notify',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const letter = db.getAppointmentLetterById(req.params.id);
    if (!letter) {
      return res.status(404).json({ error: 'Appointment letter not found.' });
    }
    if (db.getEffectiveAppointmentStatus(letter) === 'REVOKED') {
      return res.status(403).json({ error: 'Cannot email notification for a revoked appointment letter.' });
    }
    const targetEmail = (req.body?.email || letter.appointeeEmail || '').trim().toLowerCase();
    if (!targetEmail || !isValidEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Appointee does not have a valid registered email address.' });
    }

    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();
    const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';

    const template = buildAppointmentLetterEmail({
      appointeeName: letter.appointeeName,
      designation: letter.designation,
      department: letter.department,
      chapter: letter.chapter,
      letterNumber: letter.letterNumber,
      referenceCode: letter.referenceCode,
      effectiveDate: letter.effectiveDate,
      verificationToken: letter.verificationToken,
      letterId: letter.id,
      siteUrl
    });

    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const result = await sendCouncilEmail({
      to: targetEmail,
      subject: template.subject,
      html: template.html,
      message: template.message,
      buttons: template.buttons,
      fromName: senderName,
      fromEmail: senderEmail,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      siteUrl
    });

    db.addEmailLog({
      resendId: result.data?.id,
      fromName: senderName,
      fromEmail: senderEmail,
      to: [targetEmail],
      cc: [],
      bcc: [],
      subject: template.subject,
      message: template.message,
      html: template.html,
      buttons: template.buttons,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      status: result.success ? 'Sent' : 'Failed',
      error: result.error,
      sentByUserId: user.userId,
      sentByName: user.name
    });

    if (!result.success) {
      return res.status(result.statusCode || 500).json({
        error: result.error || 'Failed to dispatch appointment email.'
      });
    }

    const updated = db.markAppointmentEmailSent(letter.id) || letter;
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'APPOINTMENT_LETTER_EMAILED',
      entityType: 'AppointmentLetter',
      entityId: letter.id,
      details: `Dispatched official appointment email (${letter.letterNumber}) to ${targetEmail}.`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true, letter: updated, emailId: result.data?.id });
  }
);

app.get('/api/appointment-letters/verify/:token', appointmentVerifyLimiter, (req, res) => {
  const token = (req.params.token || '').trim();
  const letter = db.getAppointmentLetterByToken(token);

  if (!letter) {
    return res.status(404).json({
      found: false,
      effectiveStatus: 'NOT FOUND',
      organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
      documentType: 'Official Letter of Appointment'
    });
  }

  const effectiveStatus = db.getEffectiveAppointmentStatus(letter);
  return res.json({
    found: true,
    effectiveStatus,
    organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
    documentType: 'Official Letter of Appointment',
    letterId: letter.id,
    letterNumber: letter.letterNumber,
    referenceCode: letter.referenceCode,
    appointeeName: letter.appointeeName,
    designation: letter.designation,
    department: letter.department,
    chapter: letter.chapter,
    appointmentType: letter.appointmentType,
    membershipTier: letter.membershipTier,
    issueDate: letter.issuedAt,
    effectiveDate: letter.effectiveDate,
    expiryDate: letter.expiryDate,
    tenure: letter.tenure,
    issuingAuthority: letter.signatoryName,
    issuingAuthorityTitle: letter.signatoryTitle,
    revokedAt: effectiveStatus === 'REVOKED' ? letter.revokedAt : undefined,
    revocationReason: effectiveStatus === 'REVOKED' ? letter.revocationReason : undefined,
    verificationToken: effectiveStatus !== 'REVOKED' ? letter.verificationToken : undefined
  });
});

app.get('/api/appointment-letters/:id/pdf', async (req, res) => {
  const letter = db.getAppointmentLetterById(req.params.id);
  if (!letter) {
    return res.status(404).json({ error: 'Appointment letter not found.' });
  }

  const session = getSession(req);
  const roleNorm = normalizeRole(session?.role);
  const isAdminViewer = Boolean(
    session && ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER'].includes(roleNorm)
  );

  const providedToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  let tokenMatches = false;
  if (providedToken && letter.verificationToken) {
    const a = Buffer.from(providedToken, 'utf8');
    const b = Buffer.from(letter.verificationToken, 'utf8');
    tokenMatches = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!isAdminViewer && !tokenMatches) {
    return res.status(401).json({ error: 'Verification token or administrative session required to download PDF.' });
  }

  const effectiveStatus = db.getEffectiveAppointmentStatus(letter);
  if (!isAdminViewer) {
    if (effectiveStatus === 'REVOKED') {
      return res.status(403).json({ error: 'This appointment letter has been revoked and PDF download is disabled.' });
    }
    if (letter.applicationId) {
      const appRecord = db.getApplicationById(letter.applicationId);
      if (appRecord && appRecord.status !== 'Approved') {
        return res.status(403).json({ error: 'PDF access is only permitted for approved applications.' });
      }
    }
  }

  try {
    const signatory = db.getSignatoryById(letter.signatoryId);
    const settings = db.getSettings();
    const pdfBuffer = await generateAppointmentLetterPdfBuffer({
      letter: { ...letter, effectiveStatus },
      signatory,
      siteUrl: settings.siteUrl || getSiteBaseUrl(req)
    });

    db.incrementAppointmentLetterDownload(letter.id);

    const dispositionType = req.query.disposition === 'inline' ? 'inline' : 'attachment';
    const safeFileName = `NexGen-Appointment-${letter.letterNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${dispositionType}; filename="${safeFileName}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.send(pdfBuffer);
  } catch (err: any) {
    console.error('[AppointmentPDF] Generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate official PDF document.' });
  }
});

// ====================================================
// OFFICIAL RECOMMENDATION LETTERS & VERIFICATION ROUTES
// ====================================================

app.get(
  '/api/admin/recommendation-letters',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    const { search, status } = req.query as Record<string, string>;
    res.json(db.getRecommendationLetters({ search, status }));
  }
);

app.get(
  '/api/admin/recommendation-letters/:id',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']),
  (req, res) => {
    const letter = db.getRecommendationLetterById(req.params.id);
    if (!letter) return res.status(404).json({ error: 'Recommendation letter not found.' });
    res.json(letter);
  }
);

app.post(
  '/api/admin/recommendation-letters',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body || {};

    const result = db.createRecommendationLetter({
      ...body,
      issuer: {
        userId: user.userId,
        name: user.name,
        role: user.role
      }
    });

    if (!('letter' in result)) {
      return res.status(result.status).json({ error: result.error });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'RECOMMENDATION_LETTER_ISSUED',
      entityType: 'RecommendationLetter',
      entityId: result.letter.id,
      details: `Issued official recommendation letter ${result.letter.letterNumber} for ${result.letter.recipientName} (${result.letter.programOrPurpose}) signed by ${result.letter.signatoryName}.`,
      ipAddress: getClientIp(req)
    });

    res.status(201).json(result.letter);
  }
);

app.patch(
  '/api/admin/recommendation-letters/:id',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const result = db.updateRecommendationLetter(req.params.id, req.body || {});
    if (!('letter' in result)) {
      return res.status(result.status).json({ error: result.error });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'RECOMMENDATION_LETTER_UPDATED',
      entityType: 'RecommendationLetter',
      entityId: result.letter.id,
      details: `Updated official recommendation letter ${result.letter.letterNumber} (${result.letter.recipientName}).`,
      ipAddress: getClientIp(req)
    });

    res.json(result.letter);
  }
);

app.patch(
  '/api/admin/recommendation-letters/:id/status',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const { status, reason } = req.body || {};
    if (status !== 'Active' && status !== 'Revoked') {
      return res.status(400).json({ error: 'Status must be "Active" or "Revoked".' });
    }

    const updated = db.updateRecommendationLetterStatus(
      req.params.id,
      status,
      { userId: user.userId, name: user.name },
      typeof reason === 'string' ? reason : undefined
    );
    if (!updated) {
      return res.status(404).json({ error: 'Recommendation letter not found.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: status === 'Revoked' ? 'RECOMMENDATION_LETTER_REVOKED' : 'RECOMMENDATION_LETTER_REISSUED',
      entityType: 'RecommendationLetter',
      entityId: updated.id,
      details:
        status === 'Revoked'
          ? `Revoked recommendation letter ${updated.letterNumber} (${updated.recipientName}). Reason: ${updated.revocationReason}`
          : `Reissued / reactivated recommendation letter ${updated.letterNumber} (${updated.recipientName}).`,
      ipAddress: getClientIp(req)
    });

    res.json(updated);
  }
);

app.delete(
  '/api/admin/recommendation-letters/:id',
  requireAuth(['ADMIN']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const letter = db.getRecommendationLetterById(req.params.id);
    if (!letter) {
      return res.status(404).json({ error: 'Recommendation letter not found.' });
    }

    const ok = db.deleteRecommendationLetter(req.params.id);
    if (!ok) {
      return res.status(500).json({ error: 'Could not delete recommendation letter.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'RECOMMENDATION_LETTER_DELETED',
      entityType: 'RecommendationLetter',
      entityId: req.params.id,
      details: `Permanently deleted recommendation letter ${letter.letterNumber} (${letter.recipientName}).`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true });
  }
);

app.post(
  '/api/admin/recommendation-letters/:id/notify',
  requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const letter = db.getRecommendationLetterById(req.params.id);
    if (!letter) {
      return res.status(404).json({ error: 'Recommendation letter not found.' });
    }
    if (db.getEffectiveRecommendationStatus(letter) === 'REVOKED') {
      return res.status(403).json({ error: 'Cannot email notification for a revoked recommendation letter.' });
    }

    const targetEmail = String(req.body?.email || letter.recipientEmail || '').trim().toLowerCase();
    if (!targetEmail || !isValidEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Please provide a valid recipient email address.' });
    }

    const ccRaw = String(req.body?.cc || '').trim();
    const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim() : '';
    const attachPdf = req.body?.attachPdf !== false;

    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();
    const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';

    let pdfAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
    if (attachPdf) {
      try {
        const signatory = db.getSignatoryById(letter.signatoryId);
        const pdfBuffer = await generateRecommendationLetterPdfBuffer({
          letter: { ...letter, effectiveStatus: db.getEffectiveRecommendationStatus(letter) },
          signatory,
          siteUrl
        });
        const cleanRecipient = letter.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
        pdfAttachment = {
          filename: `NexGen-Recommendation-${letter.letterNumber}-${cleanRecipient}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf'
        };
      } catch (pdfErr) {
        console.warn('[RecommendationEmail] Failed to build PDF attachment, sending link fallback:', pdfErr);
      }
    }

    const template = buildRecommendationLetterEmail({
      recipientName: letter.recipientName,
      recipientTitle: letter.recipientTitle,
      letterId: letter.id,
      letterNumber: letter.letterNumber,
      verificationToken: letter.verificationToken,
      letterCategory: letter.letterCategory,
      documentTitle: letter.documentTitle,
      organizationRole: letter.organizationRole,
      programOrPurpose: letter.programOrPurpose,
      issueDate: letter.issueDate || letter.issuedAt,
      signatoryName: letter.signatoryName,
      signatoryTitle: letter.signatoryTitle,
      organizationName: letter.organizationName,
      customNote,
      hasPdfAttachment: Boolean(pdfAttachment),
      siteUrl
    });

    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const result = await sendCouncilEmail({
      to: targetEmail,
      ...(ccRaw ? { cc: ccRaw } : {}),
      subject: template.subject,
      html: template.html,
      message: template.message,
      buttons: template.buttons,
      fromName: senderName,
      fromEmail: senderEmail,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      siteUrl,
      ...(pdfAttachment ? { attachments: [pdfAttachment] } : {})
    });

    db.addEmailLog({
      resendId: result.data?.id,
      fromName: senderName,
      fromEmail: senderEmail,
      to: [targetEmail],
      cc: ccRaw ? parseRecipientList(ccRaw).valid : [],
      bcc: [],
      subject: template.subject,
      message: template.message,
      html: template.html,
      buttons: template.buttons,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      status: result.success ? 'Sent' : 'Failed',
      error: result.error,
      sentByUserId: user.userId,
      sentByName: user.name
    });

    if (!result.success) {
      return res.status(result.statusCode || 500).json({
        error: result.error || 'Failed to dispatch recommendation letter email.'
      });
    }

    const updated = db.markRecommendationEmailSent(letter.id, targetEmail) || letter;
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'RECOMMENDATION_LETTER_EMAILED',
      entityType: 'RecommendationLetter',
      entityId: letter.id,
      details: `Dispatched official recommendation letter (${letter.letterNumber}) to ${targetEmail}${pdfAttachment ? ' with attached PDF' : ''}.`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true, letter: updated, emailId: result.data?.id, attachedPdf: Boolean(pdfAttachment) });
  }
);

app.get('/api/recommendation-letters/verify/:token', appointmentVerifyLimiter, (req, res) => {
  const tokenOrCode = (req.params.token || '').trim();
  const letter =
    db.getRecommendationLetterByToken(tokenOrCode) ||
    db.getRecommendationLetterById(tokenOrCode);

  if (!letter) {
    return res.status(404).json({
      found: false,
      effectiveStatus: 'NOT FOUND',
      organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
      documentType: 'Official Letter of Recommendation'
    });
  }

  const effectiveStatus = db.getEffectiveRecommendationStatus(letter);
  const prettyDocType = String(letter.documentTitle || 'Official Letter of Recommendation')
    .toLowerCase()
    .replace(/\b\w/g, c => c.toUpperCase());
  return res.json({
    found: true,
    effectiveStatus,
    organizationName: letter.organizationName || 'NexGen Women Empowerment & Youth Leadership Council',
    documentType: prettyDocType,
    letterCategory: letter.letterCategory || 'Recommendation Letter',
    documentTitle: letter.documentTitle || 'OFFICIAL LETTER OF RECOMMENDATION',
    letterId: letter.id,
    letterNumber: letter.letterNumber,
    referenceCode: letter.referenceCode || letter.letterNumber,
    recipientName: [letter.recipientTitle, letter.recipientName].filter(Boolean).join(' '),
    organizationRole: letter.organizationRole,
    programOrPurpose: letter.programOrPurpose,
    scholarshipDetail: letter.scholarshipDetail,
    location: letter.location,
    nationality: letter.nationality,
    issueDate: letter.issueDate || letter.issuedAt,
    validUntil: letter.validUntil,
    issuingAuthority: letter.signatoryName,
    issuingAuthorityTitle: letter.signatoryTitle,
    revokedAt: effectiveStatus === 'REVOKED' ? letter.revokedAt : undefined,
    revocationReason: effectiveStatus === 'REVOKED' ? letter.revocationReason : undefined,
    verificationToken: effectiveStatus !== 'REVOKED' ? letter.verificationToken : undefined
  });
});

app.get('/api/recommendation-letters/:id/pdf', async (req, res) => {
  const letter = db.getRecommendationLetterById(req.params.id);
  if (!letter) {
    return res.status(404).json({ error: 'Recommendation letter not found.' });
  }

  const session = getSession(req);
  const roleNorm = normalizeRole(session?.role);
  const isAdminViewer = Boolean(
    session && ['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER'].includes(roleNorm)
  );

  const providedToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  let tokenMatches = false;
  if (providedToken && letter.verificationToken) {
    const a = Buffer.from(providedToken, 'utf8');
    const b = Buffer.from(letter.verificationToken, 'utf8');
    tokenMatches = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!isAdminViewer && !tokenMatches) {
    return res.status(401).json({ error: 'Verification token or administrative session required to download PDF.' });
  }

  const effectiveStatus = db.getEffectiveRecommendationStatus(letter);
  if (!isAdminViewer && effectiveStatus === 'REVOKED') {
    return res.status(403).json({ error: 'This recommendation letter has been revoked and PDF download is disabled.' });
  }

  try {
    const signatory = db.getSignatoryById(letter.signatoryId);
    const settings = db.getSettings();
    const pdfBuffer = await generateRecommendationLetterPdfBuffer({
      letter: { ...letter, effectiveStatus },
      signatory,
      siteUrl: settings.siteUrl || getSiteBaseUrl(req)
    });

    db.incrementRecommendationLetterDownload(letter.id);

    const dispositionType = req.query.disposition === 'inline' ? 'inline' : 'attachment';
    const safeFileName = `NexGen-Recommendation-${letter.letterNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${dispositionType}; filename="${safeFileName}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.send(pdfBuffer);
  } catch (err: any) {
    console.error('[RecommendationPDF] Generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate official PDF document.' });
  }
});

// Admin Applications endpoints
app.get('/api/applications', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const { search, status, city, fromDate, toDate, sort, page, perPage } = req.query as Record<string, string>;
  const result = db.getApplications({
    search,
    status,
    city,
    fromDate,
    toDate,
    sort: sort === 'oldest' ? 'oldest' : 'newest',
    page: page ? parseInt(page, 10) : 1,
    perPage: perPage ? parseInt(perPage, 10) : 10
  });
  res.json(result);
});

app.get('/api/applications/export/csv', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const result = db.getApplications({ perPage: 1000 });
  const headers = ['Reference Code', 'Full Name', 'Email', 'Phone', 'City', 'Status', 'Preferred Role', 'Created At'];
  const rows = result.data.map(a => [
    `"${a.referenceCode}"`,
    `"${a.fullName.replace(/"/g, '""')}"`,
    `"${a.email}"`,
    `"${a.phone}"`,
    `"${a.city}"`,
    `"${a.status}"`,
    `"${(a.preferredRole || '').replace(/"/g, '""')}"`,
    `"${a.createdAt}"`
  ]);
  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexgen-volunteer-applications.csv"');
  res.send(csv);
});

app.get('/api/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const appItem = db.getApplicationById(req.params.id);
  if (!appItem) return res.status(404).json({ error: 'Application not found' });
  res.json(appItem);
});

app.patch('/api/applications/:id/status', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const {
    status,
    internalNotes,
    reviewNotes,
    sendApprovalEmail,
    includeWhatsappInvite,
    whatsappGroupLink,
    whatsappGroupTarget,
    saveWhatsappAsDefault,
    customEmailNote
  } = req.body || {};

  if (!['Pending', 'Under Review', 'Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid application status.' });
  }

  const effectiveNotes = internalNotes !== undefined ? internalNotes : reviewNotes;
  const user = (req as any).user;
  const updated = db.updateApplicationStatus(req.params.id, status, effectiveNotes, {
    name: user.name,
    id: user.userId
  });

  if (!updated) return res.status(404).json({ error: 'Application not found' });

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'APPLICATION_STATUS_UPDATE',
    entityType: 'VolunteerApplication',
    entityId: updated.id,
    details: `Application ${updated.referenceCode} (${updated.fullName}) marked as ${status}. ${effectiveNotes ? `Notes: ${effectiveNotes}` : ''}`,
    ipAddress: req.ip || 'unknown'
  });

  let emailDispatch: {
    attempted: boolean;
    success: boolean;
    error?: string;
    resendId?: string;
    includedWhatsappButton: boolean;
    fromEmail: string;
  } | null = null;

  if (status === 'Approved' && sendApprovalEmail === true) {
    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();

    const inferredGender = String(updated.gender || '').trim().toLowerCase();
    const normalizedTarget: 'male' | 'female' | 'general' =
      whatsappGroupTarget === 'male' || whatsappGroupTarget === 'female'
        ? whatsappGroupTarget
        : inferredGender === 'male'
        ? 'male'
        : inferredGender === 'female'
        ? 'female'
        : 'general';

    const settingLinkForTarget =
      normalizedTarget === 'male'
        ? (settings.volunteerWhatsappGroupLinkMale || '').trim()
        : normalizedTarget === 'female'
        ? (settings.volunteerWhatsappGroupLinkFemale || '').trim()
        : (settings.volunteerWhatsappGroupLink || '').trim();

    const chosenWhatsappLink =
      typeof whatsappGroupLink === 'string' && whatsappGroupLink.trim()
        ? whatsappGroupLink.trim()
        : settingLinkForTarget;

    if (saveWhatsappAsDefault === true && typeof whatsappGroupLink === 'string' && whatsappGroupLink.trim()) {
      const cleanSave = whatsappGroupLink.trim();
      if (normalizedTarget === 'male') {
        db.updateSettings({ volunteerWhatsappGroupLinkMale: cleanSave });
      } else if (normalizedTarget === 'female') {
        db.updateSettings({ volunteerWhatsappGroupLinkFemale: cleanSave });
      } else {
        db.updateSettings({ volunteerWhatsappGroupLink: cleanSave });
      }
    }

    const whatsappGroupLabel =
      normalizedTarget === 'male'
        ? '💬 Join Official Male Volunteers WhatsApp Group →'
        : normalizedTarget === 'female'
        ? '💬 Join Official Female Volunteers WhatsApp Group →'
        : '💬 Join Official WhatsApp Group →';

    const template = buildVolunteerApprovalEmail({
      volunteerName: updated.fullName,
      referenceCode: updated.referenceCode,
      preferredRole: updated.preferredRole,
      city: updated.city,
      customNote: typeof customEmailNote === 'string' ? customEmailNote : undefined,
      includeWhatsappInvite: Boolean(includeWhatsappInvite && chosenWhatsappLink),
      whatsappGroupLink: chosenWhatsappLink,
      whatsappGroupLabel,
      siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
    });

    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const result = await sendCouncilEmail({
      to: updated.email,
      fromName: senderName,
      fromEmail: senderEmail,
      replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
      subject: template.subject,
      html: template.html,
      message: template.message,
      buttons: template.buttons,
      logoUrl: emailConfig.logoUrl || undefined,
      siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
    });

    if (result.attemptedDispatch && result.resolvedMeta) {
      db.addEmailLog({
        resendId: result.data?.id,
        fromName: result.resolvedMeta.fromName,
        fromEmail: result.resolvedMeta.fromEmail,
        to: result.resolvedMeta.recipients,
        replyTo: result.resolvedMeta.replyTo,
        subject: result.resolvedMeta.subject,
        message: result.resolvedMeta.message,
        html: result.resolvedMeta.html,
        logoUrl: result.resolvedMeta.logoUrl,
        buttons: result.resolvedMeta.buttons,
        status: result.success ? 'Sent' : 'Failed',
        error: result.success ? undefined : result.error || 'Failed to send volunteer approval email.',
        sentByUserId: user.userId,
        sentByName: user.name,
        sentAt: result.data?.sentAt
      });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'VOLUNTEER_APPROVAL_EMAIL',
      entityType: 'Email',
      entityId: result.data?.id || updated.id,
      details: result.success
        ? `Sent approval congratulations email from ${senderEmail} to ${updated.email}${template.buttons.length > 0 ? ' (with WhatsApp Group Invite button)' : ' (without invite button)'}.`
        : `Failed approval congratulations email to ${updated.email}: ${result.error || 'Unknown error'}`,
      ipAddress: req.ip || 'unknown'
    });

    emailDispatch = {
      attempted: true,
      success: result.success,
      error: result.error,
      resendId: result.data?.id,
      includedWhatsappButton: template.buttons.length > 0,
      fromEmail: senderEmail
    };
  }

  res.json({
    ...updated,
    ...(emailDispatch ? { emailDispatch } : {})
  });
});

app.patch('/api/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePatch = pickAllowed(req.body, [
    'fullName', 'email', 'phone', 'dateOfBirth', 'gender', 'city', 'address',
    'educationLevel', 'profession', 'skills', 'previousVolunteerExperience',
    'whyJoin', 'interestAreas', 'availableDays', 'availableHours',
    'preferredRole', 'previousOrganization', 'emergencyContactName',
    'emergencyContactPhone', 'additionalMessage', 'internalNotes', 'status'
  ]);
  const updated = db.updateApplication(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Application not found' });
  res.json(updated);
});

app.delete('/api/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const appItem = db.getApplicationById(req.params.id);
  const success = db.deleteApplication(req.params.id);
  if (!success) return res.status(404).json({ error: 'Application not found' });

  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'APPLICATION_DELETED',
    entityType: 'VolunteerApplication',
    entityId: req.params.id,
    details: `Application ${appItem?.referenceCode || req.params.id} deleted.`,
    ipAddress: req.ip || 'unknown'
  });

  res.json({ ok: true });
});

// 4. Volunteers Directory
app.get('/api/volunteers', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const { search, status } = req.query as Record<string, string>;
  const volunteers = db.getVolunteers(search, status);
  res.json(volunteers);
});

const VOLUNTEER_ALLOWED_FIELDS = [
  'fullName', 'email', 'phone', 'city', 'address', 'gender', 'profession',
  'educationLevel', 'skills', 'assignedRole', 'assignedProgram', 'membershipTier',
  'status', 'hoursContributed', 'hoursLogged', 'avatar', 'bio', 'notes',
  'joinedDate', 'idCardPhotoUrl', 'idCardIssued', 'idCardPhotoLocked', 'idCardIssuedAt'
] as const;

app.post('/api/volunteers', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePayload = pickAllowed<any>(req.body, VOLUNTEER_ALLOWED_FIELDS);
  const { fullName, email } = safePayload;
  if (!fullName || !email) {
    return res.status(400).json({ error: 'Full name and email are required to register a volunteer.' });
  }
  const created = db.createVolunteer(safePayload as any);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'VOLUNTEER_CREATED',
    entityType: 'Volunteer',
    entityId: created.id,
    details: `Added new volunteer: ${created.fullName} (${created.assignedRole}).`,
    ipAddress: req.ip || 'unknown'
  });
  res.status(201).json(created);
});

app.patch('/api/volunteers/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const safePatch = pickAllowed(req.body, VOLUNTEER_ALLOWED_FIELDS);
  const updated = db.updateVolunteer(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Volunteer not found' });
  const { record } = await syncEntityImageFilename('volunteer', updated.id);
  res.json(record || updated);
});

app.put('/api/volunteers/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const safePatch = pickAllowed(req.body, VOLUNTEER_ALLOWED_FIELDS);
  const updated = db.updateVolunteer(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Volunteer not found' });
  const { record } = await syncEntityImageFilename('volunteer', updated.id);
  res.json(record || updated);
});

app.delete('/api/volunteers/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const vol = db.getVolunteers().find(v => v.id === req.params.id);
  const success = db.deleteVolunteer(req.params.id);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'VOLUNTEER_DELETED',
    entityType: 'Volunteer',
    entityId: req.params.id,
    details: `Removed volunteer ${vol?.fullName || req.params.id} (${vol?.assignedRole || 'Active Member'}) from active directory.`,
    ipAddress: req.ip || 'unknown'
  });
  res.json({ ok: true, id: req.params.id, deleted: success });
});

// 4b. Membership Applications & Official Members Directory
// --- Admin Designation & Leadership Applications Suite ---
app.get('/api/admin/applications', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const result = db.getDesignationApplications({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    track: typeof req.query.track === 'string' ? req.query.track : undefined,
    designation: typeof req.query.designation === 'string' ? req.query.designation : undefined,
    city: typeof req.query.city === 'string' ? req.query.city : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20
  });
  res.json({
    items: result.items,
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    stats: result.stats,
    filterOptions: result.filterOptions
  });
});

app.get('/api/admin/applications/export', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
  const result = db.getDesignationApplications({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    track: typeof req.query.track === 'string' ? req.query.track : undefined,
    designation: typeof req.query.designation === 'string' ? req.query.designation : undefined,
    city: typeof req.query.city === 'string' ? req.query.city : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    page: 1,
    limit: 5000
  });
  const rows = result.allFiltered;
  const dateTag = new Date().toISOString().split('T')[0];

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nexgen-designation-applications-${dateTag}.json"`);
    return res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: rows.length, items: rows }, null, 2));
  }

  const headers = [
    'Reference Code',
    'Full Name',
    'Phone / WhatsApp',
    'Email',
    'City / Chapter',
    'Track',
    'Designation',
    'Years Experience',
    'Status',
    'Score',
    'Experience Details',
    'Reasons / Motivation',
    'Proposed Changes',
    'Team Leadership Plan',
    'Additional Details',
    'Social Profile',
    'Admin Notes',
    'Reviewed By',
    'Reviewed At',
    'Submitted At'
  ];
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map(a =>
      [
        a.referenceCode,
        a.fullName,
        a.phone,
        a.email,
        a.city,
        a.track === 'city' ? 'City-Wise' : 'Core / Organizational',
        a.designation,
        a.yearsExperience ?? '',
        a.status,
        a.score ?? '',
        a.experienceDetails,
        a.reasons,
        a.proposedChanges,
        a.teamLeadershipPlan,
        a.additionalDetails || '',
        a.socialProfile || '',
        a.adminNotes || '',
        a.reviewedBy || '',
        a.reviewedAt || '',
        a.createdAt
      ]
        .map(escapeCsvCell)
        .join(',')
    )
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexgen-designation-applications-${dateTag}.csv"`);
  return res.send(csvLines.join('\n'));
});

app.get('/api/admin/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const item = db.getDesignationApplicationById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Designation application not found.' });
  res.json(item);
});

app.patch('/api/admin/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const parsed = updateDesignationApplicationSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
  }
  const user = (req as any).user;
  const updated = db.updateDesignationApplication(req.params.id, parsed.data, user?.name || user?.username || 'Admin');
  if (!updated) return res.status(404).json({ error: 'Designation application not found.' });

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'DESIGNATION_APPLICATION_UPDATED',
    entityType: 'DesignationApplication',
    entityId: updated.id,
    details: `Updated ${updated.referenceCode} (${updated.fullName} — ${updated.designation}) status to "${updated.status}".`,
    ipAddress: getClientIp(req)
  });
  res.json(updated);
});

app.delete('/api/admin/applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const user = (req as any).user;
  const removed = db.deleteDesignationApplication(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Designation application not found.' });

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'DESIGNATION_APPLICATION_DELETED',
    entityType: 'DesignationApplication',
    entityId: removed.id,
    details: `Deleted designation application ${removed.referenceCode} (${removed.fullName} — ${removed.designation}).`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true, id: removed.id });
});

app.post('/api/admin/applications/:id/notify', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const appItem = db.getDesignationApplicationById(req.params.id);
  if (!appItem) return res.status(404).json({ error: 'Designation application not found.' });
  if (!isValidEmailAddress(appItem.email)) {
    return res.status(400).json({ error: 'Applicant does not have a valid email address.' });
  }

  const customMessage =
    typeof req.body?.customMessage === 'string' ? req.body.customMessage.trim().slice(0, 1500) : '';
  const statusLabels: Record<string, string> = {
    pending: 'Pending Review',
    under_review: 'Under Review',
    shortlisted: 'Shortlisted for Interview',
    approved: 'Approved — Welcome to Leadership!',
    rejected: 'Not Selected at This Time'
  };
  const label = statusLabels[appItem.status] || appItem.status;
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const settings = db.getSettings();
  const emailConfig = db.getEmailSenderConfig();
  const siteUrl = settings.siteUrl || 'https://nexgencouncil.bond';

  const noteHtml = customMessage
    ? `<div style="margin:16px 0;padding:12px 14px;background:#f8fafc;border-left:4px solid #312e81;border-radius:6px;"><p style="margin:0;color:#1e293b;white-space:pre-wrap;">${esc(customMessage)}</p></div>`
    : '';

  const defaultBody =
    appItem.status === 'approved'
      ? `Congratulations! We are pleased to inform you that your application for <strong>${esc(appItem.designation)}</strong> (${esc(appItem.city)}) has been <strong>Approved</strong>. Our secretariat will contact you shortly with onboarding details.`
      : appItem.status === 'shortlisted'
        ? `Great news! Your application for <strong>${esc(appItem.designation)}</strong> (${esc(appItem.city)}) has been <strong>Shortlisted</strong> for the next stage of review. Please stay tuned for interview details via email or WhatsApp.`
        : appItem.status === 'under_review'
          ? `Your application for <strong>${esc(appItem.designation)}</strong> (${esc(appItem.city)}) is currently <strong>Under Review</strong> by the NexGen selection panel.`
          : appItem.status === 'rejected'
            ? `Thank you for your interest in serving as <strong>${esc(appItem.designation)}</strong> (${esc(appItem.city)}). After careful review, we are unable to move forward with your application at this time. We encourage you to stay engaged with NexGen opportunities.`
            : `Your application for <strong>${esc(appItem.designation)}</strong> (${esc(appItem.city)}) is currently <strong>Pending Review</strong>.`;

  try {
    await sendCouncilEmail({
      to: appItem.email,
      fromName: emailConfig.senderName || 'NexGen Council',
      fromEmail: 'admin@nexgencouncil.bond',
      replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
      subject: `Update on Your Application — ${appItem.designation} (${appItem.referenceCode})`,
      html: `<p>Dear <strong>${esc(appItem.fullName)}</strong>,</p><p>${defaultBody}</p>${noteHtml}<p><strong>Reference ID:</strong> ${esc(appItem.referenceCode)}<br/><strong>Current Status:</strong> ${esc(label)}</p><p>Warm regards,<br/><strong>NexGen Women &amp; Youth Leadership Council</strong></p>`,
      message: `Dear ${appItem.fullName}, update on your ${appItem.designation} application (${appItem.referenceCode}): Status is now "${label}".${customMessage ? ` Note: ${customMessage}` : ''}`,
      logoUrl: emailConfig.logoUrl || '/logo.png',
      siteUrl
    });

    const user = (req as any).user;
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'DESIGNATION_APPLICATION_NOTIFIED',
      entityType: 'DesignationApplication',
      entityId: appItem.id,
      details: `Sent "${label}" status email to ${appItem.email} (${appItem.referenceCode}).`,
      ipAddress: getClientIp(req)
    });

    return res.json({ ok: true, sentTo: appItem.email, status: label });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Could not send status email.' });
  }
});

// --- Admin Designation Role Catalog Manager ---
app.get('/api/admin/designations', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (_req, res) => {
  res.json({
    designations: db.getAllDesignationsConfig(),
    restrictedTitles: RESTRICTED_DESIGNATION_TITLES
  });
});

app.post('/api/admin/designations', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const parsed = createDesignationConfigSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid designation data.' });
  }
  const result = db.createDesignationConfig(parsed.data);
  if (result.error || !result.item) {
    return res.status(result.statusCode || 400).json({ error: result.error || 'Could not create designation.' });
  }
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'DESIGNATION_ROLE_CREATED',
    entityType: 'DesignationConfig',
    entityId: result.item.id,
    details: `Added designation "${result.item.title}" (${result.item.track}).`,
    ipAddress: getClientIp(req)
  });
  res.status(201).json(result.item);
});

app.patch('/api/admin/designations/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const parsed = updateDesignationConfigSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid designation update.' });
  }
  const result = db.updateDesignationConfig(req.params.id, parsed.data);
  if (result.error || !result.item) {
    return res.status(result.statusCode || 400).json({ error: result.error || 'Could not update designation.' });
  }
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'DESIGNATION_ROLE_UPDATED',
    entityType: 'DesignationConfig',
    entityId: result.item.id,
    details: `Updated designation "${result.item.title}" (active=${result.item.isActive}).`,
    ipAddress: getClientIp(req)
  });
  res.json(result.item);
});

app.delete('/api/admin/designations/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const result = db.deleteDesignationConfig(req.params.id);
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ error: result.error || 'Could not delete designation.' });
  }
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'DESIGNATION_ROLE_DELETED',
    entityType: 'DesignationConfig',
    entityId: req.params.id,
    details: `Deleted designation "${result.removed?.title || req.params.id}".`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

app.get('/api/admin/membership-applications', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const { search, status, tier, committee, city, sort, page, perPage } = req.query as Record<string, string>;
  const result = db.getMembershipApplications({
    search,
    status,
    tier,
    committee,
    city,
    sort: sort === 'oldest' ? 'oldest' : 'newest',
    page: page ? parseInt(page, 10) : 1,
    perPage: perPage ? parseInt(perPage, 10) : 500
  });
  res.json(result);
});

app.get('/api/admin/membership-applications/export/csv', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (_req, res) => {
  const result = db.getMembershipApplications({ perPage: 2000 });
  const headers = [
    'Reference Code',
    'Full Name',
    'Email',
    'Phone',
    'City',
    'Country',
    'Institution / Org',
    'Profession',
    'Membership Tier',
    'Preferred Committee',
    'Engagement Mode',
    'Status',
    'Created At'
  ];
  const esc = (v?: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const rows = result.data.map(a => [
    esc(a.referenceCode),
    esc(a.fullName),
    esc(a.email),
    esc(a.phone),
    esc(a.city),
    esc(a.country || 'Pakistan'),
    esc(a.institutionOrOrg),
    esc(a.profession),
    esc(a.membershipTier),
    esc(a.preferredCommittee),
    esc(a.engagementMode),
    esc(a.status),
    esc(a.createdAt)
  ]);
  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="nexgen-membership-applications.csv"');
  res.send(csv);
});

app.get('/api/admin/membership-applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const appItem = db.getMembershipApplicationById(req.params.id);
  if (!appItem) return res.status(404).json({ error: 'Membership application not found' });
  res.json(appItem);
});

app.patch('/api/admin/membership-applications/:id/status', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const {
    status,
    internalNotes,
    reviewNotes,
    sendApprovalEmail,
    includeWhatsappInvite,
    whatsappGroupLink,
    whatsappGroupTarget,
    saveWhatsappAsDefault,
    customEmailNote
  } = req.body || {};

  if (!['Pending', 'Under Review', 'Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid membership application status.' });
  }

  const effectiveNotes = internalNotes !== undefined ? internalNotes : reviewNotes;
  const user = (req as any).user;
  const updated = db.updateMembershipApplicationStatus(req.params.id, status, effectiveNotes, {
    name: user.name,
    id: user.userId
  });

  if (!updated) return res.status(404).json({ error: 'Membership application not found' });

  const matchedMember = db.getMembers().find(
    m => m.applicationId === updated.id || m.email.toLowerCase() === updated.email.toLowerCase()
  );

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'MEMBERSHIP_STATUS_UPDATE',
    entityType: 'MembershipApplication',
    entityId: updated.id,
    details: `Membership application ${updated.referenceCode} (${updated.fullName} — ${updated.membershipTier}) marked as ${status}. ${effectiveNotes ? `Notes: ${effectiveNotes}` : ''}`,
    ipAddress: req.ip || 'unknown'
  });

  let emailDispatch: {
    attempted: boolean;
    success: boolean;
    error?: string;
    resendId?: string;
    includedWhatsappButton: boolean;
    fromEmail: string;
  } | null = null;

  if (status === 'Approved' && sendApprovalEmail === true) {
    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();

    const inferredGender = String(updated.gender || '').trim().toLowerCase();
    const normalizedTarget: 'male' | 'female' | 'general' =
      whatsappGroupTarget === 'male' || whatsappGroupTarget === 'female' || whatsappGroupTarget === 'general'
        ? whatsappGroupTarget
        : inferredGender === 'male'
        ? 'male'
        : inferredGender === 'female'
        ? 'female'
        : 'general';

    const settingLinkForTarget =
      normalizedTarget === 'male'
        ? (settings.membershipWhatsappGroupLinkMale || settings.volunteerWhatsappGroupLinkMale || '').trim()
        : normalizedTarget === 'female'
        ? (settings.membershipWhatsappGroupLinkFemale || settings.volunteerWhatsappGroupLinkFemale || '').trim()
        : (settings.membershipWhatsappGroupLink || settings.volunteerWhatsappGroupLink || '').trim();

    const chosenWhatsappLink =
      typeof whatsappGroupLink === 'string' && whatsappGroupLink.trim()
        ? whatsappGroupLink.trim()
        : settingLinkForTarget;

    if (saveWhatsappAsDefault === true && typeof whatsappGroupLink === 'string' && whatsappGroupLink.trim()) {
      const cleanSave = whatsappGroupLink.trim();
      if (normalizedTarget === 'male') {
        db.updateSettings({ membershipWhatsappGroupLinkMale: cleanSave });
      } else if (normalizedTarget === 'female') {
        db.updateSettings({ membershipWhatsappGroupLinkFemale: cleanSave });
      } else {
        db.updateSettings({ membershipWhatsappGroupLink: cleanSave });
      }
    }

    const whatsappGroupLabel =
      normalizedTarget === 'male'
        ? '💬 Join Official Male Members WhatsApp Group →'
        : normalizedTarget === 'female'
        ? '💬 Join Official Female Members WhatsApp Group →'
        : '💬 Join Official Members WhatsApp Group →';

    const template = buildMembershipApprovalEmail({
      memberName: updated.fullName,
      referenceCode: updated.referenceCode,
      membershipNumber: matchedMember?.membershipNumber,
      membershipTier: updated.membershipTier,
      committee: updated.preferredCommittee,
      city: updated.city,
      receiptNumber: updated.paymentReceiptNumber,
      paymentStatus: updated.paymentStatus,
      customNote: typeof customEmailNote === 'string' ? customEmailNote : undefined,
      includeWhatsappInvite: Boolean(includeWhatsappInvite && chosenWhatsappLink),
      whatsappGroupLink: chosenWhatsappLink,
      whatsappGroupLabel,
      siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
    });

    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const result = await sendCouncilEmail({
      to: updated.email,
      fromName: senderName,
      fromEmail: senderEmail,
      replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
      subject: template.subject,
      html: template.html,
      message: template.message,
      buttons: template.buttons,
      logoUrl: emailConfig.logoUrl || '/logo.png',
      siteUrl: settings.siteUrl || 'https://nexgencouncil.bond'
    });

    if (result.attemptedDispatch && result.resolvedMeta) {
      db.addEmailLog({
        resendId: result.data?.id,
        fromName: result.resolvedMeta.fromName,
        fromEmail: result.resolvedMeta.fromEmail,
        to: result.resolvedMeta.recipients,
        replyTo: result.resolvedMeta.replyTo,
        subject: result.resolvedMeta.subject,
        message: result.resolvedMeta.message,
        html: result.resolvedMeta.html,
        logoUrl: result.resolvedMeta.logoUrl,
        buttons: result.resolvedMeta.buttons,
        status: result.success ? 'Sent' : 'Failed',
        error: result.success ? undefined : result.error || 'Failed to send membership approval email.',
        sentByUserId: user.userId,
        sentByName: user.name,
        sentAt: result.data?.sentAt
      });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'MEMBERSHIP_APPROVAL_EMAIL',
      entityType: 'Email',
      entityId: result.data?.id || updated.id,
      details: result.success
        ? `Sent membership approval email from ${senderEmail} to ${updated.email}${template.buttons.length > 0 ? ' (with WhatsApp Group Invite button)' : ''}.`
        : `Failed membership approval email to ${updated.email}: ${result.error || 'Unknown error'}`,
      ipAddress: req.ip || 'unknown'
    });

    emailDispatch = {
      attempted: true,
      success: result.success,
      error: result.error,
      resendId: result.data?.id,
      includedWhatsappButton: template.buttons.length > 0,
      fromEmail: senderEmail
    };
  }

  res.json({
    ...updated,
    ...(emailDispatch ? { emailDispatch } : {})
  });
});

app.patch('/api/admin/membership-applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePatch = pickAllowed(req.body, [
    'fullName', 'email', 'phone', 'city', 'country', 'gender',
    'institutionOrOrg', 'profession', 'membershipTier', 'preferredCommittee',
    'engagementMode', 'motivation', 'internalNotes', 'reviewNotes', 'status', 'avatar'
  ]);
  const updated = db.updateMembershipApplication(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Membership application not found' });
  res.json(updated);
});

app.delete('/api/admin/membership-applications/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const appItem = db.getMembershipApplicationById(req.params.id);
  const success = db.deleteMembershipApplication(req.params.id);
  if (!success) return res.status(404).json({ error: 'Membership application not found' });

  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'MEMBERSHIP_APPLICATION_DELETED',
    entityType: 'MembershipApplication',
    entityId: req.params.id,
    details: `Membership application ${appItem?.referenceCode || req.params.id} deleted.`,
    ipAddress: req.ip || 'unknown'
  });

  res.json({ ok: true });
});

app.get('/api/admin/members', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const { search, status, tier, committee } = req.query as Record<string, string>;
  res.json(db.getMembers(search, status, tier, committee));
});

const MEMBER_ALLOWED_FIELDS = [
  'fullName', 'email', 'phone', 'city', 'country', 'gender',
  'institutionOrOrg', 'profession', 'membershipTier', 'committee',
  'engagementMode', 'status', 'avatar', 'notes', 'joinedDate', 'expiryDate',
  'idCardPhotoUrl', 'idCardIssued', 'idCardPhotoLocked', 'idCardIssuedAt'
] as const;

app.post('/api/admin/members', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePayload = pickAllowed<any>(req.body, MEMBER_ALLOWED_FIELDS);
  const { fullName, email } = safePayload;
  if (!fullName || !email) {
    return res.status(400).json({ error: 'Full name and email are required to register a member.' });
  }
  const created = db.createMember(safePayload as any);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'MEMBER_CREATED',
    entityType: 'CouncilMember',
    entityId: created.id,
    details: `Registered council member: ${created.fullName} (${created.membershipNumber} · ${created.membershipTier}).`,
    ipAddress: req.ip || 'unknown'
  });
  res.status(201).json(created);
});

app.patch('/api/admin/members/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePatch = pickAllowed(req.body, MEMBER_ALLOWED_FIELDS);
  const updated = db.updateMember(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Member not found' });
  res.json(updated);
});

app.put('/api/admin/members/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const safePatch = pickAllowed(req.body, MEMBER_ALLOWED_FIELDS);
  const updated = db.updateMember(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Member not found' });
  res.json(updated);
});

app.delete('/api/admin/members/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const mbr = db.getMembers().find(m => m.id === req.params.id);
  const success = db.deleteMember(req.params.id);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'MEMBER_DELETED',
    entityType: 'CouncilMember',
    entityId: req.params.id,
    details: `Removed member ${mbr?.fullName || req.params.id} (${mbr?.membershipNumber || 'Member'}) from official directory.`,
    ipAddress: req.ip || 'unknown'
  });
  res.json({ ok: true, id: req.params.id, deleted: success });
});

// 5. Programs
app.get('/api/programs', (req, res) => {
  const session = getSession(req);
  const isManager =
    session &&
    ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR'].includes(normalizeRole(session.role));
  const programs = db.getPrograms(!isManager);
  res.json(programs);
});

app.get('/api/programs/:id', (req, res) => {
  const program = db.getProgramBySlugOrId(req.params.id);
  if (!program) return res.status(404).json({ error: 'Program not found' });
  const session = getSession(req);
  const isManager =
    session &&
    ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR'].includes(normalizeRole(session.role));
  if (!isManager && program.status !== 'Published') {
    return res.status(404).json({ error: 'Program not found' });
  }
  res.json(program);
});

app.post('/api/programs', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), async (req, res) => {
  const body = req.body;
  if (!body.title || !body.shortDescription) {
    return res.status(400).json({ error: 'Title and short description are required.' });
  }
  const user = (req as any).user as AuthSession;
  const slug = body.slug || body.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const nextStatus: 'Published' | 'Draft' | 'Archived' =
    body.status === 'Draft' || body.status === 'Archived' ? body.status : 'Published';
  const program = db.createProgram({
    title: body.title,
    slug,
    category: body.category || 'General',
    shortDescription: body.shortDescription,
    fullDescription: body.fullDescription || body.shortDescription,
    coverImage: body.coverImage || 'https://images.unsplash.com/photo-1573497491768-dccce02ce85f?w=900&auto=format&fit=crop&q=80',
    imageAlt: typeof body.imageAlt === 'string' && body.imageAlt.trim() ? body.imageAlt.trim().slice(0, 220) : undefined,
    startDate: body.startDate,
    endDate: body.endDate,
    featured: Boolean(body.featured),
    status: nextStatus,
    applicationStatus:
      body.applicationStatus === 'coming_soon' || body.applicationStatus === 'closed'
        ? body.applicationStatus
        : 'open',
    applyButtonText:
      typeof body.applyButtonText === 'string' && body.applyButtonText.trim()
        ? body.applyButtonText.trim().slice(0, 60)
        : undefined,
    applicationStatusNote:
      typeof body.applicationStatusNote === 'string' && body.applicationStatusNote.trim()
        ? body.applicationStatusNote.trim().slice(0, 240)
        : undefined,
    targetAudience: body.targetAudience,
    curriculumHighlights: Array.isArray(body.curriculumHighlights) ? body.curriculumHighlights : [],
    createdBy: user.userId,
    createdByName: user.name,
    updatedByName: user.name
  });

  const { record: syncedProgram } = await syncEntityImageFilename('program', program.id);
  const finalProgram = syncedProgram || program;

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: nextStatus === 'Draft' ? 'ADMIN_CREATED_DRAFT' : 'PROGRAM_CREATED',
    entityType: 'Program',
    entityId: finalProgram.id,
    details: `${nextStatus === 'Draft' ? 'Created program draft' : 'Created program'}: "${finalProgram.title}"`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(finalProgram);
});

app.put('/api/programs/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), async (req, res) => {
  const existing = db.getPrograms(false).find(p => p.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Program not found' });
  const user = (req as any).user as AuthSession;
  const safePatch = pickAllowed<any>(req.body, [
    'title', 'slug', 'category', 'shortDescription', 'fullDescription',
    'coverImage', 'imageAlt', 'startDate', 'endDate', 'featured', 'status',
    'applicationStatus', 'applyButtonText', 'applicationStatusNote',
    'targetAudience', 'curriculumHighlights', 'registrationForm', 'maxParticipants',
    'capacity', 'registeredCount', 'showCapacity', 'waitlistEnabled'
  ]);
  safePatch.updatedByName = user.name;
  const updated = db.updateProgram(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Program not found' });
  const { record } = await syncEntityImageFilename('program', updated.id);
  const finalProgram = record || updated;

  const transitionedToLive = existing.status !== 'Published' && finalProgram.status === 'Published';
  const isStillDraft = finalProgram.status === 'Draft';
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: transitionedToLive ? 'ADMIN_PUBLISHED_DRAFT' : isStillDraft ? 'ADMIN_UPDATED_DRAFT' : 'PROGRAM_UPDATED',
    entityType: 'Program',
    entityId: finalProgram.id,
    details: transitionedToLive
      ? `Published program from draft: "${finalProgram.title}"`
      : isStillDraft
        ? `Updated program draft: "${finalProgram.title}"`
        : `Updated program: "${finalProgram.title}"`,
    ipAddress: getClientIp(req)
  });

  res.json(finalProgram);
});

app.delete('/api/programs/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), (req, res) => {
  const existing = db.getPrograms(false).find(p => p.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Program not found' });
  db.deleteProgram(req.params.id);
  const user = (req as any).user as AuthSession;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: existing?.status === 'Draft' ? 'ADMIN_DELETED_DRAFT' : 'PROGRAM_DELETED',
    entityType: 'Program',
    entityId: req.params.id,
    details: `${existing?.status === 'Draft' ? 'Deleted program draft' : 'Deleted program'}: "${existing?.title || req.params.id}"`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 6. Events
app.get('/api/events', (req, res) => {
  const session = getSession(req);
  const isManager =
    session &&
    ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR'].includes(normalizeRole(session.role));
  const filter = req.query.filter as 'Upcoming' | 'Past' | 'All' | undefined;
  let events = db.getEvents(filter);
  if (!isManager) {
    events = events.filter(e => e.status !== 'Draft');
  }
  res.json(events);
});

const eventRsvpLimiter = rateLimit(30, 15 * 60 * 1000, 'event_rsvp');

function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

app.post('/api/events/:id/rsvp', eventRsvpLimiter, requireTurnstile('event_rsvp'), (req, res) => {
  const targetEvent = db.getEventBySlug(req.params.id);
  if (!targetEvent || targetEvent.status === 'Draft') {
    return res.status(404).json({ error: 'Event not found.' });
  }

  const formConfig = resolveEventRegistrationForm(targetEvent);
  const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
  const hasDynamicPayload = rawBody.answers && typeof rawBody.answers === 'object' && !Array.isArray(rawBody.answers);
  const rawAnswers: Record<string, unknown> = hasDynamicPayload ? rawBody.answers : {};

  const sanitizedAnswers: Record<string, string | string[] | boolean> = {};
  const fieldLabels: Record<string, string> = {};

  let fullName = typeof rawBody.name === 'string' ? rawBody.name.trim().slice(0, 120) : '';
  let email = typeof rawBody.email === 'string' ? rawBody.email.trim().toLowerCase().slice(0, 160) : '';
  let phone = typeof rawBody.phone === 'string' ? rawBody.phone.trim().slice(0, 60) : '';
  let organization = typeof rawBody.organization === 'string' ? rawBody.organization.trim().slice(0, 160) : '';
  let city = typeof rawBody.city === 'string' ? rawBody.city.trim().slice(0, 100) : '';

  if (hasDynamicPayload) {
    for (const field of formConfig.fields) {
      fieldLabels[field.id] = field.label;
      const rawVal = rawAnswers[field.id];

      if (field.type === 'checkbox') {
        const boolVal = rawVal === true || rawVal === 'true';
        if (field.required && !boolVal) {
          return res.status(400).json({ error: `Please check the required confirmation: "${field.label}".` });
        }
        sanitizedAnswers[field.id] = boolVal;
        continue;
      }

      if (field.type === 'multi_checkbox') {
        const arrVal = Array.isArray(rawVal)
          ? rawVal
              .filter((v): v is string => typeof v === 'string')
              .map(v => v.trim().slice(0, 140))
              .filter(Boolean)
              .slice(0, 20)
          : [];
        if (field.required && arrVal.length === 0) {
          return res.status(400).json({ error: `Please select at least one option for "${field.label}".` });
        }
        sanitizedAnswers[field.id] = arrVal;
        continue;
      }

      const strVal = typeof rawVal === 'string' || typeof rawVal === 'number'
        ? String(rawVal).trim().slice(0, 2000)
        : '';

      if (field.required && !strVal) {
        return res.status(400).json({ error: `Please fill out the required field: "${field.label}".` });
      }

      if (strVal) {
        if (field.type === 'email' && !isValidEmailAddress(strVal)) {
          return res.status(400).json({ error: `Please provide a valid email address for "${field.label}".` });
        }
        if (field.type === 'number' && !Number.isFinite(Number(strVal))) {
          return res.status(400).json({ error: `Please enter a valid number for "${field.label}".` });
        }
        if (field.type === 'url') {
          try {
            const parsedUrl = new URL(strVal);
            if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
              return res.status(400).json({ error: `Please enter a valid http/https URL for "${field.label}".` });
            }
          } catch {
            return res.status(400).json({ error: `Please enter a valid URL for "${field.label}".` });
          }
        }
      }

      sanitizedAnswers[field.id] = strVal;

      const lowerLabel = field.label.toLowerCase();
      if (field.systemKey === 'fullName' || (!fullName && lowerLabel.includes('name'))) {
        if (strVal) fullName = strVal.slice(0, 120);
      } else if (field.systemKey === 'email' || (!email && (field.type === 'email' || lowerLabel.includes('email')))) {
        if (strVal) email = strVal.toLowerCase().slice(0, 160);
      } else if (field.systemKey === 'phone' || (!phone && (field.type === 'phone' || lowerLabel.includes('phone') || lowerLabel.includes('whatsapp')))) {
        if (strVal) phone = strVal.slice(0, 60);
      } else if (field.systemKey === 'organization' || (!organization && (lowerLabel.includes('university') || lowerLabel.includes('organization') || lowerLabel.includes('institution')))) {
        if (strVal) organization = strVal.slice(0, 160);
      } else if (field.systemKey === 'city' || (!city && lowerLabel.includes('city'))) {
        if (strVal) city = strVal.slice(0, 100);
      }
    }

    if (formConfig.requireTermsAgreement && rawBody.termsAccepted !== true) {
      return res.status(400).json({ error: 'Please accept the event participation terms to complete registration.' });
    }
  } else {
    if (fullName) sanitizedAnswers['fld_full_name'] = fullName;
    if (email) sanitizedAnswers['fld_email'] = email;
    fieldLabels['fld_full_name'] = 'Full Name';
    fieldLabels['fld_email'] = 'Email Address';
  }

  if (fullName.length < 2 || !isValidEmailAddress(email)) {
    return res.status(400).json({ error: 'Please provide your full name and a valid email address.' });
  }

  const outcome = db.registerEventWithForm(targetEvent.id, {
    fullName,
    email,
    phone,
    organization,
    city,
    answers: sanitizedAnswers,
    fieldLabels
  });

  if (outcome.status === 'not_found' || !outcome.event) {
    return res.status(404).json({ error: 'Event not found.' });
  }
  if (outcome.status === 'duplicate' && outcome.registration) {
    return res.status(409).json({
      error: `This email address is already registered for "${outcome.event.title}" (Pass Code: ${outcome.registration.registrationCode}).`,
      registration: outcome.registration,
      event: outcome.event
    });
  }
  if (outcome.status === 'full') {
    return res.status(409).json({
      error: 'This event has reached maximum delegate capacity.',
      event: outcome.event
    });
  }

  let autoCertificate = outcome.registration?.certificateCode
    ? db.getEventCertificateByCode(outcome.registration.certificateCode)
    : null;
  if (outcome.status === 'ok' && outcome.event.autoIssueCertificate && outcome.registration && !autoCertificate) {
    const certRes = db.issueEventCertificate({
      eventId: outcome.event.id,
      registrationId: outcome.registration.id,
      certificateType: outcome.event.certificateDefaultType || 'Participation',
      roleLabel: outcome.event.certificateDefaultRole || 'Official Delegate',
      issuedBy: 'auto_rsvp',
      issuedByName: 'Automated Event Registry'
    });
    if (certRes.ok && certRes.certificate) {
      autoCertificate = certRes.certificate;
    }
  }

  db.logActivity({
    userId: 'public_visitor',
    userName: fullName.slice(0, 80),
    userRole: 'DELEGATE',
    action: outcome.status === 'waitlisted' ? 'EVENT_WAITLISTED' : 'EVENT_RSVP',
    entityType: 'Event',
    entityId: outcome.event.id,
    details: `${fullName.slice(0, 80)} (${email}) ${outcome.status === 'waitlisted' ? 'joined waitlist' : 'registered'} [${outcome.registration?.registrationCode}] for "${outcome.event.title}" (${outcome.event.registeredCount || 0}/${outcome.event.capacity || '∞'}).`,
    ipAddress: getClientIp(req)
  });

  const linkedMtg = outcome.status === 'ok' ? db.getMeetingLinkedToEvent(outcome.event.id) : null;

  res.status(201).json({
    ok: true,
    status: outcome.status,
    registrationCode: outcome.registration?.registrationCode,
    registration: outcome.registration,
    certificate: autoCertificate || undefined,
    event: outcome.event,
    ...(linkedMtg && linkedMtg.status !== 'Ended' && linkedMtg.status !== 'Cancelled'
      ? {
          linkedMeeting: {
            meetingCode: linkedMtg.meetingCode,
            title: linkedMtg.title,
            scheduledStart: linkedMtg.scheduledStart,
            status: linkedMtg.status,
            minAttendanceMinutes: linkedMtg.minAttendanceMinutes ?? 5
          }
        }
      : {}),
    message:
      outcome.status === 'waitlisted'
        ? 'Event capacity is currently full — your seat request has been placed on the priority waitlist.'
        : sanitizeRichHtmlServer(
            resolveConfirmationMessageTemplate(
              formConfig.confirmationMessage || 'Your delegate seat has been reserved successfully.',
              {
                registrationCode: outcome.registration?.registrationCode || '',
                fullName,
                email,
                eventTitle: outcome.event.title,
                eventDate: outcome.event.date,
                eventTime: outcome.event.time,
                eventLocation: outcome.event.location
              }
            )
          )
  });
});

app.post('/api/events', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), async (req, res) => {
  const body = req.body || {};
  if (!body.title || !body.date) {
    return res.status(400).json({ error: 'Title and date are required.' });
  }
  const parsedCapacity =
    body.capacity !== undefined && body.capacity !== '' && body.capacity !== null
      ? Math.max(0, Math.floor(Number(body.capacity) || 0))
      : 100;
  const parsedRegistered =
    body.registeredCount !== undefined && body.registeredCount !== '' && body.registeredCount !== null
      ? Math.max(0, Math.floor(Number(body.registeredCount) || 0))
      : 0;

  const rawEventImg = typeof body.coverImage === 'string' && body.coverImage.trim()
    ? body.coverImage.trim()
    : typeof body.image === 'string'
    ? body.image.trim()
    : '';
  const resolvedEventImg = rawEventImg.startsWith('uploads/') ? `/${rawEventImg}` : rawEventImg;

  const user = (req as any).user as AuthSession;
  const nextStatus: 'Upcoming' | 'Past' | 'Draft' =
    body.status === 'Draft' || body.status === 'Past' ? body.status : 'Upcoming';

  const eventItem = db.createEvent({
    title: String(body.title).trim(),
    slug: body.slug ? String(body.slug).trim() : undefined,
    category: body.category || 'General',
    description: sanitizeRichHtmlServer(body.description || ''),
    image: resolvedEventImg,
    coverImage: resolvedEventImg,
    imageAlt: typeof body.imageAlt === 'string' && body.imageAlt.trim() ? body.imageAlt.trim().slice(0, 220) : undefined,
    date: body.date,
    time: body.time || '10:00 AM',
    location: body.location || 'Online / Regional Center',
    isVirtual: Boolean(body.isVirtual),
    registrationUrl: body.registrationUrl || '#volunteer',
    status: nextStatus,
    capacity: parsedCapacity,
    registeredCount: parsedRegistered,
    showCapacity: body.showCapacity !== undefined ? Boolean(body.showCapacity) : true,
    waitlistEnabled: Boolean(body.waitlistEnabled),
    autoIssueCertificate: Boolean(body.autoIssueCertificate),
    certificateDefaultType: body.certificateDefaultType || 'Participation',
    certificateDefaultRole: typeof body.certificateDefaultRole === 'string' ? body.certificateDefaultRole.trim().slice(0, 80) : undefined,
    certificateGuestSpeakerName: typeof body.certificateGuestSpeakerName === 'string' ? body.certificateGuestSpeakerName.trim().slice(0, 100) : undefined,
    certificateGuestSpeakerTitle: typeof body.certificateGuestSpeakerTitle === 'string' ? body.certificateGuestSpeakerTitle.trim().slice(0, 140) : undefined,
    certificateGuestSpeakerSignatureUrl: typeof body.certificateGuestSpeakerSignatureUrl === 'string' ? body.certificateGuestSpeakerSignatureUrl.trim() : undefined,
    registrationForm: body.registrationForm || undefined,
    createdBy: user.userId,
    createdByName: user.name,
    updatedByName: user.name
  });

  const { record: syncedEvent } = await syncEntityImageFilename('event', eventItem.id);
  const finalEvent = syncedEvent || eventItem;

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: nextStatus === 'Draft' ? 'ADMIN_CREATED_DRAFT' : 'EVENT_CREATED',
    entityType: 'Event',
    entityId: finalEvent.id,
    details: `${nextStatus === 'Draft' ? 'Created event draft' : 'Created event'}: "${finalEvent.title}" on ${finalEvent.date} (Capacity: ${finalEvent.capacity || 'Unlimited'})`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(finalEvent);
});

app.post('/api/events/apply-form-template', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), (req, res) => {
  const { registrationForm, targetEventIds } = req.body || {};
  if (!registrationForm || typeof registrationForm !== 'object') {
    return res.status(400).json({ error: 'Valid registration form configuration is required.' });
  }
  const updatedCount = db.applyEventFormToUpcoming(
    registrationForm,
    Array.isArray(targetEventIds) ? targetEventIds : undefined
  );
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'EVENT_FORM_TEMPLATE_APPLIED',
    entityType: 'Event',
    details: `Applied registration form template across ${updatedCount} event(s).`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true, updatedCount });
});

app.put('/api/events/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), async (req, res) => {
  const existing = db.getEvents('All').find(e => e.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Event not found' });
  const user = (req as any).user as AuthSession;
  const payload = { ...(req.body || {}), updatedByName: user.name };
  if (payload.description !== undefined) {
    payload.description = sanitizeRichHtmlServer(payload.description);
  }
  const updated = db.updateEvent(req.params.id, payload);
  if (!updated) return res.status(404).json({ error: 'Event not found' });
  const { record: syncedEvent } = await syncEntityImageFilename('event', updated.id);
  const finalEvent = syncedEvent || updated;

  const transitionedToLive = existing.status === 'Draft' && finalEvent.status !== 'Draft';
  const isStillDraft = finalEvent.status === 'Draft';
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: transitionedToLive ? 'ADMIN_PUBLISHED_DRAFT' : isStillDraft ? 'ADMIN_UPDATED_DRAFT' : 'EVENT_UPDATED',
    entityType: 'Event',
    entityId: finalEvent.id,
    details: transitionedToLive
      ? `Published event from draft: "${finalEvent.title}"`
      : isStillDraft
        ? `Updated event draft: "${finalEvent.title}"`
        : `Updated event "${finalEvent.title}" (Registered: ${finalEvent.registeredCount || 0}/${finalEvent.capacity || 'Unlimited'})`,
    ipAddress: getClientIp(req)
  });
  res.json(finalEvent);
});

app.delete('/api/events/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), (req, res) => {
  const existing = db.getEvents('All').find(e => e.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Event not found' });
  db.deleteEvent(req.params.id);
  const user = (req as any).user as AuthSession;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: existing?.status === 'Draft' ? 'ADMIN_DELETED_DRAFT' : 'EVENT_DELETED',
    entityType: 'Event',
    entityId: req.params.id,
    details: `${existing?.status === 'Draft' ? 'Deleted event draft' : 'Deleted event'}: "${existing?.title || req.params.id}"`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 6b. Event Registrations Directory (Admin Management)
app.get('/api/event-registrations', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  let list = db.getEventRegistrations(eventId);
  if (status && status !== 'All') {
    list = list.filter(r => r.status === status);
  }
  if (search) {
    list = list.filter(r =>
      r.fullName.toLowerCase().includes(search) ||
      r.email.toLowerCase().includes(search) ||
      r.registrationCode.toLowerCase().includes(search) ||
      r.eventTitle.toLowerCase().includes(search) ||
      (r.phone || '').toLowerCase().includes(search) ||
      (r.organization || '').toLowerCase().includes(search) ||
      (r.city || '').toLowerCase().includes(search)
    );
  }
  res.json(list);
});

app.get('/api/event-registrations/export/csv', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VOLUNTEER_MANAGER']), (req, res) => {
  const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : undefined;
  const list = db.getEventRegistrations(eventId);

  const customColumnsMap = new Map<string, string>();
  list.forEach(reg => {
    Object.entries(reg.fieldLabels || {}).forEach(([fid, label]) => {
      if (!customColumnsMap.has(fid)) {
        customColumnsMap.set(fid, label);
      }
    });
  });
  const customColEntries = Array.from(customColumnsMap.entries());

  const headers = [
    'Pass Code',
    'Event Title',
    'Full Name',
    'Email',
    'Phone',
    'Organization',
    'City',
    'Status',
    'Registered At',
    ...customColEntries.map(([, label]) => label)
  ];

  const rows = list.map(r => {
    const base = [
      r.registrationCode,
      r.eventTitle,
      r.fullName,
      r.email,
      r.phone || '',
      r.organization || '',
      r.city || '',
      r.status,
      r.createdAt
    ];
    const customVals = customColEntries.map(([fid]) => {
      const val = r.answers?.[fid];
      if (Array.isArray(val)) return val.join('; ');
      if (typeof val === 'boolean') return val ? 'Yes' : 'No';
      return val ?? '';
    });
    return [...base, ...customVals].map(escapeCsvCell).join(',');
  });

  const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nexgen-event-registrations.csv"');
  res.send(csv);
});

app.patch('/api/event-registrations/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VOLUNTEER_MANAGER']), (req, res) => {
  const { status, notes } = req.body || {};
  const allowedStatuses: EventRegistrationStatus[] = ['Confirmed', 'Waitlisted', 'Checked In', 'Cancelled'];
  const nextStatus = allowedStatuses.includes(status) ? (status as EventRegistrationStatus) : undefined;
  if (status !== undefined && !nextStatus) {
    return res.status(400).json({ error: 'Invalid registration status.' });
  }
  const cleanNotes = typeof notes === 'string' ? notes.slice(0, 1000) : undefined;
  const updated = db.updateEventRegistration(req.params.id, {
    status: nextStatus,
    notes: cleanNotes
  });
  if (!updated) return res.status(404).json({ error: 'Registration record not found.' });

  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'EVENT_REGISTRATION_UPDATED',
    entityType: 'EventRegistration',
    entityId: updated.id,
    details: `Updated delegate ${updated.fullName} (${updated.registrationCode}) status to ${updated.status}.`,
    ipAddress: getClientIp(req)
  });
  res.json(updated);
});

app.delete('/api/event-registrations/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']), (req, res) => {
  const target = db.getEventRegistrationById(req.params.id);
  const ok = db.deleteEventRegistration(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Registration record not found.' });
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'EVENT_REGISTRATION_DELETED',
    entityType: 'EventRegistration',
    entityId: req.params.id,
    details: `Removed registration ${target?.registrationCode || req.params.id} (${target?.fullName || ''}).`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 6c. Event E-Certificates System (Admin Issuance, Bulk Issue, Email & Public Verification/PDF)
const CERT_ADMIN_ROLES: Role[] = ['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VOLUNTEER_MANAGER'];

app.get(
  '/api/admin/event-certificates',
  requireAuth([...CERT_ADMIN_ROLES, 'VIEWER']),
  (req, res) => {
    const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const source = typeof req.query.source === 'string' ? req.query.source.trim() : undefined;
    const list = db.getEventCertificates({ eventId, status, search, source });
    res.json(list);
  }
);

app.post(
  '/api/admin/certificates/custom',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const outcome = db.issueCustomCertificate({
      recipientTitle: typeof body.recipientTitle === 'string' ? body.recipientTitle.trim().slice(0, 30) : undefined,
      recipientName: typeof body.recipientName === 'string' ? body.recipientName.trim().slice(0, 120) : '',
      recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().slice(0, 160) : undefined,
      organization: typeof body.organization === 'string' ? body.organization.trim().slice(0, 160) : undefined,
      city: typeof body.city === 'string' ? body.city.trim().slice(0, 100) : undefined,
      certificateType: body.certificateType as EventCertificateCategory | undefined,
      templateTheme: typeof body.templateTheme === 'string' ? body.templateTheme.trim() as any : undefined,
      roleLabel: typeof body.roleLabel === 'string' ? body.roleLabel.trim().slice(0, 100) : undefined,
      eventTitle: typeof body.eventTitle === 'string' ? body.eventTitle.trim().slice(0, 180) : undefined,
      eventDate: typeof body.eventDate === 'string' ? body.eventDate.trim().slice(0, 60) : undefined,
      eventLocation: typeof body.eventLocation === 'string' ? body.eventLocation.trim().slice(0, 140) : undefined,
      issueDate: typeof body.issueDate === 'string' ? body.issueDate.trim().slice(0, 60) : undefined,
      customTitle: typeof body.customTitle === 'string' ? body.customTitle.trim().slice(0, 80) : undefined,
      customSubtitle: typeof body.customSubtitle === 'string' ? body.customSubtitle.trim().slice(0, 100) : undefined,
      customKicker: typeof body.customKicker === 'string' ? body.customKicker.trim().slice(0, 120) : undefined,
      customRibbonText: typeof body.customRibbonText === 'string' ? body.customRibbonText.trim().slice(0, 160) : undefined,
      customFootnote: typeof body.customFootnote === 'string' ? body.customFootnote.trim().slice(0, 200) : undefined,
      awardLabel: typeof body.awardLabel === 'string' ? body.awardLabel.trim().slice(0, 120) : undefined,
      organizationHeader: typeof body.organizationHeader === 'string' ? body.organizationHeader.trim().slice(0, 140) : undefined,
      organizationSubheader: typeof body.organizationSubheader === 'string' ? body.organizationSubheader.trim().slice(0, 140) : undefined,
      citationText: typeof body.citationText === 'string' ? body.citationText.trim().slice(0, 1200) : undefined,
      includeGoldSeal: body.includeGoldSeal !== false,
      includeQrVerification: body.includeQrVerification !== false,
      signatureCount: body.signatureCount === 2 ? 2 : 1,
      signatoryId: typeof body.signatoryId === 'string' ? body.signatoryId.trim() : undefined,
      signatoryName: typeof body.signatoryName === 'string' ? body.signatoryName.trim().slice(0, 100) : undefined,
      signatoryTitle: typeof body.signatoryTitle === 'string' ? body.signatoryTitle.trim().slice(0, 140) : undefined,
      signatorySignatureUrl: typeof body.signatorySignatureUrl === 'string' ? body.signatorySignatureUrl.trim() : undefined,
      coSignatoryId: typeof body.coSignatoryId === 'string' ? body.coSignatoryId.trim() : undefined,
      coSignatoryName: typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : undefined,
      coSignatoryTitle: typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : undefined,
      coSignatorySignatureUrl: typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : undefined,
      issuedBy: user.userId,
      issuedByName: user.name
    });

    if (!outcome.ok || !outcome.certificate) {
      return res.status(400).json({ error: outcome.error || 'Could not issue custom certificate.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'CUSTOM_CERTIFICATE_ISSUED',
      entityType: 'EventCertificate',
      entityId: outcome.certificate.id,
      details: `Issued customized ${outcome.certificate.certificateType} Certificate (${outcome.certificate.certificateCode}) to ${outcome.certificate.recipientName} [${outcome.certificate.templateTheme || 'royal-ivory'}].`,
      ipAddress: getClientIp(req)
    });

    res.status(201).json({ ok: true, certificate: outcome.certificate });
  }
);

app.post(
  '/api/admin/certificates/custom/bulk',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
    if (rawRecipients.length === 0) {
      return res.status(400).json({ error: 'Please select at least one recipient.' });
    }
    if (rawRecipients.length > 200) {
      return res.status(400).json({ error: 'Maximum 200 certificates can be issued in a single batch.' });
    }

    const baseRole = typeof body.roleLabel === 'string' ? body.roleLabel.trim().slice(0, 100) : '';
    const baseCitation = typeof body.citationText === 'string' ? body.citationText.trim().slice(0, 1200) : undefined;
    const baseAwardLabel = typeof body.awardLabel === 'string' ? body.awardLabel.trim().slice(0, 120) : undefined;
    const baseEventTitle = typeof body.eventTitle === 'string' ? body.eventTitle.trim().slice(0, 180) : undefined;
    const baseEventDate = typeof body.eventDate === 'string' ? body.eventDate.trim().slice(0, 60) : undefined;
    const baseEventLocation = typeof body.eventLocation === 'string' ? body.eventLocation.trim().slice(0, 140) : undefined;
    const baseIssueDate = typeof body.issueDate === 'string' ? body.issueDate.trim().slice(0, 60) : undefined;
    const baseOrg = typeof body.organization === 'string' ? body.organization.trim().slice(0, 160) : undefined;

    const issued: EventCertificate[] = [];
    const skipped: Array<{ name: string; reason: string }> = [];

    for (const item of rawRecipients) {
      if (!item || typeof item !== 'object') continue;
      const rName = typeof item.recipientName === 'string' ? item.recipientName.trim().slice(0, 120) : '';
      if (rName.length < 2) {
        skipped.push({ name: rName || '(Empty)', reason: 'Name must be at least 2 characters.' });
        continue;
      }

      const rRole =
        typeof item.roleLabel === 'string' && item.roleLabel.trim()
          ? item.roleLabel.trim().slice(0, 100)
          : baseRole || 'Honored Member';

      const rCitation = baseCitation
        ? baseCitation
            .replace(/\{NAME\}/gi, rName)
            .replace(/\{ROLE\}/gi, rRole)
            .replace(/\{OCCASION\}/gi, baseEventTitle || 'Community Leadership & Impact Initiative')
        : undefined;

      const outcome = db.issueCustomCertificate({
        recipientTitle:
          typeof item.recipientTitle === 'string' && item.recipientTitle.trim()
            ? item.recipientTitle.trim().slice(0, 30)
            : undefined,
        recipientName: rName,
        recipientEmail:
          typeof item.recipientEmail === 'string' && item.recipientEmail.trim()
            ? item.recipientEmail.trim().slice(0, 160)
            : undefined,
        organization:
          typeof item.organization === 'string' && item.organization.trim()
            ? item.organization.trim().slice(0, 160)
            : baseOrg,
        city:
          typeof item.city === 'string' && item.city.trim()
            ? item.city.trim().slice(0, 100)
            : undefined,
        certificateType: body.certificateType as EventCertificateCategory | undefined,
        templateTheme: typeof body.templateTheme === 'string' ? (body.templateTheme.trim() as any) : undefined,
        roleLabel: rRole,
        eventTitle: baseEventTitle,
        eventDate: baseEventDate,
        eventLocation: baseEventLocation,
        issueDate: baseIssueDate,
        customTitle: typeof body.customTitle === 'string' ? body.customTitle.trim().slice(0, 80) : undefined,
        customSubtitle: typeof body.customSubtitle === 'string' ? body.customSubtitle.trim().slice(0, 100) : undefined,
        customKicker: typeof body.customKicker === 'string' ? body.customKicker.trim().slice(0, 120) : undefined,
        customRibbonText: typeof body.customRibbonText === 'string' ? body.customRibbonText.trim().slice(0, 160) : undefined,
        customFootnote: typeof body.customFootnote === 'string' ? body.customFootnote.trim().slice(0, 200) : undefined,
        awardLabel:
          typeof item.awardLabel === 'string' && item.awardLabel.trim()
            ? item.awardLabel.trim().slice(0, 120)
            : baseAwardLabel,
        organizationHeader: typeof body.organizationHeader === 'string' ? body.organizationHeader.trim().slice(0, 140) : undefined,
        organizationSubheader: typeof body.organizationSubheader === 'string' ? body.organizationSubheader.trim().slice(0, 140) : undefined,
        citationText: rCitation,
        includeGoldSeal: body.includeGoldSeal !== false,
        includeQrVerification: body.includeQrVerification !== false,
        signatureCount: body.signatureCount === 2 ? 2 : 1,
        signatoryId: typeof body.signatoryId === 'string' ? body.signatoryId.trim() : undefined,
        signatoryName: typeof body.signatoryName === 'string' ? body.signatoryName.trim().slice(0, 100) : undefined,
        signatoryTitle: typeof body.signatoryTitle === 'string' ? body.signatoryTitle.trim().slice(0, 140) : undefined,
        signatorySignatureUrl: typeof body.signatorySignatureUrl === 'string' ? body.signatorySignatureUrl.trim() : undefined,
        coSignatoryId: typeof body.coSignatoryId === 'string' ? body.coSignatoryId.trim() : undefined,
        coSignatoryName: typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : undefined,
        coSignatoryTitle: typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : undefined,
        coSignatorySignatureUrl: typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : undefined,
        issuedBy: user.userId,
        issuedByName: user.name
      });

      if (outcome.ok && outcome.certificate) {
        issued.push(outcome.certificate);
      } else {
        skipped.push({ name: rName, reason: outcome.error || 'Could not create certificate.' });
      }
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'CUSTOM_CERTIFICATES_BULK_ISSUED',
      entityType: 'EventCertificate',
      details: `Bulk-issued ${issued.length} customized ${body.certificateType || 'Appreciation'} certificate(s) (${skipped.length} skipped) [${body.templateTheme || 'royal-ivory'}].`,
      ipAddress: getClientIp(req)
    });

    res.status(201).json({
      ok: true,
      issued,
      skipped
    });
  }
);

app.post(
  '/api/admin/events/:eventId/certificates',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const outcome = db.issueEventCertificate({
      eventId: req.params.eventId,
      registrationId: typeof body.registrationId === 'string' ? body.registrationId.trim() : undefined,
      recipientName: typeof body.recipientName === 'string' ? body.recipientName.trim().slice(0, 120) : undefined,
      recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().slice(0, 160) : undefined,
      organization: typeof body.organization === 'string' ? body.organization.trim().slice(0, 160) : undefined,
      city: typeof body.city === 'string' ? body.city.trim().slice(0, 100) : undefined,
      certificateType: body.certificateType as EventCertificateCategory | undefined,
      roleLabel: typeof body.roleLabel === 'string' ? body.roleLabel.trim().slice(0, 80) : undefined,
      citationText: typeof body.citationText === 'string' ? body.citationText.trim().slice(0, 500) : undefined,
      signatoryName: typeof body.signatoryName === 'string' ? body.signatoryName.trim().slice(0, 100) : undefined,
      signatoryTitle: typeof body.signatoryTitle === 'string' ? body.signatoryTitle.trim().slice(0, 140) : undefined,
      signatorySignatureUrl: typeof body.signatorySignatureUrl === 'string' ? body.signatorySignatureUrl.trim() : undefined,
      coSignatoryName: typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : undefined,
      coSignatoryTitle: typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : undefined,
      coSignatorySignatureUrl: typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : undefined,
      issuedBy: user.userId,
      issuedByName: user.name
    });

    if (!outcome.ok || !outcome.certificate) {
      return res.status(400).json({ error: outcome.error || 'Could not issue event certificate.' });
    }

    if (!outcome.alreadyExisted) {
      db.logActivity({
        userId: user.userId,
        userName: user.name,
        userRole: user.role,
        action: 'EVENT_CERTIFICATE_ISSUED',
        entityType: 'EventCertificate',
        entityId: outcome.certificate.id,
        details: `Issued ${outcome.certificate.certificateType} E-Certificate (${outcome.certificate.certificateCode}) to ${outcome.certificate.recipientName} for "${outcome.certificate.eventTitle}".`,
        ipAddress: getClientIp(req)
      });
    }

    res.status(outcome.alreadyExisted ? 200 : 201).json({
      ok: true,
      alreadyExisted: Boolean(outcome.alreadyExisted),
      certificate: outcome.certificate
    });
  }
);

app.post(
  '/api/admin/events/:eventId/certificates/bulk',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const eligibleStatuses = Array.isArray(body.eligibleStatuses)
      ? (body.eligibleStatuses.filter((s: unknown) =>
          ['Confirmed', 'Checked In', 'Waitlisted'].includes(String(s))
        ) as EventRegistrationStatus[])
      : (['Confirmed', 'Checked In'] as EventRegistrationStatus[]);

    const result = db.bulkIssueEventCertificates(req.params.eventId, {
      eligibleStatuses,
      certificateType: body.certificateType as EventCertificateCategory | undefined,
      roleLabel: typeof body.roleLabel === 'string' ? body.roleLabel.trim().slice(0, 80) : undefined,
      citationText: typeof body.citationText === 'string' ? body.citationText.trim().slice(0, 500) : undefined,
      signatoryName: typeof body.signatoryName === 'string' ? body.signatoryName.trim().slice(0, 100) : undefined,
      signatoryTitle: typeof body.signatoryTitle === 'string' ? body.signatoryTitle.trim().slice(0, 140) : undefined,
      signatorySignatureUrl: typeof body.signatorySignatureUrl === 'string' ? body.signatorySignatureUrl.trim() : undefined,
      coSignatoryName: typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : undefined,
      coSignatoryTitle: typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : undefined,
      coSignatorySignatureUrl: typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : undefined,
      issuedBy: user.userId,
      issuedByName: user.name
    });

    if (!result.ok) {
      return res.status(404).json({ error: result.error || 'Event not found.' });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATES_BULK_ISSUED',
      entityType: 'Event',
      entityId: req.params.eventId,
      details: `Bulk-issued ${result.issued.length} new E-Certificate(s) (${result.alreadyIssuedCount} already issued, ${result.skippedCount} skipped).`,
      ipAddress: getClientIp(req)
    });

    res.json(result);
  }
);

app.post(
  '/api/admin/events/:eventId/certificates/apply-co-signatory',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const coSignatoryName = typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : '';
    const coSignatoryTitle = typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : '';
    const coSignatorySignatureUrl =
      typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : '';

    const result = db.applyEventCoSignatoryToCertificates(req.params.eventId, {
      coSignatoryName,
      coSignatoryTitle,
      coSignatorySignatureUrl
    });

    if (!result.ok) {
      return res.status(404).json({ error: result.error || 'Event not found.' });
    }

    if (body.saveAsEventDefault !== false) {
      db.updateEvent(req.params.eventId, {
        certificateGuestSpeakerName: coSignatoryName,
        certificateGuestSpeakerTitle: coSignatoryTitle,
        certificateGuestSpeakerSignatureUrl: coSignatorySignatureUrl
      });
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATES_CO_SIGNATORY_SYNCED',
      entityType: 'Event',
      entityId: req.params.eventId,
      details: `Synced Guest Speaker / Co-Signatory (${coSignatoryName || 'Cleared'}) across ${result.updatedCount} existing E-Certificate(s).`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true, updatedCount: result.updatedCount });
  }
);

app.patch(
  '/api/admin/event-certificates/:id',
  requireAuth(CERT_ADMIN_ROLES),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updated = db.updateEventCertificate(req.params.id, {
      recipientTitle: typeof body.recipientTitle === 'string' ? body.recipientTitle.trim().slice(0, 30) : undefined,
      recipientName: typeof body.recipientName === 'string' ? body.recipientName.trim().slice(0, 120) : undefined,
      recipientEmail: typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().slice(0, 160) : undefined,
      organization: typeof body.organization === 'string' ? body.organization.trim().slice(0, 160) : undefined,
      city: typeof body.city === 'string' ? body.city.trim().slice(0, 100) : undefined,
      eventTitle: typeof body.eventTitle === 'string' ? body.eventTitle.trim().slice(0, 180) : undefined,
      eventDate: typeof body.eventDate === 'string' ? body.eventDate.trim().slice(0, 60) : undefined,
      eventLocation: typeof body.eventLocation === 'string' ? body.eventLocation.trim().slice(0, 140) : undefined,
      issueDate: typeof body.issueDate === 'string' ? body.issueDate.trim().slice(0, 60) : undefined,
      certificateType: body.certificateType as EventCertificateCategory | undefined,
      templateTheme: typeof body.templateTheme === 'string' ? body.templateTheme.trim() as any : undefined,
      roleLabel: typeof body.roleLabel === 'string' ? body.roleLabel.trim().slice(0, 100) : undefined,
      customTitle: typeof body.customTitle === 'string' ? body.customTitle.trim().slice(0, 80) : undefined,
      customSubtitle: typeof body.customSubtitle === 'string' ? body.customSubtitle.trim().slice(0, 100) : undefined,
      customKicker: typeof body.customKicker === 'string' ? body.customKicker.trim().slice(0, 120) : undefined,
      customRibbonText: typeof body.customRibbonText === 'string' ? body.customRibbonText.trim().slice(0, 160) : undefined,
      customFootnote: typeof body.customFootnote === 'string' ? body.customFootnote.trim().slice(0, 200) : undefined,
      awardLabel: typeof body.awardLabel === 'string' ? body.awardLabel.trim().slice(0, 120) : undefined,
      organizationHeader: typeof body.organizationHeader === 'string' ? body.organizationHeader.trim().slice(0, 140) : undefined,
      organizationSubheader: typeof body.organizationSubheader === 'string' ? body.organizationSubheader.trim().slice(0, 140) : undefined,
      includeGoldSeal: typeof body.includeGoldSeal === 'boolean' ? body.includeGoldSeal : undefined,
      includeQrVerification: typeof body.includeQrVerification === 'boolean' ? body.includeQrVerification : undefined,
      signatureCount: body.signatureCount === 1 || body.signatureCount === 2 ? body.signatureCount : undefined,
      citationText: typeof body.citationText === 'string' ? body.citationText.trim().slice(0, 1200) : undefined,
      signatoryId: typeof body.signatoryId === 'string' ? body.signatoryId.trim() : undefined,
      signatoryName: typeof body.signatoryName === 'string' ? body.signatoryName.trim().slice(0, 100) : undefined,
      signatoryTitle: typeof body.signatoryTitle === 'string' ? body.signatoryTitle.trim().slice(0, 140) : undefined,
      signatorySignatureUrl: typeof body.signatorySignatureUrl === 'string' ? body.signatorySignatureUrl.trim() : undefined,
      coSignatoryId: typeof body.coSignatoryId === 'string' ? body.coSignatoryId.trim() : undefined,
      coSignatoryName: typeof body.coSignatoryName === 'string' ? body.coSignatoryName.trim().slice(0, 100) : undefined,
      coSignatoryTitle: typeof body.coSignatoryTitle === 'string' ? body.coSignatoryTitle.trim().slice(0, 140) : undefined,
      coSignatorySignatureUrl: typeof body.coSignatorySignatureUrl === 'string' ? body.coSignatorySignatureUrl.trim() : undefined
    });
    if (!updated) return res.status(404).json({ error: 'E-Certificate record not found.' });

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATE_UPDATED',
      entityType: 'EventCertificate',
      entityId: updated.id,
      details: `Updated E-Certificate ${updated.certificateCode} for ${updated.recipientName}.`,
      ipAddress: getClientIp(req)
    });
    res.json(updated);
  }
);

app.patch(
  '/api/admin/event-certificates/:id/status',
  requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const { status, reason } = req.body || {};
    if (status !== 'Active' && status !== 'Revoked') {
      return res.status(400).json({ error: 'Status must be Active or Revoked.' });
    }
    const updated = db.updateEventCertificateStatus(
      req.params.id,
      status as EventCertificateStatus,
      { userId: user.userId, name: user.name },
      typeof reason === 'string' ? reason.slice(0, 300) : undefined
    );
    if (!updated) return res.status(404).json({ error: 'E-Certificate not found.' });

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: status === 'Revoked' ? 'EVENT_CERTIFICATE_REVOKED' : 'EVENT_CERTIFICATE_REINSTATED',
      entityType: 'EventCertificate',
      entityId: updated.id,
      details: `${status === 'Revoked' ? 'Revoked' : 'Reinstated'} E-Certificate ${updated.certificateCode} (${updated.recipientName}).`,
      ipAddress: getClientIp(req)
    });
    res.json(updated);
  }
);

app.post(
  '/api/admin/event-certificates/:id/notify',
  requireAuth(CERT_ADMIN_ROLES),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const cert = db.getEventCertificateById(req.params.id);
    if (!cert) return res.status(404).json({ error: 'E-Certificate not found.' });
    if (cert.status === 'Revoked') {
      return res.status(403).json({ error: 'Cannot email a revoked E-Certificate.' });
    }
    const targetEmail = (req.body?.email || cert.recipientEmail || '').trim().toLowerCase();
    if (!targetEmail || !isValidEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Recipient does not have a valid email address.' });
    }
    const ccRaw = String(req.body?.cc || '').trim();
    const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim() : '';
    const attachPdf = req.body?.attachPdf !== false;

    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();
    const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';

    let pdfAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
    if (attachPdf) {
      try {
        const signatory = db.getSignatoryById(cert.signatoryId);
        const coSignatory = db.getSignatoryById(cert.coSignatoryId);
        const pdfBuffer = await generateEventCertificatePdfBuffer({
          certificate: cert,
          siteUrl,
          signatory,
          coSignatory
        });
        const cleanRecipient = cert.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
        pdfAttachment = {
          filename: `NexGen-Certificate-${cert.certificateCode}-${cleanRecipient}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf'
        };
      } catch (pdfErr) {
        console.warn('[CertificateEmail] Failed to build PDF attachment, sending link fallback:', pdfErr);
      }
    }

    const template = buildEventCertificateEmail({
      recipientName: cert.recipientName,
      recipientTitle: cert.recipientTitle,
      certificateId: cert.id,
      certificateCode: cert.certificateCode,
      verificationToken: cert.verificationToken,
      eventTitle: cert.eventTitle,
      eventDate: cert.eventDate,
      eventLocation: cert.eventLocation,
      certificateType: cert.certificateType,
      roleLabel: cert.roleLabel,
      awardLabel: cert.awardLabel,
      customNote,
      isStandalone: cert.isStandalone,
      hasPdfAttachment: Boolean(pdfAttachment),
      siteUrl
    });

    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const result = await sendCouncilEmail({
      to: targetEmail,
      ...(ccRaw ? { cc: ccRaw } : {}),
      subject: template.subject,
      html: template.html,
      message: template.message,
      buttons: template.buttons,
      fromName: senderName,
      fromEmail: senderEmail,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      siteUrl,
      ...(pdfAttachment ? { attachments: [pdfAttachment] } : {})
    });

    db.addEmailLog({
      resendId: result.data?.id,
      fromName: senderName,
      fromEmail: senderEmail,
      to: [targetEmail],
      cc: ccRaw ? parseRecipientList(ccRaw).valid : [],
      bcc: [],
      subject: template.subject,
      message: template.message,
      html: template.html,
      buttons: template.buttons,
      replyTo: emailConfig.replyTo,
      logoUrl: emailConfig.logoUrl,
      status: result.success ? 'Sent' : 'Failed',
      error: result.error,
      sentByUserId: user.userId,
      sentByName: user.name
    });

    if (!result.success) {
      return res.status(result.statusCode || 500).json({
        error: result.error || 'Failed to dispatch E-Certificate email.'
      });
    }

    const updated = db.markEventCertificateEmailSent(cert.id, targetEmail) || cert;
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATE_EMAILED',
      entityType: 'EventCertificate',
      entityId: cert.id,
      details: `Sent Certificate (${cert.certificateCode}) email to ${targetEmail}${pdfAttachment ? ' with attached PDF' : ''}.`,
      ipAddress: getClientIp(req)
    });

    res.json({ ok: true, certificate: updated, emailId: result.data?.id, attachedPdf: Boolean(pdfAttachment) });
  }
);

app.post(
  '/api/admin/event-certificates/bulk-notify',
  requireAuth(CERT_ADMIN_ROLES),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const rawIds = Array.isArray(req.body?.certificateIds) ? req.body.certificateIds : [];
    const ids: string[] = Array.from(
      new Set(rawIds.map((v: unknown) => String(v || '').trim()).filter(Boolean))
    );

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Please select at least one certificate to email.' });
    }
    if (ids.length > 200) {
      return res.status(400).json({ error: 'Maximum 200 certificates can be emailed per batch.' });
    }

    const ccRaw = String(req.body?.cc || '').trim();
    const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim() : '';
    const attachPdf = req.body?.attachPdf !== false;

    const settings = db.getSettings();
    const emailConfig = db.getEmailSenderConfig();
    const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';
    const senderEmail = 'admin@nexgencouncil.bond';
    const senderName = emailConfig.senderName || 'NexGen Council';

    const results: Array<{
      id: string;
      certificateCode: string;
      recipientName: string;
      email: string;
      status: 'sent' | 'failed' | 'skipped';
      error?: string;
      attachedPdf?: boolean;
    }> = [];

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    for (const certId of ids) {
      const cert = db.getEventCertificateById(certId);
      if (!cert) {
        skippedCount++;
        results.push({
          id: certId,
          certificateCode: '-',
          recipientName: 'Unknown',
          email: '',
          status: 'skipped',
          error: 'Certificate record not found.'
        });
        continue;
      }

      if (cert.status === 'Revoked') {
        skippedCount++;
        results.push({
          id: cert.id,
          certificateCode: cert.certificateCode,
          recipientName: cert.recipientName,
          email: cert.recipientEmail || '',
          status: 'skipped',
          error: 'Certificate is revoked.'
        });
        continue;
      }

      const targetEmail = (cert.recipientEmail || '').trim().toLowerCase();
      if (!targetEmail || !isValidEmailAddress(targetEmail)) {
        skippedCount++;
        results.push({
          id: cert.id,
          certificateCode: cert.certificateCode,
          recipientName: cert.recipientName,
          email: cert.recipientEmail || '',
          status: 'skipped',
          error: 'No valid email address on file.'
        });
        continue;
      }

      let pdfAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
      if (attachPdf) {
        try {
          const signatory = db.getSignatoryById(cert.signatoryId);
          const coSignatory = db.getSignatoryById(cert.coSignatoryId);
          const pdfBuffer = await generateEventCertificatePdfBuffer({
            certificate: cert,
            siteUrl,
            signatory,
            coSignatory
          });
          const cleanRecipient = cert.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_');
          pdfAttachment = {
            filename: `NexGen-Certificate-${cert.certificateCode}-${cleanRecipient}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf'
          };
        } catch (pdfErr) {
          console.warn(`[BulkCertEmail] PDF build failed for ${cert.certificateCode}:`, pdfErr);
        }
      }

      const template = buildEventCertificateEmail({
        recipientName: cert.recipientName,
        recipientTitle: cert.recipientTitle,
        certificateId: cert.id,
        certificateCode: cert.certificateCode,
        verificationToken: cert.verificationToken,
        eventTitle: cert.eventTitle,
        eventDate: cert.eventDate,
        eventLocation: cert.eventLocation,
        certificateType: cert.certificateType,
        roleLabel: cert.roleLabel,
        awardLabel: cert.awardLabel,
        customNote,
        isStandalone: cert.isStandalone,
        hasPdfAttachment: Boolean(pdfAttachment),
        siteUrl
      });

      const sendResult = await sendCouncilEmail({
        to: targetEmail,
        ...(ccRaw ? { cc: ccRaw } : {}),
        subject: template.subject,
        html: template.html,
        message: template.message,
        buttons: template.buttons,
        fromName: senderName,
        fromEmail: senderEmail,
        replyTo: emailConfig.replyTo,
        logoUrl: emailConfig.logoUrl,
        siteUrl,
        ...(pdfAttachment ? { attachments: [pdfAttachment] } : {})
      });

      db.addEmailLog({
        resendId: sendResult.data?.id,
        fromName: senderName,
        fromEmail: senderEmail,
        to: [targetEmail],
        cc: ccRaw ? parseRecipientList(ccRaw).valid : [],
        bcc: [],
        subject: template.subject,
        message: template.message,
        html: template.html,
        buttons: template.buttons,
        replyTo: emailConfig.replyTo,
        logoUrl: emailConfig.logoUrl,
        status: sendResult.success ? 'Sent' : 'Failed',
        error: sendResult.error,
        sentByUserId: user.userId,
        sentByName: user.name
      });

      if (sendResult.success) {
        sentCount++;
        db.markEventCertificateEmailSent(cert.id, targetEmail);
        results.push({
          id: cert.id,
          certificateCode: cert.certificateCode,
          recipientName: cert.recipientName,
          email: targetEmail,
          status: 'sent',
          attachedPdf: Boolean(pdfAttachment)
        });
      } else {
        failedCount++;
        results.push({
          id: cert.id,
          certificateCode: cert.certificateCode,
          recipientName: cert.recipientName,
          email: targetEmail,
          status: 'failed',
          error: sendResult.error || 'Email delivery failed.'
        });
      }

      // Gentle throttle between sends to stay within email provider rate limits
      await new Promise(resolve => setTimeout(resolve, 180));
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATES_BULK_EMAILED',
      entityType: 'EventCertificate',
      details: `Bulk-emailed certificates: ${sentCount} sent, ${failedCount} failed, ${skippedCount} skipped (total ${ids.length}).`,
      ipAddress: getClientIp(req)
    });

    res.json({
      ok: true,
      sentCount,
      failedCount,
      skippedCount,
      results
    });
  }
);

app.post(
  '/api/admin/event-certificates/bulk-download',
  requireAuth(['SUPER_ADMIN', 'ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VIEWER']),
  async (req, res) => {
    const user = (req as any).user as AuthSession;
    const rawIds = Array.isArray(req.body?.certificateIds) ? req.body.certificateIds : [];
    const ids: string[] = Array.from(
      new Set(rawIds.map((v: unknown) => String(v || '').trim()).filter(Boolean))
    );

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Please select at least one certificate to download.' });
    }
    if (ids.length > 150) {
      return res.status(400).json({ error: 'Maximum 150 certificates can be downloaded in a single ZIP.' });
    }

    const settings = db.getSettings();
    const siteUrl = settings.siteUrl || getSiteBaseUrl(req) || 'https://nexgencouncil.bond';
    const zip = new JSZip();
    const usedNames = new Set<string>();
    let packagedCount = 0;

    for (let i = 0; i < ids.length; i++) {
      const cert = db.getEventCertificateById(ids[i]);
      if (!cert) continue;

      try {
        const signatory = db.getSignatoryById(cert.signatoryId);
        const coSignatory = db.getSignatoryById(cert.coSignatoryId);
        const pdfBuffer = await generateEventCertificatePdfBuffer({
          certificate: cert,
          siteUrl,
          signatory,
          coSignatory
        });

        const idxPrefix = String(packagedCount + 1).padStart(2, '0');
        const safeName = cert.recipientName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 50) || 'Recipient';
        const safeCode = cert.certificateCode.replace(/[^a-zA-Z0-9_-]/g, '-');
        let fileName = `${idxPrefix}_${safeName}_${safeCode}.pdf`;
        let dup = 2;
        while (usedNames.has(fileName)) {
          fileName = `${idxPrefix}_${safeName}_${safeCode}_${dup++}.pdf`;
        }
        usedNames.add(fileName);

        zip.file(fileName, pdfBuffer);
        db.incrementEventCertificateDownload(cert.id);
        packagedCount++;
      } catch (err) {
        console.warn(`[BulkCertDownload] Failed to build PDF for ${cert.certificateCode}:`, err);
      }
    }

    if (packagedCount === 0) {
      return res.status(404).json({ error: 'No matching certificates could be generated for download.' });
    }

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    const stamp = new Date().toISOString().slice(0, 10);
    const zipName = `NexGen-Certificates-Batch-${stamp}-${packagedCount}.zip`;

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATES_BULK_DOWNLOADED',
      entityType: 'EventCertificate',
      details: `Bulk-downloaded ${packagedCount} certificate PDF(s) as ${zipName}.`,
      ipAddress: getClientIp(req)
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.send(zipBuffer);
  }
);

app.delete(
  '/api/admin/event-certificates/:id',
  requireAuth(['ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR']),
  (req, res) => {
    const user = (req as any).user as AuthSession;
    const target = db.getEventCertificateById(req.params.id);
    const ok = db.deleteEventCertificate(req.params.id);
    if (!ok) return res.status(404).json({ error: 'E-Certificate not found.' });

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EVENT_CERTIFICATE_DELETED',
      entityType: 'EventCertificate',
      entityId: req.params.id,
      details: `Deleted E-Certificate ${target?.certificateCode || req.params.id} (${target?.recipientName || ''}).`,
      ipAddress: getClientIp(req)
    });
    res.json({ ok: true });
  }
);

app.get('/api/event-certificates/verify/:codeOrToken', appointmentVerifyLimiter, (req, res) => {
  const key = (req.params.codeOrToken || '').trim();
  const cert = db.getEventCertificateByToken(key) || db.getEventCertificateByCode(key);
  if (!cert) {
    return res.status(404).json({
      found: false,
      effectiveStatus: 'NOT FOUND',
      organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
      documentType: 'Official Event E-Certificate'
    });
  }
  return res.json({
    found: true,
    effectiveStatus: cert.status === 'Revoked' ? 'REVOKED' : 'ACTIVE',
    organizationName: 'NexGen Women Empowerment & Youth Leadership Council',
    documentType: `Official Certificate of ${cert.certificateType}`,
    certificate: cert
  });
});

app.get('/api/event-certificates/:id/pdf', async (req, res) => {
  const cert = db.getEventCertificateById(req.params.id);
  if (!cert) {
    return res.status(404).json({ error: 'Event E-Certificate not found.' });
  }

  const session = getSession(req);
  const roleNorm = normalizeRole(session?.role);
  const isAdminViewer = Boolean(
    session &&
      ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'EVENT_COORDINATOR', 'VOLUNTEER_MANAGER', 'VIEWER'].includes(
        roleNorm
      )
  );

  const providedToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  let tokenMatches = false;
  if (providedToken && cert.verificationToken) {
    const a = Buffer.from(providedToken, 'utf8');
    const b = Buffer.from(cert.verificationToken, 'utf8');
    tokenMatches = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!isAdminViewer && !tokenMatches) {
    return res.status(401).json({ error: 'Verification token or administrative session required.' });
  }

  if (!isAdminViewer && cert.status === 'Revoked') {
    return res.status(403).json({ error: 'This E-Certificate has been revoked and download is disabled.' });
  }

  try {
    const settings = db.getSettings();
    const signatory = db.getSignatoryById(cert.signatoryId);
    const coSignatory = db.getSignatoryById(cert.coSignatoryId);
    const pdfBuffer = await generateEventCertificatePdfBuffer({
      certificate: cert,
      siteUrl: settings.siteUrl || getSiteBaseUrl(req),
      signatory,
      coSignatory
    });

    db.incrementEventCertificateDownload(cert.id);

    const dispositionType = req.query.disposition === 'inline' ? 'inline' : 'attachment';
    const safeFileName = `NexGen-Certificate-${cert.certificateCode.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${dispositionType}; filename="${safeFileName}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('[EventCertificatePDF] Generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate official E-Certificate PDF.' });
  }
});

// 7. News
app.get('/api/news', (req, res) => {
  const session = getSession(req);
  const isManager =
    session &&
    ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER'].includes(normalizeRole(session.role));
  const news = db.getNews(!isManager);
  res.json(news);
});

app.post('/api/news', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), async (req, res) => {
  const body = req.body || {};
  if (!body.title || (!body.content && !body.summary)) {
    return res.status(400).json({ error: 'Title and article content or summary are required.' });
  }
  const slug = (body.slug || body.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const user = (req as any).user;
  const articleBody = String(body.content || body.summary || '').trim();
  const rawCover = typeof body.coverImage === 'string'
    ? body.coverImage.trim()
    : typeof body.image === 'string'
      ? body.image.trim()
      : '';
  const coverImage = rawCover.startsWith('uploads/') ? `/${rawCover}` : rawCover;
  const nextStatus: 'Published' | 'Draft' = body.status === 'Draft' ? 'Draft' : 'Published';
  const newsItem = db.createNews({
    title: String(body.title).trim(),
    slug,
    category: body.category || 'Announcement',
    author: body.author || user.name,
    authorRole: body.authorRole || 'Editorial Board',
    coverImage,
    imageAlt: typeof body.imageAlt === 'string' && body.imageAlt.trim() ? body.imageAlt.trim().slice(0, 220) : undefined,
    summary: body.summary || articleBody.slice(0, 160),
    content: articleBody,
    publishedAt: body.publishedAt || new Date().toISOString(),
    status: nextStatus,
    featured: Boolean(body.featured),
    tags: body.tags,
    readTimeMinutes: body.readTimeMinutes,
    seoTitle: body.seoTitle,
    seoDescription: body.seoDescription,
    seoKeywords: body.seoKeywords,
    canonicalUrl: body.canonicalUrl,
    createdBy: user.userId,
    createdByName: user.name,
    updatedByName: user.name
  });

  const { record: syncedNews } = await syncEntityImageFilename('news', newsItem.id);
  const finalNews = syncedNews || newsItem;

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: nextStatus === 'Draft' ? 'ADMIN_CREATED_DRAFT' : 'NEWS_POSTED',
    entityType: 'News',
    entityId: finalNews.id,
    details: `${nextStatus === 'Draft' ? 'Created news draft' : 'Published news article'}: "${finalNews.title}"`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(finalNews);
});

app.put('/api/news/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), async (req, res) => {
  const existing = db.getNews(false).find(n => n.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Article not found' });
  const user = (req as any).user as AuthSession;
  const body = { ...(req.body || {}), updatedByName: user.name };
  if (body.coverImage === undefined && typeof body.image === 'string') {
    body.coverImage = body.image;
  }
  const updated = db.updateNews(req.params.id, body);
  if (!updated) return res.status(404).json({ error: 'Article not found' });
  const { record: syncedNews } = await syncEntityImageFilename('news', updated.id);
  const finalNews = syncedNews || updated;

  const transitionedToLive = existing.status === 'Draft' && finalNews.status === 'Published';
  const isStillDraft = finalNews.status === 'Draft';
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: transitionedToLive ? 'ADMIN_PUBLISHED_DRAFT' : isStillDraft ? 'ADMIN_UPDATED_DRAFT' : 'NEWS_UPDATED',
    entityType: 'News',
    entityId: finalNews.id,
    details: transitionedToLive
      ? `Published news article from draft: "${finalNews.title}"`
      : isStillDraft
        ? `Updated news draft: "${finalNews.title}"`
        : `Updated news article & SEO metadata: "${finalNews.title}"`,
    ipAddress: getClientIp(req)
  });
  res.json(finalNews);
});

app.delete('/api/news/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const existing = db.getNews(false).find(n => n.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Article not found' });
  db.deleteNews(req.params.id);
  const user = (req as any).user as AuthSession;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: existing?.status === 'Draft' ? 'ADMIN_DELETED_DRAFT' : 'NEWS_DELETED',
    entityType: 'News',
    entityId: req.params.id,
    details: `${existing?.status === 'Draft' ? 'Deleted news draft' : 'Deleted news article'}: "${existing?.title || req.params.id}"`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 8. Team
app.get('/api/team', (req, res) => {
  const session = getSession(req);
  const isManager = session && ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER'].includes(normalizeRole(session.role));
  const team = db.getTeam(!isManager);
  res.json(team);
});

const TEAM_ALLOWED_FIELDS = [
  'name', 'position', 'department', 'bio', 'email', 'phone',
  'linkedin', 'linkedinUrl', 'twitter', 'twitterUrl', 'photo', 'avatar', 'image', 'imageAlt', 'featured', 'active', 'displayOrder'
] as const;

app.post('/api/team', requireAuth(['ADMIN', 'CONTENT_MANAGER']), async (req, res) => {
  const user = (req as any).user as AuthSession;
  const safePayload = pickAllowed<any>(req.body, TEAM_ALLOWED_FIELDS);
  safePayload.createdBy = user.userId;
  safePayload.createdByName = user.name;
  safePayload.updatedByName = user.name;
  const member = db.createTeamMember(safePayload as any);
  const { record } = await syncEntityImageFilename('team', member.id);
  const finalMember = record || member;
  if (finalMember.active === false) {
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'ADMIN_CREATED_DRAFT',
      entityType: 'Team Profile',
      entityId: finalMember.id,
      details: `Created inactive team profile draft: "${finalMember.name}"`,
      ipAddress: getClientIp(req)
    });
  }
  res.status(201).json(finalMember);
});

app.put('/api/team/reorder', requireAuth(['ADMIN', 'CONTENT_MANAGER']), (req, res) => {
  const { orderedIds } = req.body;
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }
  const updatedTeam = db.reorderTeamMembers(orderedIds);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'TEAM_REORDERED',
    entityType: 'TeamMember',
    details: `Updated leadership display sequence (${orderedIds.length} members ordered).`,
    ipAddress: req.ip || 'unknown'
  });
  res.json(updatedTeam);
});

app.put('/api/team/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER']), async (req, res) => {
  const existing = db.getTeam(false).find(t => t.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Team member not found' });
  const user = (req as any).user as AuthSession;
  const safePatch = pickAllowed<any>(req.body, TEAM_ALLOWED_FIELDS);
  safePatch.updatedByName = user.name;
  const updated = db.updateTeamMember(req.params.id, safePatch);
  if (!updated) return res.status(404).json({ error: 'Team member not found' });
  const { record } = await syncEntityImageFilename('team', updated.id);
  const finalMember = record || updated;

  if (existing.active === false && finalMember.active === true) {
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'ADMIN_PUBLISHED_DRAFT',
      entityType: 'Team Profile',
      entityId: finalMember.id,
      details: `Published team profile from draft: "${finalMember.name}"`,
      ipAddress: getClientIp(req)
    });
  } else if (finalMember.active === false) {
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'ADMIN_UPDATED_DRAFT',
      entityType: 'Team Profile',
      entityId: finalMember.id,
      details: `Updated inactive team profile draft: "${finalMember.name}"`,
      ipAddress: getClientIp(req)
    });
  }
  res.json(finalMember);
});

app.delete('/api/team/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER']), (req, res) => {
  const existing = db.getTeam(false).find(t => t.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Team member not found' });
  db.deleteTeamMember(req.params.id);
  const user = (req as any).user as AuthSession;
  if (existing?.active === false) {
    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'ADMIN_DELETED_DRAFT',
      entityType: 'Team Profile',
      entityId: req.params.id,
      details: `Deleted inactive team profile draft: "${existing.name}"`,
      ipAddress: getClientIp(req)
    });
  }
  res.json({ ok: true });
});

// 9. Gallery
app.get('/api/gallery', (req, res) => {
  res.json(db.getGallery());
});

const GALLERY_ALLOWED_FIELDS = [
  'title', 'category', 'description', 'imageUrl', 'image', 'imageAlt', 'eventDate', 'featured', 'tags', 'displayOrder'
] as const;

app.post('/api/gallery', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR']), async (req, res) => {
  const safePayload = pickAllowed<any>(req.body, GALLERY_ALLOWED_FIELDS);
  const item = db.createGalleryItem(safePayload as any);
  const { record } = await syncEntityImageFilename('gallery', item.id);
  res.status(201).json(record || item);
});

app.put('/api/gallery/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR']), async (req, res) => {
  const safePatch = pickAllowed(req.body, GALLERY_ALLOWED_FIELDS);
  const updated = db.updateGalleryItem(req.params.id, safePatch);
  if (!updated) {
    return res.status(404).json({ error: 'Gallery item not found' });
  }
  const { record: syncedGallery } = await syncEntityImageFilename('gallery', updated.id);
  const finalGallery = syncedGallery || updated;
  const currentUser = (req as any).user;
  db.logActivity({
    userId: currentUser.userId,
    userName: currentUser.name,
    userRole: currentUser.role,
    action: 'GALLERY_UPDATED',
    entityType: 'Gallery',
    entityId: req.params.id,
    details: `Updated gallery item "${finalGallery.title}" (${finalGallery.category}).`,
    ipAddress: getClientIp(req)
  });
  res.json(finalGallery);
});

app.delete('/api/gallery/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR']), (req, res) => {
  db.deleteGalleryItem(req.params.id);
  res.json({ ok: true });
});

// 9b. FAQs
app.get('/api/faqs', (req, res) => {
  const session = getSession(req);
  const isManager =
    session &&
    ['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER'].includes(normalizeRole(session.role));
  res.json(db.getFaqs(!isManager));
});

app.post('/api/faqs', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const body = req.body || {};
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  const answer = typeof body.answer === 'string' ? body.answer.trim() : '';
  const category = typeof body.category === 'string' && body.category.trim()
    ? body.category.trim().slice(0, 80)
    : 'About NexGen Council';

  if (question.length < 3 || answer.length < 5) {
    return res.status(400).json({ error: 'Please provide both a valid FAQ question and answer.' });
  }

  const user = (req as any).user as AuthSession;
  const isActive = body.active !== undefined ? Boolean(body.active) : true;
  const created = db.createFaq({
    category,
    question: question.slice(0, 400),
    answer: answer.slice(0, 4000),
    displayOrder: typeof body.displayOrder === 'number' ? body.displayOrder : Number(body.displayOrder) || 0,
    active: isActive,
    createdBy: user.userId,
    createdByName: user.name,
    updatedByName: user.name
  });

  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: isActive ? 'FAQ_CREATED' : 'ADMIN_CREATED_DRAFT',
    entityType: 'FAQ',
    entityId: created.id,
    details: `${isActive ? 'Created FAQ' : 'Created hidden FAQ draft'} in "${created.category}": "${created.question.slice(0, 80)}"`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(created);
});

app.put('/api/faqs/reorder', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }
  const cleanIds = orderedIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  const reordered = db.reorderFaqs(cleanIds);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'FAQ_REORDERED',
    entityType: 'FAQ',
    details: `Updated FAQ display order (${cleanIds.length} entries).`,
    ipAddress: getClientIp(req)
  });
  res.json(reordered);
});

app.put('/api/faqs/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const existing = db.getFaqs(false).find(f => f.id === req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'FAQ not found' });
  }
  const body = req.body || {};
  if (body.question !== undefined && (typeof body.question !== 'string' || body.question.trim().length < 3)) {
    return res.status(400).json({ error: 'FAQ question must be at least 3 characters.' });
  }
  if (body.answer !== undefined && (typeof body.answer !== 'string' || body.answer.trim().length < 5)) {
    return res.status(400).json({ error: 'FAQ answer must be at least 5 characters.' });
  }

  const user = (req as any).user as AuthSession;
  const updates: Record<string, any> = { updatedByName: user.name };
  if (typeof body.category === 'string' && body.category.trim()) updates.category = body.category.trim().slice(0, 80);
  if (typeof body.question === 'string') updates.question = body.question.trim().slice(0, 400);
  if (typeof body.answer === 'string') updates.answer = body.answer.trim().slice(0, 4000);
  if (body.displayOrder !== undefined && Number.isFinite(Number(body.displayOrder))) {
    updates.displayOrder = Number(body.displayOrder);
  }
  if (typeof body.active === 'boolean') updates.active = body.active;

  const updated = db.updateFaq(req.params.id, updates);
  if (!updated) {
    return res.status(404).json({ error: 'FAQ not found' });
  }

  const transitionedToLive = existing.active === false && updated.active === true;
  const isStillHidden = updated.active === false;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: transitionedToLive ? 'ADMIN_PUBLISHED_DRAFT' : isStillHidden ? 'ADMIN_UPDATED_DRAFT' : 'FAQ_UPDATED',
    entityType: 'FAQ',
    entityId: updated.id,
    details: transitionedToLive
      ? `Published FAQ from draft: "${updated.question.slice(0, 80)}"`
      : `Updated FAQ "${updated.question.slice(0, 80)}" (${updated.active ? 'Published' : 'Hidden'}).`,
    ipAddress: getClientIp(req)
  });

  res.json(updated);
});

app.delete('/api/faqs/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const existing = db.getFaqs(false).find(f => f.id === req.params.id);
  const removed = db.deleteFaq(req.params.id);
  if (!removed) {
    return res.status(404).json({ error: 'FAQ not found' });
  }
  const user = (req as any).user as AuthSession;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: existing?.active === false ? 'ADMIN_DELETED_DRAFT' : 'FAQ_DELETED',
    entityType: 'FAQ',
    entityId: req.params.id,
    details: `${existing?.active === false ? 'Deleted hidden FAQ draft' : 'Deleted FAQ'} "${existing?.question?.slice(0, 80) || req.params.id}".`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 10. Contact & Support Widget Inquiries (Structured Helpdesk Queue)
app.post(['/api/contact', '/api/contacts', '/api/support-widget'], publicIntakeLimiter, requireTurnstile('contact_support'), (req, res) => {
  const { name, email, phone, whatsapp, source, channel, subject, message, priority, sessionId } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const cleanSubject = (typeof subject === 'string' && subject.trim()) ? subject.trim() : 'General Inquiry';
  const cleanMessage = typeof message === 'string' ? message.trim() : '';
  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
  const explicitWhatsapp = typeof whatsapp === 'string' ? whatsapp.trim() : '';
  const cleanPriority: 'Normal' | 'Urgent' = priority === 'Urgent' ? 'Urgent' : 'Normal';
  const cleanSessionId = typeof sessionId === 'string' && /^[a-zA-Z0-9_-]{6,100}$/.test(sessionId.trim())
    ? sessionId.trim()
    : undefined;

  const querySource = typeof req.query?.source === 'string' ? req.query.source.trim().toLowerCase() : '';
  const bodySource = typeof source === 'string' ? source.trim().toLowerCase() : '';
  const bodyChannel = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  const rawOriginHint = bodySource || bodyChannel || querySource;

  const widgetOnlySubjects = [
    'Certificate / Cohort Verification',
    'Volunteer / Fellowship Application',
    'Event / Meeting Access Issue',
    'Website / Portal Bug Report'
  ];

  let normalizedSource: 'Support Widget' | 'Contact Page' = 'Contact Page';
  if (req.path === '/api/support-widget' || rawOriginHint.includes('widget')) {
    normalizedSource = 'Support Widget';
  } else if (rawOriginHint.includes('contact')) {
    normalizedSource = 'Contact Page';
  } else if (explicitWhatsapp.length > 0 || widgetOnlySubjects.includes(cleanSubject)) {
    normalizedSource = 'Support Widget';
  }

  const cleanWhatsapp =
    normalizedSource === 'Support Widget'
      ? (explicitWhatsapp || cleanPhone)
      : explicitWhatsapp;

  if (!cleanName || !cleanEmail || !cleanMessage) {
    return res.status(400).json({ error: 'Name, email, and message are required.' });
  }
  if (normalizedSource === 'Support Widget' && cleanWhatsapp.replace(/\D/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid WhatsApp number is required for Support Widget inquiries.' });
  }

  const contact = db.createContact({
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone || cleanWhatsapp || undefined,
    whatsapp: cleanWhatsapp || undefined,
    source: normalizedSource,
    aiConversationId: cleanSessionId,
    subject: cleanSubject,
    message: cleanMessage,
    priority: cleanPriority
  });
  db.logActivity({
    userId: 'public_visitor',
    userName: cleanName,
    userRole: 'VISITOR',
    action: 'CONTACT_SUBMITTED',
    entityType: 'ContactMessage',
    entityId: contact.id,
    details: `Ticket ${contact.ticketNumber} created via ${normalizedSource} from ${cleanName} (${cleanEmail}${cleanWhatsapp ? `, WhatsApp: ${cleanWhatsapp}` : ''}): "${contact.subject}"`,
    ipAddress: req.ip || 'unknown'
  });
  broadcastToSupportAgents({
    type: 'support:new_ticket',
    contact
  });
  res.status(201).json({
    ok: true,
    id: contact.id,
    ticketNumber: contact.ticketNumber,
    ticketStatus: contact.ticketStatus || 'Open',
    priority: contact.priority || 'Normal',
    createdAt: contact.createdAt,
    source: contact.source,
    message: 'Helpdesk ticket submitted successfully. Keep your ticket number to check replies anytime.'
  });
});

// Public Visitor: Look up Helpdesk Ticket Status & Replies by Ticket Number
app.get('/api/support-tickets/lookup/:ticketNumber', ticketLookupLimiter, (req, res) => {
  const ticket = db.getContactByTicketNumber(req.params.ticketNumber);
  if (!ticket) {
    return res.status(404).json({
      error: 'Support ticket not found. Please check the ticket number (e.g., NXG-TKT-2026-XXXX) and try again.'
    });
  }

  return res.json({
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    name: ticket.name,
    subject: ticket.subject,
    message: ticket.message,
    ticketStatus: ticket.ticketStatus || 'Open',
    priority: ticket.priority || 'Normal',
    assignedTo: ticket.assignedTo || null,
    replies: ticket.replies || [],
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt || ticket.createdAt,
    resolvedAt: ticket.resolvedAt || null
  });
});

// Public Visitor: Post Follow-up Reply to Existing Support Ticket
app.post('/api/support-tickets/:ticketNumber/visitor-reply', ticketLookupLimiter, (req, res) => {
  const cleanMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const cleanName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!cleanMessage || cleanMessage.length > 2000) {
    return res.status(400).json({ error: 'Follow-up message must be between 1 and 2,000 characters.' });
  }

  const existing = db.getContactByTicketNumber(req.params.ticketNumber);
  if (!existing) {
    return res.status(404).json({ error: 'Support ticket not found.' });
  }

  const result = db.addTicketReply(existing.id, {
    senderRole: 'visitor',
    senderName: cleanName || existing.name,
    message: cleanMessage
  });
  if (!result) {
    return res.status(404).json({ error: 'Support ticket not found.' });
  }

  db.logActivity({
    userId: 'public_visitor',
    userName: result.reply.senderName,
    userRole: 'VISITOR',
    action: 'TICKET_VISITOR_REPLY',
    entityType: 'ContactMessage',
    entityId: result.ticket.id,
    details: `Visitor added follow-up on ticket ${result.ticket.ticketNumber}`,
    ipAddress: req.ip || 'unknown'
  });

  broadcastToSupportAgents({
    type: 'support:ticket_updated',
    ticket: result.ticket,
    reply: result.reply
  });

  return res.status(201).json({
    ok: true,
    ticket: {
      id: result.ticket.id,
      ticketNumber: result.ticket.ticketNumber,
      name: result.ticket.name,
      subject: result.ticket.subject,
      message: result.ticket.message,
      ticketStatus: result.ticket.ticketStatus || 'Open',
      priority: result.ticket.priority || 'Normal',
      assignedTo: result.ticket.assignedTo || null,
      replies: result.ticket.replies || [],
      createdAt: result.ticket.createdAt,
      updatedAt: result.ticket.updatedAt || result.ticket.createdAt,
      resolvedAt: result.ticket.resolvedAt || null
    },
    reply: result.reply
  });
});

app.get(['/api/contact', '/api/contacts'], requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER', 'VIEWER']), (req, res) => {
  res.json(db.getContacts());
});

// 10b. Donations Submission & Secretariat Verification Registry
const donationSubmitLimiter = rateLimit(20, 15 * 60 * 1000, 'donation_submit');

app.post('/api/donations', donationSubmitLimiter, requireTurnstile('donation_submit'), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const donorName = typeof body.donorName === 'string' ? body.donorName.trim().slice(0, 120) : '';
  const donorEmail = typeof body.donorEmail === 'string' ? body.donorEmail.trim().toLowerCase().slice(0, 160) : '';
  const donorPhone = typeof body.donorPhone === 'string' ? body.donorPhone.trim().slice(0, 50) : '';
  const causeId = typeof body.causeId === 'string' ? body.causeId.trim().slice(0, 80) : 'women-empowerment';
  const causeTitle = typeof body.causeTitle === 'string' && body.causeTitle.trim()
    ? body.causeTitle.trim().slice(0, 140)
    : causeId;
  const amountPkr = Number(body.amountPkr);
  const paymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().slice(0, 160) : '';
  const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 100) : '';
  const donorNote = typeof body.donorNote === 'string' ? body.donorNote.trim().slice(0, 1000) : '';

  if (donorName.length < 2 || !isValidEmailAddress(donorEmail)) {
    return res.status(400).json({ error: 'Please provide your full name and a valid email address.' });
  }
  if (!Number.isFinite(amountPkr) || amountPkr <= 0 || amountPkr > 50000000) {
    return res.status(400).json({ error: 'Please provide a valid donation amount in PKR.' });
  }
  if (!paymentMethod) {
    return res.status(400).json({ error: 'Please select the payment channel used.' });
  }

  if (transactionId) {
    const usedCheck = db.isTidAlreadyConsumed(transactionId);
    if (usedCheck.used) {
      return res.status(409).json({ error: usedCheck.reason || 'This Transaction ID has already been recorded.' });
    }
  }

  let donation = db.createDonation({
    donorName,
    donorEmail,
    donorPhone: donorPhone || undefined,
    causeId,
    causeTitle,
    amountPkr,
    paymentMethod,
    transactionId: transactionId || undefined,
    donorNote: donorNote || undefined,
    source: 'Donate Page',
    status: 'Pending Verification'
  });

  if (donation.transactionId) {
    const payCfg = db.getPaymentConfig();
    if (payCfg.autoVerifyEnabled) {
      const tidNorm = normalizeTid(donation.transactionId);
      const unmatchedAlert = db
        .getPaymentAlerts()
        .find(
          a =>
            a.matchedStatus === 'Unmatched' &&
            a.parsedTidNormalized === tidNorm &&
            a.parsedAmountPkr !== undefined &&
            a.parsedAmountPkr >= donation.amountPkr
        );
      if (unmatchedAlert) {
        const reconciled = db.reconcileAlertAgainstPending(unmatchedAlert.id);
        if (reconciled.donation) {
          donation = reconciled.donation;
        }
      }
    }
  }

  db.logActivity({
    userId: 'public_visitor',
    userName: donorName,
    userRole: 'DONOR',
    action: 'DONATION_SUBMITTED',
    entityType: 'Donation',
    entityId: donation.id,
    details: `Donation confirmation ${donation.referenceCode}: PKR ${donation.amountPkr.toLocaleString()} for "${donation.causeTitle}" via ${donation.paymentMethod}${donation.transactionId ? ` (TID: ${donation.transactionId})` : ''} — ${donation.status}.`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json({
    ok: true,
    id: donation.id,
    referenceCode: donation.referenceCode,
    donation,
    message:
      donation.status === 'Verified'
        ? 'Your donation has been auto-verified via incoming payment alert!'
        : 'Your donation confirmation has been recorded for secretariat verification.'
  });
});

app.post('/api/donations/manual', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const donorName = typeof body.donorName === 'string' ? body.donorName.trim().slice(0, 120) : '';
  const donorEmail = typeof body.donorEmail === 'string' ? body.donorEmail.trim().toLowerCase().slice(0, 160) : '';
  const donorPhone = typeof body.donorPhone === 'string' ? body.donorPhone.trim().slice(0, 50) : '';
  const causeId = typeof body.causeId === 'string' ? body.causeId.trim().slice(0, 80) : 'women-empowerment';
  const causeTitle = typeof body.causeTitle === 'string' && body.causeTitle.trim()
    ? body.causeTitle.trim().slice(0, 140)
    : causeId;
  const amountPkr = Number(body.amountPkr);
  const paymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().slice(0, 160) : 'Cash / Direct Deposit';
  const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 100) : '';
  const donorNote = typeof body.donorNote === 'string' ? body.donorNote.trim().slice(0, 1000) : '';
  const adminNotes = typeof body.adminNotes === 'string' ? body.adminNotes.trim().slice(0, 1000) : '';
  const allowedStatuses: DonationStatus[] = ['Pending Verification', 'Verified', 'Receipt Sent', 'Flagged'];
  const status: DonationStatus = allowedStatuses.includes(body.status) ? body.status : 'Verified';

  if (donorName.length < 2 || !isValidEmailAddress(donorEmail)) {
    return res.status(400).json({ error: 'Donor full name and valid email address are required.' });
  }
  if (!Number.isFinite(amountPkr) || amountPkr <= 0 || amountPkr > 50000000) {
    return res.status(400).json({ error: 'Please enter a valid positive donation amount in PKR.' });
  }

  const actor = (req as any).user as AuthSession;
  const donation = db.createDonation({
    donorName,
    donorEmail,
    donorPhone: donorPhone || undefined,
    causeId,
    causeTitle,
    amountPkr,
    paymentMethod,
    transactionId: transactionId || undefined,
    donorNote: donorNote || undefined,
    adminNotes: adminNotes || undefined,
    source: 'Admin Manual',
    status,
    verifiedBy: actor?.name || 'Council Secretariat'
  });

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'DONATION_MANUAL_ADDED',
    entityType: 'Donation',
    entityId: donation.id,
    details: `Recorded manual donation ${donation.referenceCode}: PKR ${donation.amountPkr.toLocaleString()} from ${donation.donorName} (${donation.status}).`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(donation);
});

app.get('/api/donations', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'VIEWER']), (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const causeId = typeof req.query.causeId === 'string' ? req.query.causeId.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  let list = db.getDonations();
  if (status && status !== 'All') {
    list = list.filter(d => d.status === status);
  }
  if (causeId && causeId !== 'All') {
    list = list.filter(d => d.causeId === causeId);
  }
  if (search) {
    list = list.filter(d =>
      d.donorName.toLowerCase().includes(search) ||
      d.donorEmail.toLowerCase().includes(search) ||
      d.referenceCode.toLowerCase().includes(search) ||
      d.causeTitle.toLowerCase().includes(search) ||
      (d.transactionId || '').toLowerCase().includes(search) ||
      (d.donorPhone || '').toLowerCase().includes(search)
    );
  }
  res.json(list);
});

app.get('/api/donations/export/csv', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const list = db.getDonations();
  const headers = [
    'Reference Code',
    'Donor Name',
    'Donor Email',
    'Phone',
    'Cause Pillar',
    'Amount (PKR)',
    'Payment Channel',
    'Transaction ID (TID)',
    'Status',
    'Source',
    'Submitted At',
    'Verified At',
    'Verified By',
    'Donor Note',
    'Admin Notes'
  ];
  const rows = list.map(d =>
    [
      d.referenceCode,
      d.donorName,
      d.donorEmail,
      d.donorPhone || '',
      d.causeTitle,
      d.amountPkr,
      d.paymentMethod,
      d.transactionId || '',
      d.status,
      d.source,
      d.createdAt,
      d.verifiedAt || '',
      d.verifiedBy || '',
      d.donorNote || '',
      d.adminNotes || ''
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nexgen-donations-ledger.csv"');
  res.send(csv);
});

app.patch('/api/donations/:id', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const allowedStatuses: DonationStatus[] = ['Pending Verification', 'Verified', 'Receipt Sent', 'Flagged'];
  const nextStatus = allowedStatuses.includes(body.status) ? (body.status as DonationStatus) : undefined;
  if (body.status !== undefined && !nextStatus) {
    return res.status(400).json({ error: 'Invalid donation status.' });
  }
  if (body.amountPkr !== undefined) {
    const num = Number(body.amountPkr);
    if (!Number.isFinite(num) || num <= 0 || num > 50000000) {
      return res.status(400).json({ error: 'Amount must be a positive PKR number.' });
    }
  }

  const actor = (req as any).user as AuthSession;
  const updated = db.updateDonation(req.params.id, {
    status: nextStatus,
    adminNotes: typeof body.adminNotes === 'string' ? body.adminNotes.slice(0, 1000) : undefined,
    amountPkr: body.amountPkr !== undefined ? Number(body.amountPkr) : undefined,
    transactionId: typeof body.transactionId === 'string' ? body.transactionId.slice(0, 100) : undefined,
    causeId: typeof body.causeId === 'string' ? body.causeId.slice(0, 80) : undefined,
    causeTitle: typeof body.causeTitle === 'string' ? body.causeTitle.slice(0, 140) : undefined,
    paymentMethod: typeof body.paymentMethod === 'string' ? body.paymentMethod.slice(0, 160) : undefined,
    verifiedBy: actor?.name || 'Council Secretariat'
  });

  if (!updated) return res.status(404).json({ error: 'Donation record not found.' });

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'DONATION_UPDATED',
    entityType: 'Donation',
    entityId: updated.id,
    details: `Updated donation ${updated.referenceCode} (${updated.donorName} — PKR ${updated.amountPkr.toLocaleString()}) to ${updated.status}.`,
    ipAddress: getClientIp(req)
  });

  res.json(updated);
});

app.post('/api/donations/:id/send-receipt', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const existing = db.getDonationById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Donation record not found.' });
  if (!isValidEmailAddress(existing.donorEmail)) {
    return res.status(400).json({ error: 'Donor record does not have a valid email address.' });
  }

  const actor = (req as any).user as AuthSession;
  const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim().slice(0, 600) : '';
  const settings = db.getSettings();
  const emailConfig = db.getEmailSenderConfig();
  const siteUrl = settings.siteUrl || 'https://nexgencouncil.bond';

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const safeDonor = escapeHtml(existing.donorName);
  const safeCause = escapeHtml(existing.causeTitle);
  const safeMethod = escapeHtml(existing.paymentMethod);
  const safeTid = escapeHtml(existing.transactionId || 'Recorded via Secretariat');
  const safeRef = escapeHtml(existing.referenceCode);
  const formattedDate = new Date(existing.createdAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const subject = `Official Donation Receipt & Thank You — ${existing.referenceCode} | NexGen Council`;
  const plainMessage = [
    `Dear ${existing.donorName},`,
    '',
    `Thank you for your generous contribution of PKR ${existing.amountPkr.toLocaleString()} to NexGen Women Empowerment & Youth Leadership Council.`,
    '',
    `Official Receipt Reference: ${existing.referenceCode}`,
    `Supported Cause: ${existing.causeTitle}`,
    `Amount Verified: PKR ${existing.amountPkr.toLocaleString()}`,
    `Payment Channel: ${existing.paymentMethod}`,
    `Transaction ID / TID: ${existing.transactionId || 'Recorded via Secretariat'}`,
    `Date Recorded: ${formattedDate}`,
    customNote ? `\nSecretariat Note: ${customNote}` : '',
    '',
    'Your generosity directly powers scholarships, women micro-enterprise grants, and grassroots community aid.',
    '',
    'With gratitude,',
    'NexGen Council Secretariat'
  ]
    .filter(line => line !== '')
    .join('\n');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; color: #ffffff; padding: 24px 28px;">
        <div style="font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #34d399; font-weight: 700;">Official Donation Receipt</div>
        <h1 style="margin: 6px 0 0; font-size: 22px; font-weight: 700;">Thank You, ${safeDonor}</h1>
      </div>
      <div style="padding: 26px 28px; color: #334155; font-size: 14px; line-height: 1.65;">
        <p style="margin-top: 0;">Your generous gift has been verified by the <strong>NexGen Council Secretariat</strong>. Here are your official receipt details for your records:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 18px 0; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
          <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px;">Receipt Reference</td><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #0f172a; font-family: monospace;">${safeRef}</td></tr>
          <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px;">Amount Verified</td><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 700; color: #047857;">PKR ${existing.amountPkr.toLocaleString()}</td></tr>
          <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px;">Cause Pillar</td><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">${safeCause}</td></tr>
          <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px;">Payment Channel</td><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0;">${safeMethod}</td></tr>
          <tr><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 12px;">Transaction ID</td><td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-family: monospace;">${safeTid}</td></tr>
          <tr><td style="padding: 10px 14px; color: #64748b; font-size: 12px;">Date Recorded</td><td style="padding: 10px 14px;">${escapeHtml(formattedDate)}</td></tr>
        </table>
        ${customNote ? `<div style="background: #ecfdf5; border-left: 3px solid #10b981; padding: 12px 14px; margin: 16px 0; color: #065f46; font-size: 13px;">${escapeHtml(customNote)}</div>` : ''}
        <p style="margin-bottom: 0; color: #475569; font-size: 13px;">With sincere gratitude,<br/><strong>NexGen Women Empowerment &amp; Youth Leadership Council</strong></p>
      </div>
    </div>
  `;

  const result = await sendCouncilEmail({
    to: existing.donorEmail,
    fromName: emailConfig.senderName || 'NexGen Council',
    fromEmail: 'admin@nexgencouncil.bond',
    replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
    subject,
    message: plainMessage,
    html,
    logoUrl: emailConfig.logoUrl || undefined,
    siteUrl
  });

  if (result.attemptedDispatch && result.resolvedMeta) {
    db.addEmailLog({
      resendId: result.data?.id,
      fromName: result.resolvedMeta.fromName,
      fromEmail: result.resolvedMeta.fromEmail,
      to: result.resolvedMeta.recipients,
      replyTo: result.resolvedMeta.replyTo,
      subject: result.resolvedMeta.subject,
      message: result.resolvedMeta.message,
      html: result.resolvedMeta.html,
      logoUrl: result.resolvedMeta.logoUrl,
      status: result.success ? 'Sent' : 'Failed',
      error: result.success ? undefined : result.error || 'Failed to send donation receipt email.',
      sentByUserId: actor.userId,
      sentByName: actor.name
    });
  }

  if (!result.success) {
    return res.status(502).json({
      error: result.error || 'Could not dispatch receipt email. Please check email settings.',
      emailSent: false
    });
  }

  const updated = db.markDonationReceiptSent(existing.id, actor.name || 'Council Secretariat');
  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'DONATION_RECEIPT_SENT',
    entityType: 'Donation',
    entityId: existing.id,
    details: `Sent official receipt email for ${existing.referenceCode} to ${existing.donorEmail}.`,
    ipAddress: getClientIp(req)
  });

  res.json({ ok: true, emailSent: true, donation: updated });
});

app.delete('/api/donations/:id', requireAuth(['ADMIN']), (req, res) => {
  const target = db.getDonationById(req.params.id);
  const ok = db.deleteDonation(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Donation record not found.' });
  const actor = (req as any).user as AuthSession;
  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'DONATION_DELETED',
    entityType: 'Donation',
    entityId: req.params.id,
    details: `Deleted donation record ${target?.referenceCode || req.params.id} (${target?.donorName || ''}).`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true });
});

// 10c. Email-Based Payment Verification, Invoices, Proof Screenshots & Official Receipts
const paymentPublicLimiter = rateLimit(60, 15 * 60 * 1000, 'payment_public');
const paymentProofUploadLimiter = rateLimit(20, 15 * 60 * 1000, 'payment_proof');
const paymentWebhookLimiter = rateLimit(120, 5 * 60 * 1000, 'payment_webhook');

function savePaymentProofRasterImage(
  photoDataUrl: string
): { ok: true; proofUrl: string } | { ok: false; status: number; error: string } {
  const matches = photoDataUrl.match(
    /^data:image\/(png|jpeg|jpg|webp)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i
  );
  if (!matches) {
    return { ok: false, status: 400, error: 'Only PNG, JPG, and WEBP payment screenshots are allowed.' };
  }
  const rawExt = matches[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const mimeType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const base64Data = matches[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length > 5 * 1024 * 1024) {
    return { ok: false, status: 413, error: 'Screenshot exceeds the 5MB maximum size limit.' };
  }
  if (!isImageBufferValid(buffer)) {
    return { ok: false, status: 400, error: 'Payment proof signature does not match a valid PNG, JPG, or WEBP image.' };
  }

  const publicUploadsDir = path.join(process.cwd(), 'public', 'uploads');
  const persistentUploadsDir = path.join(process.cwd(), 'data', 'uploads');
  if (!fs.existsSync(publicUploadsDir)) fs.mkdirSync(publicUploadsDir, { recursive: true });
  if (!fs.existsSync(persistentUploadsDir)) fs.mkdirSync(persistentUploadsDir, { recursive: true });

  const token = crypto.randomBytes(4).toString('hex');
  const finalName = `payment-proof-${Date.now()}-${token}.${ext}`;
  fs.writeFileSync(path.join(publicUploadsDir, finalName), buffer);
  try {
    fs.writeFileSync(path.join(persistentUploadsDir, finalName), buffer);
  } catch {}

  mongoSaveMedia(finalName, photoDataUrl, mimeType, buffer.length).catch(() => {});
  return { ok: true, proofUrl: `/uploads/${finalName}` };
}

async function dispatchPaymentReceiptEmail(
  payment: PaymentRecord,
  actor?: { userId: string; name: string },
  customNote?: string
): Promise<{ success: boolean; error?: string; payment?: PaymentRecord | null }> {
  if (!isValidEmailAddress(payment.payerEmail)) {
    return { success: false, error: 'Payer does not have a valid email address.' };
  }

  const ensured = payment.receiptNumber
    ? payment
    : db.approveOrRejectPayment(
        payment.id,
        'Verified',
        actor?.name || payment.verifiedBy || 'Council Secretariat',
        payment.adminNotes,
        payment.verificationMethod || 'Manual Admin'
      ) || payment;

  const settings = db.getSettings();
  const emailConfig = db.getEmailSenderConfig();
  const payCfg = db.getPaymentConfig();
  const siteUrl = settings.siteUrl || 'https://nexgencouncil.bond';

  const tpl = buildPaymentReceiptEmail({
    payerName: ensured.payerName,
    invoiceNumber: ensured.invoiceNumber,
    receiptNumber: ensured.receiptNumber || ensured.invoiceNumber,
    referenceCode: ensured.referenceCode,
    purpose: ensured.purpose,
    customNote,
    amountPkr: ensured.amountPkr,
    channel: ensured.channel,
    merchantTillNumber: payCfg.merchantTillNumber,
    transactionId: ensured.transactionId,
    verifiedAt: ensured.verifiedAt || ensured.updatedAt,
    verificationMethod: ensured.verificationMethod,
    siteUrl
  });

  const result = await sendCouncilEmail({
    to: ensured.payerEmail,
    fromName: emailConfig.senderName || 'NexGen Council',
    fromEmail: 'admin@nexgencouncil.bond',
    replyTo: emailConfig.replyTo || settings.contactEmail || undefined,
    subject: tpl.subject,
    message: tpl.message,
    html: tpl.html,
    buttons: tpl.buttons,
    logoUrl: emailConfig.logoUrl || '/logo.png',
    siteUrl
  });

  if (result.attemptedDispatch && result.resolvedMeta) {
    db.addEmailLog({
      resendId: result.data?.id,
      fromName: result.resolvedMeta.fromName,
      fromEmail: result.resolvedMeta.fromEmail,
      to: result.resolvedMeta.recipients,
      replyTo: result.resolvedMeta.replyTo,
      subject: result.resolvedMeta.subject,
      message: result.resolvedMeta.message,
      html: result.resolvedMeta.html,
      logoUrl: result.resolvedMeta.logoUrl,
      buttons: result.resolvedMeta.buttons,
      status: result.success ? 'Sent' : 'Failed',
      error: result.success ? undefined : result.error || 'Failed to dispatch payment receipt email.',
      sentByUserId: actor?.userId || 'system_payment_verifier',
      sentByName: actor?.name || 'Automated Payment System',
      sentAt: result.data?.sentAt
    });
  }

  if (!result.success) {
    return { success: false, error: result.error || 'Could not send receipt email.' };
  }

  const updated = db.markPaymentReceiptSent(ensured.id);
  return { success: true, payment: updated };
}

function timingSafeSecretMatches(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  try {
    const a = Buffer.from(provided.trim(), 'utf8');
    const b = Buffer.from(expected.trim(), 'utf8');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

app.get('/api/payments/public-config', (req, res) => {
  res.json(db.getPublicPaymentConfig());
});

app.post('/api/payments/invoice', paymentPublicLimiter, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const payerName = typeof body.payerName === 'string' ? body.payerName.trim().slice(0, 120) : 'Applicant';
  const payerEmail = typeof body.payerEmail === 'string' ? body.payerEmail.trim().toLowerCase().slice(0, 160) : '';
  const payerPhone = typeof body.payerPhone === 'string' ? body.payerPhone.trim().slice(0, 50) : '';
  const payerCity = typeof body.payerCity === 'string' ? body.payerCity.trim().slice(0, 80) : '';
  const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId.trim() : undefined;
  const channel = typeof body.channel === 'string' ? body.channel.trim().slice(0, 120) : 'Easypaisa Merchant QR';
  const purpose = typeof body.purpose === 'string' ? body.purpose.trim().slice(0, 160) : 'Official Council Membership Fee';
  const sourceType: PaymentSourceType = body.sourceType === 'donation' || body.sourceType === 'other' ? body.sourceType : 'membership';
  const amountOverride = body.amountPkr !== undefined ? Number(body.amountPkr) : undefined;

  if (!payerEmail || !isValidEmailAddress(payerEmail)) {
    return res.status(400).json({ error: 'A valid applicant email is required to generate an official invoice.' });
  }

  const cfg = db.getPaymentConfig();
  const invoice = db.upsertProformaInvoice({
    invoiceId,
    payerName: payerName.length >= 2 ? payerName : 'Applicant',
    payerEmail,
    payerPhone,
    payerCity,
    sourceType,
    amountPkr:
      sourceType === 'membership'
        ? cfg.membershipFeePkr
        : amountOverride && Number.isFinite(amountOverride) && amountOverride > 0
        ? amountOverride
        : cfg.membershipFeePkr,
    channel,
    purpose
  });

  res.status(200).json({
    ok: true,
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      receiptNumber: invoice.receiptNumber,
      amountPkr: invoice.amountPkr,
      channel: invoice.channel,
      purpose: invoice.purpose,
      status: invoice.status,
      transactionId: invoice.transactionId,
      proofImageUrl: invoice.proofImageUrl,
      verificationMethod: invoice.verificationMethod,
      verifiedAt: invoice.verifiedAt,
      createdAt: invoice.createdAt
    }
  });
});

app.post('/api/payments/proof-upload', paymentProofUploadLimiter, (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
  if (!dataUrl) {
    return res.status(400).json({ error: 'Please select a payment screenshot image (PNG, JPG, or WEBP).' });
  }
  const saved = savePaymentProofRasterImage(dataUrl);
  if (!saved.ok) {
    const errRes = saved as { ok: false; status: number; error: string };
    return res.status(errRes.status).json({ error: errRes.error });
  }
  const okRes = saved as { ok: true; proofUrl: string };
  if (typeof req.body?.invoiceId === 'string' && req.body.invoiceId.trim()) {
    db.updatePayment(req.body.invoiceId.trim(), { proofImageUrl: okRes.proofUrl });
  }
  res.json({ ok: true, proofUrl: okRes.proofUrl });
});

app.post('/api/payments/verify-tid', paymentPublicLimiter, (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId.trim() : '';
  const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 100) : '';
  const channel = typeof body.channel === 'string' && body.channel.trim()
    ? body.channel.trim().slice(0, 120)
    : 'Easypaisa Merchant QR';
  const proofImageUrl =
    typeof body.proofImageUrl === 'string' && body.proofImageUrl.trim().startsWith('/uploads/payment-proof-')
      ? body.proofImageUrl.trim().slice(0, 300)
      : undefined;
  const payerNote = typeof body.payerNote === 'string' ? body.payerNote.trim().slice(0, 500) : undefined;
  const payerName = typeof body.payerName === 'string' ? body.payerName.trim().slice(0, 120) : 'Applicant';
  const payerEmail = typeof body.payerEmail === 'string' ? body.payerEmail.trim().toLowerCase().slice(0, 160) : '';
  const payerPhone = typeof body.payerPhone === 'string' ? body.payerPhone.trim().slice(0, 50) : undefined;
  const payerCity = typeof body.payerCity === 'string' ? body.payerCity.trim().slice(0, 80) : undefined;

  if (!transactionId || normalizeTid(transactionId).length < 5) {
    return res.status(400).json({ error: 'Please enter a valid Transaction ID (TID) — at least 5 characters.' });
  }

  let target = invoiceId ? db.getPaymentById(invoiceId) : null;
  if (!target) {
    if (!isValidEmailAddress(payerEmail)) {
      return res.status(400).json({ error: 'Valid email or active invoice reference is required.' });
    }
    const cfg = db.getPaymentConfig();
    target = db.upsertProformaInvoice({
      payerName,
      payerEmail,
      payerPhone,
      payerCity,
      sourceType: 'membership',
      amountPkr: cfg.membershipFeePkr,
      channel,
      purpose: typeof body.purpose === 'string' ? body.purpose : 'Official Council Membership Fee'
    });
  }

  if (target.status === 'Verified') {
    return res.json({
      ok: true,
      verified: true,
      status: target.status,
      payment: {
        id: target.id,
        invoiceNumber: target.invoiceNumber,
        receiptNumber: target.receiptNumber,
        amountPkr: target.amountPkr,
        channel: target.channel,
        transactionId: target.transactionId,
        proofImageUrl: target.proofImageUrl,
        status: target.status,
        verificationMethod: target.verificationMethod,
        verifiedAt: target.verifiedAt,
        createdAt: target.createdAt
      },
      message: 'Payment already verified!'
    });
  }

  const tidCheck = db.isTidAlreadyConsumed(transactionId, target.id);
  if (tidCheck.used) {
    return res.status(409).json({ error: tidCheck.reason || 'This Transaction ID has already been redeemed.' });
  }

  target =
    db.updatePayment(target.id, {
      channel,
      transactionId,
      proofImageUrl: proofImageUrl || target.proofImageUrl,
      payerNote: payerNote || target.payerNote,
      status: 'Pending Verification'
    }) || target;

  const rec = db.reconcileTidForPayment(target.id);
  const finalPayment = rec.payment || target;

  if (rec.matched && finalPayment.status === 'Verified' && !finalPayment.receiptEmailSentAt) {
    dispatchPaymentReceiptEmail(finalPayment).catch(() => {});
  }

  res.json({
    ok: true,
    verified: finalPayment.status === 'Verified',
    status: finalPayment.status,
    payment: {
      id: finalPayment.id,
      invoiceNumber: finalPayment.invoiceNumber,
      receiptNumber: finalPayment.receiptNumber,
      amountPkr: finalPayment.amountPkr,
      channel: finalPayment.channel,
      transactionId: finalPayment.transactionId,
      proofImageUrl: finalPayment.proofImageUrl,
      status: finalPayment.status,
      verificationMethod: finalPayment.verificationMethod,
      verifiedAt: finalPayment.verifiedAt,
      createdAt: finalPayment.createdAt
    },
    message:
      finalPayment.status === 'Verified'
        ? `Payment verified automatically via incoming ${rec.alert?.provider || 'merchant'} alert! Official Receipt ${finalPayment.receiptNumber} issued.`
        : 'Transaction ID recorded. Checking incoming merchant email alerts — you may wait a few seconds or submit your application now for automatic verification.'
  });
});

app.get('/api/payments/receipt/:code', paymentPublicLimiter, (req, res) => {
  const code = String(req.params.code || '').trim();
  const payment = db.getPaymentByInvoiceOrRef(code);
  if (!payment) {
    return res.status(404).json({ error: 'Invoice or receipt record not found.' });
  }
  res.json({
    id: payment.id,
    invoiceNumber: payment.invoiceNumber,
    receiptNumber: payment.receiptNumber,
    referenceCode: payment.referenceCode,
    payerName: payment.payerName,
    payerCity: payment.payerCity,
    purpose: payment.purpose,
    amountPkr: payment.amountPkr,
    channel: payment.channel,
    transactionId: payment.transactionId,
    status: payment.status,
    verificationMethod: payment.verificationMethod,
    verifiedAt: payment.verifiedAt,
    createdAt: payment.createdAt
  });
});

// 24/7 Google Apps Script Gmail Webhook
app.post('/api/payments/email-webhook', paymentWebhookLimiter, async (req, res) => {
  const cfg = db.getPaymentConfig();
  const headerSecret = String(req.headers['x-webhook-secret'] || '').trim();
  const bearerHeader = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  const bodySecret = typeof req.body?.secret === 'string' ? req.body.secret.trim() : '';
  const providedSecret = headerSecret || bearerHeader || bodySecret;

  const envSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
  const isAuthorized =
    (envSecret && timingSafeSecretMatches(providedSecret, envSecret)) ||
    timingSafeSecretMatches(providedSecret, cfg.webhookSecret);

  if (!isAuthorized) {
    return res.status(401).json({ error: 'Unauthorized webhook secret.' });
  }

  db.recordWebhookPing();

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const isTestPing = body.ping === true || body.type === 'ping';
  if (isTestPing && !body.text && !body.html && !body.subject) {
    return res.json({ ok: true, ping: true, message: 'NexGen Payment Webhook is online and authenticated.' });
  }

  const sender = typeof body.from === 'string' ? body.from : typeof body.sender === 'string' ? body.sender : 'Gmail Alert';
  const subject = typeof body.subject === 'string' ? body.subject : 'Payment Notification';
  const text = typeof body.text === 'string' ? body.text : typeof body.plainBody === 'string' ? body.plainBody : '';
  const html = typeof body.html === 'string' ? body.html : typeof body.htmlBody === 'string' ? body.htmlBody : '';
  const messageId = typeof body.messageId === 'string' ? body.messageId : '';
  const emailDate = typeof body.date === 'string' ? body.date : undefined;

  const parsed = parsePaymentEmailText({
    subject,
    sender,
    text,
    html,
    merchantTill: cfg.merchantTillNumber
  });

  if (!parsed.isLikelyPayment && !parsed.amountPkr && !parsed.tid) {
    return res.status(200).json({
      ok: true,
      ignored: true,
      reason: 'Email did not match Pakistani payment alert indicators (no PKR amount or TID detected).'
    });
  }

  const saved = db.addPaymentAlert({
    messageId: messageId || `gas_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    sender,
    subject,
    bodySnippet: parsed.snippet,
    rawText: parsed.normalizedText,
    provider: parsed.provider,
    parsedAmountPkr: parsed.amountPkr,
    parsedTid: parsed.tid,
    parsedTidNormalized: parsed.tidNormalized,
    parsedSenderAccount: parsed.senderAccount,
    emailDate
  });

  if (saved.duplicate) {
    return res.status(200).json({
      ok: true,
      duplicate: true,
      alertId: saved.alert.id,
      matchedStatus: saved.alert.matchedStatus
    });
  }

  const reconcileRes = db.reconcileAlertAgainstPending(saved.alert.id);
  if (reconcileRes.matched && reconcileRes.payment && !reconcileRes.payment.receiptEmailSentAt) {
    dispatchPaymentReceiptEmail(reconcileRes.payment).catch(() => {});
  }

  db.logActivity({
    userId: 'gmail_apps_script',
    userName: 'Email Payment Webhook',
    userRole: 'SYSTEM',
    action: reconcileRes.matched ? 'PAYMENT_AUTO_VERIFIED' : 'PAYMENT_ALERT_CAPTURED',
    entityType: 'PaymentAlert',
    entityId: saved.alert.id,
    details: reconcileRes.matched
      ? `Auto-verified ${reconcileRes.payment?.invoiceNumber || reconcileRes.donation?.referenceCode} via ${parsed.provider} email alert (PKR ${parsed.amountPkr || 0}, TID ${parsed.tid || 'N/A'}).`
      : `Captured ${parsed.provider} payment alert (PKR ${parsed.amountPkr || 0}, TID ${parsed.tid || 'Not Detected'}) — awaiting invoice TID match.`,
    ipAddress: getClientIp(req)
  });

  res.status(200).json({
    ok: true,
    alert: saved.alert,
    matched: reconcileRes.matched,
    matchedInvoice: reconcileRes.payment?.invoiceNumber || reconcileRes.donation?.referenceCode || null
  });
});

// Admin Payments Management Routes
app.get('/api/admin/payments', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  const actor = (req as any).user as AuthSession;
  const fullConfig = db.getPaymentConfig();
  const activeSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim() || fullConfig.webhookSecret;
  const safeConfig =
    actor.role === 'SUPER_ADMIN' || actor.role === 'ADMIN'
      ? { ...fullConfig, webhookSecret: activeSecret }
      : { ...fullConfig, webhookSecret: '•••••••• (Admin/Super Admin only)' };

  const applications = db
    .getMembershipApplications({ page: 1, perPage: 500 })
    .data.map(a => ({
      id: a.id,
      referenceCode: a.referenceCode,
      fullName: a.fullName,
      email: a.email,
      phone: a.phone,
      city: a.city,
      membershipTier: a.membershipTier,
      preferredCommittee: a.preferredCommittee,
      status: a.status,
      paymentId: a.paymentId,
      paymentInvoiceNumber: a.paymentInvoiceNumber,
      paymentReceiptNumber: a.paymentReceiptNumber,
      paymentAmountPkr: a.paymentAmountPkr,
      paymentChannel: a.paymentChannel,
      paymentTransactionId: a.paymentTransactionId,
      paymentProofUrl: a.paymentProofUrl,
      paymentStatus: a.paymentStatus,
      createdAt: a.createdAt
    }));

  res.json({
    payments: db.getPayments(),
    alerts: db.getPaymentAlerts(),
    applications,
    config: safeConfig
  });
});

app.put('/api/admin/payments/config', requireAuth(['ADMIN']), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const regenerateSecret = body.regenerateSecret === true;
  const updated = db.updatePaymentConfig(
    {
      ...(typeof body.membershipFeeEnabled === 'boolean' ? { membershipFeeEnabled: body.membershipFeeEnabled } : {}),
      ...(body.membershipFeePkr !== undefined ? { membershipFeePkr: Number(body.membershipFeePkr) } : {}),
      ...(typeof body.merchantAccountTitle === 'string' ? { merchantAccountTitle: body.merchantAccountTitle.trim().slice(0, 120) } : {}),
      ...(typeof body.merchantTillNumber === 'string' ? { merchantTillNumber: body.merchantTillNumber.trim().slice(0, 40) } : {}),
      ...(typeof body.easypaisaNumber === 'string' ? { easypaisaNumber: body.easypaisaNumber.trim().slice(0, 40) } : {}),
      ...(typeof body.easypaisaTitle === 'string' ? { easypaisaTitle: body.easypaisaTitle.trim().slice(0, 80) } : {}),
      ...(typeof body.nayapayId === 'string' ? { nayapayId: body.nayapayId.trim().slice(0, 80) } : {}),
      ...(typeof body.nayapayTitle === 'string' ? { nayapayTitle: body.nayapayTitle.trim().slice(0, 80) } : {}),
      ...(typeof body.nayapayIban === 'string'
        ? { nayapayIban: body.nayapayIban.replace(/\s+/g, '').toUpperCase().slice(0, 34) }
        : {}),
      ...(typeof body.nayapayQrPayload === 'string'
        ? { nayapayQrPayload: body.nayapayQrPayload.trim().slice(0, 600) }
        : {}),
      ...(typeof body.autoVerifyEnabled === 'boolean' ? { autoVerifyEnabled: body.autoVerifyEnabled } : {}),
      ...(typeof body.allowPendingSubmission === 'boolean' ? { allowPendingSubmission: body.allowPendingSubmission } : {}),
      ...(typeof body.instructionsText === 'string' ? { instructionsText: body.instructionsText.trim().slice(0, 600) } : {})
    },
    regenerateSecret
  );

  const actor = (req as any).user as AuthSession;
  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_CONFIG_UPDATED',
    entityType: 'PaymentConfig',
    details: `Updated payment settings (Membership Fee: PKR ${updated.membershipFeePkr.toLocaleString()}, Till: ${updated.merchantTillNumber}${regenerateSecret ? ', regenerated webhook secret' : ''}).`,
    ipAddress: getClientIp(req)
  });

  res.json({ ok: true, config: updated });
});

app.post('/api/admin/payments/manual', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const payerName = typeof body.payerName === 'string' ? body.payerName.trim().slice(0, 120) : '';
  const payerEmail = typeof body.payerEmail === 'string' ? body.payerEmail.trim().toLowerCase().slice(0, 160) : '';
  const payerPhone = typeof body.payerPhone === 'string' ? body.payerPhone.trim().slice(0, 50) : '';
  const payerCity = typeof body.payerCity === 'string' ? body.payerCity.trim().slice(0, 80) : '';
  const purpose = typeof body.purpose === 'string' && body.purpose.trim()
    ? body.purpose.trim().slice(0, 160)
    : 'Official Council Membership Fee';
  const amountPkr = Number(body.amountPkr);
  const channel = typeof body.channel === 'string' && body.channel.trim()
    ? body.channel.trim().slice(0, 120)
    : 'Easypaisa Merchant QR';
  const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 100) : '';
  const adminNotes = typeof body.adminNotes === 'string' ? body.adminNotes.trim().slice(0, 600) : '';
  const status: PaymentStatus = ['Pending Verification', 'Verified', 'Rejected'].includes(body.status)
    ? body.status
    : 'Verified';
  const sourceType: PaymentSourceType = ['membership', 'donation', 'other'].includes(body.sourceType)
    ? body.sourceType
    : 'membership';

  if (payerName.length < 2 || !isValidEmailAddress(payerEmail)) {
    return res.status(400).json({ error: 'Payer name and valid email address are required.' });
  }
  if (!Number.isFinite(amountPkr) || amountPkr <= 0) {
    return res.status(400).json({ error: 'Valid PKR amount is required.' });
  }
  if (transactionId) {
    const used = db.isTidAlreadyConsumed(transactionId);
    if (used.used) {
      return res.status(409).json({ error: used.reason || 'Transaction ID already used.' });
    }
  }

  const actor = (req as any).user as AuthSession;
  const created = db.createPayment({
    sourceType,
    referenceCode: typeof body.referenceCode === 'string' ? body.referenceCode.trim() : undefined,
    payerName,
    payerEmail,
    payerPhone: payerPhone || undefined,
    payerCity: payerCity || undefined,
    purpose,
    amountPkr,
    channel,
    transactionId: transactionId || undefined,
    status,
    verificationMethod: 'Manual Admin',
    verifiedBy: actor.name,
    adminNotes: adminNotes || undefined
  });

  const alertId = typeof body.alertId === 'string' ? body.alertId.trim() : '';
  let finalCreated = created;
  if (alertId && status === 'Verified') {
    const matchedRes = db.manuallyMatchAlertToPayment(alertId, created.id, actor.name);
    if (matchedRes?.payment) {
      finalCreated = matchedRes.payment;
    }
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_MANUAL_CREATED',
    entityType: 'Payment',
    entityId: finalCreated.id,
    details: `Recorded manual payment ${finalCreated.invoiceNumber} (${finalCreated.payerName}, PKR ${finalCreated.amountPkr.toLocaleString()}, ${finalCreated.status})${alertId ? ' from email alert' : ''}.`,
    ipAddress: getClientIp(req)
  });

  res.status(201).json(finalCreated);
});

app.patch('/api/admin/payments/:id/decision', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const { status, adminNotes, sendReceiptEmail, applicationId, transactionId, alertId } = req.body || {};
  if (!['Verified', 'Rejected', 'Pending Verification'].includes(status)) {
    return res.status(400).json({ error: 'Invalid payment decision status.' });
  }

  const actor = (req as any).user as AuthSession;
  const cleanTid = typeof transactionId === 'string' ? transactionId.trim().slice(0, 100) : '';
  if (cleanTid) {
    const used = db.isTidAlreadyConsumed(cleanTid, req.params.id);
    if (used.used) {
      return res.status(409).json({ error: used.reason || 'Transaction ID already used on another payment.' });
    }
  }

  const cleanAppId = typeof applicationId === 'string' ? applicationId.trim() : '';
  const cleanAlertId = typeof alertId === 'string' ? alertId.trim() : '';
  if (cleanAppId) {
    const linkRes = db.linkPaymentToApplication({
      paymentId: req.params.id,
      alertId: cleanAlertId || undefined,
      applicationId: cleanAppId,
      actorName: actor.name,
      verify: false,
      adminNotes: typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 600) : undefined,
      transactionId: cleanTid || undefined
    });
    if (!linkRes) {
      return res.status(404).json({ error: 'Payment record or target user application not found.' });
    }
  } else if (cleanTid) {
    db.updatePayment(req.params.id, { transactionId: cleanTid });
  }

  const updated = db.approveOrRejectPayment(
    req.params.id,
    status,
    actor.name,
    typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 600) : undefined,
    'Manual Admin'
  );
  if (!updated) return res.status(404).json({ error: 'Payment record not found.' });

  if (cleanAlertId && status === 'Verified' && !cleanAppId) {
    db.manuallyMatchAlertToPayment(cleanAlertId, updated.id, actor.name);
  }

  let emailSent = false;
  let emailError: string | undefined;
  if (status === 'Verified' && sendReceiptEmail === true) {
    const emailRes = await dispatchPaymentReceiptEmail(
      db.getPaymentById(updated.id) || updated,
      actor,
      typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 600) : undefined
    );
    emailSent = emailRes.success;
    emailError = emailRes.error;
  }

  const finalPayment = db.getPaymentById(updated.id) || updated;
  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_DECISION',
    entityType: 'Payment',
    entityId: finalPayment.id,
    details: `Marked payment ${finalPayment.invoiceNumber} (${finalPayment.payerName}, PKR ${finalPayment.amountPkr.toLocaleString()}) as ${status}${finalPayment.referenceCode ? ` · linked to ${finalPayment.referenceCode}` : ''}.${emailSent ? ' Official receipt email sent.' : ''}`,
    ipAddress: getClientIp(req)
  });

  res.json({
    ok: true,
    payment: finalPayment,
    emailSent,
    emailError
  });
});

app.post('/api/admin/payments/link-application', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const paymentId = typeof body.paymentId === 'string' ? body.paymentId.trim() : '';
  const alertId = typeof body.alertId === 'string' ? body.alertId.trim() : '';
  const applicationId = typeof body.applicationId === 'string' ? body.applicationId.trim() : '';
  const verify = body.verify !== false;
  const sendReceiptEmail = body.sendReceiptEmail !== false;
  const adminNotes = typeof body.adminNotes === 'string' ? body.adminNotes.trim().slice(0, 600) : undefined;
  const cleanTid = typeof body.transactionId === 'string' ? body.transactionId.trim().slice(0, 100) : '';

  if (!applicationId) {
    return res.status(400).json({ error: 'Target user application ID is required.' });
  }
  if (!paymentId && !alertId) {
    return res.status(400).json({ error: 'Provide either a payment record ID or an incoming payment notification ID.' });
  }

  if (cleanTid) {
    const used = db.isTidAlreadyConsumed(cleanTid, paymentId || undefined);
    if (used.used) {
      return res.status(409).json({ error: used.reason || 'Transaction ID is already verified on another payment.' });
    }
  }

  const actor = (req as any).user as AuthSession;
  const linked = db.linkPaymentToApplication({
    paymentId: paymentId || undefined,
    alertId: alertId || undefined,
    applicationId,
    actorName: actor.name,
    verify,
    adminNotes,
    transactionId: cleanTid || undefined
  });

  if (!linked) {
    return res.status(404).json({ error: 'Target user application, payment, or notification was not found.' });
  }

  let emailSent = false;
  let emailError: string | undefined;
  if (verify && linked.payment.status === 'Verified' && sendReceiptEmail) {
    const emailRes = await dispatchPaymentReceiptEmail(linked.payment, actor, adminNotes);
    emailSent = emailRes.success;
    emailError = emailRes.error;
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_LINKED_TO_APPLICATION',
    entityType: 'Payment',
    entityId: linked.payment.id,
    details: `Linked ${alertId ? `notification ${alertId}` : `payment ${linked.payment.invoiceNumber}`} to application ${linked.application.referenceCode} (${linked.application.fullName})${verify ? ' & verified' : ''}.`,
    ipAddress: getClientIp(req)
  });

  res.json({
    ok: true,
    payment: db.getPaymentById(linked.payment.id) || linked.payment,
    application: linked.application,
    alert: linked.alert,
    emailSent,
    emailError
  });
});

app.post('/api/admin/payments/:id/send-receipt', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), async (req, res) => {
  const existing = db.getPaymentById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Payment record not found.' });
  const actor = (req as any).user as AuthSession;
  const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim().slice(0, 600) : undefined;
  const result = await dispatchPaymentReceiptEmail(existing, actor, customNote);
  if (!result.success) {
    return res.status(502).json({ error: result.error || 'Failed to dispatch receipt email.' });
  }

  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_RECEIPT_SENT',
    entityType: 'Payment',
    entityId: existing.id,
    details: `Dispatched official payment receipt ${result.payment?.receiptNumber || existing.invoiceNumber} to ${existing.payerEmail}.`,
    ipAddress: getClientIp(req)
  });

  res.json({ ok: true, payment: result.payment });
});

app.post('/api/admin/payments/ingest-test-email', requireAuth(['ADMIN']), async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const sender = typeof body.sender === 'string' && body.sender.trim() ? body.sender.trim() : 'alerts@easypaisa.com.pk';
  const subject = typeof body.subject === 'string' && body.subject.trim() ? body.subject.trim() : 'Payment Received Alert';
  const text = typeof body.text === 'string' ? body.text : '';
  if (!text.trim()) {
    return res.status(400).json({ error: 'Please paste an email alert body to test or ingest.' });
  }

  const cfg = db.getPaymentConfig();
  const parsed = parsePaymentEmailText({
    sender,
    subject,
    text,
    merchantTill: cfg.merchantTillNumber
  });

  const saved = db.addPaymentAlert({
    messageId: `manual_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    sender,
    subject,
    bodySnippet: parsed.snippet,
    rawText: parsed.normalizedText,
    provider: parsed.provider,
    parsedAmountPkr: parsed.amountPkr,
    parsedTid: parsed.tid,
    parsedTidNormalized: parsed.tidNormalized,
    parsedSenderAccount: parsed.senderAccount
  });

  const reconcileRes = db.reconcileAlertAgainstPending(saved.alert.id);
  if (reconcileRes.matched && reconcileRes.payment && !reconcileRes.payment.receiptEmailSentAt) {
    dispatchPaymentReceiptEmail(reconcileRes.payment).catch(() => {});
  }

  res.json({
    ok: true,
    parsed,
    alert: saved.alert,
    matched: reconcileRes.matched,
    matchedInvoice: reconcileRes.payment?.invoiceNumber || reconcileRes.donation?.referenceCode || null
  });
});

app.post('/api/admin/payments/alerts/:id/match', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
  if (!paymentId) {
    return res.status(400).json({ error: 'Target payment ID is required.' });
  }
  const actor = (req as any).user as AuthSession;
  const result = db.manuallyMatchAlertToPayment(req.params.id, paymentId, actor.name);
  if (!result) {
    return res.status(404).json({ error: 'Payment alert or target invoice not found.' });
  }
  db.logActivity({
    userId: actor.userId,
    userName: actor.name,
    userRole: actor.role,
    action: 'PAYMENT_ALERT_MATCHED',
    entityType: 'Payment',
    entityId: result.payment.id,
    details: `Manually matched email alert ${result.alert.id} (TID ${result.alert.parsedTid || 'N/A'}) to invoice ${result.payment.invoiceNumber}.`,
    ipAddress: getClientIp(req)
  });
  res.json({ ok: true, ...result });
});

app.get('/api/admin/payments/export/csv', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER']), (req, res) => {
  const rows = db.getPayments();
  const escapeCsvCell = (val: unknown) => {
    const raw = String(val ?? '').replace(/\r?\n/g, ' ');
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const headers = [
    'Invoice Number',
    'Receipt Number',
    'Application Ref',
    'Source',
    'Payer Name',
    'Email',
    'Phone',
    'City',
    'Purpose',
    'Amount (PKR)',
    'Channel',
    'Transaction ID',
    'Status',
    'Verification Method',
    'Verified By',
    'Verified At',
    'Created At'
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const p of rows) {
    lines.push(
      [
        p.invoiceNumber,
        p.receiptNumber || '',
        p.referenceCode || '',
        p.sourceType,
        p.payerName,
        p.payerEmail,
        p.payerPhone || '',
        p.payerCity || '',
        p.purpose,
        p.amountPkr,
        p.channel,
        p.transactionId || '',
        p.status,
        p.verificationMethod || '',
        p.verifiedBy || '',
        p.verifiedAt || '',
        p.createdAt
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexgen-payments-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

app.delete('/api/admin/payments/:id', requireAuth(['ADMIN']), (req, res) => {
  const ok = db.deletePayment(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Payment record not found.' });
  res.json({ ok: true });
});

app.delete('/api/admin/payments/alerts/:id', requireAuth(['ADMIN']), (req, res) => {
  const ok = db.deletePaymentAlert(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Payment alert not found.' });
  res.json({ ok: true });
});

app.patch(['/api/contact/:id', '/api/contacts/:id', '/api/contacts/:id/status', '/api/contacts/:id/ticket-status'], requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const requestedStatus = req.body?.ticketStatus || req.body?.status;
  const updated = db.updateContactStatus(req.params.id, requestedStatus);
  if (!updated) return res.status(404).json({ error: 'Ticket not found' });

  broadcastToSupportAgents({
    type: 'support:ticket_updated',
    ticket: updated
  });
  if (updated.aiConversationId) {
    broadcastToSupportVisitor(updated.aiConversationId, {
      type: 'support:ticket_updated',
      ticket: updated
    });
  }
  res.json(updated);
});

app.post('/api/contacts/:id/reply', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const cleanMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const nextStatus =
    req.body?.ticketStatus === 'Open' ||
    req.body?.ticketStatus === 'In Review' ||
    req.body?.ticketStatus === 'Resolved'
      ? req.body.ticketStatus
      : undefined;

  if (!cleanMessage || cleanMessage.length > 4000) {
    return res.status(400).json({ error: 'Reply message must be between 1 and 4,000 characters.' });
  }

  const actor = (req as any).user as AuthSession;
  const agentName = actor?.name || 'Council Secretariat';

  const result = db.addTicketReply(
    req.params.id,
    {
      senderRole: 'admin',
      senderName: agentName,
      message: cleanMessage
    },
    nextStatus
  );

  if (!result) {
    return res.status(404).json({ error: 'Support ticket not found.' });
  }

  db.logActivity({
    userId: actor?.userId || 'admin',
    userName: agentName,
    userRole: actor?.role || 'ADMIN',
    action: 'TICKET_ADMIN_REPLY',
    entityType: 'ContactMessage',
    entityId: result.ticket.id,
    details: `Replied to ticket ${result.ticket.ticketNumber} (Status: ${result.ticket.ticketStatus})`,
    ipAddress: req.ip || 'unknown'
  });

  broadcastToSupportAgents({
    type: 'support:ticket_updated',
    ticket: result.ticket,
    reply: result.reply
  });
  if (result.ticket.aiConversationId) {
    broadcastToSupportVisitor(result.ticket.aiConversationId, {
      type: 'support:ticket_updated',
      ticket: result.ticket,
      reply: result.reply
    });
  }

  return res.status(201).json({
    ok: true,
    ticket: result.ticket,
    reply: result.reply
  });
});

app.delete(['/api/contact/:id', '/api/contacts/:id'], requireAuth(['ADMIN']), (req, res) => {
  db.deleteContact(req.params.id);
  res.json({ ok: true });
});

// 10a. Support Widget Gemini 3.1 Flash Lite AI Concierge, 7-Day Chat Memory & Live Human Support
app.get('/api/support-ai/history', (req, res) => {
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
  if (!sessionId || sessionId.length > 100) {
    return res.json({ messages: [], conversationId: null, mode: 'ai', status: 'open', model: SUPPORT_AI_MODEL });
  }
  const conv = db.getSupportConversationBySession(sessionId);
  return res.json({
    conversationId: conv?.id || null,
    mode: conv?.mode || 'ai',
    status: conv?.status || 'open',
    assignedAgentName: conv?.assignedAgentName || null,
    visitorName: conv?.visitorName || '',
    visitorEmail: conv?.visitorEmail || '',
    visitorWhatsapp: conv?.visitorWhatsapp || '',
    unreadByAgent: conv?.unreadByAgent || 0,
    escalatedToHuman: Boolean(conv?.escalatedToHuman),
    linkedContactId: conv?.linkedContactId || null,
    expiresAt: conv?.expiresAt || null,
    messages: conv?.messages || [],
    model: SUPPORT_AI_MODEL
  });
});

app.post('/api/support-ai/chat', supportChatLimiter, async (req, res) => {
  try {
    const { sessionId, message } = req.body || {};
    const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
    const cleanMessage = typeof message === 'string' ? message.trim() : '';

    if (!cleanSession || !cleanMessage) {
      return res.status(400).json({ error: 'Session ID and message are required.' });
    }
    if (cleanMessage.length > 2000) {
      return res.status(400).json({ error: 'Message exceeds 2,000 character limit.' });
    }

    const result = await handleSupportAiChat({
      sessionId: cleanSession,
      message: cleanMessage,
      ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown',
      onLiveHandoff: ({ conversation, message }) => {
        broadcastToSupportAgents({
          type: 'support:handoff',
          conversation,
          message
        });
        broadcastToSupportVisitor(cleanSession, {
          type: 'support:conversation_updated',
          conversation
        });
      }
    });

    const conv = db.getSupportConversationBySession(cleanSession);
    if (conv) {
      broadcastToSupportAgents({
        type: 'support:conversation_updated',
        conversation: conv,
        escalatedTicket: result.escalatedTicket || null
      });
    }

    res.json(result);
  } catch (err: any) {
    const rawMsg = String(err?.message || 'AI Assistant could not respond right now.');
    const lower = rawMsg.toLowerCase();
    const statusCode = lower.includes('not configured')
      ? 503
      : lower.includes('api_key_invalid') || lower.includes('permission_denied')
      ? 403
      : lower.includes('resource_exhausted') || lower.includes('429')
      ? 429
      : 500;
    const clientMsg =
      statusCode === 503
        ? 'AI Assistant is temporarily unavailable.'
        : statusCode === 429
        ? 'AI Assistant is busy right now. Please try again shortly.'
        : safeErrorMessage(err, 'AI Assistant could not respond right now.');
    res.status(statusCode).json({ error: clientMsg });
  }
});

// Admin AI Assistant: full-panel verified session access with 3-day history & confirmation before writes.
app.get('/api/admin/ai/sessions', requireAuth(['ADMIN']), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const sessions = db.getAdminAiSessions(session.userId).map(s => ({
      id: s.id,
      title: s.title,
      messageCount: (s.messages || []).length,
      lastMessagePreview:
        s.messages && s.messages.length > 0
          ? String(s.messages[s.messages.length - 1].text || '').slice(0, 120)
          : '',
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      expiresAt: s.expiresAt
    }));
    return res.json({ sessions, retentionDays: 3 });
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to load AI chat history.') });
  }
});

app.get('/api/admin/ai/sessions/:id', requireAuth(['ADMIN']), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      return res.status(400).json({ error: 'Invalid AI session ID.' });
    }
    const found = db.getAdminAiSessionById(id, session.userId);
    if (!found) {
      return res.status(404).json({ error: 'AI chat session not found or has expired after 3 days.' });
    }
    return res.json({ session: found });
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to load AI chat session.') });
  }
});

app.delete('/api/admin/ai/sessions/:id', requireAuth(['ADMIN']), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!id || id.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      return res.status(400).json({ error: 'Invalid AI session ID.' });
    }
    const deleted = db.deleteAdminAiSession(id, session.userId);
    if (!deleted) {
      return res.status(404).json({ error: 'AI chat session not found.' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to delete AI chat session.') });
  }
});

app.delete('/api/admin/ai/sessions', requireAuth(['ADMIN']), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const cleared = db.clearAdminAiSessions(session.userId);
    return res.json({ success: true, cleared });
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to clear AI chat history.') });
  }
});

app.post('/api/admin/ai', supportChatLimiter, requireAuth(['ADMIN']), async (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    const requestedSessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (requestedSessionId && (requestedSessionId.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(requestedSessionId))) {
      return res.status(400).json({ error: 'Invalid AI session identifier.' });
    }
    if (!message && !imageUrl) return res.status(400).json({ error: 'Message or image attachment is required.' });
    if (message.length > 4000 || imageUrl.length > 500) return res.status(400).json({ error: 'Request exceeds the allowed size.' });
    if (imageUrl && !imageUrl.startsWith('/uploads/') && !/^https:\/\//i.test(imageUrl)) {
      return res.status(400).json({ error: 'Invalid image attachment URL.' });
    }

    const existingSession = requestedSessionId
      ? db.getAdminAiSessionById(requestedSessionId, session.userId)
      : null;

    const rawHistory = existingSession
      ? existingSession.messages.slice(-14).map(m => ({
          role: m.role,
          text: m.text,
          imageUrl: m.imageUrl
        }))
      : (Array.isArray(req.body?.history) ? req.body.history.slice(-14) : []);
    const history = rawHistory
      .filter((item: any) => item && (item.role === 'user' || item.role === 'model') && typeof item.text === 'string')
      .map((item: any) => ({
        role: item.role,
        text: item.text.slice(0, 4000),
        ...(typeof item.imageUrl === 'string' && item.imageUrl ? { imageUrl: item.imageUrl.slice(0, 500) } : {})
      }));

    const result = await handleAdminAiChat({
      message,
      imageUrl: imageUrl || undefined,
      history,
      adminUser: { userId: session.userId, name: session.name, role: session.role }
    });

    const savedSession = db.appendAdminAiExchange({
      sessionId: existingSession?.id,
      userId: session.userId,
      userName: session.name,
      userText: message,
      modelText: result.reply,
      imageUrl: imageUrl || undefined,
      pendingActionType: result.pendingAction?.type
    });

    return res.json({
      ...result,
      sessionId: savedSession.id,
      session: {
        id: savedSession.id,
        title: savedSession.title,
        messageCount: savedSession.messages.length,
        lastMessagePreview: String(result.reply || '').slice(0, 120),
        createdAt: savedSession.createdAt,
        updatedAt: savedSession.updatedAt,
        expiresAt: savedSession.expiresAt
      }
    });
  } catch (err: any) {
    const raw = String(err?.message || 'Admin AI could not respond.');
    const status = raw.toLowerCase().includes('not available') || raw.toLowerCase().includes('not configured') ? 503 : 500;
    return res.status(status).json({ error: safeErrorMessage(err, 'Admin AI could not respond right now.') });
  }
});

app.post('/api/admin/ai/confirm', requireAuth(['ADMIN']), async (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const confirmationId = typeof req.body?.confirmationId === 'string' ? req.body.confirmationId.trim() : '';
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (!confirmationId || confirmationId.length > 80) return res.status(400).json({ error: 'A valid confirmation ID is required.' });
    const action = consumePendingAdminAiAction(session.userId, confirmationId);
    const executedAction = await executeAdminAiAction(
      action,
      { userId: session.userId, name: session.name, role: session.role },
      getClientIp(req)
    );
    if (
      executedAction?.id &&
      executedAction?.operation !== 'delete' &&
      (executedAction.contentType === 'event' ||
        executedAction.contentType === 'news' ||
        executedAction.contentType === 'program' ||
        executedAction.contentType === 'team' ||
        executedAction.contentType === 'gallery')
    ) {
      await syncEntityImageFilename(
        executedAction.contentType as 'event' | 'news' | 'program' | 'team' | 'gallery',
        executedAction.id
      );
    }

    if (sessionId && /^[a-zA-Z0-9_-]{1,100}$/.test(sessionId)) {
      const summaryText = executedAction?.isDraft
        ? `Saved as a draft in Draft Center: ${executedAction?.title || executedAction?.type || 'Admin draft'}.`
        : `Confirmed and completed (${executedAction?.operation || 'update'}): ${executedAction?.title || executedAction?.type || 'Admin action'}.`;
      db.appendAdminAiActionConfirmation({
        sessionId,
        userId: session.userId,
        modelText: summaryText,
        executedAction
      });
    }

    return res.json({ success: true, executedAction });
  } catch (err: any) {
    const message = String(err?.message || 'Admin AI action could not be applied.');
    const status = message.toLowerCase().includes('expired') || message.toLowerCase().includes('confirmation') ? 400 : 400;
    return res.status(status).json({ error: safeErrorMessage(err, 'Admin AI action could not be applied.') });
  }
});

// 10b. Draft Management Center (Centralized Unpublished Content Hub)
const DRAFT_MANAGER_ROLES: Role[] = ['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR'];

app.get('/api/admin/drafts', requireAuth(DRAFT_MANAGER_ROLES), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const result = listAdminDrafts(session.role, {
      tab: typeof req.query.tab === 'string' ? req.query.tab : undefined,
      type: typeof req.query.type === 'string' ? req.query.type : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      dateFilter: typeof req.query.dateFilter === 'string' ? req.query.dateFilter : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    });
    return res.json(result);
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to load drafts.')
    });
  }
});

app.get('/api/admin/drafts/:type/:id', requireAuth(DRAFT_MANAGER_ROLES), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const { type, id } = req.params;
    if (!isValidDraftType(type)) {
      return res.status(400).json({ error: 'Unsupported draft content type.' });
    }
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid draft identifier.' });
    }
    if (!canRoleManageDraftType(session.role, type as DraftContentType)) {
      return res.status(403).json({ error: 'You do not have permission to view this draft type.' });
    }
    const draft = getAdminDraftById(session.role, type as DraftContentType, id);
    if (!draft) {
      return res.status(404).json({ error: 'Draft item not found.' });
    }
    return res.json({ draft });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to load draft details.')
    });
  }
});

const handleDraftUpdate = async (req: Request, res: Response) => {
  try {
    const session = (req as any).user as AuthSession;
    const { type, id } = req.params;
    if (!isValidDraftType(type)) {
      return res.status(400).json({ error: 'Unsupported draft content type.' });
    }
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid draft identifier.' });
    }
    if (!canRoleManageDraftType(session.role, type as DraftContentType)) {
      return res.status(403).json({ error: 'You do not have permission to modify this draft type.' });
    }
    const updated = await updateAdminDraft(
      { userId: session.userId, name: session.name, role: session.role },
      type as DraftContentType,
      id,
      req.body,
      getClientIp(req)
    );
    return res.json({ ok: true, draft: updated });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || (err?.message?.includes('URL') ? 400 : 500);
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to update draft.')
    });
  }
};

app.put('/api/admin/drafts/:type/:id', requireAuth(DRAFT_MANAGER_ROLES), handleDraftUpdate);
app.patch('/api/admin/drafts/:type/:id', requireAuth(DRAFT_MANAGER_ROLES), handleDraftUpdate);

app.post('/api/admin/drafts/:type/:id/publish', requireAuth(DRAFT_MANAGER_ROLES), async (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const { type, id } = req.params;
    if (!isValidDraftType(type)) {
      return res.status(400).json({ error: 'Unsupported draft content type.' });
    }
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid draft identifier.' });
    }
    if (!canRoleManageDraftType(session.role, type as DraftContentType)) {
      return res.status(403).json({ error: 'You do not have permission to publish this draft type.' });
    }
    const result = await publishAdminDraft(
      { userId: session.userId, name: session.name, role: session.role },
      type as DraftContentType,
      id,
      getClientIp(req)
    );
    return res.json({ ok: true, ...result });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to publish draft.')
    });
  }
});

app.post('/api/admin/drafts/:type/:id/duplicate', requireAuth(DRAFT_MANAGER_ROLES), async (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const { type, id } = req.params;
    if (!isValidDraftType(type)) {
      return res.status(400).json({ error: 'Unsupported draft content type.' });
    }
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid draft identifier.' });
    }
    if (!canRoleManageDraftType(session.role, type as DraftContentType)) {
      return res.status(403).json({ error: 'You do not have permission to duplicate this draft type.' });
    }
    const draft = await duplicateAdminDraft(
      { userId: session.userId, name: session.name, role: session.role },
      type as DraftContentType,
      id,
      getClientIp(req)
    );
    return res.status(201).json({ ok: true, draft });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to duplicate draft.')
    });
  }
});

app.delete('/api/admin/drafts/:type/:id', requireAuth(DRAFT_MANAGER_ROLES), (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const { type, id } = req.params;
    if (!isValidDraftType(type)) {
      return res.status(400).json({ error: 'Unsupported draft content type.' });
    }
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid draft identifier.' });
    }
    if (!canRoleManageDraftType(session.role, type as DraftContentType)) {
      return res.status(403).json({ error: 'You do not have permission to delete this draft type.' });
    }
    const result = deleteAdminDraft(
      { userId: session.userId, name: session.name, role: session.role },
      type as DraftContentType,
      id,
      getClientIp(req)
    );
    return res.json(result);
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      error: statusCode < 500 && err?.message ? err.message : safeErrorMessage(err, 'Failed to delete draft.')
    });
  }
});

// Public Visitor: Request Live Human Coordinator Handoff (requires name before starting)
app.post('/api/support-live/handoff', supportChatLimiter, (req, res) => {
  const { sessionId, name, email, whatsapp, message } = req.body || {};
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanSession || cleanSession.length > 100 || !/^[a-zA-Z0-9_-]{6,100}$/.test(cleanSession)) {
    return res.status(400).json({ error: 'Valid support session ID is required.' });
  }
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name before starting live human chat.' });
  }
  const cleanMsg = typeof message === 'string' ? message.trim() : '';
  if (cleanMsg.length > 2000) {
    return res.status(400).json({ error: 'Message exceeds 2,000 character limit.' });
  }

  const { conversation, message: savedMsg } = db.requestHumanSupportHandoff({
    sessionId: cleanSession,
    visitorName: cleanName.slice(0, 80),
    visitorEmail: typeof email === 'string' ? email.slice(0, 120) : undefined,
    visitorWhatsapp: typeof whatsapp === 'string' ? whatsapp.slice(0, 40) : undefined,
    initialMessage: cleanMsg || undefined
  });

  broadcastToSupportAgents({
    type: 'support:handoff',
    conversation,
    message: savedMsg
  });
  broadcastToSupportVisitor(cleanSession, {
    type: 'support:conversation_updated',
    conversation
  });

  res.status(201).json({
    ok: true,
    conversation
  });
});

// Public Visitor: Send Live Message to Human Coordinator (server-side name enforced)
app.post('/api/support-live/visitor-message', supportChatLimiter, (req, res) => {
  const { sessionId, text, name, email, whatsapp } = req.body || {};
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  const cleanText = typeof text === 'string' ? text.trim() : '';

  if (!cleanSession || cleanSession.length > 100 || !/^[a-zA-Z0-9_-]{6,100}$/.test(cleanSession)) {
    return res.status(400).json({ error: 'Valid support session ID is required.' });
  }
  if (!cleanText || cleanText.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2,000 characters.' });
  }

  const existing = db.getSupportConversationBySession(cleanSession);
  const effectiveName =
    (typeof name === 'string' && name.trim()) || existing?.visitorName?.trim() || '';
  if (effectiveName.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name before chatting with a live coordinator.' });
  }

  const { conversation, message } = db.addVisitorLiveMessage({
    sessionId: cleanSession,
    text: cleanText,
    visitorName: effectiveName.slice(0, 80),
    visitorEmail: typeof email === 'string' ? email.slice(0, 120) : undefined,
    visitorWhatsapp: typeof whatsapp === 'string' ? whatsapp.slice(0, 40) : undefined
  });

  broadcastToSupportAgents({
    type: 'support:new_message',
    conversationId: conversation.id,
    sessionId: conversation.sessionId,
    message,
    conversation
  });
  broadcastToSupportVisitor(cleanSession, {
    type: 'support:conversation_updated',
    conversation
  });

  res.status(201).json({ ok: true, message, conversation });
});

// Public Visitor & Agent: Broadcast visitor typing indicator
app.post('/api/support-live/typing', supportTypingLimiter, (req, res) => {
  const { sessionId, isTyping, visitorName } = req.body || {};
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (cleanSession) {
    broadcastToSupportAgents({
      type: 'support:visitor_typing',
      sessionId: cleanSession,
      isTyping: Boolean(isTyping),
      visitorName: typeof visitorName === 'string' ? visitorName.slice(0, 80) : undefined
    });
  }
  res.json({ ok: true });
});

// Public Visitor: Submit CSAT Rating & Feedback
app.post('/api/support-live/rate', supportChatLimiter, (req, res) => {
  const { sessionId, rating, feedback } = req.body || {};
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  const numRating = Number(rating);
  if (!cleanSession || isNaN(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: 'Valid session ID and rating (1-5) are required.' });
  }

  const updated = db.rateSupportConversation(cleanSession, numRating, typeof feedback === 'string' ? feedback : undefined);
  if (updated) {
    broadcastToSupportAgents({ type: 'support:conversation_updated', conversation: updated });
    broadcastToSupportVisitor(cleanSession, { type: 'support:conversation_updated', conversation: updated });
  }
  res.json({ ok: true, conversation: updated });
});

// Public Visitor: Switch chat mode between AI and Live Human
app.post('/api/support-live/switch-mode', supportChatLimiter, (req, res) => {
  const { sessionId, mode } = req.body || {};
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  const targetMode = mode === 'human' ? 'human' : 'ai';
  if (!cleanSession || cleanSession.length > 100) {
    return res.status(400).json({ error: 'Valid session ID is required.' });
  }
  const updated = db.switchSupportConversationMode(cleanSession, targetMode);
  if (updated) {
    broadcastToSupportAgents({ type: 'support:conversation_updated', conversation: updated });
    broadcastToSupportVisitor(cleanSession, { type: 'support:conversation_updated', conversation: updated });
  }
  res.json({ ok: true, mode: targetMode, conversation: updated });
});

// Authenticated Agents: Fetch all live conversations (prioritizing live human & unread chats)
app.get('/api/support-live/conversations', requireAuth(SUPPORT_AGENT_ROLES), (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const all = db.getSupportConversations(search);
  const sorted = [...all].sort((a, b) => {
    const aHumanUnread = (a.unreadByAgent || 0) > 0 ? 2 : a.mode === 'human' || a.escalatedToHuman ? 1 : 0;
    const bHumanUnread = (b.unreadByAgent || 0) > 0 ? 2 : b.mode === 'human' || b.escalatedToHuman ? 1 : 0;
    if (bHumanUnread !== aHumanUnread) return bHumanUnread - aHumanUnread;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
  const totalUnread = sorted.reduce((acc, c) => acc + (c.unreadByAgent || 0), 0);
  res.json({
    conversations: sorted,
    totalUnread
  });
});

// Authenticated Agents: Send live reply to visitor (first coordinator to reply auto-claims the chat)
app.post('/api/support-live/conversations/:id/reply', requireAuth(SUPPORT_AGENT_ROLES), (req, res) => {
  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!rawText || rawText.length > 4000) {
    return res.status(400).json({ error: 'Reply message must be between 1 and 4,000 characters.' });
  }

  const actor = (req as any).user as AuthSession;
  const agentName = actor?.name || 'Council Coordinator';

  const before = db.getSupportConversationById(req.params.id);
  if (!before) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  const wasUnassigned = !before.assignedAgentName;

  const result = db.addAgentLiveReply({
    conversationId: req.params.id,
    text: rawText,
    agentName
  });

  if (!result) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }

  // First coordinator to reply claims the chat (sync code = no race between two admins)
  let conversation = result.conversation;
  let claimed = false;
  if (wasUnassigned) {
    const assigned = db.assignSupportConversation(conversation.id, agentName);
    if (assigned) {
      conversation = assigned;
      claimed = true;
    }
  }

  const eventPayload = {
    type: 'support:agent_reply',
    conversationId: conversation.id,
    sessionId: conversation.sessionId,
    message: result.message,
    conversation
  };

  broadcastToSupportVisitor(conversation.sessionId, eventPayload);
  broadcastToSupportAgents(eventPayload);

  if (claimed) {
    broadcastToSupportAgents({
      type: 'support:conversation_updated',
      conversation,
      claimedBy: agentName
    });
  }

  res.status(201).json({
    ok: true,
    message: result.message,
    conversation,
    claimed
  });
});

// Authenticated Agents: Mark conversation unread messages as read (and broadcast read receipts to visitor)
app.patch('/api/support-live/conversations/:id/read', requireAuth(SUPPORT_AGENT_ROLES), (req, res) => {
  const updated = db.markSupportConversationRead(req.params.id);
  if (!updated) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  broadcastToSupportAgents({
    type: 'support:conversation_updated',
    conversation: updated
  });
  broadcastToSupportVisitor(updated.sessionId, {
    type: 'support:conversation_updated',
    conversation: updated
  });
  res.json({ ok: true, conversation: updated });
});

// Authenticated Agents: Assign support conversation to an admin/coordinator
app.patch('/api/support-live/conversations/:id/assign', requireAuth(SUPPORT_AGENT_ROLES), (req, res) => {
  const agentName = typeof req.body?.agentName === 'string' ? req.body.agentName.trim() : '';
  const updated = db.assignSupportConversation(req.params.id, agentName);
  if (!updated) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  broadcastToSupportAgents({
    type: 'support:conversation_updated',
    conversation: updated
  });
  broadcastToSupportVisitor(updated.sessionId, {
    type: 'support:conversation_updated',
    conversation: updated
  });
  res.json({ ok: true, conversation: updated });
});

// Authenticated Agents: Mark conversation resolved or reopened
app.patch('/api/support-live/conversations/:id/status', requireAuth(SUPPORT_AGENT_ROLES), (req, res) => {
  const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
  const mode = req.body?.mode === 'ai' || req.body?.mode === 'human' ? req.body.mode : undefined;
  const updated = db.updateSupportConversationStatus(req.params.id, status, mode);
  if (!updated) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  broadcastToSupportAgents({
    type: 'support:conversation_updated',
    conversation: updated
  });
  broadcastToSupportVisitor(updated.sessionId, {
    type: 'support:conversation_updated',
    conversation: updated
  });
  res.json({ ok: true, conversation: updated });
});

app.get(
  '/api/support-ai/conversations',
  requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER', 'VIEWER']),
  (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const conversations = db.getSupportConversations(search);
    res.json({
      retentionDays: 7,
      model: SUPPORT_AI_MODEL,
      conversations
    });
  }
);

app.delete(
  '/api/support-ai/conversations/:id',
  requireAuth(['ADMIN', 'COMMUNICATIONS_OFFICER']),
  (req, res) => {
    const existing = db.getSupportConversationById(req.params.id);
    const deleted = db.deleteSupportConversation(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
    const actor = (req as any).user;
    db.logActivity({
      userId: actor?.id || 'admin',
      userName: actor?.name || 'Administrator',
      userRole: actor?.role || 'ADMIN',
      action: 'AI_CONVERSATION_DELETED',
      entityType: 'SupportConversation',
      entityId: req.params.id,
      details: `Deleted AI support conversation ${req.params.id}${existing?.visitorName ? ` (${existing.visitorName})` : ''}`,
      ipAddress: req.ip || 'unknown'
    });
    res.json({ ok: true });
  }
);

// 10b. Admin Resend Email Dispatch, Sender Identity & Sent History
app.get('/api/email/settings', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER', 'VIEWER']), (req, res) => {
  res.json(db.getEmailSenderConfig());
});

app.put('/api/email/settings', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const { senderName, senderEmail, replyTo, logoUrl } = req.body || {};
  const cleanName = sanitizeSenderName(senderName);
  const cleanEmail = String(senderEmail || '').trim().toLowerCase();
  const cleanReplyTo = typeof replyTo === 'string' ? replyTo.trim() : '';
  const cleanLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : undefined;

  if (!cleanName) {
    return res.status(400).json({ success: false, error: 'Sender display name is required.' });
  }
  if (!isValidEmailAddress(cleanEmail)) {
    return res.status(400).json({ success: false, error: 'Sender email must be a valid email address.' });
  }
  if (cleanReplyTo && !isValidEmailAddress(cleanReplyTo)) {
    return res.status(400).json({ success: false, error: 'Default Reply-To must be a valid email address.' });
  }
  if (cleanLogoUrl && !isValidImageUrl(cleanLogoUrl)) {
    return res.status(400).json({ success: false, error: 'Header Logo URL must be a valid http(s) URL or uploaded image path.' });
  }

  const config = db.updateEmailSenderConfig({
    senderName: cleanName,
    senderEmail: cleanEmail,
    replyTo: cleanReplyTo,
    ...(cleanLogoUrl !== undefined ? { logoUrl: cleanLogoUrl } : {})
  });

  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'EMAIL_SENDER_UPDATED',
    entityType: 'WebsiteSettings',
    details: `Updated default email sender identity to "${config.senderName} <${config.senderEmail}>".`,
    ipAddress: getClientIp(req)
  });

  return res.json({ success: true, config });
});

app.get('/api/email/history', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER', 'VIEWER']), (req, res) => {
  const { search, status } = req.query as Record<string, string>;
  let logs = db.getEmailLogs(300);

  if (status && status !== 'All') {
    logs = logs.filter(l => l.status === status);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    logs = logs.filter(l =>
      l.subject.toLowerCase().includes(q) ||
      l.fromEmail.toLowerCase().includes(q) ||
      l.fromName.toLowerCase().includes(q) ||
      l.to.some(r => r.toLowerCase().includes(q)) ||
      (Array.isArray(l.cc) && l.cc.some(r => r.toLowerCase().includes(q))) ||
      (Array.isArray(l.bcc) && l.bcc.some(r => r.toLowerCase().includes(q))) ||
      (l.resendId && l.resendId.toLowerCase().includes(q))
    );
  }

  res.json({ logs, total: logs.length });
});

app.delete('/api/email/history/:id', requireAuth(['ADMIN']), (req, res) => {
  const deleted = db.deleteEmailLog(req.params.id);
  if (!deleted) {
    return res.status(404).json({ success: false, error: 'Email history record not found.' });
  }
  res.json({ success: true });
});

app.post('/api/send-email', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER']), async (req, res) => {
  try {
    const { to, cc, bcc, subject, html, message, replyTo, fromName, fromEmail, logoUrl, images, buttons } = req.body || {};
    const savedConfig = db.getEmailSenderConfig();
    const siteSettings = db.getSettings();
    const effectiveFromName = (typeof fromName === 'string' && fromName.trim()) ? fromName.trim() : savedConfig.senderName;
    const effectiveFromEmail = (typeof fromEmail === 'string' && fromEmail.trim()) ? fromEmail.trim().toLowerCase() : savedConfig.senderEmail;
    const effectiveReplyTo = typeof replyTo === 'string' ? replyTo.trim() : savedConfig.replyTo;
    const effectiveLogoUrl = logoUrl !== undefined ? (typeof logoUrl === 'string' ? logoUrl.trim() : '') : savedConfig.logoUrl;

    const { valid: toList, invalid: invalidTo } = parseRecipientList(to);
    const { valid: ccList, invalid: invalidCc } = parseRecipientList(cc);
    const { valid: bccList, invalid: invalidBcc } = parseRecipientList(bcc);

    if (invalidTo.length > 0) {
      return res.status(400).json({ success: false, error: `Invalid To email address(es): ${invalidTo.join(', ')}` });
    }
    if (invalidCc.length > 0) {
      return res.status(400).json({ success: false, error: `Invalid CC email address(es): ${invalidCc.join(', ')}` });
    }
    if (invalidBcc.length > 0) {
      return res.status(400).json({ success: false, error: `Invalid BCC email address(es): ${invalidBcc.join(', ')}` });
    }

    const totalRecipientsCount = toList.length + ccList.length + bccList.length;
    if (totalRecipientsCount === 0) {
      return res.status(400).json({ success: false, error: 'At least one valid recipient email address (To, CC, or BCC) is required.' });
    }
    if (toList.length + ccList.length > 45) {
      return res.status(400).json({
        success: false,
        error: 'Combined To and CC recipients cannot exceed 45. Place large lists in BCC for automatic batching.'
      });
    }
    if (totalRecipientsCount > 500) {
      return res.status(400).json({
        success: false,
        error: `Total recipients (${totalRecipientsCount}) exceed the 500-recipient limit per dispatch.`
      });
    }

    // Resend enforces <= 50 recipients per API call (including fallback `to: [fromEmail]` when `to` is empty).
    // Split BCC into safe batches so large CSV imports deliver without hitting the 50-recipient cap.
    const firstBatchBccCap = Math.max(1, 48 - Math.max(1, toList.length) - ccList.length);
    const batches: Array<{ to: string[]; cc: string[]; bcc: string[] }> = [];
    if (bccList.length <= firstBatchBccCap) {
      batches.push({ to: toList, cc: ccList, bcc: bccList });
    } else {
      batches.push({ to: toList, cc: ccList, bcc: bccList.slice(0, firstBatchBccCap) });
      for (let i = firstBatchBccCap; i < bccList.length; i += 45) {
        batches.push({ to: [], cc: [], bcc: bccList.slice(i, i + 45) });
      }
    }

    const user = (req as any).user;
    const savedLogs: any[] = [];
    let firstSuccessData: any = null;
    let sentRecipientsSoFar = 0;

    for (let idx = 0; idx < batches.length; idx++) {
      const batch = batches[idx];
      if (idx > 0) {
        await new Promise(resolve => setTimeout(resolve, 120));
      }

      const result = await sendCouncilEmail({
        to: batch.to,
        cc: batch.cc,
        bcc: batch.bcc,
        subject,
        html,
        message,
        replyTo: effectiveReplyTo || undefined,
        fromName: effectiveFromName,
        fromEmail: effectiveFromEmail,
        logoUrl: effectiveLogoUrl || undefined,
        images: Array.isArray(images) ? images : undefined,
        buttons: Array.isArray(buttons) ? buttons : undefined,
        siteUrl: siteSettings.siteUrl || 'https://nexgencouncil.bond'
      });

      if (!result.success) {
        let failedLog = null;
        if (result.attemptedDispatch && result.resolvedMeta) {
          failedLog = db.addEmailLog({
            fromName: result.resolvedMeta.fromName,
            fromEmail: result.resolvedMeta.fromEmail,
            to: result.resolvedMeta.recipients,
            cc: result.resolvedMeta.cc.length > 0 ? result.resolvedMeta.cc : undefined,
            bcc: result.resolvedMeta.bcc.length > 0 ? result.resolvedMeta.bcc : undefined,
            replyTo: result.resolvedMeta.replyTo,
            subject: result.resolvedMeta.subject,
            message: result.resolvedMeta.message,
            html: result.resolvedMeta.html,
            logoUrl: result.resolvedMeta.logoUrl,
            images: result.resolvedMeta.images,
            buttons: result.resolvedMeta.buttons,
            status: 'Failed',
            error: result.error || 'Failed to send email.',
            sentByUserId: user.userId,
            sentByName: user.name
          });
          savedLogs.push(failedLog);
        }

        const errorDetail =
          batches.length > 1 && idx > 0
            ? `Batch ${idx + 1} of ${batches.length} failed after delivering to ${sentRecipientsSoFar} recipient(s): ${result.error || 'Failed to send email.'}`
            : result.error || 'Failed to send email.';

        return res.status(result.statusCode || 400).json({
          success: false,
          error: errorDetail,
          batchesSent: idx,
          totalRecipientsSent: sentRecipientsSoFar,
          log: savedLogs[0] || failedLog,
          logs: savedLogs
        });
      }

      if (!firstSuccessData) {
        firstSuccessData = result.data;
      }

      const batchRecipientsCount =
        (result.data?.recipients.length || 0) +
        (result.data?.cc.length || 0) +
        (result.data?.bcc.length || 0);
      sentRecipientsSoFar += batchRecipientsCount;

      const savedLog = db.addEmailLog({
        resendId: result.data?.id,
        fromName: result.data?.fromName || effectiveFromName,
        fromEmail: result.data?.fromEmail || effectiveFromEmail,
        to: result.data?.recipients || [],
        cc: result.data?.cc && result.data.cc.length > 0 ? result.data.cc : undefined,
        bcc: result.data?.bcc && result.data.bcc.length > 0 ? result.data.bcc : undefined,
        replyTo: effectiveReplyTo || undefined,
        subject: result.data?.subject || String(subject || '').trim(),
        message: result.resolvedMeta?.message || String(message || '').trim() || '[Formatted Content]',
        html: result.resolvedMeta?.html,
        logoUrl: result.resolvedMeta?.logoUrl,
        images: result.resolvedMeta?.images,
        buttons: result.resolvedMeta?.buttons,
        status: 'Sent',
        sentByUserId: user.userId,
        sentByName: user.name,
        sentAt: result.data?.sentAt
      });
      savedLogs.push(savedLog);
    }

    db.logActivity({
      userId: user.userId,
      userName: user.name,
      userRole: user.role,
      action: 'EMAIL_SENT',
      entityType: 'Email',
      entityId: firstSuccessData?.id,
      details: `Sent email "${firstSuccessData?.subject}" from "${effectiveFromName} <${effectiveFromEmail}>" to ${totalRecipientsCount} recipient(s) across ${batches.length} batch${batches.length > 1 ? 'es' : ''} (To: ${toList.length}, CC: ${ccList.length}, BCC: ${bccList.length}).`,
      ipAddress: req.ip || 'unknown'
    });

    return res.status(200).json({
      success: true,
      batchesSent: batches.length,
      totalRecipientsSent: sentRecipientsSoFar,
      data: firstSuccessData,
      log: savedLogs[0],
      logs: savedLogs
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: safeErrorMessage(err, 'Internal server error while sending email.')
    });
  }
});

// 11. Website Settings & Content Management
app.get('/api/settings', (req, res) => {
  res.json(db.getSettings());
});

app.put('/api/settings', requireAuth(['ADMIN', 'CONTENT_MANAGER']), (req, res) => {
  const changedFields =
    req.body && typeof req.body === 'object'
      ? Object.keys(req.body)
          .filter(k => k !== '__proto__' && k !== 'constructor' && k !== 'prototype')
          .slice(0, 25)
      : [];
  const updated = db.updateSettings(req.body);
  const user = (req as any).user;
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'SETTINGS_UPDATED',
    entityType: 'WebsiteSettings',
    details:
      changedFields.length > 0
        ? `Updated website configuration fields: ${changedFields.join(', ')}.`
        : 'Website configuration and content text were updated.',
    ipAddress: getClientIp(req)
  });
  res.json(updated);
});

// 12. User & Roles Management
const ALLOWED_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'VOLUNTEER_MANAGER',
  'CONTENT_MANAGER',
  'COMMUNICATIONS_OFFICER',
  'EVENT_COORDINATOR',
  'MEETING_HOST',
  'VIEWER'
];

app.get('/api/users', requireAuth(['SUPER_ADMIN']), (req, res) => {
  res.json(db.getUsers());
});

app.post('/api/users', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const { username, name, email, role, password, avatar } = req.body || {};
  if (!username || !name || !email || !password || !role) {
    return res.status(400).json({ error: 'All fields are required.' });
  }
  if (!ALLOWED_ROLES.includes(String(role))) {
    return res.status(400).json({ error: 'Invalid role specified.' });
  }
  const strengthErr = validatePasswordStrength(String(password).trim());
  if (strengthErr) {
    return res.status(400).json({ error: strengthErr });
  }
  const cleanAvatar = typeof avatar === 'string' ? avatar.trim() : undefined;
  if (cleanAvatar && !/^(\/|https?:\/\/)/i.test(cleanAvatar)) {
    return res.status(400).json({ error: 'Invalid avatar URL. Use a relative /uploads/ path or https:// URL.' });
  }

  try {
    const user = db.createUser({ username, name, email, role, password: String(password).trim(), avatar: cleanAvatar });
    const currentUser = (req as any).user;
    db.logActivity({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: 'STAFF_CREATED',
      entityType: 'User',
      entityId: user.id,
      details: `Created new staff account for ${user.name} (@${user.username}) with assigned role "${user.role}".`,
      ipAddress: getClientIp(req)
    });
    res.status(201).json(user);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create user.' });
  }
});

app.put('/api/users/:id', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const { id } = req.params;
  const { username, name, email, role, password, avatar } = req.body || {};
  if (role && !ALLOWED_ROLES.includes(String(role))) {
    return res.status(400).json({ error: 'Invalid role specified.' });
  }
  if (password) {
    const strengthErr = validatePasswordStrength(String(password).trim());
    if (strengthErr) {
      return res.status(400).json({ error: strengthErr });
    }
  }
  const cleanAvatar = typeof avatar === 'string' ? avatar.trim() : undefined;
  if (cleanAvatar && !/^(\/|https?:\/\/)/i.test(cleanAvatar)) {
    return res.status(400).json({ error: 'Invalid avatar URL. Use a relative /uploads/ path or https:// URL.' });
  }

  try {
    const previousUser = db.getUsers().find(u => u.id === id);
    const updated = db.updateUser(id, { username, name, email, role, password, avatar: cleanAvatar });
    if (!updated) {
      return res.status(404).json({ error: 'Staff account not found' });
    }
    const { record: syncedUser } = await syncEntityImageFilename('user', updated.id);
    const finalUser = syncedUser || updated;

    const currentUser = (req as any).user;
    const roleChanged = Boolean(role && previousUser && previousUser.role !== finalUser.role);
    const changedAttrs: string[] = [];
    if (roleChanged) changedAttrs.push(`role: "${previousUser?.role}" -> "${finalUser.role}"`);
    if (name && previousUser && name.trim() !== previousUser.name) changedAttrs.push('name');
    if (email && previousUser && email.trim().toLowerCase() !== previousUser.email.toLowerCase()) changedAttrs.push('email');
    if (username && previousUser && username.trim().toLowerCase() !== previousUser.username.toLowerCase()) changedAttrs.push('username');
    if (password) changedAttrs.push('password reset (sessions revoked)');

    db.logActivity({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: roleChanged ? 'USER_ROLE_UPDATED' : 'STAFF_UPDATED',
      entityType: 'User',
      entityId: id,
      details: roleChanged
        ? `Updated role for ${finalUser.name} (@${finalUser.username}) from "${previousUser?.role}" to "${finalUser.role}"${changedAttrs.length > 1 ? ` (${changedAttrs.join(', ')})` : ''}.`
        : `Updated staff account for ${finalUser.name} (@${finalUser.username})${changedAttrs.length > 0 ? ` [${changedAttrs.join(', ')}]` : ''} (role: "${finalUser.role}").`,
      ipAddress: getClientIp(req)
    });

    res.json(finalUser);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update staff account.' });
  }
});

app.delete('/api/users/:id', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const currentUser = (req as any).user;
  if (req.params.id === currentUser.userId) {
    return res.status(400).json({ error: 'You cannot delete your own active session account.' });
  }
  try {
    const ok = db.deleteUser(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Staff account not found' });
    }
    db.logActivity({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: 'STAFF_DELETED',
      entityType: 'User',
      entityId: req.params.id,
      details: `Revoked access credentials for staff ID ${req.params.id}.`,
      ipAddress: getClientIp(req)
    });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to delete user.' });
  }
});

// 13. Dashboard Analytics & Activity Logs
app.get('/api/analytics', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR', 'MEETING_HOST', 'VIEWER']), (req, res) => {
  res.json(db.getDashboardStats());
});

const ACTIVITY_LOG_VIEWER_ROLES: Role[] = [
  'ADMIN',
  'VOLUNTEER_MANAGER',
  'CONTENT_MANAGER',
  'COMMUNICATIONS_OFFICER',
  'EVENT_COORDINATOR',
  'MEETING_HOST',
  'VIEWER'
];

async function queryServerActivityLogs(req: Request, defaultLimit = 100) {
  const user = typeof req.query.user === 'string' ? req.query.user.trim() : undefined;
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : undefined;
  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate.trim() : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate.trim() : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
  const page = req.query.page ? Math.max(1, Number(req.query.page) || 1) : 1;
  const limit = req.query.limit ? Math.min(5000, Math.max(1, Number(req.query.limit) || defaultLimit)) : defaultLimit;

  const opts = { user, action, fromDate, toDate, search, page, limit };
  if (isMongoConnected()) {
    const mongoRes = await mongoQueryActivityLogs(opts);
    if (mongoRes) return mongoRes;
  }
  return db.queryActivityLogs(opts);
}

app.get('/api/activity-logs', requireAuth(ACTIVITY_LOG_VIEWER_ROLES), async (req, res) => {
  try {
    const result = await queryServerActivityLogs(req, 100);
    if (req.query.includeMeta === 'true') {
      return res.json(result);
    }
    return res.json(result.logs);
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to load activity logs.') });
  }
});

app.get('/api/activity-logs/export', requireAuth(ACTIVITY_LOG_VIEWER_ROLES), async (req, res) => {
  try {
    const session = (req as any).user as AuthSession;
    const exportReq = Object.create(req);
    exportReq.query = { ...req.query, page: '1', limit: '5000' };
    const result = await queryServerActivityLogs(exportReq, 5000);

    const headers = [
      'Log ID',
      'Timestamp (ISO UTC)',
      'User ID',
      'User Name',
      'User Role',
      'Action',
      'Entity Type',
      'Entity ID',
      'IP Address',
      'Details'
    ];
    const rows = result.logs.map((log: any) => [
      escapeCsvCell(log.id),
      escapeCsvCell(log.timestamp),
      escapeCsvCell(log.userId),
      escapeCsvCell(log.userName),
      escapeCsvCell(log.userRole),
      escapeCsvCell(log.action),
      escapeCsvCell(log.entityType || 'System'),
      escapeCsvCell(log.entityId || ''),
      escapeCsvCell(log.ipAddress || ''),
      escapeCsvCell(log.details || '')
    ].join(','));

    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const dateStamp = new Date().toISOString().slice(0, 10);

    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'AUDIT_LOGS_EXPORTED',
      entityType: 'ActivityLog',
      details: `Exported ${result.logs.length} audit log row(s) to CSV${req.query.action && req.query.action !== 'ALL' ? ` (action=${String(req.query.action)})` : ''}${req.query.user && req.query.user !== 'ALL' ? ` (user=${String(req.query.user)})` : ''}.`,
      ipAddress: getClientIp(req)
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nexgen-activity-logs-${dateStamp}.csv"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(csvContent);
  } catch (err: any) {
    return res.status(500).json({ error: safeErrorMessage(err, 'Failed to export activity logs.') });
  }
});

// 14. Real-time Image & Visual Asset Uploader (Hardened against SVG XSS & oversized payloads + Auto SEO Naming)
app.post('/api/upload', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR']), async (req, res) => {
  const {
    dataUrl,
    filename,
    image,
    suggestedName,
    entityType,
    entityTitle,
    entitySubtitle
  } = req.body || {};
  const payload = dataUrl || image;
  if (!payload || typeof payload !== 'string') {
    return res.status(400).json({ error: 'No image data provided.' });
  }

  try {
    const publicUploadsDir = path.join(process.cwd(), 'public', 'uploads');
    const persistentUploadsDir = path.join(process.cwd(), 'data', 'uploads');
    if (!fs.existsSync(publicUploadsDir)) {
      fs.mkdirSync(publicUploadsDir, { recursive: true });
    }
    if (!fs.existsSync(persistentUploadsDir)) {
      fs.mkdirSync(persistentUploadsDir, { recursive: true });
    }

    if (payload.startsWith('data:image/')) {
      // Strictly whitelist safe raster formats only (blocks SVG XSS scripts)
      const matches = payload.match(/^data:image\/(png|jpeg|jpg|webp|gif)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i);
      if (!matches) {
        return res.status(400).json({ error: 'Only PNG, JPG, WEBP, and GIF raster images are permitted.' });
      }
      const rawExt = matches[1].toLowerCase();
      const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
      const mimeType = `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      const base64Data = matches[2].replace(/\s+/g, '');
      const buffer = Buffer.from(base64Data, 'base64');

      if (buffer.length > 5 * 1024 * 1024) {
        return res.status(413).json({ error: 'Image size exceeds 5MB maximum limit.' });
      }
      if (!isImageBufferValid(buffer)) {
        return res.status(400).json({ error: 'Uploaded file signature does not match PNG, JPG, WEBP, or GIF.' });
      }

      const rawSuggested = typeof suggestedName === 'string' ? suggestedName.trim() : '';
      const rawEntityTitle = typeof entityTitle === 'string' ? entityTitle.trim() : '';
      const rawEntitySub = typeof entitySubtitle === 'string' ? entitySubtitle.trim() : '';
      const validTypes = new Set<MediaEntityType>([
        'news', 'team', 'program', 'event', 'gallery', 'volunteer', 'user', 'email'
      ]);

      let baseSlug: string;
      if (rawSuggested || rawEntityTitle) {
        if (typeof entityType === 'string' && validTypes.has(entityType as MediaEntityType) && rawEntityTitle) {
          baseSlug = buildEntityImageBaseName(entityType as MediaEntityType, {
            title: rawEntityTitle,
            name: rawEntityTitle,
            position: rawEntitySub,
            category: rawEntitySub,
            fullName: rawEntityTitle,
            subject: rawEntityTitle
          });
        } else {
          baseSlug = slugifyImageFilename(
            rawSuggested || [rawEntityTitle, rawEntitySub].filter(Boolean).join(' '),
            'nexgen-image'
          );
        }
      } else {
        baseSlug = cleanRawFilenameStem(String(filename || 'nexgen-upload'), 'nexgen-upload');
      }

      const finalName = await resolveUniqueUploadFilename(baseSlug, ext);
      const publicFilePath = path.join(publicUploadsDir, finalName);
      const persistentFilePath = path.join(persistentUploadsDir, finalName);

      fs.writeFileSync(publicFilePath, buffer);

      try {
        fs.writeFileSync(persistentFilePath, buffer);
      } catch (e) {
        console.warn('[Storage] Could not write to data/uploads backup:', e);
      }

      mongoSaveMedia(finalName, payload, mimeType, buffer.length).catch(mErr => {
        console.warn('[MongoDB] Background media persistence notice:', mErr?.message);
      });

      return res.json({
        ok: true,
        url: `/uploads/${finalName}`,
        filename: finalName
      });
    }

    // Only allow safe http/https or relative /uploads URLs as pass-through
    if (!/^https?:\/\//i.test(payload) && !payload.startsWith('/uploads/')) {
      return res.status(400).json({ error: 'Invalid image URL protocol.' });
    }

    res.json({
      ok: true,
      url: payload,
      filename: filename || 'image.png'
    });
  } catch (err: any) {
    console.error('Error saving uploaded image:', err);
    res.status(500).json({ error: 'Failed to process uploaded image.' });
  }
});

// Auto-rename / synchronize all existing uploaded entity image filenames to SEO-friendly entity names
app.post('/api/media/sync-names', requireAuth(['ADMIN', 'CONTENT_MANAGER']), async (req, res) => {
  try {
    const result = await syncAllEntityImageFilenames();
    const currentUser = (req as any).user;
    db.logActivity({
      userId: currentUser.userId,
      userName: currentUser.name,
      userRole: currentUser.role,
      action: 'MEDIA_FILENAMES_SYNCED',
      entityType: 'Media',
      details: `Synchronized SEO image filenames across ${result.scanned} records (${result.renamedCount} renamed).`,
      ipAddress: getClientIp(req)
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: safeErrorMessage(err, 'Failed to sync image filenames.') });
  }
});

// 15. Real-time Analytics & Visitor Tracking (MongoDB + Persistent Fallback)
const sanitizeTelemetryStr = (val: unknown, maxLen = 120): string | undefined => {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[\r\n\t<>]/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : undefined;
};

const VALID_ANALYTICS_RANGES: AnalyticsRange[] = ['1h', '24h', '7d', '30d', 'all'];

function parseAnalyticsQuery(req: Request): { range: AnalyticsRange; includeAdmin: boolean } {
  const rawRange = String(req.query.range || '24h').toLowerCase() as AnalyticsRange;
  const range: AnalyticsRange = VALID_ANALYTICS_RANGES.includes(rawRange) ? rawRange : '24h';
  const includeAdmin = String(req.query.includeAdmin || '').toLowerCase() === 'true';
  return { range, includeAdmin };
}

app.post('/api/analytics/track', telemetryLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const sessionId = sanitizeTelemetryStr(body.sessionId, 80);
    if (sessionId) {
      await recordAnalyticsEvent({
        sessionId,
        visitorId: sanitizeTelemetryStr(body.visitorId, 80),
        isReturning: Boolean(body.isReturning),
        isAdmin: typeof body.isAdmin === 'boolean' ? body.isAdmin : undefined,
        path: sanitizeTelemetryStr(body.path, 160) || '/',
        referrer: sanitizeTelemetryStr(body.referrer, 300),
        referrerDomain: sanitizeTelemetryStr(body.referrerDomain, 120),
        trafficSource: sanitizeTelemetryStr(body.trafficSource, 60),
        utmSource: sanitizeTelemetryStr(body.utmSource, 80),
        utmMedium: sanitizeTelemetryStr(body.utmMedium, 80),
        utmCampaign: sanitizeTelemetryStr(body.utmCampaign, 100),
        device: sanitizeTelemetryStr(body.device, 40),
        browser: sanitizeTelemetryStr(body.browser, 50),
        os: sanitizeTelemetryStr(body.os, 50),
        screenWidth: Number(body.screenWidth) || undefined,
        screenResolution: sanitizeTelemetryStr(body.screenResolution, 30),
        viewport: sanitizeTelemetryStr(body.viewport, 30),
        timezone: sanitizeTelemetryStr(body.timezone, 80),
        language: sanitizeTelemetryStr(body.language, 30),
        ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress,
        timestamp: new Date().toISOString()
      });
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.post('/api/analytics/heartbeat', telemetryLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const sessionId = sanitizeTelemetryStr(body.sessionId, 80);
    if (sessionId) {
      await recordVisitorHeartbeat(
        sessionId,
        sanitizeTelemetryStr(body.path, 160) || '/',
        Number(body.durationDeltaSec) || 0
      );
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});

app.get('/api/analytics/realtime', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR', 'MEETING_HOST', 'VIEWER']), async (req, res) => {
  try {
    const { range, includeAdmin } = parseAnalyticsQuery(req);
    const orgContext = db.getAnalyticsOrgContext();
    const insights = await getRealtimeInsights(orgContext.totalApplications, orgContext.totalVolunteers, {
      range,
      includeAdmin,
      orgContext
    });
    res.json(insights);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to fetch realtime analytics.') });
  }
});

app.get('/api/analytics/export', requireAuth(['ADMIN', 'VOLUNTEER_MANAGER', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'EVENT_COORDINATOR', 'MEETING_HOST', 'VIEWER']), async (req, res) => {
  try {
    const { range, includeAdmin } = parseAnalyticsQuery(req);
    const format = String(req.query.format || 'csv').toLowerCase();
    const orgContext = db.getAnalyticsOrgContext();
    const insights = await getRealtimeInsights(orgContext.totalApplications, orgContext.totalVolunteers, {
      range,
      includeAdmin,
      orgContext
    });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="nexgen-analytics-${range}.json"`);
      return res.send(JSON.stringify(insights, null, 2));
    }

    const csvEscape = (v: unknown) => {
      const s = String(v ?? '');
      // Guard CSV formula injection & wrap commas/quotes cleanly
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const lines: string[] = [];
    lines.push('SECTION,METRIC,VALUE,EXTRA');
    lines.push(['Summary', 'Timeframe', insights.rangeMeta?.range, insights.rangeMeta?.generatedAt].map(csvEscape).join(','));
    lines.push(['Summary', 'Scope', includeAdmin ? 'All Traffic (incl. Admin)' : 'Public Website Only', insights.rangeMeta?.storageMode].map(csvEscape).join(','));
    lines.push(['Summary', 'Live Active Visitors', insights.activeVisitors, `Public: ${insights.activePublicVisitors} | Admin: ${insights.activeAdminVisitors}`].map(csvEscape).join(','));
    lines.push(['Summary', 'Impressions (Selected Range)', insights.rangePageViews, `All-time: ${insights.totalPageViews}`].map(csvEscape).join(','));
    lines.push(['Summary', 'Unique Sessions (Selected Range)', insights.engagement?.rangeUniqueSessions, `Unique Visitors: ${insights.engagement?.rangeUniqueVisitors}`].map(csvEscape).join(','));
    lines.push(['Summary', 'Avg Session Duration (sec)', insights.engagement?.avgSessionDurationSec, `Pages/Session: ${insights.engagement?.avgPagesPerSession}`].map(csvEscape).join(','));
    lines.push(['Summary', 'Bounce Rate (%)', insights.engagement?.bounceRate, `Returning Rate: ${insights.engagement?.returningRate}%`].map(csvEscape).join(','));
    lines.push(['Summary', 'Intake Conversion Rate (%)', insights.conversionRate, `Apps: ${orgContext.totalApplications} | Approved: ${orgContext.approvedApplications}`].map(csvEscape).join(','));

    lines.push('');
    lines.push('TOP PAGES,PATH,VIEWS,UNIQUE SESSIONS / AVG DWELL SEC');
    for (const p of insights.topPages || []) {
      lines.push(['Top Page', p.page, p.views, `Sessions: ${p.uniqueVisitors} | Share: ${p.percentage}% | Avg Dwell: ${p.avgDwellSec}s`].map(csvEscape).join(','));
    }

    lines.push('');
    lines.push('ACQUISITION CHANNELS,CHANNEL,IMPRESSIONS,SESSIONS / SHARE');
    for (const ch of insights.acquisition?.channels || []) {
      lines.push(['Channel', ch.name, ch.count, `Sessions: ${ch.sessions} | Share: ${ch.percentage}%`].map(csvEscape).join(','));
    }

    lines.push('');
    lines.push('RECENT TELEMETRY EVENTS,TIMESTAMP,ROUTE,DETAILS');
    for (const ev of insights.recentActivity || []) {
      lines.push(['Event', ev.timestamp, ev.path, `${ev.device} | ${ev.browser} | ${ev.os} | ${ev.trafficSource || 'Direct'} | ${ev.timezone || ''}`].map(csvEscape).join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nexgen-analytics-${range}.csv"`);
    res.send('\uFEFF' + lines.join('\r\n'));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Failed to export analytics.') });
  }
});

// 16. MongoDB & Complete Database Studio (Strictly Super Admin Authenticated)
app.get('/api/system/database-status', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const mongoStatus = await getMongoStatus();
  const diskStats = db.getDatabaseDiskStats();
  const collectionsOverview = db.getDatabaseExplorerOverview();
  const mediaList = await listMongoMediaMetadata();
  const summary = {
    ...mongoStatus,
    serverUptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    diskStats,
    collectionsOverview,
    mediaCount: mediaList.length,
    recordCounts: {
      users: db.getUsers().length,
      applications: db.getApplications().total,
      volunteers: db.getVolunteers().length,
      membershipApplications: db.getMembershipApplications().total,
      members: db.getMembers().length,
      programs: db.getPrograms().length,
      events: db.getEvents().length,
      news: db.getNews().length,
      contacts: db.getContacts().length
    },
    oracleVmReady: true
  };
  res.json(summary);
});

app.post('/api/system/database-test', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const { uri } = req.body;
  if (!uri) {
    return res.status(400).json({ success: false, message: 'Please provide a MongoDB connection URI.' });
  }
  const result = await testMongoConnection(uri);
  res.json(result);
});

app.post('/api/system/database-connect', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  const { uri } = req.body;
  if (!uri || !uri.trim()) {
    return res.status(400).json({ success: false, message: 'Please provide a valid MongoDB connection URI.' });
  }
  try {
    const result = await reconnectMongo(uri.trim());
    if (result.success) {
      await db.initFromMongo();
      await mongoRestoreAllMediaToDisk(
        [path.join(process.cwd(), 'public', 'uploads'), path.join(process.cwd(), 'data', 'uploads')],
        [path.join(process.cwd(), 'data', 'protected_assets')]
      );
      await syncAllEntityImageFilenames();
      db.logActivity({
        userId: session.userId,
        userName: session.name,
        userRole: session.role,
        action: 'DB_MONGODB_CONNECTED',
        entityType: 'DATABASE',
        details: 'Connected & hydrated live MongoDB connection',
        ipAddress: getClientIp(req)
      });
    } else {
      db.logActivity({
        userId: session.userId,
        userName: session.name,
        userRole: session.role,
        action: 'DB_MONGODB_CONNECT_FAILED',
        entityType: 'DATABASE',
        details: `MongoDB connection configuration attempt failed: ${String(result.message || 'Invalid URI').slice(0, 200)}`,
        ipAddress: getClientIp(req)
      });
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'MongoDB connection failed.') });
  }
});

app.post('/api/system/database-sync', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    await db.syncAllToMongo();
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_SYNC_TO_MONGO',
      entityType: 'DATABASE',
      details: 'Manually synchronized all collections to MongoDB',
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, message: 'Data synchronization to MongoDB triggered successfully.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: safeErrorMessage(err, 'Database sync failed.') });
  }
});

app.post('/api/system/database-pull', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    if (!isMongoConnected()) {
      return res.status(400).json({ success: false, message: 'MongoDB is not currently connected.' });
    }
    await db.initFromMongo();
    await mongoRestoreAllMediaToDisk(
      [path.join(process.cwd(), 'public', 'uploads'), path.join(process.cwd(), 'data', 'uploads')],
      [path.join(process.cwd(), 'data', 'protected_assets')]
    );
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_PULL_FROM_MONGO',
      entityType: 'DATABASE',
      details: 'Hydrated local cache from live MongoDB collections',
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, message: 'Successfully pulled & hydrated latest collections from MongoDB.' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'Pull from MongoDB failed.') });
  }
});

app.get('/api/system/database/collections/:name', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  try {
    const name = String(req.params.name || '').trim();
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 25)));
    const sortBy = String(req.query.sortBy || '').trim();
    const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';

    if (name === 'media') {
      let items = await listMongoMediaMetadata();
      if (search) {
        const q = search.toLowerCase();
        items = items.filter(m =>
          m.filename.toLowerCase().includes(q) ||
          m.mimeType.toLowerCase().includes(q) ||
          m.source.toLowerCase().includes(q)
        );
      }
      items.sort((a, b) => {
        const cmp = (a.uploadedAt || '').localeCompare(b.uploadedAt || '');
        return sortDir === 'asc' ? cmp : -cmp;
      });
      const total = items.length;
      const offset = (page - 1) * limit;
      return res.json({
        collection: {
          key: 'media',
          mongoName: 'media',
          label: 'Uploaded Media Assets',
          category: 'Content & CMS',
          kind: 'media',
          protectedClear: true
        },
        total,
        page,
        limit,
        items: items.slice(offset, offset + limit)
      });
    }

    const result = db.queryCollectionRecords(name, { search, page, limit, sortBy, sortDir });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: safeErrorMessage(err, 'Could not query collection.') });
  }
});

app.post('/api/system/database/collections/:name', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const name = String(req.params.name || '').trim();
    if (name === 'media') {
      return res.status(400).json({ error: 'Upload media files using the standard media uploader.' });
    }
    const created = db.createCollectionRecord(name, req.body?.document || req.body);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_RECORD_CREATED',
      entityType: name,
      entityId: String(created?.id || ''),
      details: `Inserted new document into ${name} (${created?.id})`,
      ipAddress: getClientIp(req)
    });
    res.status(201).json({ success: true, item: created });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Could not create record.') });
  }
});

app.put('/api/system/database/collections/:name/:id', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const name = String(req.params.name || '').trim();
    const id = String(req.params.id || '').trim();
    if (name === 'media') {
      return res.status(400).json({ error: 'Media binary records are immutable; delete and re-upload to replace.' });
    }
    const updated = db.updateCollectionRecord(name, id, req.body?.document || req.body);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_RECORD_UPDATED',
      entityType: name,
      entityId: id,
      details: `Updated document ${id} in ${name}`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, item: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Could not update record.') });
  }
});

app.delete('/api/system/database/collections/:name/:id', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const name = String(req.params.name || '').trim();
    const id = String(req.params.id || '').trim();

    if (name === 'media') {
      const safeFile = path.basename(id);
      if (!safeFile || safeFile !== id || safeFile.includes('..')) {
        return res.status(400).json({ success: false, error: 'Invalid media filename.' });
      }
      await mongoDeleteMedia(safeFile);
      for (const baseDir of [path.join(process.cwd(), 'data', 'uploads'), path.join(process.cwd(), 'public', 'uploads')]) {
        const resolvedBase = path.resolve(baseDir);
        const resolvedTarget = path.resolve(resolvedBase, safeFile);
        if (resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget)) {
          fs.unlinkSync(resolvedTarget);
        }
      }
      db.logActivity({
        userId: session.userId,
        userName: session.name,
        userRole: session.role,
        action: 'DB_MEDIA_DELETED',
        entityType: 'media',
        entityId: safeFile,
        details: `Deleted media asset ${safeFile}`,
        ipAddress: getClientIp(req)
      });
      return res.json({ success: true, deletedCount: 1 });
    }

    const result = db.deleteCollectionRecords(name, [id], session.userId);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_RECORD_DELETED',
      entityType: name,
      entityId: id,
      details: `Deleted document ${id} from ${name}`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Could not delete record.') });
  }
});

app.post('/api/system/database/collections/:name/bulk-delete', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const name = String(req.params.name || '').trim();
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (ids.length === 0) {
      return res.status(400).json({ success: false, error: 'Provide at least one record ID.' });
    }

    if (name === 'media') {
      let deletedCount = 0;
      for (const rawId of ids) {
        const safeFile = path.basename(String(rawId || '').trim());
        if (!safeFile || safeFile !== rawId || safeFile.includes('..')) continue;
        await mongoDeleteMedia(safeFile);
        for (const baseDir of [path.join(process.cwd(), 'data', 'uploads'), path.join(process.cwd(), 'public', 'uploads')]) {
          const resolvedBase = path.resolve(baseDir);
          const resolvedTarget = path.resolve(resolvedBase, safeFile);
          if (resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget)) {
            fs.unlinkSync(resolvedTarget);
          }
        }
        deletedCount++;
      }
      return res.json({ success: true, deletedCount });
    }

    const result = db.deleteCollectionRecords(name, ids, session.userId);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_RECORDS_BULK_DELETED',
      entityType: name,
      details: `Bulk deleted ${result.deletedCount} records from ${name}`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Bulk delete failed.') });
  }
});

app.post('/api/system/database/collections/:name/clear', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const name = String(req.params.name || '').trim();
    const confirmName = String(req.body?.confirmName || '').trim();
    if (confirmName !== name) {
      return res.status(400).json({ success: false, error: `Type "${name}" exactly to confirm emptying this collection.` });
    }
    const result = await db.clearSingleCollection(name);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_COLLECTION_CLEARED',
      entityType: name,
      details: `Emptied collection ${name} (${result.clearedCount} documents removed)`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Could not clear collection.') });
  }
});

app.get('/api/system/database/export', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  const rawCols = typeof req.query.collections === 'string' ? req.query.collections : '';
  const cols = rawCols
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const payload = db.exportSanitizedDatabase(cols.length > 0 ? cols : undefined);
  db.logActivity({
    userId: session.userId,
    userName: session.name,
    userRole: session.role,
    action: 'DB_EXPORTED',
    entityType: 'DATABASE',
    details: cols.length > 0 ? `Exported collections: ${cols.join(', ')}` : 'Exported full sanitized database JSON backup',
    ipAddress: getClientIp(req)
  });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexgen-db-backup-${stamp}.json"`);
  res.send(JSON.stringify(payload, null, 2));
});

app.post('/api/system/database/import', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const payload = req.body?.payload;
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const collections = Array.isArray(req.body?.collections) ? req.body.collections.map(String) : undefined;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ success: false, error: 'Missing JSON backup payload.' });
    }
    try {
      db.createDatabaseSnapshot('pre_import');
    } catch {}
    const result = await db.importDatabasePayload(payload, { mode, collections });
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_BACKUP_IMPORTED',
      entityType: 'DATABASE',
      details: `Imported ${result.totalRecordsImported} records across ${result.importedCollections.length} collections (mode: ${mode})`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Import failed.') });
  }
});

app.get('/api/system/database/snapshots', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const snapshots = db.listDatabaseSnapshots();
  res.json({ snapshots });
});

app.post('/api/system/database/snapshots', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const label = typeof req.body?.label === 'string' ? req.body.label : 'manual';
    const snapshot = db.createDatabaseSnapshot(label);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_SNAPSHOT_CREATED',
      entityType: 'DATABASE',
      details: `Created database snapshot ${snapshot.filename} (${snapshot.totalRecords} records)`,
      ipAddress: getClientIp(req)
    });
    res.status(201).json({ success: true, snapshot });
  } catch (err: any) {
    res.status(500).json({ success: false, error: safeErrorMessage(err, 'Failed to create snapshot.') });
  }
});

app.get('/api/system/database/snapshots/:filename/download', requireAuth(['SUPER_ADMIN']), (req, res) => {
  try {
    const filename = String(req.params.filename || '').trim();
    const jsonContent = db.readSnapshotFile(filename);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filename)}"`);
    res.send(jsonContent);
  } catch (err: any) {
    res.status(404).json({ error: safeErrorMessage(err, 'Snapshot not found.') });
  }
});

app.post('/api/system/database/snapshots/:filename/restore', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const filename = String(req.params.filename || '').trim();
    const result = await db.restoreDatabaseSnapshot(filename);
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_SNAPSHOT_RESTORED',
      entityType: 'DATABASE',
      details: `Restored snapshot ${filename} (${result.restoredRecords} records)`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Failed to restore snapshot.') });
  }
});

app.delete('/api/system/database/snapshots/:filename', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const filename = String(req.params.filename || '').trim();
    const ok = db.deleteDatabaseSnapshot(filename);
    if (!ok) return res.status(404).json({ success: false, error: 'Snapshot not found.' });
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_SNAPSHOT_DELETED',
      entityType: 'DATABASE',
      details: `Deleted snapshot ${filename}`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: safeErrorMessage(err, 'Could not delete snapshot.') });
  }
});

app.get('/api/system/database/diagnostics', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  try {
    const mongoDiagnostics = await getMongoCollectionsDiagnostics();
    const integrity = db.runDatabaseIntegrityCheck(false);
    const diskStats = db.getDatabaseDiskStats();
    res.json({ mongoDiagnostics, integrity, diskStats });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Diagnostics failed.') });
  }
});

app.post('/api/system/database/rebuild-indexes', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const result = await ensureMongoIndexes();
    if (!result.ok) {
      return res.status(400).json({ success: false, error: result.error || 'MongoDB not connected.' });
    }
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_INDEXES_REBUILT',
      entityType: 'DATABASE',
      details: `Verified & rebuilt ${result.indexCount} MongoDB indexes across ${result.collectionsIndexed} collections`,
      ipAddress: getClientIp(req)
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: safeErrorMessage(err, 'Failed to rebuild indexes.') });
  }
});

app.post('/api/system/database/integrity-check', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  const repair = Boolean(req.body?.repair);
  const report = db.runDatabaseIntegrityCheck(repair);
  if (repair) {
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'DB_INTEGRITY_REPAIRED',
      entityType: 'DATABASE',
      details: `Ran schema integrity repair across ${report.totalCollectionsChecked} collections (${report.issues.length} issue groups handled)`,
      ipAddress: getClientIp(req)
    });
  }
  res.json({ success: true, report });
});

app.post('/api/system/database/prune-logs', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  const target = String(req.body?.collection || '').trim();
  const keepLatest = Number(req.body?.keepLatest ?? 100);
  if (target !== 'activityLogs' && target !== 'emailLogs' && target !== 'paymentAlerts') {
    return res.status(400).json({ success: false, error: 'Pruning is only supported for activityLogs, emailLogs, and paymentAlerts.' });
  }
  const result = db.pruneOldLogs(target, keepLatest);
  db.logActivity({
    userId: session.userId,
    userName: session.name,
    userRole: session.role,
    action: 'DB_LOGS_PRUNED',
    entityType: target,
    details: `Pruned ${result.removedCount} older entries from ${target} (kept latest ${result.remainingCount})`,
    ipAddress: getClientIp(req)
  });
  res.json({ success: true, ...result });
});

app.post('/api/system/database-purge-mock', requireAuth(['SUPER_ADMIN']), async (req, res) => {
  try {
    const result = await db.purgeMockData();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'Failed to purge mock data.') });
  }
});

// 16B. Admin Team Chat Rooms, Direct Messages, Attachments & Read Cursors
const CHAT_ATTACHMENTS_DIR = path.join(process.cwd(), 'data', 'chat_attachments');
const CHAT_ALLOWED_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.pdf', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.zip'
]);
const CHAT_IMAGE_MIME_SET = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

app.get('/api/admin/chat/bootstrap', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  const onlineSet = getOnlineAdminChatUserIds();
  const rooms = db.getAdminChatRoomsForUser(session.userId);
  const staff = db.getAdminChatStaffDirectory(onlineSet);
  const totalUnreadCount = rooms.reduce((sum, r) => sum + Number(r.unreadCount || 0), 0);
  res.json({
    rooms,
    staff,
    onlineUserIds: Array.from(onlineSet),
    totalUnreadCount
  });
});

app.post('/api/admin/chat/rooms', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const type = req.body?.type === 'private' ? 'private' : req.body?.type === 'dm' ? 'dm' : 'public';
    const { room, created } = db.createAdminChatRoom({
      type,
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      topic: typeof req.body?.topic === 'string' ? req.body.topic : undefined,
      createdBy: session.userId,
      createdByName: session.name,
      memberIds: Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : undefined,
      targetUserId: typeof req.body?.targetUserId === 'string' ? req.body.targetUserId : undefined
    });

    if (created) {
      broadcastAdminChatToRoomMembers(room, { type: 'chat:room_created', room });
    }
    res.status(created ? 201 : 200).json({ success: true, room, created });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not create chat room.' });
  }
});

app.patch('/api/admin/chat/rooms/:roomId', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const existing = db.getAdminChatRoomById(roomId);
    const prevMembers = new Set(existing?.memberIds || []);
    const updated = db.updateAdminChatRoom(roomId, session.userId, session.role, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      topic: typeof req.body?.topic === 'string' ? req.body.topic : undefined,
      memberIds: Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : undefined
    });

    broadcastAdminChatToRoomMembers(updated, { type: 'chat:room_updated', room: updated });
    if (updated.type === 'private') {
      const nextMembers = new Set(updated.memberIds || []);
      for (const oldUid of prevMembers) {
        if (!nextMembers.has(oldUid)) {
          broadcastAdminChatToUser(oldUid, { type: 'chat:room_deleted', roomId: updated.id });
        }
      }
    }
    res.json({ success: true, room: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not update room.' });
  }
});

app.delete('/api/admin/chat/rooms/:roomId', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const existing = db.getAdminChatRoomById(roomId);
    if (!existing) {
      for (const [, sockets] of adminChatSocketsByUser.entries()) {
        for (const ws of sockets) {
          safeWsSend(ws, { type: 'chat:room_deleted', roomId });
        }
      }
      return res.json({ success: true });
    }
    db.deleteAdminChatRoom(roomId, session.userId, session.role);
    for (const [, sockets] of adminChatSocketsByUser.entries()) {
      for (const ws of sockets) {
        safeWsSend(ws, { type: 'chat:room_deleted', roomId });
      }
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not delete room.' });
  }
});

app.post('/api/admin/chat/rooms/:roomId/clear', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const updatedRoom = db.clearAdminChatRoomMessages(roomId, session.userId, session.role);
    broadcastAdminChatToRoomMembers(updatedRoom, {
      type: 'chat:room_cleared',
      roomId: updatedRoom.id,
      room: updatedRoom
    });
    res.json({ success: true, room: updatedRoom });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not clear room messages.' });
  }
});

app.get('/api/admin/chat/rooms/:roomId/messages', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const limit = Number(req.query.limit || 60);
    const before = typeof req.query.before === 'string' ? req.query.before : undefined;
    const result = db.getAdminChatMessages(roomId, session.userId, { limit, before });
    res.json(result);
  } catch (err: any) {
    res.status(403).json({ error: err.message || 'Access denied.' });
  }
});

app.post('/api/admin/chat/rooms/:roomId/messages', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const { message, room } = db.addAdminChatMessage(
      roomId,
      { userId: session.userId, name: session.name, role: session.role },
      {
        text: typeof req.body?.text === 'string' ? req.body.text : '',
        replyToId: typeof req.body?.replyToId === 'string' ? req.body.replyToId : undefined,
        mentions: Array.isArray(req.body?.mentions) ? req.body.mentions.map(String) : [],
        attachments: Array.isArray(req.body?.attachments) ? req.body.attachments : []
      }
    );

    broadcastAdminChatToRoomMembers(room, {
      type: 'chat:message_created',
      roomId: room.id,
      roomName: room.name,
      roomType: room.type,
      message,
      room
    });

    notifyTeamChatPush(room, message);

    res.status(201).json({ success: true, message, room });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Failed to send message.' });
  }
});

app.patch('/api/admin/chat/messages/:messageId', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const messageId = String(req.params.messageId || '').trim();
    const updated = db.editAdminChatMessage(messageId, session.userId, String(req.body?.text || ''));
    const room = db.getAdminChatRoomById(updated.roomId);
    if (room) {
      broadcastAdminChatToRoomMembers(room, {
        type: 'chat:message_updated',
        roomId: room.id,
        message: updated
      });
    }
    res.json({ success: true, message: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not edit message.' });
  }
});

app.delete('/api/admin/chat/messages/:messageId', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const messageId = String(req.params.messageId || '').trim();
    const deleted = db.deleteAdminChatMessage(messageId, session.userId, session.role);
    const room = db.getAdminChatRoomById(deleted.roomId);
    if (room) {
      broadcastAdminChatToRoomMembers(room, {
        type: 'chat:message_deleted',
        roomId: room.id,
        message: deleted
      });
    }
    res.json({ success: true, message: deleted });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not delete message.' });
  }
});

app.post('/api/admin/chat/messages/:messageId/reactions', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const messageId = String(req.params.messageId || '').trim();
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
    const updated = db.toggleAdminChatMessageReaction(messageId, session.userId, emoji);
    const room = db.getAdminChatRoomById(updated.roomId);
    if (room) {
      broadcastAdminChatToRoomMembers(room, {
        type: 'chat:message_updated',
        roomId: room.id,
        message: updated
      });
    }
    res.json({ success: true, message: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not update reaction.' });
  }
});

app.post('/api/admin/chat/messages/:messageId/pin', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const messageId = String(req.params.messageId || '').trim();
    const updated = db.togglePinAdminChatMessage(messageId, session.userId, session.name);
    const room = db.getAdminChatRoomById(updated.roomId);
    if (room) {
      broadcastAdminChatToRoomMembers(room, {
        type: 'chat:message_updated',
        roomId: room.id,
        message: updated
      });
    }
    res.json({ success: true, message: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message || 'Could not pin/unpin message.' });
  }
});

app.post('/api/admin/chat/rooms/:roomId/read', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const roomId = String(req.params.roomId || '').trim();
    const room = db.getAdminChatRoomById(roomId);
    if (!db.canUserAccessAdminChatRoom(room, session.userId)) {
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }
    const readState = db.markAdminChatRoomRead(roomId, session.userId);
    broadcastAdminChatToRoomMembers(room, {
      type: 'chat:room_read',
      roomId,
      userId: session.userId,
      userName: session.name,
      lastReadAt: readState.lastReadAt
    });
    res.json({ success: true, readState });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ----------------------------------------------------
// BACKGROUND WEB PUSH NOTIFICATION SUBSCRIPTION ROUTES
// ----------------------------------------------------

app.get('/api/push/vapid-public-key', requireAuth(ALL_STAFF_ROLES), (_req, res) => {
  try {
    const keys = ensureVapidConfigured();
    res.json({ publicKey: keys.publicKey });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err, 'Could not retrieve VAPID public key.') });
  }
});

app.get('/api/push/status', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  ensureVapidConfigured();
  const userSubs = db.getPushSubscriptionsForUser(session.userId);
  const latest = userSubs[userSubs.length - 1];
  res.json({
    vapidConfigured: true,
    subscriptionCount: userSubs.length,
    notifyMode: latest?.notifyMode || 'all',
    notifyApplications: latest?.notifyApplications !== false
  });
});

app.post('/api/push/subscribe', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  try {
    const sub = req.body?.subscription || req.body;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!endpoint || !/^https:\/\//i.test(endpoint) || !p256dh || !auth) {
      return res.status(400).json({ error: 'Valid HTTPS push subscription keys are required.' });
    }

    const notifyMode =
      req.body?.notifyMode === 'mentions' || req.body?.notifyMode === 'muted'
        ? req.body.notifyMode
        : 'all';
    const notifyApplications =
      typeof req.body?.notifyApplications === 'boolean' ? req.body.notifyApplications : true;

    const saved = db.upsertPushSubscription({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      endpoint,
      keys: { p256dh, auth },
      notifyMode,
      notifyApplications,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200)
    });

    const userSubs = db.getPushSubscriptionsForUser(session.userId);
    res.json({
      ok: true,
      subscriptionId: saved.id,
      subscriptionCount: userSubs.length
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Could not save push subscription.' });
  }
});

app.patch('/api/push/preferences', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const session = (req as any).user as AuthSession;
  const patch: { notifyMode?: 'all' | 'mentions' | 'muted'; notifyApplications?: boolean } = {};
  if (req.body?.notifyMode === 'all' || req.body?.notifyMode === 'mentions' || req.body?.notifyMode === 'muted') {
    patch.notifyMode = req.body.notifyMode;
  }
  if (typeof req.body?.notifyApplications === 'boolean') {
    patch.notifyApplications = req.body.notifyApplications;
  }
  const updatedCount = db.updatePushPreferencesForUser(session.userId, patch);
  res.json({ ok: true, updatedCount });
});

app.post('/api/push/unsubscribe', requireAuth(ALL_STAFF_ROLES), (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (!endpoint) {
    return res.status(400).json({ error: 'Subscription endpoint is required.' });
  }
  const removed = db.removePushSubscriptionByEndpoint(endpoint);
  res.json({ ok: true, removed });
});

app.post('/api/push/test', requireAuth(ALL_STAFF_ROLES), async (req, res) => {
  const session = (req as any).user as AuthSession;
  const userSubs = db.getPushSubscriptionsForUser(session.userId);
  if (userSubs.length === 0) {
    return res.json({
      ok: false,
      sent: 0,
      failed: 0,
      reason: 'No active push subscription registered on this browser yet.'
    });
  }
  try {
    const result = await sendWebPushToSubscriptions(userSubs, {
      kind: 'system',
      title: 'NexGen Council · Background Push Active',
      body: 'Live alerts for new Applications and Team Chat messages will arrive even when this tab is closed.',
      url: '/admin',
      adminTab: 'applications',
      tag: `nx_test_${Date.now()}`
    });
    res.json({ ok: result.sent > 0, sent: result.sent, failed: result.failed });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: safeErrorMessage(err, 'Push test failed.') });
  }
});

app.post('/api/admin/chat/upload', requireAuth(ALL_STAFF_ROLES), async (req, res) => {
  try {
    const originalName = path.basename(String(req.body?.filename || 'attachment').trim());
    const dataUrl = String(req.body?.dataUrl || '').trim();
    if (!dataUrl) {
      return res.status(400).json({ success: false, error: 'Missing file payload.' });
    }

    const match = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/);
    if (!match) {
      return res.status(400).json({ success: false, error: 'Invalid base64 data URL format.' });
    }

    const mimeType = match[1].toLowerCase();
    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: 'File must be between 1 byte and 8 MB.' });
    }

    const ext = path.extname(originalName).toLowerCase();
    if (!CHAT_ALLOWED_EXTENSIONS.has(ext) || mimeType.includes('svg') || mimeType.includes('html') || mimeType.includes('javascript')) {
      return res.status(400).json({ success: false, error: 'Unsupported or unsafe file type.' });
    }
    if (CHAT_IMAGE_MIME_SET.has(mimeType) || ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
      if (!isImageBufferValid(buffer)) {
        return res.status(400).json({ success: false, error: 'Image file signature verification failed.' });
      }
    }
    if (ext === '.pdf' || mimeType === 'application/pdf') {
      if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return res.status(400).json({ success: false, error: 'PDF file signature verification failed.' });
      }
    }

    if (!fs.existsSync(CHAT_ATTACHMENTS_DIR)) {
      fs.mkdirSync(CHAT_ATTACHMENTS_DIR, { recursive: true });
    }

    const safeFilename = `chatatt_${Date.now()}_${crypto.randomBytes(5).toString('hex')}${ext}`;
    const resolvedBase = path.resolve(CHAT_ATTACHMENTS_DIR);
    const resolvedTarget = path.resolve(resolvedBase, safeFilename);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
      return res.status(400).json({ success: false, error: 'Invalid file destination.' });
    }

    fs.writeFileSync(resolvedTarget, buffer);
    await mongoSaveMedia(safeFilename, dataUrl, mimeType, buffer.length);

    const isImage = CHAT_IMAGE_MIME_SET.has(mimeType);
    const attachment = {
      id: `att_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      filename: safeFilename,
      originalName: originalName.slice(0, 120),
      url: `/api/admin/chat/attachments/${encodeURIComponent(safeFilename)}`,
      mimeType,
      sizeBytes: buffer.length,
      isImage
    };

    res.status(201).json({ success: true, attachment });
  } catch (err: any) {
    res.status(500).json({ success: false, error: safeErrorMessage(err, 'Attachment upload failed.') });
  }
});

app.get('/api/admin/chat/attachments/:filename', requireAuth(ALL_STAFF_ROLES), async (req, res) => {
  try {
    const rawName = String(req.params.filename || '').trim();
    const safeFilename = path.basename(rawName);
    if (!/^chatatt_[a-zA-Z0-9._-]+$/.test(safeFilename)) {
      return res.status(400).send('Invalid attachment filename.');
    }

    const ext = path.extname(safeFilename).toLowerCase();
    if (!CHAT_ALLOWED_EXTENSIONS.has(ext)) {
      return res.status(400).send('Unsupported attachment format.');
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');

    const resolvedBase = path.resolve(CHAT_ATTACHMENTS_DIR);
    const resolvedTarget = path.resolve(resolvedBase, safeFilename);
    if (resolvedTarget.startsWith(resolvedBase + path.sep) && fs.existsSync(resolvedTarget)) {
      if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf'].includes(ext)) {
        res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
      } else {
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      }
      return res.sendFile(resolvedTarget);
    }

    const mongoDoc = await mongoGetMedia(safeFilename);
    if (mongoDoc?.dataUrl) {
      const m = mongoDoc.dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (m) {
        const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
        res.setHeader('Content-Type', m[1]);
        return res.send(buf);
      }
    }

    res.status(404).send('Attachment not found.');
  } catch {
    res.status(404).send('Attachment unavailable.');
  }
});

app.get('/api/system/admin-credentials', requireAuth(['SUPER_ADMIN']), (req, res) => {
  const creds = db.getActiveSuperAdminInfo();
  res.json(creds);
});

app.post('/api/system/admin-credentials', passwordChangeLimiter, requireAuth(['SUPER_ADMIN']), (req, res) => {
  const session = (req as any).user as AuthSession;
  const username = String(req.body?.username || '').trim();
  const currentPassword = String(req.body?.currentPassword || '').trim();
  const password = String(req.body?.password || '').trim();
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : undefined;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username and new password are required.' });
  }
  if (!currentPassword) {
    return res.status(400).json({ success: false, message: 'Current admin password is required to confirm this change.' });
  }
  if (!db.verifyUserPassword(session.userId, currentPassword)) {
    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'ADMIN_CREDENTIALS_FAILED',
      entityType: 'Security',
      entityId: session.userId,
      details: `Rejected Super Admin credential update for @${session.username}: incorrect current password from IP ${getClientIp(req)}.`,
      ipAddress: getClientIp(req)
    });
    return res.status(401).json({ success: false, message: 'Current admin password is incorrect.' });
  }
  const strengthErr = validatePasswordStrength(password);
  if (strengthErr) {
    return res.status(400).json({ success: false, message: strengthErr });
  }

  try {
    const updatedUser = db.updateSuperAdminCredentials(username, password, email);
    if (session.jti) {
      revokedTokenJtis.set(session.jti, session.exp);
    }

    const now = Date.now();
    const refreshedPayload: AuthSession = {
      userId: updatedUser.id,
      username: updatedUser.username,
      name: updatedUser.name,
      role: updatedUser.role,
      jti: crypto.randomBytes(16).toString('hex'),
      iat: now,
      tv: db.getUserTokenVersion(updatedUser.id),
      exp: now + SESSION_TTL_MS
    };
    const freshToken = signToken(refreshedPayload);
    res.setHeader('Set-Cookie', buildSessionCookie(req, freshToken, Math.floor(SESSION_TTL_MS / 1000)));

    db.logActivity({
      userId: session.userId,
      userName: session.name,
      userRole: session.role,
      action: 'SUPER_ADMIN_CREDENTIALS_UPDATED',
      entityType: 'Security',
      entityId: updatedUser.id,
      details: `Updated Super Admin credentials for @${updatedUser.username} and rotated active session tokens.`,
      ipAddress: getClientIp(req)
    });

    res.json({
      ok: true,
      success: true,
      token: freshToken,
      message: 'Super Admin credentials securely updated. Other active sessions were invalidated.',
      user: updatedUser
    });
  } catch (err: any) {
    res.status(400).json({ success: false, message: safeErrorMessage(err, 'Could not update administrator credentials.') });
  }
});

app.get('/api/short-links', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER', 'VIEWER']), (req, res) => {
  res.json({ shortLinks: db.getShortLinks() });
});

const SHORT_LINK_ALLOWED_FIELDS = [
  'code', 'targetUrl', 'title', 'status', 'expiresAt', 'utmSource', 'utmMedium', 'utmCampaign'
] as const;

app.post('/api/short-links', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const user = (req as any).user;
  const safePayload = pickAllowed<any>(req.body, SHORT_LINK_ALLOWED_FIELDS);
  const result = db.createShortLink({
    ...(safePayload as any),
    createdBy: user.userId,
    createdByName: user.name
  });
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'CREATE_SHORT_LINK',
    entityType: 'ShortLink',
    entityId: result.link?.id,
    details: `Created short link /${result.link?.code} -> ${result.link?.targetUrl}`
  });
  res.json({ ok: true, link: result.link });
});

app.put('/api/short-links/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const safePatch = pickAllowed(req.body, SHORT_LINK_ALLOWED_FIELDS);
  const result = db.updateShortLink(req.params.id, safePatch);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ ok: true, link: result.link });
});

app.post('/api/short-links/:id/reset-stats', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const link = db.resetShortLinkStats(req.params.id);
  if (!link) return res.status(404).json({ error: 'Short link not found.' });
  res.json({ ok: true, link });
});

app.delete('/api/short-links/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'COMMUNICATIONS_OFFICER']), (req, res) => {
  const success = db.deleteShortLink(req.params.id);
  if (!success) return res.status(404).json({ error: 'Short link not found.' });
  res.json({ ok: true });
});

app.get('/api/program-registrations', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER', 'VIEWER']), (req, res) => {
  res.json({ registrations: db.getProgramRegistrations() });
});

app.post('/api/programs/:id/register', publicIntakeLimiter, requireTurnstile('program_register'), (req, res) => {
  const programId = req.params.id;
  const program = db.getProgramBySlugOrId(programId);
  if (!program || program.status !== 'Published') {
    return res.status(404).json({ error: 'Program not found.' });
  }

  const body = req.body || {};
  const fullName = String(body.fullName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();

  if (!fullName || fullName.length < 2) {
    return res.status(400).json({ error: 'Full name is required.' });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  if (!phone || phone.replace(/[^0-9]/g, '').length < 7) {
    return res.status(400).json({ error: 'A valid phone number is required.' });
  }

  const result = db.registerProgramWithForm(program.id, {
    fullName,
    email,
    phone,
    city: String(body.city || '').trim(),
    answers: body.answers || {},
    fieldLabels: {}
  });

  if (result.status === 'coming_soon') {
    return res.status(400).json({
      error:
        program.applicationStatusNote ||
        'Applications for this program cohort are coming soon and not open yet.'
    });
  }
  if (result.status === 'closed') {
    return res.status(400).json({
      error:
        program.applicationStatusNote ||
        'Applications for this program cohort are currently closed.'
    });
  }
  if (result.status === 'full') {
    return res.status(400).json({ error: 'This program cohort is currently full.' });
  }
  if (result.status === 'duplicate') {
    return res.status(409).json({ error: 'An active application with this email already exists for this program.' });
  }
  if (result.status !== 'ok' && result.status !== 'waitlisted') {
    return res.status(400).json({ error: 'Failed to submit registration.' });
  }

  const reg = result.registration!;
  const rawConfirmation = program.registrationForm?.confirmationMessage || 
    'Thank you {{name}}, your application for {{programTitle}} has been successfully received. Your confirmation reference number is {{id}}.';
  
  const resolvedConfirmation = resolveConfirmationMessageTemplate(rawConfirmation, {
    id: reg.registrationCode || reg.id,
    name: reg.fullName,
    programTitle: reg.programTitle,
    startDate: program.startDate || '',
    endDate: program.endDate || ''
  });

  notifyAdminsNewApplication({
    kind: 'program',
    title: 'New Program Application',
    body: `${reg.fullName} applied for ${reg.programTitle} (${reg.registrationCode || reg.id}).`,
    adminTab: 'programs',
    applicationId: reg.id,
    referenceCode: reg.registrationCode || reg.id,
    createdAt: reg.createdAt
  });

  res.json({
    ok: true,
    registration: reg,
    successConfirmationMessage: resolvedConfirmation
  });
});

app.patch('/api/program-registrations/:id/status', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER']), (req, res) => {
  const user = (req as any).user;
  const rawStatus = req.body?.status;
  const status = rawStatus === 'Approved' ? 'Accepted' : rawStatus;
  if (!['Pending', 'Accepted', 'Waitlisted', 'Cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  const updated = db.updateProgramRegistration(req.params.id, { status });
  if (!updated) return res.status(404).json({ error: 'Registration not found.' });
  db.logActivity({
    userId: user.userId,
    userName: user.name,
    userRole: user.role,
    action: 'UPDATE_PROGRAM_REGISTRATION_STATUS',
    entityType: 'ProgramRegistration',
    entityId: updated.id,
    details: `Updated program registration ${updated.registrationCode} status to ${status}`
  });
  res.json({ ok: true, registration: updated });
});

app.delete('/api/program-registrations/:id', requireAuth(['ADMIN', 'CONTENT_MANAGER', 'VOLUNTEER_MANAGER']), (req, res) => {
  const success = db.deleteProgramRegistration(req.params.id);
  if (!success) return res.status(404).json({ error: 'Registration not found.' });
  res.json({ ok: true });
});

// ----------------------------------------------------
// VITE MIDDLEWARE & STATIC SERVING
// ----------------------------------------------------

async function startServer() {
  // Ensure public/uploads, data/uploads, and meeting capture directories exist
  const publicUploadsDir = path.join(process.cwd(), 'public', 'uploads');
  const persistentUploadsDir = path.join(process.cwd(), 'data', 'uploads');
  const publicMeetingsDir = path.join(publicUploadsDir, 'meetings');
  const persistentMeetingsDir = path.join(persistentUploadsDir, 'meetings');
  const protectedAssetsDir = path.join(process.cwd(), 'data', 'protected_assets');
  for (const dirPath of [publicUploadsDir, persistentUploadsDir, publicMeetingsDir, persistentMeetingsDir, protectedAssetsDir]) {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  }

  // Restore any persisted images & meeting captures from data/uploads to public/uploads on startup
  try {
    const backupFiles = fs.readdirSync(persistentUploadsDir);
    for (const file of backupFiles) {
      const srcPath = path.join(persistentUploadsDir, file);
      const destPath = path.join(publicUploadsDir, file);
      if (!fs.existsSync(destPath) && fs.statSync(srcPath).isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
    const backupMeetingFiles = fs.readdirSync(persistentMeetingsDir);
    for (const file of backupMeetingFiles) {
      const srcPath = path.join(persistentMeetingsDir, file);
      const destPath = path.join(publicMeetingsDir, file);
      if (!fs.existsSync(destPath) && fs.statSync(srcPath).isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  } catch (syncErr) {
    console.warn('[Storage] Uploads sync error on startup:', syncErr);
  }

  // Dedicated /uploads/meetings/:filename serving handler with Range playback, path confinement & sandbox CSP
  app.get('/uploads/meetings/:filename', (req, res) => {
    const safeFilename = path.basename(req.params.filename);
    const resolvedPublicDir = path.resolve(publicMeetingsDir);
    const resolvedBackupDir = path.resolve(persistentMeetingsDir);
    const publicPath = path.resolve(resolvedPublicDir, safeFilename);
    const backupPath = path.resolve(resolvedBackupDir, safeFilename);

    if (
      !safeFilename ||
      !publicPath.startsWith(resolvedPublicDir + path.sep) ||
      !backupPath.startsWith(resolvedBackupDir + path.sep)
    ) {
      return res.status(400).send('Invalid file path');
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=259200');

    if (fs.existsSync(publicPath) && fs.statSync(publicPath).isFile()) {
      return res.sendFile(publicPath);
    }

    if (fs.existsSync(backupPath) && fs.statSync(backupPath).isFile()) {
      try {
        fs.copyFileSync(backupPath, publicPath);
        return res.sendFile(publicPath);
      } catch {
        return res.sendFile(backupPath);
      }
    }

    return res.status(404).send('Meeting capture not found');
  });

  // Resilient /uploads/:filename serving handler with auto-restoration, path confinement & sandbox CSP
  app.get('/uploads/:filename', async (req, res, next) => {
    const rawFilename = req.params.filename;
    const safeFilename = path.basename(rawFilename);
    const resolvedPublicDir = path.resolve(publicUploadsDir);
    const resolvedBackupDir = path.resolve(persistentUploadsDir);
    const publicPath = path.resolve(resolvedPublicDir, safeFilename);
    const backupPath = path.resolve(resolvedBackupDir, safeFilename);

    if (
      !safeFilename ||
      !publicPath.startsWith(resolvedPublicDir + path.sep) ||
      !backupPath.startsWith(resolvedBackupDir + path.sep)
    ) {
      return res.status(400).send('Invalid file path');
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    res.setHeader('X-Robots-Tag', 'index, follow');

    // 1. Direct file on disk
    if (fs.existsSync(publicPath) && fs.statSync(publicPath).isFile()) {
      return res.sendFile(publicPath);
    }

    // 2. Check local data/uploads backup
    if (fs.existsSync(backupPath) && fs.statSync(backupPath).isFile()) {
      try {
        fs.copyFileSync(backupPath, publicPath);
        return res.sendFile(publicPath);
      } catch {
        return res.sendFile(backupPath);
      }
    }

    // 3. Check MongoDB 'media' collection if file was lost due to git pull/wipe
    try {
      const mediaDoc = await mongoGetMedia(safeFilename);
      if (mediaDoc && mediaDoc.dataUrl) {
        const matches = String(mediaDoc.dataUrl).match(/^data:image\/([a-zA-Z0-9.+-]+)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i);
        if (matches) {
          const buffer = Buffer.from(matches[2].replace(/\s+/g, ''), 'base64');
          // Cache restored file to disk so future requests are instant
          try {
            fs.writeFileSync(publicPath, buffer);
            fs.writeFileSync(backupPath, buffer);
          } catch {}
          res.setHeader('Content-Type', mediaDoc.mimeType || 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          return res.send(buffer);
        }
      }
    } catch (mErr: any) {
      console.warn('[Storage] MongoDB media retrieval error:', mErr?.message);
    }

    return res.status(404).send('Image not found');
  });

  app.use('/uploads', express.static(publicUploadsDir, {
    maxAge: '7d',
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    }
  }));

  // Explicit Service Worker & Web App Manifest routes (work in both dev and production builds)
  app.get('/sw.js', (_req, res) => {
    const publicSw = path.join(process.cwd(), 'public', 'sw.js');
    const distSw = path.join(process.cwd(), 'dist', 'sw.js');
    const target = fs.existsSync(publicSw) ? publicSw : distSw;
    if (!fs.existsSync(target)) {
      return res.status(404).send('// Service worker not found');
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.sendFile(target);
  });

  app.get('/manifest.webmanifest', (_req, res) => {
    const publicMan = path.join(process.cwd(), 'public', 'manifest.webmanifest');
    const distMan = path.join(process.cwd(), 'dist', 'manifest.webmanifest');
    const target = fs.existsSync(publicMan) ? publicMan : distMan;
    if (!fs.existsSync(target)) {
      return res.status(404).json({ error: 'Manifest not found' });
    }
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(target);
  });

  // 1. Host, protocol, trailing-slash, and legacy alias 301 canonicalization (runs before short-link & SSR handlers)
  const aliasRedirects: Record<string, string> = {
    '/home': '/',
    '/index.html': '/',
    '/index.htm': '/',
    '/default.html': '/',
    '/about-us': '/about',
    '/upcoming-events': '/events',
    '/news-and-updates': '/news',
    '/volunteer-with-us': '/volunteer',
    '/volunteer-apply': '/volunteer',
    '/membership-apply': '/membership',
    '/join-membership': '/membership',
    '/donation': '/donate',
    '/support-us': '/donate',
    '/leadership': '/team',
    '/faqs': '/faq',
    '/help': '/faq',
    '/track-application': '/track',
    '/contact-us': '/contact',
    '/terms-and-conditions': '/terms',
    '/license': '/terms',
    '/terms-of-service': '/terms',
    '/privacy-policy': '/privacy',
    '/data-protection': '/privacy',
    '/safeguarding-policy': '/safeguarding',
    '/code-of-conduct': '/safeguarding',
    '/protection-policy': '/safeguarding',
    '/refund-policy': '/donation-policy',
    '/donations-policy': '/donation-policy',
    '/payment-policy': '/donation-policy',
    '/cookie-policy': '/cookies',
    '/legal': '/disclaimer',
    '/legal-disclaimer': '/disclaimer',
    '/governance-notice': '/disclaimer'
  };

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const isHtmlIndexAlias = req.path.toLowerCase() === '/index.html' || req.path.toLowerCase() === '/index.htm' || req.path.toLowerCase() === '/default.html';
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/server-assets/') ||
      (req.path.includes('.') && !isHtmlIndexAlias)
    ) {
      return next();
    }

    const hostHeader = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
    const hostname = hostHeader.split(':')[0].toLowerCase();
    const proto = ((req.headers['x-forwarded-proto'] as string) || (req.secure ? 'https' : 'http')).split(',')[0].trim().toLowerCase();
    const queryIdx = req.originalUrl.indexOf('?');
    const querySuffix = queryIdx !== -1 ? req.originalUrl.slice(queryIdx) : '';

    // Redirect www.nexgencouncil.bond (or http on production domain) -> https://nexgencouncil.bond
    if (hostname === 'www.nexgencouncil.bond' || (hostname === 'nexgencouncil.bond' && proto === 'http')) {
      const cleanPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : '/';
      const mapped = aliasRedirects[cleanPath.toLowerCase()] || cleanPath;
      return res.redirect(301, `https://nexgencouncil.bond${mapped}${querySuffix}`);
    }

    // Strip trailing slash on non-root page URLs (e.g., /programs/foo/ -> /programs/foo)
    if (req.path.length > 1 && req.path.endsWith('/')) {
      const stripped = req.path.replace(/\/+$/, '');
      const mapped = aliasRedirects[stripped.toLowerCase()] || stripped;
      return res.redirect(301, `${mapped}${querySuffix}`);
    }

    // 301 Redirect legacy & alias URLs to their single canonical route
    const lowerPath = req.path.toLowerCase();
    if (aliasRedirects[lowerPath]) {
      return res.redirect(301, `${aliasRedirects[lowerPath]}${querySuffix}`);
    }

    next();
  });

  // 2. Short Link Redirect Route
  app.get('/:code', (req, res, next) => {
    const rawCode = req.params.code || '';
    const cleanCode = rawCode.trim().toLowerCase();
    if (!cleanCode || cleanCode.includes('.') || cleanCode.startsWith('api') || cleanCode.startsWith('uploads') || cleanCode.startsWith('assets') || cleanCode.startsWith('server-assets')) {
      return next();
    }
    const link = db.getShortLinkByCode(cleanCode);
    if (!link || link.status !== 'Active') {
      return next();
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (link.expiresAt && new Date(link.expiresAt).getTime() < Date.now()) {
      return res.status(410).send('This short link has expired.');
    }

    db.recordShortLinkClick(link.id, {
      userAgent: req.headers['user-agent'],
      referer: req.headers['referer'],
      ip: getClientIp(req)
    });

    let target = link.targetUrl;
    const utms: string[] = [];
    if (link.utmSource) utms.push(`utm_source=${encodeURIComponent(link.utmSource)}`);
    if (link.utmMedium) utms.push(`utm_medium=${encodeURIComponent(link.utmMedium)}`);
    if (link.utmCampaign) utms.push(`utm_campaign=${encodeURIComponent(link.utmCampaign)}`);

    if (utms.length > 0) {
      const sep = target.includes('?') ? '&' : '?';
      target = `${target}${sep}${utms.join('&')}`;
    }

    return res.redirect(302, target);
  });

  // 3. Canonicalize mixed-case page routes, /register aliases, and ID-to-slug dynamic URLs (301)
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/server-assets/') ||
      req.path.includes('.')
    ) {
      return next();
    }

    const queryIdx = req.originalUrl.indexOf('?');
    const querySuffix = queryIdx !== -1 ? req.originalUrl.slice(queryIdx) : '';
    const rawPath = req.path;
    const lowerPath = rawPath.toLowerCase();

    // Redirect /programs/:slug/register -> /programs/:slug/form and /events/:slug/register -> /events/:slug/form
    if (/^\/programs\/[^/]+\/register$/i.test(rawPath)) {
      const target = rawPath.slice(0, -'/register'.length).toLowerCase() + '/form';
      return res.redirect(301, `${target}${querySuffix}`);
    }
    if (/^\/events\/[^/]+\/register$/i.test(rawPath)) {
      const target = rawPath.slice(0, -'/register'.length).toLowerCase() + '/form';
      return res.redirect(301, `${target}${querySuffix}`);
    }

    const safeDecodeSegment = (s: string): string => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };

    // Redirect ID-based dynamic URLs to their canonical slug URL when a distinct slug exists
    if (lowerPath.startsWith('/programs/')) {
      const rest = lowerPath.slice('/programs/'.length);
      const isForm = rest.endsWith('/form');
      const seg = isForm ? rest.slice(0, -'/form'.length) : rest;
      if (seg && !seg.includes('/')) {
        const prog = db.getProgramBySlug(safeDecodeSegment(seg));
        if (prog && prog.status === 'Published' && prog.slug && prog.slug.toLowerCase() !== seg.toLowerCase()) {
          return res.redirect(301, `/programs/${prog.slug}${isForm ? '/form' : ''}${querySuffix}`);
        }
      }
    } else if (lowerPath.startsWith('/events/')) {
      const rest = lowerPath.slice('/events/'.length);
      const isForm = rest.endsWith('/form');
      const seg = isForm ? rest.slice(0, -'/form'.length) : rest;
      if (seg && !seg.includes('/')) {
        const evt = db.getEventBySlug(safeDecodeSegment(seg));
        if (evt && evt.status !== 'Draft' && evt.slug && evt.slug.toLowerCase() !== seg.toLowerCase()) {
          return res.redirect(301, `/events/${evt.slug}${isForm ? '/form' : ''}${querySuffix}`);
        }
      }
    } else if (lowerPath.startsWith('/news/')) {
      const seg = lowerPath.slice('/news/'.length);
      if (seg && !seg.includes('/')) {
        const art = db.getNewsBySlug(safeDecodeSegment(seg));
        if (art && art.status === 'Published' && art.slug && art.slug.toLowerCase() !== seg.toLowerCase()) {
          return res.redirect(301, `/news/${art.slug}${querySuffix}`);
        }
      }
    }

    // Lowercase known mixed-case non-meeting page routes (avoid touching /meeting/:CASE_CODE)
    if (
      rawPath !== lowerPath &&
      !lowerPath.startsWith('/meeting') &&
      !lowerPath.startsWith('/room') &&
      !lowerPath.startsWith('/meet')
    ) {
      return res.redirect(301, `${lowerPath}${querySuffix}`);
    }

    next();
  });

  // 1. Robots.txt Route
  app.get('/robots.txt', (req, res) => {
    const siteUrl = getSiteBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(generateRobotsTxt(siteUrl));
  });

  // 2. Sitemap.xml & Image-Sitemap.xml Routes
  app.get('/sitemap.xml', (req, res) => {
    const siteUrl = getSiteBaseUrl(req);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(generateSitemapXml(siteUrl));
  });

  app.get('/image-sitemap.xml', (req, res) => {
    const siteUrl = getSiteBaseUrl(req);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(generateImageSitemapXml(siteUrl));
  });

  // 3. Favicon & Apple Touch Icon fallback (prevents crawler 404s on standard icon probes)
  app.get(['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'], (req, res, next) => {
    const iconCandidates = [
      path.join(process.cwd(), 'dist', 'logo.png'),
      path.join(process.cwd(), 'public', 'logo.png')
    ];
    for (const candidate of iconCandidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        res.setHeader('Cache-Control', 'public, max-age=604800');
        return res.sendFile(candidate);
      }
    }
    return next();
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer }
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      // Don't intercept files with extensions (e.g. .js, .css, .png, etc.)
      if (req.path.includes('.') && !req.path.endsWith('.html')) {
        return next();
      }

      try {
        const url = req.originalUrl;
        const requestedPath = (req.originalUrl || req.url || req.path).split('?')[0];
        let template = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        const siteUrl = getSiteBaseUrl(req);
        const metadata = getRouteMetadata(requestedPath, siteUrl);
        const settings = db.getSettings();
        const gsc = process.env.GOOGLE_SITE_VERIFICATION || settings.googleSiteVerification;
        const ga = process.env.GA_TRACKING_ID || settings.googleAnalyticsId;
        const html = injectSeoIntoHtml(
          template,
          metadata,
          siteUrl,
          gsc,
          ga,
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
        );
        const statusCode = metadata.title.includes('404') ? 404 : 200;
        if (metadata.noindex) {
          res.setHeader('X-Robots-Tag', metadata.robotsContent || 'noindex, nofollow, noimageindex');
        }
        res.status(statusCode).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Keep server-only packaged assets private behind authenticated API routes
    app.use('/server-assets', (_req, res) => res.status(404).end());
    // Long-term immutable caching for Vite hashed production assets (/assets/*)
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      immutable: true,
      maxAge: '1y',
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }));
    // Static assets (images, webp, png, fonts, robots.txt, sitemap)
    app.use(express.static(distPath, {
      index: false,
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        if (/\.(png|jpe?g|webp|svg|ico|gif)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        } else if (/\.(woff2?|ttf|eot)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    }));
    app.get('*', (req, res) => {
      try {
        const indexPath = path.join(distPath, 'index.html');
        if (!fs.existsSync(indexPath)) {
          return res.status(404).send('Production build not found. Please run npm run build.');
        }
        const requestedPath = (req.originalUrl || req.url || req.path).split('?')[0];
        const template = fs.readFileSync(indexPath, 'utf-8');
        const siteUrl = getSiteBaseUrl(req);
        const metadata = getRouteMetadata(requestedPath, siteUrl);
        const settings = db.getSettings();
        const gsc = process.env.GOOGLE_SITE_VERIFICATION || settings.googleSiteVerification;
        const ga = process.env.GA_TRACKING_ID || settings.googleAnalyticsId;
        const html = injectSeoIntoHtml(
          template,
          metadata,
          siteUrl,
          gsc,
          ga,
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined
        );
        const statusCode = metadata.title.includes('404') ? 404 : 200;
        if (metadata.noindex) {
          res.setHeader('X-Robots-Tag', metadata.robotsContent || 'noindex, nofollow, noimageindex');
        }
        res.status(statusCode).set({
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }).send(html);
      } catch (err: any) {
        res.status(500).send(safeErrorMessage(err, 'Internal Server Error'));
      }
    });
  }

  // Global Express Error Handler (prevents stack-trace / HTML error leakage on malformed JSON or runtime errors)
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Malformed JSON request payload.' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds the maximum allowed size.' });
    }
    console.error('[Server] Request error:', req.method, req.path, err?.message || err);
    if (req.path.startsWith('/api/')) {
      return res.status(err?.status || 500).json({
        error: safeErrorMessage(err, 'An unexpected server error occurred.')
      });
    }
    return res.status(err?.status || 500).send(safeErrorMessage(err, 'Internal Server Error'));
  });

  // Hydrate MongoDB before accepting SSR/API traffic (bounded wait so server always boots cleanly)
  try {
    const mongoConnected = await Promise.race([
      initMongo(),
      new Promise<boolean>(resolve => setTimeout(() => resolve(false), 6000))
    ]);
    if (mongoConnected) {
      await db.initFromMongo();
      console.log('[MongoDB] Schema verified and hydrated from live MongoDB.');
      const restored = await mongoRestoreAllMediaToDisk(
        [publicUploadsDir, persistentUploadsDir],
        [protectedAssetsDir]
      );
      if (restored > 0) {
        console.log(`[Storage] Successfully restored ${restored} media assets from MongoDB to local storage.`);
      }
    }
  } catch (mErr: any) {
    console.warn('[MongoDB] Init warning:', mErr?.message || mErr);
  }

  // Automatically normalize any legacy timestamped/raw /uploads/ filenames to match their entity titles/names
  try {
    await syncAllEntityImageFilenames();
  } catch (mediaSyncErr: any) {
    console.warn('[MediaNaming] Startup auto-sync notice:', mediaSyncErr?.message || mediaSyncErr);
  }

  // Purge any AI support conversations (7 days), meeting captures (3 days), and Admin AI chats (3 days), and schedule hourly cleanup
  try {
    const purged = db.purgeExpiredSupportConversations();
    if (purged > 0) {
      console.log(`[Support AI] Purged ${purged} expired conversation(s) older than 7 days.`);
    }
    const purgedCaps = db.purgeExpiredMeetingCaptures();
    if (purgedCaps > 0) {
      console.log(`[Meetings] Purged ${purgedCaps} expired meeting capture(s) older than 3 days.`);
    }
    const purgedAdminAi = db.purgeExpiredAdminAiSessions();
    if (purgedAdminAi > 0) {
      console.log(`[Admin AI] Purged ${purgedAdminAi} expired Admin AI chat session(s) older than 3 days.`);
    }
  } catch {}
  setInterval(() => {
    try {
      db.purgeExpiredSupportConversations();
      db.purgeExpiredMeetingCaptures();
      db.purgeExpiredAdminAiSessions();
    } catch {}
  }, 60 * 60 * 1000);

  const supportWss = new WebSocketServer({ noServer: true });
  const adminChatWss = new WebSocketServer({ noServer: true });

  const wsAliveMap = new WeakMap<WebSocket, boolean>();

  supportWss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    wsAliveMap.set(ws, true);
    ws.on('pong', () => {
      wsAliveMap.set(ws, true);
    });

    const parsedUrl = new URL(req.url || '/ws/support', 'http://localhost');
    const role = parsedUrl.searchParams.get('role');

    if (role === 'agent') {
      agentSupportSockets.add(ws);
      safeWsSend(ws, { type: 'support:connected', role: 'agent' });
      ws.on('close', () => {
        agentSupportSockets.delete(ws);
      });
      ws.on('error', () => {
        agentSupportSockets.delete(ws);
      });
    } else {
      const sessionId = (parsedUrl.searchParams.get('sessionId') || '').trim();
      if (!sessionId || !/^[a-zA-Z0-9_-]{6,100}$/.test(sessionId)) {
        ws.close(1008, 'Invalid sessionId');
        return;
      }
      if (!visitorSupportSockets.has(sessionId)) {
        visitorSupportSockets.set(sessionId, new Set());
      }
      visitorSupportSockets.get(sessionId)!.add(ws);
      safeWsSend(ws, { type: 'support:connected', role: 'visitor', sessionId });

      ws.on('message', (raw) => {
        try {
          const data = JSON.parse(raw.toString());
          if (data?.type === 'support:visitor_typing') {
            broadcastToSupportAgents({
              type: 'support:visitor_typing',
              sessionId,
              isTyping: Boolean(data.isTyping),
              visitorName: typeof data.visitorName === 'string' ? data.visitorName.slice(0, 80) : undefined
            });
          }
        } catch {}
      });

      const cleanup = () => {
        const set = visitorSupportSockets.get(sessionId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            visitorSupportSockets.delete(sessionId);
          }
        }
      };
      ws.on('close', cleanup);
      ws.on('error', cleanup);
    }
  });

  adminChatWss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, initialSession: AuthSession | null) => {
    wsAliveMap.set(ws, true);
    ws.on('pong', () => {
      wsAliveMap.set(ws, true);
    });

    let activeSession: AuthSession | null = initialSession;
    let authTimeout: ReturnType<typeof setTimeout> | null = null;

    const activateAdminChatSocket = (sess: AuthSession) => {
      if (!adminChatSocketsByUser.has(sess.userId)) {
        adminChatSocketsByUser.set(sess.userId, new Set());
      }
      adminChatSocketsByUser.get(sess.userId)!.add(ws);

      safeWsSend(ws, {
        type: 'chat:connected',
        userId: sess.userId,
        onlineUserIds: Array.from(getOnlineAdminChatUserIds())
      });
      broadcastAdminChatPresence();
    };

    if (activeSession) {
      activateAdminChatSocket(activeSession);
    } else {
      // Allow post-upgrade first-frame token authentication so JWTs never appear in URL query strings
      authTimeout = setTimeout(() => {
        if (!activeSession) {
          try {
            ws.close(1008, 'Authentication timeout');
          } catch {}
        }
      }, 5000);
    }

    ws.on('message', (raw) => {
      try {
        wsAliveMap.set(ws, true);
        const data = JSON.parse(raw.toString());

        if (!activeSession) {
          if (data?.type !== 'auth' || typeof data.token !== 'string') {
            ws.close(1008, 'Authentication required');
            return;
          }
          const candidate = verifyToken(data.token.trim());
          const userRecord = candidate ? db.getUserById(candidate.userId) : null;
          const expectedTv = candidate ? db.getUserTokenVersion(candidate.userId) : 0;
          const roleNorm = normalizeRole(candidate?.role);
          const allowed = ALL_STAFF_ROLES.map(r => normalizeRole(r));
          if (!candidate || !userRecord || Number(candidate.tv || 0) !== expectedTv || !allowed.includes(roleNorm)) {
            ws.close(1008, 'Unauthorized');
            return;
          }
          if (authTimeout) {
            clearTimeout(authTimeout);
            authTimeout = null;
          }
          activeSession = candidate;
          activateAdminChatSocket(candidate);
          return;
        }

        if (data?.type === 'ping' || data?.type === 'heartbeat') {
          safeWsSend(ws, { type: 'pong' });
          return;
        }
        if (data?.type === 'chat:typing' && typeof data.roomId === 'string') {
          const room = db.getAdminChatRoomById(data.roomId);
          if (room && db.canUserAccessAdminChatRoom(room, activeSession.userId)) {
            broadcastAdminChatToRoomMembers(
              room,
              {
                type: 'chat:typing',
                roomId: room.id,
                userId: activeSession.userId,
                userName: activeSession.name,
                isTyping: Boolean(data.isTyping)
              },
              activeSession.userId
            );
          }
        }
      } catch {}
    });

    const cleanup = () => {
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }
      if (!activeSession) return;
      const set = adminChatSocketsByUser.get(activeSession.userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          adminChatSocketsByUser.delete(activeSession.userId);
        }
      }
      broadcastAdminChatPresence();
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const clientSet of [supportWss.clients, adminChatWss.clients]) {
      for (const ws of clientSet) {
        if (ws.readyState !== WebSocket.OPEN || wsAliveMap.get(ws) === false) {
          try {
            ws.terminate();
          } catch {}
          continue;
        }
        wsAliveMap.set(ws, false);
        try {
          ws.ping();
        } catch {}
      }
    }
  }, 25000).unref();

  supportWss.on('close', () => clearInterval(wsHeartbeatTimer));
  adminChatWss.on('close', () => clearInterval(wsHeartbeatTimer));

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const parsedUrl = new URL(request.url || '/', 'http://localhost');

      if (parsedUrl.pathname === '/ws/admin-chat') {
        if (parsedUrl.searchParams.has('token')) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const cookies = parseCookies(request.headers.cookie);
        const authHeader = typeof request.headers.authorization === 'string' && request.headers.authorization.startsWith('Bearer ')
          ? request.headers.authorization.slice(7).trim()
          : undefined;
        const rawCredential = authHeader || cookies['ng_session'];
        let verifiedSession: AuthSession | null = null;

        if (rawCredential) {
          const session = verifyToken(rawCredential);
          const userRecord = session ? db.getUserById(session.userId) : null;
          const expectedTv = session ? db.getUserTokenVersion(session.userId) : 0;
          const roleNorm = normalizeRole(session?.role);
          const allowed = ALL_STAFF_ROLES.map(r => normalizeRole(r));
          if (!session || !userRecord || Number(session.tv || 0) !== expectedTv || !allowed.includes(roleNorm)) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          verifiedSession = session;
        }

        adminChatWss.handleUpgrade(request, socket, head, (ws) => {
          adminChatWss.emit('connection', ws, request, verifiedSession);
        });
        return;
      }

      if (parsedUrl.pathname !== '/ws/support') {
        const wsProto = String(request.headers['sec-websocket-protocol'] || '').toLowerCase();
        if (process.env.NODE_ENV !== 'production' && (wsProto.includes('vite') || parsedUrl.pathname === '/')) {
          return;
        }
        socket.destroy();
        return;
      }

      const role = parsedUrl.searchParams.get('role') || 'visitor';
      if (role === 'agent') {
        if (parsedUrl.searchParams.has('token')) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const cookies = parseCookies(request.headers.cookie);
        const authHeader = typeof request.headers.authorization === 'string' && request.headers.authorization.startsWith('Bearer ')
          ? request.headers.authorization.slice(7).trim()
          : undefined;
        const session = verifyToken(authHeader) || verifyToken(cookies['ng_session']);
        const userRecord = session ? db.getUserById(session.userId) : null;
        const expectedTv = session ? db.getUserTokenVersion(session.userId) : 0;
        const roleNorm = normalizeRole(session?.role);
        const allowed = SUPPORT_AGENT_ROLES.map(r => normalizeRole(r));
        if (!session || !userRecord || Number(session.tv || 0) !== expectedTv || (roleNorm !== 'SUPER_ADMIN' && !allowed.includes(roleNorm))) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
      } else {
        const sessionId = (parsedUrl.searchParams.get('sessionId') || '').trim();
        if (!sessionId || !/^[a-zA-Z0-9_-]{6,100}$/.test(sessionId)) {
          socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      supportWss.handleUpgrade(request, socket, head, (ws) => {
        supportWss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  httpServer.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Server] Port ${PORT} is currently busy, retrying in 1s...`);
      setTimeout(() => {
        try {
          httpServer.close();
        } catch {}
        httpServer.listen(PORT, '0.0.0.0');
      }, 1000);
    } else {
      console.error('[Server] Uncaught error event:', err);
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NexGen Council Server + WebSocket Support running on http://0.0.0.0:${PORT}`);
  });

  if (PORT !== 3000) {
    try {
      const secondaryServer = http.createServer(app);
      secondaryServer.on('error', (err: any) => {
        console.warn(`[Server] Secondary port 3000 notice: ${err.message}`);
      });
      secondaryServer.listen(3000, '0.0.0.0', () => {
        console.log(`NexGen Council Server also listening on http://0.0.0.0:3000`);
      });
    } catch (e: any) {
      console.warn(`[Server] Could not bind secondary port 3000: ${e.message}`);
    }
  }
}

startServer();
