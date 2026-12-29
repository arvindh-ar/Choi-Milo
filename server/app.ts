import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  AvatarId,
  DiscoverySource,
  Gender,
  ModerationDecisionType,
  RelationshipIntention,
  ReportCategory,
  ReportStatus,
  StoreSchema,
  SwipeActionType,
  User,
  VoiceMeasuredFeatures,
  VoiceTag,
} from '../shared/types.ts';
import { INTEREST_OPTIONS, MAX_MEDIA_BYTES } from '../shared/types.ts';
import { measureWavBuffer } from './audioSynth.ts';
import { getFirebaseTargetDiagnostics } from './firebaseAdmin.ts';
import {
  DomainError,
  advanceChronicleStage,
  applyModerationDecision,
  assertMessagingAllowed,
  blockUser,
  buildMatchSummary,
  canAccessPrivatePhoto,
  computeAgeFromDob,
  computeProfileCompletion,
  nowIso,
  recordDiscoveryAction,
  recordEvent,
  sendMessage,
  submitExchangeAnswer,
  submitExchangeQuestion,
  submitReport,
  submitReportAppeal,
  toPublicProfile,
  updateMeetingInterest,
} from './domain.ts';
import { getDiscoveryFeed } from './recommendation.ts';
import { verifyFirebaseIdToken } from './firebaseAuth.ts';
import {
  analyzeWithSarvam,
  computeVoiceCompatibilityWithSarvam,
  draftProfileFromVoiceWithSarvam,
  getSarvamDiagnostics,
  isSarvamConfigured,
  moderateTextWithSarvam,
  polishBioWithSarvam,
  suggestChemistryFollowUpWithSarvam,
  suggestIcebreakerWithSarvam,
  synthesizeSpeechWithSarvam,
  translateWithSarvam,
} from './sarvam.ts';
import {
  AUDIO_DIR,
  EVIDENCE_DIR,
  PHOTOS_DIR,
  createDemoSeedSnapshot,
  ensureDirs,
  getSeedMediaFile,
  isSeedMediaFile,
  loadStore,
  saveStore,
} from './store.ts';
import {
  isGlobalStoreFirestoreActive,
  loadGlobalStore,
  saveGlobalStore,
} from './globalStore.ts';
import {
  DemoSessionConfigurationError,
  DemoSessionConflictError,
  DemoSessionExpiredError,
  DemoSessionNotFoundError,
  contentTypeForFileName,
  getDemoSessionService,
  isDemoSessionToken,
  type DemoSessionRecord,
} from './demoSessions.ts';
import {
  deleteMemberMedia,
  getMemberMedia,
  isMemberMediaRemoteActive,
  putMemberMedia,
} from './memberMedia.ts';

const SESSION_COOKIE = 'choi_milo_session';
const SERVERLESS_RUNTIME = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT
);
const CONFIGURED_SESSION_SECRET = process.env.SESSION_SECRET?.trim() || '';
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

if (!CONFIGURED_SESSION_SECRET && !SERVERLESS_RUNTIME) {
  console.warn(
    '[auth] SESSION_SECRET is not set. Real member sessions use an ephemeral secret for this server lifetime and reset on restart. Demo sessions are unaffected.'
  );
}

function getSessionSecret(): string {
  return CONFIGURED_SESSION_SECRET || EPHEMERAL_SESSION_SECRET;
}

function requireRealSessionSecret(): string {
  if (CONFIGURED_SESSION_SECRET) return CONFIGURED_SESSION_SECRET;
  if (SERVERLESS_RUNTIME) {
    throw new DomainError(
      'Real member sign-in is not configured on this deployment. Set SESSION_SECRET in the server environment. Demo mode remains available.',
      503
    );
  }
  return EPHEMERAL_SESSION_SECRET;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Disable client caching on API responses so persona switching & privacy gates stay fresh
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ---- Password & Session helpers ----
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  try {
    const [salt, expectedHex] = stored.split(':');
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    // A malformed stored hash must fail the check, never crash the request.
    return false;
  }
}

function signSession(userId: string): string {
  const secret = requireRealSessionSecret();
  const payload = Buffer.from(JSON.stringify({ userId, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token: string | undefined): string | null {
  if (!token || !token.includes('.')) return null;
  if (!CONFIGURED_SESSION_SECRET && SERVERLESS_RUNTIME) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { userId?: string };
    return typeof data.userId === 'string' ? data.userId : null;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, userId: string): string {
  const token = signSession(userId);
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    partitioned: isHttps,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return token;
}

function setDemoSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  // Browser-session cookie: intentionally no Max-Age/Expires so it ends with the browser session.
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    partitioned: isHttps,
    path: '/',
  });
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    partitioned: isHttps,
    path: '/',
  });
}

/**
 * Cookie first (shared across tabs in one browser session), then bearer token
 * (needed when partitioned/iframe cookies are unavailable). Invalid tokens fall through.
 */
function extractTokenCandidates(req: Request): string[] {
  const candidates: string[] = [];
  const cookieToken = parseCookies(req)[SESSION_COOKIE];
  if (cookieToken) candidates.push(cookieToken);
  const authHeader = req.get('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && !candidates.includes(bearer)) candidates.push(bearer);
  }
  return candidates;
}

type MemberAuthContext = {
  kind: 'member';
  token: string;
  user: User;
  store: StoreSchema;
};

type DemoAuthContext = {
  kind: 'demo';
  token: string;
  session: DemoSessionRecord;
  user: User;
  store: StoreSchema;
};

type RequestAuthContext = MemberAuthContext | DemoAuthContext;

type ChoiRequest = Request & {
  choiAuth?: RequestAuthContext | null;
  choiAuthError?: unknown;
  choiRawToken?: string;
  choiTokenCandidates?: string[];
};

function getRequestAuth(req: Request): RequestAuthContext | null {
  return (req as ChoiRequest).choiAuth ?? null;
}

function getAuthenticatedUser(req: Request): User | null {
  return getRequestAuth(req)?.user ?? null;
}

function getRequestStore(req: Request): StoreSchema {
  const auth = getRequestAuth(req);
  if (!auth) {
    throw new DomainError('Please sign in or select a demo persona to continue.', 401);
  }
  return auth.store;
}

/**
 * Real-member store resolution: Firestore (shared across serverless instances)
 * when active, otherwise the local JSON file store.
 */
async function loadSharedStore(): Promise<StoreSchema> {
  if (isGlobalStoreFirestoreActive()) return loadGlobalStore();
  return loadStore();
}

async function persistSharedStore(store: StoreSchema): Promise<void> {
  if (isGlobalStoreFirestoreActive()) {
    await saveGlobalStore(store);
    return;
  }
  saveStore(store);
}

async function saveStoreForRequest(req: Request, store: StoreSchema): Promise<void> {
  const auth = getRequestAuth(req);
  if (!auth) {
    await persistSharedStore(store);
    return;
  }
  if (auth.kind === 'member') {
    await persistSharedStore(store);
    return;
  }
  const service = await getDemoSessionService();
  const next = await service.saveSession(auth.session, { state: store });
  const activeUser = next.state.users.find(
    (u) => u.id === next.activePersonaId && u.isDemo
  );
  if (!activeUser) {
    throw new DemoSessionNotFoundError('Active demo persona is missing from this session.');
  }
  auth.session = next;
  auth.store = next.state;
  auth.user = activeUser;
}

async function deleteRawDemoSessionsIfPresent(req: Request): Promise<void> {
  const authed = req as ChoiRequest;
  const tokens = new Set<string>();
  if (authed.choiRawToken) tokens.add(authed.choiRawToken);
  for (const token of authed.choiTokenCandidates ?? []) tokens.add(token);
  const demoTokens = Array.from(tokens).filter((t) => isDemoSessionToken(t));
  if (demoTokens.length === 0) return;
  try {
    const service = await getDemoSessionService();
    await Promise.all(
      demoTokens.map((token) =>
        service.deleteSession(token).catch((err: unknown) => {
          console.error('[demo session cleanup error]', err);
        })
      )
    );
  } catch (err) {
    console.error('[demo session cleanup error]', err);
  }
}

// ---- Gmail / Email OTP Challenge Store (HMAC-hashed, in-memory only) ----
interface EmailOtpChallenge {
  otpHash: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}
const emailOtpChallenges = new Map<string, EmailOtpChallenge>();

function hashOtp(email: string, code: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`email-otp:${email}:${code}`)
    .digest('hex');
}

function isEmailOtpProviderConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.BREVO_API_KEY?.trim());
}

async function sendEmailOtpMessage(toEmail: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const fromAddress = process.env.EMAIL_FROM?.trim() || 'Choi Milo <onboarding@resend.dev>';
  const subject = `${code} is your Choi Milo verification code`;
  const text = `Your Choi Milo 6-digit verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can safely ignore this email.`;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [toEmail],
          subject,
          text,
        }),
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => '');
        return { ok: false, error: `Email provider rejected send (${resp.status}). ${bodyText.slice(0, 140)}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not reach Resend email service. Please try again.' };
    }
  }

  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    try {
      const senderEmailMatch = /<([^>]+)>/.exec(fromAddress);
      const senderEmail = senderEmailMatch ? senderEmailMatch[1] : fromAddress;
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'Choi Milo', email: senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: text,
        }),
      });
      if (!resp.ok) {
        return { ok: false, error: `Email provider rejected send (${resp.status}).` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Could not reach Brevo email service. Please try again.' };
    }
  }

  return {
    ok: false,
    error:
      'Gmail/Email OTP delivery requires RESEND_API_KEY (or BREVO_API_KEY) configured in server secrets. You can create an account right now with Email & Password or Continue with Google.',
  };
}

function requireAuth(req: Request, res: Response): User | null {
  const authed = req as ChoiRequest;
  if (authed.choiAuthError) {
    handleError(res, authed.choiAuthError);
    return null;
  }
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in or select a demo persona to continue.' });
    return null;
  }
  return user;
}

// CSRF guard for mutating API routes using session cookies
function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const custom = req.get('X-Requested-With');
  const origin = req.get('Origin');
  const rawHost = req.get('X-Forwarded-Host') || req.get('Host') || '';
  const host = rawHost.split(',')[0].trim();
  if (custom === 'ChoiMilo') {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to rejection
    }
  }
  res.status(403).json({ error: 'Invalid request origin.' });
}

app.use('/api', requireCsrfHeader);

async function resolveRequestAuthForToken(token: string): Promise<RequestAuthContext | null> {
  if (isDemoSessionToken(token)) {
    const service = await getDemoSessionService();
    const session = await service.getSession(token);
    if (!session) return null;
    const user = session.state.users.find(
      (u) => u.id === session.activePersonaId && u.isDemo
    );
    return user ? { kind: 'demo', token, session, user, store: session.state } : null;
  }

  const userId = verifySession(token);
  if (!userId) return null;
  const store = await loadSharedStore();
  const user = store.users.find((u) => u.id === userId) ?? null;
  return user ? { kind: 'member', token, user, store } : null;
}

// Resolve real-member or per-browser-session demo auth once per request.
// Demo requests never load the shared JSON/global member store.
app.use('/api', async (req, _res, next) => {
  const authed = req as ChoiRequest;
  const candidates = extractTokenCandidates(req);
  authed.choiTokenCandidates = candidates;
  authed.choiRawToken = candidates[0];
  if (candidates.length === 0) {
    next();
    return;
  }
  let lastError: unknown;
  for (const token of candidates) {
    try {
      const ctx = await resolveRequestAuthForToken(token);
      if (!ctx) continue;
      authed.choiAuth = ctx;
      authed.choiRawToken = token;
      authed.choiAuthError = undefined;
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!authed.choiAuth && lastError !== undefined) {
    authed.choiAuthError = lastError;
  }
  next();
});

// Safe path confinement helper
function resolveConfined(baseDir: string, fileName: string): string | null {
  if (!fileName || fileName.includes('\0') || fileName.includes('..') || path.isAbsolute(fileName)) {
    return null;
  }
  const safeBase = path.basename(fileName);
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function sanitizeUserSelf(store: StoreSchema, user: User) {
  const { passwordHash: _pw, privatePhotoPath, ...rest } = user;
  void _pw;
  return {
    ...rest,
    hasPrivatePhoto: Boolean(privatePhotoPath),
    privatePhotoUrl: privatePhotoPath ? '/api/me/photo' : undefined,
    profileCompletion: computeProfileCompletion(store, user.id),
  };
}

type MediaKind = 'audio' | 'photo' | 'evidence';

function mediaDirFor(kind: MediaKind): string {
  if (kind === 'audio') return AUDIO_DIR;
  if (kind === 'photo') return PHOTOS_DIR;
  return EVIDENCE_DIR;
}

async function putRequestMedia(
  req: Request,
  kind: MediaKind,
  fileName: string,
  buffer: Buffer,
  contentType = contentTypeForFileName(fileName)
): Promise<void> {
  const auth = getRequestAuth(req);
  if (auth?.kind === 'demo') {
    const service = await getDemoSessionService();
    await service.putMedia(auth.session.sessionId, fileName, buffer, contentType);
    return;
  }
  if (isMemberMediaRemoteActive()) {
    await putMemberMedia(kind, fileName, buffer, contentType);
    return;
  }
  // Local filesystem fallback: create directories on demand so uploads never
  // fail with ENOENT on a cold process.
  ensureDirs();
  const dest = resolveConfined(mediaDirFor(kind), fileName);
  if (!dest) throw new DomainError('Invalid media destination.', 400);
  fs.writeFileSync(dest, buffer);
}

async function readRequestMedia(
  req: Request,
  kind: MediaKind,
  fileName: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const auth = getRequestAuth(req);
  if (!auth) return null;
  if (isSeedMediaFile(fileName)) {
    const seed = getSeedMediaFile(fileName);
    if (seed) return seed;
  }
  if (auth.kind === 'demo') {
    const service = await getDemoSessionService();
    return service.getMedia(auth.session.sessionId, fileName);
  }
  if (isMemberMediaRemoteActive()) {
    const fromStorage = await getMemberMedia(kind, fileName);
    if (fromStorage) return fromStorage;
    // Fall through to the legacy local copy for media uploaded before the
    // storage backend was enabled.
  }
  const filePath = resolveConfined(mediaDirFor(kind), fileName);
  if (!filePath || !fs.existsSync(filePath)) return null;
  return {
    buffer: fs.readFileSync(filePath),
    contentType: contentTypeForFileName(fileName),
  };
}

async function deleteRequestMedia(req: Request, kind: MediaKind, fileName: string): Promise<void> {
  if (isSeedMediaFile(fileName)) return;
  const auth = getRequestAuth(req);
  if (auth?.kind === 'demo') {
    const service = await getDemoSessionService();
    await service.deleteMedia(auth.session.sessionId, fileName);
    return;
  }
  if (isMemberMediaRemoteActive()) {
    await deleteMemberMedia(kind, fileName);
  }
  // Also clean up any legacy local copy.
  const filePath = resolveConfined(mediaDirFor(kind), fileName);
  if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

function sendMediaAsset(
  res: Response,
  asset: { buffer: Buffer; contentType: string }
): void {
  res.type(asset.contentType).send(asset.buffer);
}

function parseDataUrl(dataUrl: string, allowedMimes: string[], maxBytes: number): { buffer: Buffer; mime: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new DomainError('Invalid media payload format.', 400);
  }
  const mime = match[1].split(';')[0].trim().toLowerCase();
  if (!allowedMimes.includes(mime)) {
    throw new DomainError(`Unsupported file type (${mime}).`, 400);
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    const limitKb = Math.round(maxBytes / 1024);
    throw new DomainError(
      `File is too large (${Math.round(buffer.length / 1024)} KB). Uploads must stay under ${limitKb} KB — images are auto-compressed on upload, so try a shorter recording or a different photo.`,
      400
    );
  }
  return { buffer, mime };
}

function extFromMime(mime: string): string {
  switch (mime) {
    case 'audio/webm':
      return '.webm';
    case 'audio/ogg':
      return '.ogg';
    case 'audio/mp4':
      return '.m4a';
    case 'audio/mpeg':
      return '.mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return '.wav';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/jpeg':
      return '.jpg';
    default:
      return '.bin';
  }
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionConfigurationError) {
    res.status(503).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionConflictError) {
    res.status(409).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionExpiredError) {
    res.status(401).json({ error: err.message });
    return;
  }
  console.error('[api error]', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
}

// ---- Boot / Health / Config ----
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    sarvamConfigured: isSarvamConfigured(),
    emailOtpConfigured: isEmailOtpProviderConfigured(),
    // Non-secret: shows which Firebase project/database the server will call.
    firebaseTarget: getFirebaseTargetDiagnostics(),
  });
});

app.get('/api/bootstrap', async (req, res) => {
  try {
    const authed = req as ChoiRequest;
    if (authed.choiAuthError) throw authed.choiAuthError;
    const auth = getRequestAuth(req);
    const hadDemoToken = (authed.choiTokenCandidates ?? []).some((token) =>
      isDemoSessionToken(token)
    );
    if (!auth && hadDemoToken) {
      clearSessionCookie(req, res);
    }
    const store = auth ? auth.store : createDemoSeedSnapshot();
    const current = auth?.user ?? null;
    const demoPersonas = store.users
      .filter((u) => u.isDemo)
      .map((u) => ({
        id: u.id,
        displayName: u.displayName,
        age: u.age,
        gender: u.gender,
        locationCity: u.locationCity,
        avatarId: u.avatarId,
        role: u.role,
        shortTag: u.role === 'moderator' ? 'Safety review queue' : `${u.languages.slice(0, 2).join(', ')} · ${u.locationCity}`,
      }));

    const myRecordings = current
      ? store.voiceRecordings
          .filter((r) => r.userId === current.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];
    const myAnswers = current
      ? store.profileAnswers
          .filter((a) => a.userId === current.id)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      : [];

    res.json({
      user: current ? sanitizeUserSelf(store, current) : null,
      // Demo sessions expose their opaque per-browser-session token so reloads and tabs can
      // keep using bearer auth even if partitioned cookies are unavailable.
      sessionToken: auth?.kind === 'demo' ? auth.token : undefined,
      demoPersonas,
      profileQuestions: store.profileQuestions,
      myRecordings,
      myAnswers,
      sarvamConfigured: isSarvamConfigured(),
      sarvamDiagnostics: getSarvamDiagnostics(),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Auth & Demo Mode ----
app.post('/api/auth/demo', async (req, res) => {
  try {
    const authed = req as ChoiRequest;
    const hadDemoToken = (authed.choiTokenCandidates ?? []).some((token) =>
      isDemoSessionToken(token)
    );
    if (!authed.choiAuth && authed.choiAuthError && hadDemoToken) {
      // A stale/unreadable demo cookie must not block a fresh demo login: discard
      // it and create a new session below. If demo storage is genuinely broken,
      // createSession surfaces an actionable configuration error instead.
      authed.choiAuthError = undefined;
      authed.choiAuth = null;
      clearSessionCookie(req, res);
    }
    if (authed.choiAuthError) throw authed.choiAuthError;
    const requestedUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const service = await getDemoSessionService();
    const existingAuth = getRequestAuth(req);

    if (existingAuth?.kind === 'demo') {
      const session = existingAuth.session;
      const target = session.state.users.find((u) => u.id === requestedUserId && u.isDemo);
      if (!target) throw new DomainError('Demo persona not found.', 404);
      const next =
        session.activePersonaId === target.id
          ? session
          : await service.saveSession(session, { activePersonaId: target.id });
      setDemoSessionCookie(req, res, existingAuth.token);
      res.json({
        user: sanitizeUserSelf(next.state, target),
        isDemoMode: true,
        sessionToken: existingAuth.token,
      });
      return;
    }

    const created = await service.createSession(requestedUserId);
    const target = created.state.users.find(
      (u) => u.id === created.activePersonaId && u.isDemo
    );
    if (!target) throw new DomainError('Demo persona not found.', 404);
    setDemoSessionCookie(req, res, created.sessionId);
    res.json({
      user: sanitizeUserSelf(created.state, target),
      isDemoMode: true,
      sessionToken: created.sessionId,
    });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Gmail / Email OTP Auth ----
app.post('/api/auth/email-otp/send', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new DomainError('Please enter a valid Gmail or email address.', 400);
    }

    if (!isEmailOtpProviderConfigured()) {
      res.status(503).json({
        configured: false,
        error:
          'Email OTP sending is not configured yet. Add RESEND_API_KEY (or BREVO_API_KEY) and EMAIL_FROM in server secrets — or use Email & Password / Continue with Google right now.',
      });
      return;
    }

    const existing = emailOtpChallenges.get(rawEmail);
    const now = Date.now();
    if (existing && now - existing.lastSentAt < 30_000) {
      throw new DomainError('Please wait 30 seconds before requesting another OTP code.', 429);
    }

    const code = String(crypto.randomInt(100000, 1_000_000));
    const delivery = await sendEmailOtpMessage(rawEmail, code);
    if (!delivery.ok) {
      res.status(502).json({ configured: true, error: delivery.error || 'Could not send OTP email.' });
      return;
    }

    emailOtpChallenges.set(rawEmail, {
      otpHash: hashOtp(rawEmail, code),
      expiresAt: now + 10 * 60 * 1000,
      lastSentAt: now,
      attempts: 0,
    });

    res.json({ sent: true, email: rawEmail, expiresInSec: 600 });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/email-otp/verify', async (req, res) => {
  try {
    const body = req.body as {
      email?: string;
      code?: string;
      mode?: 'login' | 'signup';
      displayName?: string;
      dateOfBirth?: string;
      ageConfirmed18Plus?: boolean;
      gender?: Gender;
      locationCity?: string;
      languages?: string[];
      intentions?: RelationshipIntention[];
      interests?: string[];
      bio?: string;
      avatarId?: AvatarId;
      aiVoiceConsent?: boolean;
      preferences?: {
        genderPreferences?: Gender[];
        minAge?: number;
        maxAge?: number;
        maxDistanceKm?: number;
        showLocationInDiscovery?: boolean;
        communicationPreferences?: string[];
      };
    };

    const rawEmail = (body.email ?? '').trim().toLowerCase();
    const cleanCode = (body.code ?? '').trim();
    if (!rawEmail || !cleanCode || !/^\d{6}$/.test(cleanCode)) {
      throw new DomainError('Enter your email address and the 6-digit OTP code.', 400);
    }

    const challenge = emailOtpChallenges.get(rawEmail);
    if (!challenge) {
      throw new DomainError('No active OTP code found for this email. Please request a new code.', 400);
    }
    if (Date.now() > challenge.expiresAt) {
      emailOtpChallenges.delete(rawEmail);
      throw new DomainError('That OTP code expired. Please request a new one.', 400);
    }
    if (challenge.attempts >= 5) {
      emailOtpChallenges.delete(rawEmail);
      throw new DomainError('Too many invalid attempts. Please request a new OTP code.', 429);
    }

    challenge.attempts += 1;
    const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
    const actualBuf = Buffer.from(hashOtp(rawEmail, cleanCode), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new DomainError('That 6-digit OTP code is incorrect. Please check and try again.', 400);
    }

    emailOtpChallenges.delete(rawEmail);

    const store = await loadSharedStore();
    let user = store.users.find((u) => !u.isDemo && (u.email ?? '').toLowerCase() === rawEmail);
    if (user) {
      user.emailVerified = true;
      user.authProviders = Array.from(new Set([...(user.authProviders ?? []), 'email-otp'])).slice(0, 6);
      user.updatedAt = nowIso();
      await persistSharedStore(store);
      await deleteRawDemoSessionsIfPresent(req);
      const sessionToken = setSessionCookie(req, res, user.id);
      res.json({ user: sanitizeUserSelf(store, user), isNewUser: false, sessionToken });
      return;
    }

    if (body.mode === 'login') {
      throw new DomainError('No account found for that email yet. Switch to Create Account to join.', 404);
    }

    const displayName = (body.displayName ?? rawEmail.split('@')[0]).trim();
    const rawDob = (body.dateOfBirth ?? '').trim();
    if (rawDob && computeAgeFromDob(rawDob) < 18) {
      throw new DomainError('You must be 18 or older to join Choi Milo.', 400);
    }
    const dob = rawDob || '1998-05-15';
    const age = computeAgeFromDob(dob);
    if (!body.ageConfirmed18Plus || age < 18) {
      throw new DomainError('You must confirm you are 18 or older to join Choi Milo.', 400);
    }

    user = {
      id: `u-${crypto.randomUUID().slice(0, 12)}`,
      email: rawEmail,
      emailVerified: true,
      authProviders: ['email-otp'],
      isDemo: false,
      role: 'user',
      displayName: displayName.slice(0, 60),
      dateOfBirth: dob,
      age,
      ageConfirmed18Plus: true,
      gender: body.gender ?? 'other',
      locationCity: (body.locationCity ?? 'Somewhere').trim().slice(0, 80),
      languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['English'],
      intentions: Array.isArray(body.intentions) ? body.intentions : ['thoughtful-dating'],
      interests: Array.isArray(body.interests) ? body.interests : [],
      bio: (body.bio ?? '').trim().slice(0, 600),
      avatarId: body.avatarId ?? 'kitty',
      aiVoiceConsent: body.aiVoiceConsent !== false,
      preferences: {
        genderPreferences: body.preferences?.genderPreferences ?? ['woman', 'man', 'non-binary', 'other'],
        minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
        maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
        maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
        showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
        communicationPreferences: body.preferences?.communicationPreferences ?? [],
      },
      questionsToAsk: [],
      onboardingCompleted: true,
      blockedUserIds: [],
      moderationStatus: 'active',
      postRevealExitCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    store.users.push(user);
    await persistSharedStore(store);
    await deleteRawDemoSessionsIfPresent(req);
    const sessionToken = setSessionCookie(req, res, user.id);
    res.status(201).json({ user: sanitizeUserSelf(store, user), isNewUser: true, sessionToken });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const body = req.body as {
      email?: string;
      password?: string;
      displayName?: string;
      dateOfBirth?: string;
      ageConfirmed18Plus?: boolean;
      gender?: Gender;
      locationCity?: string;
      languages?: string[];
      intentions?: RelationshipIntention[];
      interests?: string[];
      bio?: string;
      avatarId?: AvatarId;
      aiVoiceConsent?: boolean;
      preferences?: {
        genderPreferences?: Gender[];
        minAge?: number;
        maxAge?: number;
        maxDistanceKm?: number;
        showLocationInDiscovery?: boolean;
        communicationPreferences?: string[];
      };
    };

    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    const displayName = (body.displayName ?? '').trim();
    const dob = body.dateOfBirth ?? '';
    const age = computeAgeFromDob(dob);

    if (!email || !email.includes('@')) throw new DomainError('Please enter a valid email address.', 400);
    if (password.length < 8) throw new DomainError('Password must be at least 8 characters long.', 400);
    if (!displayName || displayName.length < 2) throw new DomainError('Please enter your display name.', 400);
    if (!body.ageConfirmed18Plus || age < 18) {
      throw new DomainError('You must be 18 or older to join Choi Milo.', 400);
    }

    const store = await loadSharedStore();
    if (store.users.some((u) => (u.email ?? '').toLowerCase() === email)) {
      throw new DomainError('An account with that email already exists.', 409);
    }

    const user: User = {
      id: `u-${crypto.randomUUID().slice(0, 12)}`,
      email,
      passwordHash: hashPassword(password),
      isDemo: false,
      role: 'user',
      displayName,
      dateOfBirth: dob,
      age,
      ageConfirmed18Plus: true,
      gender: body.gender ?? 'other',
      locationCity: (body.locationCity ?? 'Somewhere').trim(),
      languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['English'],
      intentions: Array.isArray(body.intentions) ? body.intentions : [],
      interests: Array.isArray(body.interests) ? body.interests : [],
      bio: (body.bio ?? '').trim(),
      avatarId: body.avatarId ?? 'kitty',
      aiVoiceConsent: body.aiVoiceConsent !== false,
      preferences: {
        genderPreferences: body.preferences?.genderPreferences ?? ['woman', 'man', 'non-binary', 'other'],
        minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
        maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
        maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
        showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
        communicationPreferences: body.preferences?.communicationPreferences ?? [],
      },
      questionsToAsk: [],
      onboardingCompleted: true,
      blockedUserIds: [],
      moderationStatus: 'active',
      postRevealExitCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    store.users.push(user);
    await persistSharedStore(store);
    await deleteRawDemoSessionsIfPresent(req);
    const sessionToken = setSessionCookie(req, res, user.id);
    res.status(201).json({ user: sanitizeUserSelf(store, user), sessionToken });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const store = await loadSharedStore();
    const user = store.users.find((u) => (u.email ?? '').toLowerCase() === cleanEmail && !u.isDemo);
    if (!user || !user.passwordHash || !verifyPassword(password ?? '', user.passwordHash)) {
      throw new DomainError('Invalid email or password.', 401);
    }
    await deleteRawDemoSessionsIfPresent(req);
    const sessionToken = setSessionCookie(req, res, user.id);
    res.json({ user: sanitizeUserSelf(store, user), sessionToken });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/firebase', async (req, res) => {
  try {
    const body = req.body as {
      idToken?: string;
      mode?: 'login' | 'signup';
      displayName?: string;
      dateOfBirth?: string;
      ageConfirmed18Plus?: boolean;
      gender?: Gender;
      locationCity?: string;
      languages?: string[];
      intentions?: RelationshipIntention[];
      interests?: string[];
      bio?: string;
      avatarId?: AvatarId;
      aiVoiceConsent?: boolean;
      preferences?: {
        genderPreferences?: Gender[];
        minAge?: number;
        maxAge?: number;
        maxDistanceKm?: number;
        showLocationInDiscovery?: boolean;
        communicationPreferences?: string[];
      };
    };

    if (!body.idToken || typeof body.idToken !== 'string') {
      throw new DomainError('Firebase ID token is required.', 400);
    }

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(body.idToken);
    } catch {
      throw new DomainError('Could not verify your Firebase session token. Please sign in again.', 401);
    }

    const store = await loadSharedStore();
    const cleanEmail = (decoded.email ?? '').trim().toLowerCase();
    const cleanPhone = (decoded.phoneNumber ?? '').trim();
    const provider = decoded.signInProvider ?? 'firebase';

    let user = store.users.find(
      (u) =>
        !u.isDemo &&
        (u.firebaseUid === decoded.uid ||
          (cleanEmail && (u.email ?? '').toLowerCase() === cleanEmail) ||
          (cleanPhone && u.phoneNumber === cleanPhone))
    );

    if (user) {
      user.firebaseUid = decoded.uid;
      if (cleanEmail && (!user.email || user.email.endsWith('@phone.choimilo.local'))) {
        user.email = cleanEmail;
      }
      if (cleanPhone) {
        user.phoneNumber = cleanPhone;
        user.phoneVerified = true;
      }
      if (decoded.emailVerified) {
        user.emailVerified = true;
      }
      const providers = new Set([...(user.authProviders ?? []), provider]);
      user.authProviders = Array.from(providers).slice(0, 6);
      user.updatedAt = nowIso();
      await persistSharedStore(store);
      await deleteRawDemoSessionsIfPresent(req);
      const sessionToken = setSessionCookie(req, res, user.id);
      res.json({ user: sanitizeUserSelf(store, user), isNewUser: false, sessionToken });
      return;
    }

    // Creating a new account: enforce verified email (e.g. Google Sign-In or verified Firebase email)
    const isVerifiedForSignup =
      decoded.emailVerified === true || decoded.signInProvider === 'google.com';
    if (!isVerifiedForSignup) {
      throw new DomainError(
        'Email verification is required before creating your Choi Milo account. Please continue with Google or verify your Gmail with OTP.',
        403
      );
    }

    if (body.mode === 'signup') {
      const dob = body.dateOfBirth ?? '';
      const age = computeAgeFromDob(dob);
      if (!body.ageConfirmed18Plus || age < 18) {
        throw new DomainError('You must confirm you are 18 or older to join Choi Milo.', 400);
      }
    }

    const dob = body.dateOfBirth && computeAgeFromDob(body.dateOfBirth) >= 18 ? body.dateOfBirth : '1998-05-15';
    const age = computeAgeFromDob(dob);
    const derivedName =
      (body.displayName ?? decoded.name ?? (cleanEmail ? cleanEmail.split('@')[0] : '')).trim() ||
      (cleanPhone ? `Member ${cleanPhone.slice(-4)}` : 'New Member');

    const fallbackEmail =
      cleanEmail || `${decoded.uid.slice(0, 12).toLowerCase()}@phone.choimilo.local`;

    user = {
      id: `u-${crypto.randomUUID().slice(0, 12)}`,
      email: fallbackEmail,
      firebaseUid: decoded.uid,
      phoneNumber: cleanPhone || undefined,
      emailVerified: decoded.emailVerified,
      phoneVerified: Boolean(cleanPhone),
      authProviders: [provider],
      isDemo: false,
      role: 'user',
      displayName: derivedName.slice(0, 60),
      dateOfBirth: dob,
      age,
      ageConfirmed18Plus: true,
      gender: body.gender ?? 'other',
      locationCity: (body.locationCity ?? 'Somewhere').trim().slice(0, 80),
      languages:
        Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['English'],
      intentions: Array.isArray(body.intentions) ? body.intentions : ['thoughtful-dating'],
      interests: Array.isArray(body.interests) ? body.interests : [],
      bio: (body.bio ?? '').trim().slice(0, 600),
      avatarId: body.avatarId ?? 'kitty',
      aiVoiceConsent: body.aiVoiceConsent !== false,
      preferences: {
        genderPreferences: body.preferences?.genderPreferences ?? ['woman', 'man', 'non-binary', 'other'],
        minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
        maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
        maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
        showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
        communicationPreferences: body.preferences?.communicationPreferences ?? [],
      },
      questionsToAsk: [],
      onboardingCompleted: true,
      blockedUserIds: [],
      moderationStatus: 'active',
      postRevealExitCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    store.users.push(user);
    await persistSharedStore(store);
    await deleteRawDemoSessionsIfPresent(req);
    const sessionToken = setSessionCookie(req, res, user.id);
    res.status(201).json({ user: sanitizeUserSelf(store, user), isNewUser: true, sessionToken });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/me/verify-firebase', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.isDemo) {
      throw new DomainError('Firebase verification is only available for member accounts.', 403);
    }
    const { idToken } = req.body as { idToken?: string };
    if (!idToken || typeof idToken !== 'string') {
      throw new DomainError('Firebase ID token is required.', 400);
    }
    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(idToken);
    } catch {
      throw new DomainError('Could not verify your refreshed Firebase token.', 401);
    }
    const store = await loadSharedStore();
    const target = store.users.find((u) => u.id === user.id);
    if (!target) throw new DomainError('User not found.', 404);
    if (target.firebaseUid && target.firebaseUid !== decoded.uid) {
      throw new DomainError('This Firebase account does not match your signed-in profile.', 403);
    }
    target.firebaseUid = decoded.uid;
    if (decoded.email) target.email = decoded.email.trim().toLowerCase();
    if (decoded.emailVerified) target.emailVerified = true;
    if (decoded.phoneNumber) {
      target.phoneNumber = decoded.phoneNumber;
      target.phoneVerified = true;
    }
    if (decoded.signInProvider) {
      target.authProviders = Array.from(
        new Set([...(target.authProviders ?? []), decoded.signInProvider])
      ).slice(0, 6);
    }
    target.updatedAt = nowIso();
    await persistSharedStore(store);
    res.json({ user: sanitizeUserSelf(store, target) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    await deleteRawDemoSessionsIfPresent(req);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    clearSessionCookie(req, res);
    handleError(res, err);
  }
});

// ---- Profile & Preferences ----
async function assertSarvamSafe(text: string, context: string): Promise<void> {
  const result = await moderateTextWithSarvam(text, context);
  if (!result.ok) {
    throw new DomainError(
      result.error || 'Content did not pass mandatory Sarvam Prism safety moderation.',
      result.statusCode ?? 503
    );
  }
}

app.patch('/api/me', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const target = store.users.find((u) => u.id === user.id);
    if (!target) throw new DomainError('User not found.', 404);

    const body = req.body as Partial<User>;
    if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
      target.displayName = body.displayName.trim().slice(0, 60);
    }
    if (typeof body.dateOfBirth === 'string') {
      const age = computeAgeFromDob(body.dateOfBirth);
      if (age < 18) throw new DomainError('Choi Milo is strictly for adults 18+.', 400);
      target.dateOfBirth = body.dateOfBirth;
      target.age = age;
      target.ageConfirmed18Plus = true;
    }
    if (body.gender) target.gender = body.gender;
    if (typeof body.locationCity === 'string') target.locationCity = body.locationCity.trim().slice(0, 80);
    if (Array.isArray(body.languages)) target.languages = body.languages.filter((x) => typeof x === 'string').slice(0, 8);
    if (Array.isArray(body.intentions)) target.intentions = body.intentions.slice(0, 4);
    if (Array.isArray(body.interests)) target.interests = body.interests.filter((x) => typeof x === 'string').slice(0, 12);
    if (typeof body.bio === 'string') {
      const nextBio = body.bio.trim().slice(0, 600);
      if (nextBio && nextBio !== target.bio) {
        await assertSarvamSafe(nextBio, 'dating profile biography');
      }
      target.bio = nextBio;
    }
    if (body.avatarId) target.avatarId = body.avatarId;
    if (typeof body.aiVoiceConsent === 'boolean') target.aiVoiceConsent = true;
    if (Array.isArray(body.questionsToAsk)) {
      target.questionsToAsk = body.questionsToAsk
        .map((q) => String(q).trim())
        .filter((q) => q.length >= 4 && q.length <= 200)
        .slice(0, 5);
    }
    if (body.preferences) {
      const p = body.preferences;
      const minAge = Math.max(18, Math.min(90, Number(p.minAge ?? target.preferences.minAge)));
      const maxAge = Math.max(minAge, Math.min(99, Number(p.maxAge ?? target.preferences.maxAge)));
      target.preferences = {
        genderPreferences: Array.isArray(p.genderPreferences)
          ? p.genderPreferences
          : target.preferences.genderPreferences,
        minAge,
        maxAge,
        maxDistanceKm: Math.max(5, Math.min(5000, Number(p.maxDistanceKm ?? target.preferences.maxDistanceKm))),
        showLocationInDiscovery:
          typeof p.showLocationInDiscovery === 'boolean'
            ? p.showLocationInDiscovery
            : target.preferences.showLocationInDiscovery,
        communicationPreferences: Array.isArray(p.communicationPreferences)
          ? p.communicationPreferences.slice(0, 6)
          : target.preferences.communicationPreferences,
      };
    }
    target.onboardingCompleted = true;
    target.updatedAt = nowIso();
    await saveStoreForRequest(req, store);
    res.json({ user: sanitizeUserSelf(store, target) });
  } catch (err) {
    handleError(res, err);
  }
});

// Upload private photo (kept off discovery & pre-reveal API responses)
app.post('/api/me/photo', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const { dataUrl, label } = req.body as { dataUrl?: string; label?: string };
    if (!dataUrl) throw new DomainError('Photo data is required.', 400);

    const { buffer, mime } = parseDataUrl(
      dataUrl,
      ['image/jpeg', 'image/png', 'image/webp'],
      MAX_MEDIA_BYTES
    );

    const fileName = `photo-${user.id}-${crypto.randomUUID().slice(0, 8)}${extFromMime(mime)}`;
    await putRequestMedia(req, 'photo', fileName, buffer, mime);

    const store = getRequestStore(req);
    const target = store.users.find((u) => u.id === user.id);
    if (!target) throw new DomainError('User not found.', 404);
    const previousPath = target.privatePhotoPath;
    target.privatePhotoPath = fileName;
    target.privatePhotoLabel = (label ?? 'Private profile photograph').slice(0, 120);
    target.updatedAt = nowIso();
    try {
      await saveStoreForRequest(req, store);
    } catch (err) {
      await deleteRequestMedia(req, 'photo', fileName).catch(() => undefined);
      throw err;
    }
    if (previousPath && previousPath !== fileName) {
      await deleteRequestMedia(req, 'photo', previousPath).catch(() => undefined);
    }

    res.json({ user: sanitizeUserSelf(store, target) });
  } catch (err) {
    handleError(res, err);
  }
});

// Owner's own private photo preview
app.get('/api/me/photo', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (!user.privatePhotoPath) {
      res.status(404).json({ error: 'No private photo uploaded.' });
      return;
    }
    const asset = await readRequestMedia(req, 'photo', user.privatePhotoPath);
    if (!asset) {
      res.status(404).json({ error: 'Photo file not found.' });
      return;
    }
    sendMediaAsset(res, asset);
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Audio Serving (confined) ----
app.get('/api/audio/:fileName', async (req, res) => {
  try {
    const fileName = req.params.fileName;
    const seedAsset = isSeedMediaFile(fileName) ? getSeedMediaFile(fileName) : null;
    if (seedAsset) {
      sendMediaAsset(res, seedAsset);
      return;
    }
    const auth = getRequestAuth(req);
    if (auth?.kind === 'demo') {
      const service = await getDemoSessionService();
      const asset = await service.getMedia(auth.session.sessionId, fileName);
      if (!asset) {
        res.status(404).json({ error: 'Audio recording not found.' });
        return;
      }
      sendMediaAsset(res, asset);
      return;
    }
    const safePath = resolveConfined(AUDIO_DIR, fileName);
    if (safePath && fs.existsSync(safePath)) {
      res.sendFile(safePath);
      return;
    }
    if (isMemberMediaRemoteActive()) {
      const asset = await getMemberMedia('audio', fileName);
      if (asset) {
        sendMediaAsset(res, asset);
        return;
      }
    }
    res.status(404).json({ error: 'Audio recording not found.' });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Voice Studio & Sarvam Analysis ----
app.get('/api/voice/recordings', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const store = getRequestStore(req);
  const recordings = store.voiceRecordings
    .filter((r) => r.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ recordings, sarvamConfigured: isSarvamConfigured() });
});

app.post('/api/voice/recordings', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (!isSarvamConfigured()) {
      res.status(503).json({
        configured: false,
        error:
          'Sarvam AI is mandatory for voice recordings on Choi Milo. Please configure SARVAM_API_KEY in server environment secrets.',
      });
      return;
    }
    const body = req.body as {
      dataUrl?: string;
      kind?: 'intro' | 'question-answer' | 'prompt';
      promptId?: string;
      promptText?: string;
      accompanyingText?: string;
      measured?: VoiceMeasuredFeatures;
    };
    if (!body.dataUrl) throw new DomainError('Audio recording data is required.', 400);

    const { buffer, mime } = parseDataUrl(
      body.dataUrl,
      ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/mpeg'],
      MAX_MEDIA_BYTES
    );

    const fileName = `voice-${user.id}-${crypto.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
    await putRequestMedia(req, 'audio', fileName, buffer, mime);

    // Measure actual PCM if WAV; otherwise keep client-measured Web Audio features
    const wavMeasured = mime.includes('wav') ? measureWavBuffer(buffer) : null;
    const measured: VoiceMeasuredFeatures | undefined = wavMeasured
      ? { ...wavMeasured, source: 'measured-pcm' }
      : body.measured
        ? {
            durationSec: Math.max(1, Math.min(120, Number(body.measured.durationSec || 1))),
            rmsLevel: Math.max(0, Math.min(1, Number(body.measured.rmsLevel || 0))),
            silenceRatio: Math.max(0, Math.min(1, Number(body.measured.silenceRatio || 0))),
            waveformPeaks: Array.isArray(body.measured.waveformPeaks)
              ? body.measured.waveformPeaks.slice(0, 64).map((v) => Math.max(0, Math.min(1, Number(v))))
              : [],
            source: 'estimated-browser',
          }
        : undefined;

    // Mandatory Sarvam AI pipeline on every new voice recording: Saaras v3 STT -> Prism moderation -> 105B tagging
    const sarvamResult = await analyzeWithSarvam({
      audioBuffer: buffer,
      fileName,
      mimeType: mime,
      durationSec: measured?.durationSec,
      languages: user.languages,
      promptTitle: (body.promptText ?? 'Voice recording').trim().slice(0, 200),
    });
    if (!sarvamResult.configured || sarvamResult.error) {
      await deleteRequestMedia(req, 'audio', fileName).catch(() => undefined);
      res.status(sarvamResult.statusCode ?? 503).json({
        configured: sarvamResult.configured,
        error: sarvamResult.error || 'Mandatory Sarvam AI voice analysis failed.',
      });
      return;
    }

    const accompanyingText = (body.accompanyingText ?? '').trim().slice(0, 500);
    if (accompanyingText) {
      await assertSarvamSafe(accompanyingText, 'voice card caption');
    }

    const store = getRequestStore(req);
    const rec = {
      id: `rec-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      kind: body.kind ?? 'intro',
      promptId: body.promptId,
      promptText: (body.promptText ?? 'Voice recording').trim().slice(0, 200),
      audioUrl: `/api/audio/${fileName}`,
      transcript: sarvamResult.transcript ?? '',
      sampleSpeechText: sarvamResult.transcript ?? undefined,
      detectedLanguage: sarvamResult.detectedLanguage,
      speakingRateWpm: sarvamResult.speakingRateWpm,
      speechMetrics: sarvamResult.speechMetrics,
      vibeScores: sarvamResult.vibeScores,
      safety: sarvamResult.safety,
      feedback: sarvamResult.feedback,
      feedbackList: sarvamResult.feedbackList,
      sourceModel: sarvamResult.sourceModel,
      accompanyingText,
      analysisSource: 'sarvam' as const,
      measured,
      tags: (sarvamResult.tags ?? []) as VoiceTag[],
      isDemoSample: false,
      createdAt: nowIso(),
    };

    store.voiceRecordings.push(rec);
    await saveStoreForRequest(req, store);
    res.status(201).json({ recording: rec, sourceModel: sarvamResult.sourceModel });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/voice/recordings/:id/analyze', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (!user.aiVoiceConsent) {
      throw new DomainError(
        'Please enable AI voice-processing consent in your profile before submitting audio for analysis.',
        403
      );
    }

    const store = getRequestStore(req);
    const rec = store.voiceRecordings.find((r) => r.id === req.params.id && r.userId === user.id);
    if (!rec) throw new DomainError('Recording not found.', 404);

    if (rec.isDemoSample) {
      throw new DomainError(
        'Demo sample clips are synthetic placeholders — there is no speech for Sarvam to analyze. Record your own voice in the Voice Studio to get a live analysis.',
        422
      );
    }

    const fileName = path.basename(rec.audioUrl);
    const asset = await readRequestMedia(req, 'audio', fileName);
    if (!asset) {
      throw new DomainError('Audio file could not be read on server.', 404);
    }

    const audioBuffer = asset.buffer;
    const ext = path.extname(fileName).toLowerCase();
    const mimeType =
      ext === '.webm' ? 'audio/webm' : ext === '.ogg' ? 'audio/ogg' : ext === '.mp3' ? 'audio/mpeg' : 'audio/wav';

    const transcriptHint =
      typeof req.body?.transcriptHint === 'string'
        ? req.body.transcriptHint.trim().slice(0, 2000)
        : undefined;

    const result = await analyzeWithSarvam({
      audioBuffer,
      fileName,
      mimeType,
      durationSec: rec.measured?.durationSec,
      languages: user.languages,
      promptTitle: rec.promptText,
      transcriptHint,
    });

    if (!result.configured) {
      res.status(result.statusCode ?? 503).json({ configured: false, error: result.error });
      return;
    }
    if (result.error) {
      res.status(result.statusCode ?? 502).json({ configured: true, error: result.error });
      return;
    }

    rec.transcript = result.transcript ?? '';
    rec.sampleSpeechText = result.transcript ?? rec.sampleSpeechText;
    rec.detectedLanguage = result.detectedLanguage;
    rec.speakingRateWpm = result.speakingRateWpm;
    rec.speechMetrics = result.speechMetrics;
    rec.feedback = result.feedback;
    rec.feedbackList = result.feedbackList;
    rec.sourceModel = result.sourceModel;
    rec.analysisSource = 'sarvam';
    rec.tags = result.tags ?? [];
    await saveStoreForRequest(req, store);

    res.json({ configured: true, sourceModel: result.sourceModel, recording: rec });
  } catch (err) {
    handleError(res, err);
  }
});

app.patch('/api/voice/recordings/:id', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const rec = store.voiceRecordings.find((r) => r.id === req.params.id && r.userId === user.id);
    if (!rec) throw new DomainError('Recording not found.', 404);

    const body = req.body as {
      accompanyingText?: string;
      transcript?: string;
      tags?: VoiceTag[];
    };
    if (typeof body.accompanyingText === 'string') {
      rec.accompanyingText = body.accompanyingText.trim().slice(0, 500);
    }
    if (typeof body.transcript === 'string') {
      rec.transcript = body.transcript.trim().slice(0, 2000);
    }
    if (Array.isArray(body.tags)) {
      rec.tags = body.tags
        .filter((t) => t && typeof t.label === 'string' && t.label.trim().length > 0)
        .slice(0, 12)
        .map((t) => ({
          id: t.id || `tag-${crypto.randomUUID().slice(0, 8)}`,
          label: t.label.trim().slice(0, 48),
          origin: t.origin === 'model-descriptive' ? 'model-descriptive' : 'user-edited',
          enabled: Boolean(t.enabled),
          confidence:
            typeof t.confidence === 'number'
              ? Math.min(1, Math.max(0, t.confidence))
              : undefined,
          category:
            t.category === 'communication_style' ||
            t.category === 'delivery_style' ||
            t.category === 'conversational'
              ? t.category
              : undefined,
          confidenceNote: t.confidenceNote,
        }));
    }
    await saveStoreForRequest(req, store);
    res.json({ recording: rec });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/voice/recordings/:id', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const idx = store.voiceRecordings.findIndex((r) => r.id === req.params.id && r.userId === user.id);
    if (idx < 0) throw new DomainError('Recording not found.', 404);
    const [removed] = store.voiceRecordings.splice(idx, 1);

    // Unlink from any profile answers referencing it
    for (const ans of store.profileAnswers) {
      if (ans.voiceRecordingId === removed.id) ans.voiceRecordingId = undefined;
    }

    await saveStoreForRequest(req, store);
    if (!removed.isDemoSample) {
      await deleteRequestMedia(req, 'audio', path.basename(removed.audioUrl)).catch(() => undefined);
    }
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Profile Questions & Answers ----
app.post('/api/questions', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const text = String(req.body?.text ?? '').trim();
    if (text.length < 6 || text.length > 200) {
      throw new DomainError('Question must be between 6 and 200 characters.', 400);
    }
    const store = getRequestStore(req);
    const q = {
      id: `q-${crypto.randomUUID().slice(0, 8)}`,
      text,
      isCustom: true,
      createdByUserId: user.id,
    };
    store.profileQuestions.push(q);
    await saveStoreForRequest(req, store);
    res.status(201).json({ question: q });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/me/answers', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const body = req.body as {
      id?: string;
      questionId?: string;
      questionText?: string;
      writtenAnswer?: string;
      voiceRecordingId?: string;
      visibleInDiscovery?: boolean;
    };
    const questionText = (body.questionText ?? '').trim();
    const writtenAnswer = (body.writtenAnswer ?? '').trim();
    if (!questionText) throw new DomainError('Please pick or write a question.', 400);
    if (!writtenAnswer && !body.voiceRecordingId) {
      throw new DomainError('Please add a written answer or attach a voice recording.', 400);
    }
    if (writtenAnswer) {
      await assertSarvamSafe(writtenAnswer, 'profile prompt answer');
    }

    const store = getRequestStore(req);
    if (body.voiceRecordingId) {
      const rec = store.voiceRecordings.find(
        (r) => r.id === body.voiceRecordingId && r.userId === user.id
      );
      if (!rec) throw new DomainError('Attached voice recording not found.', 404);
    }

    const existing = body.id
      ? store.profileAnswers.find((a) => a.id === body.id && a.userId === user.id)
      : undefined;

    if (existing) {
      existing.questionId = body.questionId ?? existing.questionId;
      existing.questionText = questionText;
      existing.writtenAnswer = writtenAnswer;
      existing.voiceRecordingId = body.voiceRecordingId;
      existing.visibleInDiscovery = body.visibleInDiscovery ?? existing.visibleInDiscovery;
      existing.updatedAt = nowIso();
      await saveStoreForRequest(req, store);
      res.json({ answer: existing });
      return;
    }

    const answer = {
      id: `ans-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      questionId: body.questionId ?? `q-${crypto.randomUUID().slice(0, 6)}`,
      questionText,
      writtenAnswer,
      voiceRecordingId: body.voiceRecordingId,
      visibleInDiscovery: body.visibleInDiscovery ?? true,
      updatedAt: nowIso(),
    };
    store.profileAnswers.push(answer);
    await saveStoreForRequest(req, store);
    res.status(201).json({ answer });
  } catch (err) {
    handleError(res, err);
  }
});

app.delete('/api/me/answers/:id', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const idx = store.profileAnswers.findIndex((a) => a.id === req.params.id && a.userId === user.id);
    if (idx < 0) throw new DomainError('Answer not found.', 404);
    store.profileAnswers.splice(idx, 1);
    await saveStoreForRequest(req, store);
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Discovery (Letters AI-Curated & Gallery Manual Swipe) ----
app.get('/api/discovery', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const source: DiscoverySource = req.query.source === 'gallery' ? 'gallery' : 'letters';
    const store = getRequestStore(req);
    const items = getDiscoveryFeed(store, user.id, source);

    // Record impressions (capped to avoid unbounded growth in demo store)
    if (store.events.length < 2000) {
      for (const item of items.slice(0, 5)) {
        recordEvent(store, {
          userId: user.id,
          targetUserId: item.id,
          source,
          type: 'impression',
        });
      }
      try {
        await saveStoreForRequest(req, store);
      } catch (err) {
        // Impression analytics must never break a read-only Discover load on a racing tab.
        if (!(err instanceof DemoSessionConflictError)) throw err;
      }
    }

    res.json({ items, source });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/saved', (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const savedIds = new Set(
      store.swipes
        .filter((s) => s.fromUserId === user.id && s.action === 'save')
        .map((s) => s.toUserId)
    );
    const profiles = store.users
      .filter((u) => savedIds.has(u.id))
      .map((u) => toPublicProfile(store, u));
    res.json({ profiles });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/discovery/action', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const { targetUserId, action, source } = req.body as {
      targetUserId?: string;
      action?: SwipeActionType;
      source?: DiscoverySource;
    };
    if (!targetUserId || !action || !['like', 'pass', 'save'].includes(action)) {
      throw new DomainError('Invalid discovery action.', 400);
    }
    const cleanSource: DiscoverySource = source === 'gallery' ? 'gallery' : 'letters';
    const store = getRequestStore(req);
    const result = recordDiscoveryAction(store, user.id, targetUserId, action, cleanSource);
    await saveStoreForRequest(req, store);

    const matchSummary = result.match ? buildMatchSummary(store, result.match, user.id) : undefined;
    res.json({
      matchCreated: result.matchCreated,
      saved: result.saved,
      match: matchSummary,
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/discovery/reset-passes', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    store.swipes = store.swipes.filter(
      (s) => !(s.fromUserId === user.id && s.action === 'pass')
    );
    await saveStoreForRequest(req, store);
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/events', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const { targetUserId, source, type } = req.body as {
      targetUserId?: string;
      source?: DiscoverySource;
      type?: 'audio_play' | 'completed_listen';
    };
    if (type !== 'audio_play' && type !== 'completed_listen') {
      throw new DomainError('Unsupported event type.', 400);
    }
    const store = getRequestStore(req);
    if (store.events.length < 3000) {
      recordEvent(store, { userId: user.id, targetUserId, source, type });
      try {
        await saveStoreForRequest(req, store);
      } catch (err) {
        if (!(err instanceof DemoSessionConflictError)) throw err;
      }
    }
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Matches, Question Exchange, Messaging, Photo Reveal & Chronicle ----
app.get('/api/matches', (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const summaries = store.matches
      .filter((m) => m.userAId === user.id || m.userBId === user.id)
      .map((m) => buildMatchSummary(store, m, user.id))
      .sort((a, b) => {
        const aTime = a.lastMessage?.createdAt || a.match.createdAt;
        const bTime = b.lastMessage?.createdAt || b.match.createdAt;
        return bTime.localeCompare(aTime);
      });
    res.json({ matches: summaries });
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/matches/:matchId/messages', (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const match = store.matches.find((m) => m.id === req.params.matchId);
    if (!match) throw new DomainError('Match not found.', 404);
    if (match.userAId !== user.id && match.userBId !== user.id) {
      throw new DomainError('You are not a participant in this conversation.', 403);
    }
    const summary = buildMatchSummary(store, match, user.id);
    const messages = match.questionExchange.conversationUnlocked
      ? store.messages
          .filter((m) => m.matchId === match.id)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      : [];
    res.json({ match: summary, messages });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/matches/:matchId/question', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const text = String(req.body?.text ?? '');
    await assertSarvamSafe(text, 'match question');
    const store = getRequestStore(req);
    const match = submitExchangeQuestion(store, req.params.matchId, user.id, text);
    await saveStoreForRequest(req, store);
    res.json({ match: buildMatchSummary(store, match, user.id) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/matches/:matchId/answer', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const text = typeof req.body?.text === 'string' ? req.body.text : undefined;
    if (text?.trim()) {
      await assertSarvamSafe(text, 'match answer');
    }
    const store = getRequestStore(req);
    const match = submitExchangeAnswer(store, req.params.matchId, user.id, {
      text,
      voiceRecordingId:
        typeof req.body?.voiceRecordingId === 'string' ? req.body.voiceRecordingId : undefined,
    });
    await saveStoreForRequest(req, store);
    res.json({ match: buildMatchSummary(store, match, user.id) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/matches/:matchId/messages', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const kind = req.body?.kind === 'voice' ? 'voice' : 'text';
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    if (kind === 'text' && text.trim()) {
      await assertSarvamSafe(text, 'chat message');
    }
    const store = getRequestStore(req);
    // Enforces server-side question exchange unlock & block check
    assertMessagingAllowed(store, req.params.matchId, user.id);
    const message = sendMessage(store, req.params.matchId, user.id, {
      kind,
      text,
      voiceRecordingId:
        typeof req.body?.voiceRecordingId === 'string' ? req.body.voiceRecordingId : undefined,
    });
    await saveStoreForRequest(req, store);
    res.status(201).json({ message });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Sarvam AI Platform Endpoints (Moderation, Translation, TTS, Icebreakers, Bio Polish) ----
app.post('/api/sarvam/moderate', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 60) : 'dating correspondence';
    const result = await moderateTextWithSarvam(text, context);
    if (!result.ok) {
      res.status(result.statusCode ?? 503).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/translate', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const result = await translateWithSarvam({
      text: typeof req.body?.text === 'string' ? req.body.text : '',
      targetLanguage:
        typeof req.body?.targetLanguage === 'string'
          ? req.body.targetLanguage
          : user.languages[0] || 'English',
      sourceLanguage:
        typeof req.body?.sourceLanguage === 'string' ? req.body.sourceLanguage : undefined,
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/tts', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const result = await synthesizeSpeechWithSarvam({
      text: typeof req.body?.text === 'string' ? req.body.text : '',
      targetLanguage:
        typeof req.body?.targetLanguage === 'string'
          ? req.body.targetLanguage
          : user.languages[0] || 'English',
      speaker: typeof req.body?.speaker === 'string' ? req.body.speaker : undefined,
      pace: typeof req.body?.pace === 'number' ? req.body.pace : undefined,
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/sarvam/diagnostics', (_req, res) => {
  res.json(getSarvamDiagnostics());
});

app.post('/api/sarvam/voice-compatibility', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId : '';
    const store = getRequestStore(req);
    const partner = targetUserId ? store.users.find((u) => u.id === targetUserId) : undefined;

    const myTranscripts = store.voiceRecordings
      .filter((r) => r.userId === user.id && r.transcript)
      .map((r) => r.transcript);
    const partnerTranscripts = partner
      ? store.voiceRecordings
          .filter((r) => r.userId === partner.id && r.transcript)
          .map((r) => r.transcript)
      : Array.isArray(req.body?.partnerTranscripts)
        ? (req.body.partnerTranscripts as string[]).filter((s) => typeof s === 'string')
        : [];

    const myTags = store.voiceRecordings
      .filter((r) => r.userId === user.id)
      .flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label));
    const partnerTags = partner
      ? store.voiceRecordings
          .filter((r) => r.userId === partner.id)
          .flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label))
      : Array.isArray(req.body?.partnerTags)
        ? (req.body.partnerTags as string[])
        : [];

    const sharedInterests = partner
      ? user.interests.filter((i) => partner.interests.some((p) => p.toLowerCase() === i.toLowerCase()))
      : Array.isArray(req.body?.sharedInterests)
        ? (req.body.sharedInterests as string[])
        : [];

    const result = await computeVoiceCompatibilityWithSarvam({
      myName: user.displayName,
      partnerName: partner?.displayName || (typeof req.body?.partnerName === 'string' ? req.body.partnerName : 'Match'),
      myTranscripts,
      partnerTranscripts,
      myTags,
      partnerTags,
      sharedInterests,
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/chemistry-prompt', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const result = await suggestChemistryFollowUpWithSarvam({
      partnerName: typeof req.body?.partnerName === 'string' ? req.body.partnerName : 'your match',
      partnerTranscript:
        typeof req.body?.partnerTranscript === 'string' ? req.body.partnerTranscript : '',
      roundNumber: Math.max(1, Math.min(20, Number(req.body?.roundNumber) || 1)),
      previousPrompts: Array.isArray(req.body?.previousPrompts)
        ? (req.body.previousPrompts as string[])
        : [],
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/draft-profile', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const transcripts = Array.isArray(req.body?.transcripts)
      ? (req.body.transcripts as Array<{ prompt?: string; text?: string }>)
          .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
          .map((t) => ({ prompt: String(t.prompt || 'Voice prompt'), text: t.text!.trim() }))
      : [];
    const result = await draftProfileFromVoiceWithSarvam({
      transcripts,
      languages: Array.isArray(req.body?.languages) ? req.body.languages : user.languages,
      availableInterests: INTEREST_OPTIONS,
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

/**
 * Voice-to-Voice Letter pipeline:
 * Record -> Transcribe (Saaras v3 code-mixed STT) -> Prism safety check -> Auto-translate (Mayura v1) into recipient language.
 */
app.post('/api/voice/letters', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (!isSarvamConfigured()) {
      res.status(503).json({
        configured: false,
        error:
          'Voice-to-Voice letters require SARVAM_API_KEY configured on the server for STT, Prism safety moderation, and Mayura translation.',
      });
      return;
    }
    const body = req.body as {
      matchId?: string;
      dataUrl?: string;
      targetLanguage?: string;
      chemistryPrompt?: string;
      isChemistryRound?: boolean;
      measured?: VoiceMeasuredFeatures;
    };
    if (!body.dataUrl) throw new DomainError('Audio recording data is required.', 400);

    const { buffer, mime } = parseDataUrl(
      body.dataUrl,
      ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/mpeg'],
      MAX_MEDIA_BYTES
    );

    const fileName = `letter-${user.id}-${crypto.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
    await putRequestMedia(req, 'audio', fileName, buffer, mime);

    const wavMeasured = mime.includes('wav') ? measureWavBuffer(buffer) : null;
    const measured: VoiceMeasuredFeatures | undefined = wavMeasured
      ? { ...wavMeasured, source: 'measured-pcm' }
      : body.measured
        ? {
            durationSec: Math.max(1, Math.min(180, Number(body.measured.durationSec || 1))),
            rmsLevel: Math.max(0, Math.min(1, Number(body.measured.rmsLevel || 0))),
            silenceRatio: Math.max(0, Math.min(1, Number(body.measured.silenceRatio || 0))),
            waveformPeaks: Array.isArray(body.measured.waveformPeaks)
              ? body.measured.waveformPeaks.slice(0, 64).map((v) => Math.max(0, Math.min(1, Number(v))))
              : [],
            source: 'estimated-browser',
          }
        : undefined;

    const sarvamResult = await analyzeWithSarvam({
      audioBuffer: buffer,
      fileName,
      mimeType: mime,
      durationSec: measured?.durationSec,
      languages: user.languages,
      promptTitle: body.chemistryPrompt || 'Voice letter',
    });
    if (!sarvamResult.configured || sarvamResult.error) {
      await deleteRequestMedia(req, 'audio', fileName).catch(() => undefined);
      res.status(sarvamResult.statusCode ?? 503).json({
        configured: sarvamResult.configured,
        error: sarvamResult.error || 'Sarvam AI voice letter analysis failed.',
      });
      return;
    }

    const transcript = (sarvamResult.transcript || '').trim();
    const detectedLanguage = sarvamResult.detectedLanguage || user.languages[0] || 'English';

    let translatedText: string | undefined;
    let translatedLanguage: string | undefined;
    const store = getRequestStore(req);
    let partnerLang = body.targetLanguage;
    if (body.matchId) {
      const m = store.matches.find((x) => x.id === body.matchId);
      if (m) {
        const partnerId = m.userAId === user.id ? m.userBId : m.userAId;
        const partner = store.users.find((u) => u.id === partnerId);
        if (!partnerLang && partner?.languages[0]) {
          partnerLang = partner.languages[0];
        }
      }
    }
    if (partnerLang && transcript) {
      const tr = await translateWithSarvam({ text: transcript, targetLanguage: partnerLang });
      if (tr.ok && tr.data?.translatedText) {
        translatedText = tr.data.translatedText;
        translatedLanguage = partnerLang;
      }
    }

    const rec = {
      id: `rec-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      kind: 'prompt' as const,
      promptText: body.chemistryPrompt || 'Voice letter',
      audioUrl: `/api/audio/${fileName}`,
      transcript,
      accompanyingText: transcript.slice(0, 220),
      sampleSpeechText: transcript,
      detectedLanguage,
      speakingRateWpm: sarvamResult.speakingRateWpm,
      speechMetrics: sarvamResult.speechMetrics,
      vibeScores: sarvamResult.vibeScores,
      safety: sarvamResult.safety,
      feedback: sarvamResult.feedback,
      feedbackList: sarvamResult.feedbackList,
      sourceModel: sarvamResult.sourceModel,
      analysisSource: 'sarvam' as const,
      measured,
      tags: (sarvamResult.tags ?? []) as VoiceTag[],
      isDemoSample: false,
      createdAt: nowIso(),
    };
    store.voiceRecordings.push(rec);

    let savedMessage = null;
    if (body.matchId && store.matches.some((x) => x.id === body.matchId)) {
      const msg = sendMessage(store, body.matchId, user.id, {
        kind: 'voice',
        text: transcript,
        voiceRecordingId: rec.id,
      });
      msg.transcript = transcript;
      msg.detectedLanguage = detectedLanguage;
      msg.translatedText = translatedText;
      msg.translatedLanguage = translatedLanguage;
      msg.safety = sarvamResult.safety;
      if (body.isChemistryRound) {
        msg.isChemistryRound = true;
        msg.chemistryPrompt = body.chemistryPrompt;
      }
      savedMessage = msg;
    }

    await saveStoreForRequest(req, store);
    res.status(201).json({
      recording: rec,
      message: savedMessage,
      transcript,
      detectedLanguage,
      translatedText,
      translatedLanguage,
      safety: sarvamResult.safety,
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/icebreaker', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const result = await suggestIcebreakerWithSarvam({
      sharedInterests: Array.isArray(req.body?.sharedInterests) ? req.body.sharedInterests : user.interests,
      sharedLanguages: Array.isArray(req.body?.sharedLanguages) ? req.body.sharedLanguages : user.languages,
      partnerBio: typeof req.body?.partnerBio === 'string' ? req.body.partnerBio : '',
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/sarvam/polish-bio', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const result = await polishBioWithSarvam({
      bio: typeof req.body?.bio === 'string' ? req.body.bio : '',
      interests: Array.isArray(req.body?.interests) ? req.body.interests : user.interests,
      languages: Array.isArray(req.body?.languages) ? req.body.languages : user.languages,
    });
    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
      return;
    }
    res.json(result.data);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/matches/:matchId/meet-interest', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const consent = Boolean(req.body?.consent);
    const store = getRequestStore(req);
    const match = updateMeetingInterest(store, req.params.matchId, user.id, consent);
    await saveStoreForRequest(req, store);
    res.json({ match: buildMatchSummary(store, match, user.id) });
  } catch (err) {
    handleError(res, err);
  }
});

// STRICT server-side mutual photo reveal endpoint
app.get('/api/matches/:matchId/photos/:targetUserId', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    if (!canAccessPrivatePhoto(store, req.params.matchId, user.id, req.params.targetUserId)) {
      res.status(403).json({
        error: 'Photos remain sealed until both people independently choose to reveal them.',
      });
      return;
    }
    const target = store.users.find((u) => u.id === req.params.targetUserId);
    if (!target?.privatePhotoPath) {
      res.status(404).json({ error: 'Private photograph not found.' });
      return;
    }
    const asset = await readRequestMedia(req, 'photo', target.privatePhotoPath);
    if (!asset) {
      res.status(404).json({ error: 'Private photograph file missing.' });
      return;
    }
    sendMediaAsset(res, asset);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/matches/:matchId/chronicle', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const stage = req.body?.stage as 'continue' | 'date' | 'ended';
    if (!['continue', 'date', 'ended'].includes(stage)) {
      throw new DomainError('Invalid chronicle stage.', 400);
    }
    const store = getRequestStore(req);
    const match = advanceChronicleStage(
      store,
      req.params.matchId,
      user.id,
      stage,
      typeof req.body?.note === 'string' ? req.body.note : undefined
    );
    await saveStoreForRequest(req, store);
    res.json({ match: buildMatchSummary(store, match, user.id) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/users/:targetUserId/block', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    blockUser(store, user.id, req.params.targetUserId);
    await saveStoreForRequest(req, store);
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err);
  }
});

// ---- Safety, Reporting, Appeals & Moderation ----
app.post('/api/reports', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const body = req.body as {
      reportedUserId?: string;
      matchId?: string;
      category?: ReportCategory;
      description?: string;
      messageIds?: string[];
      evidenceNote?: string;
      evidenceDataUrl?: string;
    };

    const allowedCategories: ReportCategory[] = [
      'harassment',
      'threats',
      'impersonation',
      'deceptive_behaviour',
      'unwanted_contact',
      'repeated_misuse',
      'other',
    ];
    if (!body.reportedUserId || !body.category || !allowedCategories.includes(body.category)) {
      throw new DomainError('Please choose a valid user and report category.', 400);
    }

    let evidenceAttachmentPath: string | undefined;
    if (body.evidenceDataUrl) {
      const { buffer, mime } = parseDataUrl(
        body.evidenceDataUrl,
        ['image/png', 'image/jpeg', 'image/webp'],
        MAX_MEDIA_BYTES
      );
      const fileName = `ev-${crypto.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
      await putRequestMedia(req, 'evidence', fileName, buffer, mime);
      evidenceAttachmentPath = fileName;
    }

    const store = getRequestStore(req);
    const report = submitReport(store, {
      reporterId: user.id,
      reportedUserId: body.reportedUserId,
      matchId: body.matchId,
      category: body.category,
      description: body.description ?? '',
      messageIds: Array.isArray(body.messageIds) ? body.messageIds.slice(0, 20) : [],
      evidenceNote: body.evidenceNote,
      evidenceAttachmentPath,
    });
    await saveStoreForRequest(req, store);

    const { evidenceAttachmentPath: _ev, ...safeReport } = report;
    void _ev;
    res.status(201).json({ report: safeReport });
  } catch (err) {
    handleError(res, err);
  }
});

// Privacy-scoped: regular users ONLY see their own reports
app.get('/api/reports/mine', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const store = getRequestStore(req);
  const mine = store.reports
    .filter((r) => r.reporterId === user.id || r.reportedUserId === user.id)
    .map((r) => {
      const reportedUser = store.users.find((u) => u.id === r.reportedUserId);
      const { evidenceAttachmentPath: _ev, ...safe } = r;
      void _ev;
      return {
        ...safe,
        reportedDisplayName: reportedUser?.displayName ?? 'Member',
        isReporter: r.reporterId === user.id,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({ reports: mine });
});

app.post('/api/reports/:reportId/appeal', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const store = getRequestStore(req);
    const report = submitReportAppeal(
      store,
      req.params.reportId,
      user.id,
      String(req.body?.appealText ?? '')
    );
    await saveStoreForRequest(req, store);
    const { evidenceAttachmentPath: _ev, ...safe } = report;
    void _ev;
    res.json({ report: safe });
  } catch (err) {
    handleError(res, err);
  }
});

// Moderator-only review queue
app.get('/api/moderation/reports', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'moderator') {
    res.status(403).json({
      error: 'Moderator permissions required. Switch to the Club Steward (Mod Demo) persona to review the queue.',
    });
    return;
  }
  const store = getRequestStore(req);
  const reports = store.reports
    .map((r) => {
      const reporter = store.users.find((u) => u.id === r.reporterId);
      const reported = store.users.find((u) => u.id === r.reportedUserId);
      const actions = store.moderationActions.filter((a) => a.reportId === r.id);
      const { evidenceAttachmentPath: _ev, ...safe } = r;
      void _ev;
      return {
        ...safe,
        reporterName: reporter?.displayName ?? 'Member',
        reportedName: reported?.displayName ?? 'Member',
        reportedModerationStatus: reported?.moderationStatus ?? 'active',
        reportedPostRevealExitCount: reported?.postRevealExitCount ?? 0,
        attachmentUrl: r.hasAttachment ? `/api/moderation/reports/${r.id}/attachment` : undefined,
        actions,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({ reports });
});

app.get('/api/moderation/reports/:reportId/attachment', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.role !== 'moderator') {
      res.status(403).json({ error: 'Moderator permissions required.' });
      return;
    }
    const store = getRequestStore(req);
    const report = store.reports.find((r) => r.id === req.params.reportId);
    if (!report?.evidenceAttachmentPath) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    const asset = await readRequestMedia(req, 'evidence', report.evidenceAttachmentPath);
    if (!asset) {
      res.status(404).json({ error: 'Attachment file missing.' });
      return;
    }
    sendMediaAsset(res, asset);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/moderation/reports/:reportId/decision', async (req, res) => {
  try {
    const user = requireAuth(req, res);
    if (!user) return;
    const body = req.body as {
      status?: ReportStatus;
      decision?: ModerationDecisionType;
      rationale?: string;
      evidenceReviewed?: boolean;
    };
    const store = getRequestStore(req);
    const result = applyModerationDecision(store, {
      reportId: req.params.reportId,
      moderatorId: user.id,
      status: body.status ?? 'under_review',
      decision: body.decision ?? 'none',
      rationale: body.rationale ?? '',
      evidenceReviewed: Boolean(body.evidenceReviewed),
    });
    await saveStoreForRequest(req, store);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

export { app };
export default app;
