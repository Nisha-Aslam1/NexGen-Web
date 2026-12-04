# Security Summary

**Reviewed Files**: 24
**Issues Resolved**: 18

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Session Secret & Defaults | `server/sessionSecret.ts`, `docker-compose.yml`, `.env.example`, `deploy-oracle.sh` | 15 | Fallback session secrets (`nexgen_council_secure_session_secret_2026`, `nexgen_oracle_secure_production_secret_2026`) allowed attackers to forge valid admin session tokens offline. | Critical | Fixed | Rejected weak/default secrets via `getSessionSecret()`, persisted a 64-byte CSPRNG fallback outside git (`data/.session_secret`, `0600`), and required strong `SESSION_SECRET` generation in deployment templates. |
| Default Seeded Super Admin Password | `server/db.ts`, `server.ts`, `src/components/admin/AdminLogin.tsx` | 1054, 653, 49 | Fresh installations previously fell back to predictable default admin credentials and wrote `ADMIN_PASSWORD` in `.env`. | Critical | Fixed | Removed default seed passwords and plaintext `.env` writes; added one-time `POST /api/auth/setup-admin` first-run provisioning with password strength enforcement. |
| Meeting Moderation & Participant Auth Bypass | `server/meetings.ts`, `src/components/meetings/LiveMeetingRoom.tsx` | 29, 438 | Live meeting kick/mute/lock/admit/chat actions trusted attacker-supplied `identity` / `requesterIdentity` strings in the request body instead of server-verified identities. | Critical | Fixed | Issued HMAC-SHA256 signed `meetingToken` credentials on join/admission and verified caller identity and host/co-host role server-side in `authorizeMeetingActor`. |
| WebSocket Token Exposure & Weak Validation | `server.ts`, `src/context/AdminChatContext.tsx` | 9468, 9525 | Admin chat WebSocket authentication accepted `?token=` in query strings, exposing session tokens in server/proxy logs. | High | Fixed | Rejected `?token=` on WebSocket upgrades (`401 Unauthorized`) and enforced cookie/Bearer or post-upgrade first-frame `{ type: 'auth', token }` verification against DB user + token version. |
| Stored XSS via Rich Text & Email Previews | `src/lib/richText.ts`, `server/db.ts`, `server.ts`, `src/components/admin/AdminEmailComposer.tsx` | 143, 3579, 4207, 1327 | Certain rich descriptions (`Explorer` edits, news, emails) lacked consistent server sanitization or client sanitization before `dangerouslySetInnerHTML`. | High | Fixed | Hardened `sanitizeRichHtmlServer()` and `sanitizeSafeUrl()` (entity decoding, blocking `//` and `javascript:`/`data:` schemes), applied server-side on writes, and sanitized `AdminEmailComposer` preview HTML. |
| Mass Assignment on Admin & Public Routes | `server.ts` | 118, 3442, 3779, 4882 | Endpoints passed raw `req.body` directly into update handlers, allowing attackers to overwrite protected internal fields. | High | Fixed | Introduced `pickAllowed()` field allowlists across applications, volunteers, members, programs, team, gallery, short links, and meeting `PATCH` handlers. |
| Spoofed Image Uploads (Extension-Only Check) | `server.ts`, `server/meetings.ts` | 2450, 1781, 5683 | File upload handlers checked filename extensions or MIME strings without verifying actual binary file headers. | High | Fixed | Added `isImageBufferValid()` magic-byte inspection (PNG, JPEG, GIF, WEBP) and `%PDF-` signature validation on uploads, chat attachments, ID card rasters, payment proofs, and meeting captures. |
| SSRF via MongoDB URI Configuration | `server/mongo.ts` | 27, 198 | Admin MongoDB URI updates accepted arbitrary internal hosts, risking cloud metadata IP probing (`169.254.169.254`, `metadata.google.internal`). | High | Fixed | Added `isSafeMongoUri()` scheme enforcement (`mongodb://` / `mongodb+srv://`) and blocked link-local/cloud-metadata IP addresses and hostnames. |
| Unauthenticated PII Exposure & Phone Corruption | `server.ts` | 1471 | Public application verification exposed full applicant phone numbers and allowed masked `•` placeholder strings to overwrite stored records during card issuance. | Medium | Fixed | Masked phone numbers on public lookup responses (`maskPhoneNumber`) and guarded ID card issuance updates against overwriting real numbers with masked characters. |
| Incomplete CSRF Prefix & Public Form Rate Limits | `server.ts` | 320, 332 | Several admin prefixes lacked explicit custom-header CSRF coverage and public intake endpoints shared only the general API rate limiter. | Medium | Fixed | Expanded `PRIVILEGED_CSRF_PREFIXES` and added dedicated `publicIntakeLimiter`, `verifyLookupLimiter`, `supportChatLimiter`, and `meetingJoinLimiter`. |
| Stale Session Token Version Acceptance | `server.ts` | 455 | Revoked token versions (`tv`) needed stricter integer equality verification against live DB records across HTTP and WebSocket checks. | Medium | Fixed | Enforced strict `Number(payload.tv || 0) === expectedTv` comparison in `verifyToken` and WebSocket upgrade handlers. |
| Missing `object-src` / `base-uri` CSP Directives | `server.ts` | 248 | Default CSP header set `frame-ancestors` without restricting plugin execution or base URI hijacking. | Medium | Fixed | Added `object-src 'none'; base-uri 'self'; form-action 'self'` to the response `Content-Security-Policy` header. |
| Exposed Unauthenticated MongoDB & Public Port 3000 | `docker-compose.yml`, `deploy-oracle.sh`, `Dockerfile`, `nginx-meet.conf` | 12, 34 | Docker deployment exposed port `3000` publicly, ran Node as `root`, launched MongoDB without `--auth`, and Nginx lacked dotfile/backup deny rules and rate limits. | High | Fixed | Bound app port to `127.0.0.1:3000`, dropped container privileges to `USER node`, enabled MongoDB `--auth`, blocked `.env`/`.git`/backups in Nginx, and closed public port `3000` in deploy scripts. |
| Vulnerable Transitive npm/Bun Dependencies | `package.json`, `bun.lock` | 1 | Outdated packages (`express`, `vite`, `ws`, `qs`, `body-parser`, `proxy-addr`) carried known advisories. | High | Fixed | Upgraded packages to patched releases; `bun audit` verified 0 vulnerabilities across 472 audited packages. |
| Missing Global NoSQL Operator & Prototype Sanitizer | `server.ts` | 321 | Request JSON bodies and query strings were not stripped at the API perimeter for MongoDB operator (`$ne`, `$gt`, `$where`) or prototype keys. | High | Fixed | Added `sanitizeIncomingPayload()` across `/api/*` to recursively strip `$`-prefixed and prototype-pollution keys and log probe attempts. |
| Unenforced `ALLOWED_CORS_ORIGINS` on `/api/*` | `server.ts` | 350 | `.env.example` declared `ALLOWED_CORS_ORIGINS`, but `/api/*` had no explicit origin allowlist middleware enforcing it. | Medium | Fixed | Added `isCorsOriginAllowed()` middleware validating `Origin` against `ALLOWED_CORS_ORIGINS`, same-host, and dev/preview hosts, blocking unauthorized cross-origin calls (`403`). |
| Unthrottled Ticket, Support-Live & Telemetry Routes | `server.ts` | 334, 5216, 6853, 7734 | Public ticket lookup/reply, support rating/mode switches, and analytics telemetry relied solely on the 240 req/min general bucket. | Medium | Fixed | Added `ticketLookupLimiter`, `supportTypingLimiter`, `telemetryLimiter`, and applied `supportChatLimiter` to live support rating/mode endpoints. |
| Raw Error Messages, Missing Global Error Handler & `/uploads` Sandbox | `server.ts` | 8028, 8980, 9402 | Several system database catch blocks returned `err.message`, `/uploads/*` lacked a `default-src 'none'; sandbox` CSP header, and malformed JSON lacked a global JSON error handler. | Medium | Fixed | Masked errors with `safeErrorMessage()`, enforced `path.resolve()` prefix checks + sandbox CSP + `nosniff` on `/uploads/*`, and added a global Express error handler. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| First-Run Admin Setup | `server.ts` (`653-693`), `server/db.ts` (`1054-1130`) | Setup endpoint locks permanently once a Super Admin exists and stores salted PBKDF2-SHA512 password hashes in DB/MongoDB with `0600` file permissions. |
| Server-Side Role & CSRF Enforcement | `server.ts` (`332-414`, `510-545`) | Cookie-based state-changing requests validate same-origin `Origin`/`Referer` plus `X-Requested-With: XMLHttpRequest`, and every privileged endpoint verifies normalized roles server-side. |
| Waiting Room & Capture Privacy | `server/meetings.ts` (`1822-1892`, `2488`) | Waiting-room SSE streams only deliver that attendee's own admission events; meeting moderation and captures verify signed participant tokens and hide emails/registration codes from non-moderators. |
| Production Build & Type Safety | `package.json` | Clean Vite production build (`npm run build`) and strict TypeScript check (`tsc --noEmit`) pass with zero errors. |

---

## PoC Verification

### 1. Predictable Session Secret & Token Forgery
#### Summary
| Field | Value |
|---|---|
| Issue Type | Weak Default Signing Key |
| Impact | Critical |
| Affected File | `server/sessionSecret.ts:15` |
| Test Scenario | Starting the server with `SESSION_SECRET=changeme` or `nexgen_council_secure_session_secret_2026`. |

#### How It Was Fixed
`getSessionSecret()` checks environment values against minimum length (`>= 32`) and a blocklist of known predictable defaults, ignoring weak values and generating/loading a 64-byte CSPRNG hex secret (`data/.session_secret`, mode `0600`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `process.env.SESSION_SECRET = "changeme"` is read by `getSessionSecret()` | Enters validation at `server/sessionSecret.ts:18` |
| 2 | `KNOWN_WEAK_SECRETS` and length check reject `"changeme"` | Logs warning, bypasses weak value (`server/sessionSecret.ts:25`) |
| 3 | Reads or generates 64 random bytes (`crypto.randomBytes(64).toString('hex')`) | **Handled Safely** (verified via runtime assertion: returned secret length >= 64, differs from `"changeme"`) |

### 2. Meeting Host Impersonation & Unauthenticated Moderation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Cryptographic Identity Verification |
| Impact | Critical |
| Affected File | `server/meetings.ts:438` |
| Test Scenario | Unauthenticated `POST` attempting to moderate or forge participant `identity` without a signed `x-meeting-token` or admin cookie. |

#### How It Was Fixed
Every room join and waiting-room approval issues an HMAC-SHA256 `meetingToken` bound to `meetingId`, `participantId`, `identity`, and `role`. All room state, chat, whiteboard, capture, and moderation endpoints verify the token signature before checking host/co-host privileges.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller invokes `authorizeMeetingActor(req, meeting)` (`server/meetings.ts:438`) | Extracts staff session or `x-meeting-token` header |
| 2 | `verifyMeetingToken()` verifies HMAC-SHA256 using `crypto.timingSafeEqual` and expiry (`server/meetings.ts:55`) | Tampered or missing token returns `null` |
| 3 | Route rejects unauthorized caller before executing host action | **Handled Safely** |

### 3. Stored XSS & Unsafe URL Redirect Payloads
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized Rich HTML & Encoded Scheme Bypass |
| Impact | High |
| Affected File | `src/lib/richText.ts:143` |
| Test Scenario | `<p>Hi</p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="&#106;avascript:alert(3)">click</a><a href="//evil.com/phish">ext</a>` |

#### How It Was Fixed
`sanitizeSafeUrl()` decodes HTML entities, strips control characters, and rejects protocol-relative (`//`, `/\`) and unsafe schemes (`javascript:`, `data:`). `sanitizeRichHtmlServer()` enforces an allowlist of safe tags and attributes before persisting content.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload passed into `sanitizeRichHtmlServer()` (`src/lib/richText.ts:143`) | Enters server HTML sanitizer |
| 2 | `<script>` and `onerror` attributes are stripped; `&#106;avascript:` decoded and cleared by `sanitizeSafeUrl()` | Dangerous markup and encoded URIs removed |
| 3 | Protocol-relative `//evil.com` passed to `sanitizeSafeUrl("//evil.com")` | **Handled Safely** (returns `null`, verified by runtime assertions) |

### 4. SSRF via Cloud Metadata MongoDB URI
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery |
| Impact | High |
| Affected File | `server/mongo.ts:27` |
| Test Scenario | Submitting `mongodb://169.254.169.254:27017/db` or `mongodb://metadata.google.internal:27017/db` to `reconnectMongo()`. |

#### How It Was Fixed
`isSafeMongoUri()` parses the host from the URI and blocks link-local ranges (`169.254.*`), `0.0.0.0`, and cloud metadata hostnames before attempting a connection.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | URI arrives at `reconnectMongo()` (`server/mongo.ts:197`) | Routed to `isSafeMongoUri()` |
| 2 | Host matches `blockedHosts` / `169.254.*` (`server/mongo.ts:51`) | Returns `{ valid: false }` without network call |
| 3 | `reconnectMongo()` returns error response | **Handled Safely** (verified by runtime assertions) |

### 5. WebSocket Query-String Token Rejection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Credential Leakage in WebSocket URL & Unauthenticated Upgrade |
| Impact | High |
| Affected File | `server.ts:9468` |
| Test Scenario | `GET /ws/admin-chat?token=forged` with WebSocket `Upgrade: websocket` headers. |

#### How It Was Fixed
WebSocket upgrade handlers reject requests containing a `token` query parameter with `HTTP/1.1 401 Unauthorized` and authenticate via `HttpOnly` cookie, `Bearer` header, or an immediate post-upgrade `{ type: 'auth', token }` frame validated against DB user role and token version.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upgrade request hits `httpServer.on('upgrade')` (`server.ts:9465`) | Parses URL search params |
| 2 | `parsedUrl.searchParams.has('token')` matches at `server.ts:9468` | Writes `HTTP/1.1 401 Unauthorized` and destroys socket |
| 3 | Verified live against running server via WebSocket handshake test | **Handled Safely** (returned `HTTP/1.1 401 Unauthorized`) |

### 6. NoSQL Operator & Prototype-Pollution API Payload Sanitization + CORS Allowlist
#### Summary
| Field | Value |
|---|---|
| Issue Type | Operator Injection & Disallowed Cross-Origin Access |
| Impact | High |
| Affected File | `server.ts:321` |
| Test Scenario | Sending `{"$gt": ""}` / `__proto__` keys or `Origin: https://evil-attacker.example` to `/api/*`, plus malformed JSON payload `{bad`. |

#### How It Was Fixed
`/api/*` middleware rejects non-allowlisted `Origin` headers with `403`, strips `$`-prefixed and prototype-pollution keys from `req.body` and `req.query`, and routes malformed JSON/runtime exceptions through a global error handler that masks stack details.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-origin request from `https://evil-attacker.example` enters `/api/*` (`server.ts:381`) | Fails `isCorsOriginAllowed()` and returns `403` |
| 2 | Nested `{"$ne": null}` key reaches `sanitizeIncomingPayload()` (`server.ts:324`) | Key deleted before route handler runs; security event logged |
| 3 | Malformed JSON body hits global error handler (`server.ts:9403`) | **Handled Safely** (returns clean `400` JSON without stack trace) |
