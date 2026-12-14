import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AnswerValue, QuestionType, SurveyQuestion } from '../src/types/survey.ts';

const VALID_QUESTION_TYPES = new Set<QuestionType>([
  'multiple_choice',
  'open_ended',
  'short_text',
  'true_false',
  'likert_3',
  'likert_5',
  'likert_10',
  'rating',
]);

// Server-side session signing secret (process.env or ephemeral random bytes in memory)
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const revokedTokens = new Set<string>();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer of same length to reduce timing leak
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const jti = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: expiresAt, jti })).toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${signature}`, expiresAt };
}

export function verifySessionToken(token: string): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  if (!payload || !signature) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  if (!timingSafeStringCompare(signature, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export function revokeSessionToken(token: string): void {
  if (token) {
    revokedTokens.add(token);
    if (revokedTokens.size > 500) {
      const first = revokedTokens.values().next().value;
      if (first) revokedTokens.delete(first);
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !verifySessionToken(token)) {
    res.status(401).json({ error: 'Yönetici oturumu doğrulanamadı. Lütfen giriş yapın.' });
    return;
  }
  next();
}

// Lightweight in-memory rate limiter (zero external dependencies, low server overhead)
interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({
        error: 'Çok fazla istek gönderildi. Lütfen kısa bir süre bekleyip tekrar deneyin.',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

// Block NoSQL operator injection and validate safe primitive strings
export function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(id);
}

export function hasNoSqlOperatorKey(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => hasNoSqlOperatorKey(item));
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.startsWith('$') || k.includes('.')) return true;
    if (typeof v === 'object' && v !== null && hasNoSqlOperatorKey(v)) return true;
  }
  return false;
}

export interface ValidatedSurveyInput {
  title: string;
  description: string;
  isPermanent: boolean;
  expiresAt: string | null;
  collectDemographics: boolean;
  isActive: boolean;
  isFeatured: boolean;
  showQuestionMap: boolean;
  completionMessage: string;
  questions: SurveyQuestion[];
}

export function validateSurveyPayload(
  body: unknown
): { ok: true; data: ValidatedSurveyInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Geçersiz istek gövdesi.' };
  }
  if (hasNoSqlOperatorKey(body)) {
    return { ok: false, error: 'Geçersiz karakter içeren alan tespit edildi.' };
  }

  const raw = body as Record<string, unknown>;
  const title = sanitizeString(raw.title, 160);
  if (title.length < 3) {
    return { ok: false, error: 'Anket adı en az 3 karakter olmalıdır.' };
  }

  const description = sanitizeString(raw.description, 1200);
  const isPermanent = Boolean(raw.isPermanent);
  let expiresAt: string | null = null;
  if (!isPermanent) {
    if (typeof raw.expiresAt !== 'string' || !raw.expiresAt.trim()) {
      return { ok: false, error: 'Süresiz değilse geçerlilik tarihi belirtilmelidir.' };
    }
    const parsedDate = new Date(raw.expiresAt);
    if (Number.isNaN(parsedDate.getTime())) {
      return { ok: false, error: 'Geçersiz geçerlilik tarihi formatı.' };
    }
    expiresAt = parsedDate.toISOString();
  }

  const collectDemographics = Boolean(raw.collectDemographics);
  const isActive = raw.isActive === undefined ? true : Boolean(raw.isActive);
  const isFeatured = Boolean(raw.isFeatured);
  const showQuestionMap = Boolean(raw.showQuestionMap);
  const completionMessage = sanitizeString(raw.completionMessage, 1000);

  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    return { ok: false, error: 'Ankette en az bir soru bulunmalıdır.' };
  }
  if (raw.questions.length > 80) {
    return { ok: false, error: 'Bir ankette en fazla 80 soru bulunabilir.' };
  }

  const seenIds = new Set<string>();
  const questions: SurveyQuestion[] = [];

  for (let i = 0; i < raw.questions.length; i += 1) {
    const qRaw = raw.questions[i];
    if (!qRaw || typeof qRaw !== 'object' || Array.isArray(qRaw)) {
      return { ok: false, error: `${i + 1}. soru biçimi geçersiz.` };
    }
    const q = qRaw as Record<string, unknown>;
    const qType = q.type as QuestionType;
    if (!VALID_QUESTION_TYPES.has(qType)) {
      return { ok: false, error: `${i + 1}. sorunun tipi geçersiz.` };
    }
    const text = sanitizeString(q.text, 400);
    if (text.length < 2) {
      return { ok: false, error: `${i + 1}. soru metni boş olamaz.` };
    }

    let id = sanitizeString(q.id, 60);
    if (!isSafeId(id) || seenIds.has(id)) {
      id = `q_${Date.now().toString(36)}_${i}_${crypto.randomBytes(3).toString('hex')}`;
    }
    seenIds.add(id);

    const validatedQuestion: SurveyQuestion = {
      id,
      text,
      description: sanitizeString(q.description, 300) || undefined,
      type: qType,
      required: Boolean(q.required),
      isDemographic: Boolean(q.isDemographic),
    };

    if (
      q.demographicKey === 'age' ||
      q.demographicKey === 'gender' ||
      q.demographicKey === 'occupation'
    ) {
      validatedQuestion.demographicKey = q.demographicKey;
    }

    if (qType === 'multiple_choice') {
      if (!Array.isArray(q.options)) {
        return { ok: false, error: `"${text}" sorusu için seçenekler gereklidir.` };
      }
      const cleanOpts = q.options
        .map((o) => sanitizeString(o, 160))
        .filter((o) => o.length > 0)
        .slice(0, 25);
      if (cleanOpts.length < 2) {
        return { ok: false, error: `"${text}" sorusunda en az 2 seçenek olmalıdır.` };
      }
      validatedQuestion.options = cleanOpts;
      validatedQuestion.allowMultiple = Boolean(q.allowMultiple);
    }

    if (qType === 'likert_10' || qType === 'likert_5' || qType === 'likert_3') {
      const minLabel = sanitizeString(q.scaleMinLabel, 60);
      const maxLabel = sanitizeString(q.scaleMaxLabel, 60);
      if (minLabel) validatedQuestion.scaleMinLabel = minLabel;
      if (maxLabel) validatedQuestion.scaleMaxLabel = maxLabel;
    }

    questions.push(validatedQuestion);
  }

  return {
    ok: true,
    data: {
      title,
      description,
      isPermanent,
      expiresAt,
      collectDemographics,
      isActive,
      isFeatured,
      showQuestionMap,
      completionMessage,
      questions,
    },
  };
}

export function validateResponseAnswers(
  questions: SurveyQuestion[],
  rawAnswers: unknown
): { ok: true; answers: Record<string, AnswerValue> } | { ok: false; error: string } {
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) {
    return { ok: false, error: 'Yanıt verisi geçersiz.' };
  }
  if (hasNoSqlOperatorKey(rawAnswers)) {
    return { ok: false, error: 'Geçersiz yanıt formatı.' };
  }

  const input = rawAnswers as Record<string, unknown>;
  const cleaned: Record<string, AnswerValue> = {};

  for (const q of questions) {
    const val = input[q.id];
    const isEmpty =
      val === undefined ||
      val === null ||
      val === '' ||
      (Array.isArray(val) && val.length === 0);

    if (isEmpty) {
      if (q.required) {
        return { ok: false, error: `Zorunlu soru yanıtlanmadı: "${q.text}"` };
      }
      cleaned[q.id] = null;
      continue;
    }

    switch (q.type) {
      case 'multiple_choice': {
        const allowed = new Set(q.options ?? []);
        if (q.allowMultiple) {
          if (!Array.isArray(val)) {
            return { ok: false, error: `"${q.text}" için geçerli seçimler yapınız.` };
          }
          const picked = val
            .filter((item): item is string => typeof item === 'string' && allowed.has(item))
            .slice(0, 25);
          if (q.required && picked.length === 0) {
            return { ok: false, error: `Zorunlu soru yanıtlanmadı: "${q.text}"` };
          }
          cleaned[q.id] = picked;
        } else {
          if (typeof val !== 'string' || !allowed.has(val)) {
            return { ok: false, error: `"${q.text}" için geçerli bir seçenek seçiniz.` };
          }
          cleaned[q.id] = val;
        }
        break;
      }
      case 'true_false': {
        if (typeof val !== 'boolean') {
          return { ok: false, error: `"${q.text}" için Doğru veya Yanlış seçiniz.` };
        }
        cleaned[q.id] = val;
        break;
      }
      case 'likert_3': {
        const num = Number(val);
        if (!Number.isInteger(num) || num < 1 || num > 3) {
          return { ok: false, error: `"${q.text}" için 1-3 arası bir değer seçiniz.` };
        }
        cleaned[q.id] = num;
        break;
      }
      case 'likert_5':
      case 'rating': {
        const num = Number(val);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          return { ok: false, error: `"${q.text}" için 1-5 arası bir değer seçiniz.` };
        }
        cleaned[q.id] = num;
        break;
      }
      case 'likert_10': {
        const num = Number(val);
        if (!Number.isInteger(num) || num < 1 || num > 10) {
          return { ok: false, error: `"${q.text}" için 1-10 arası bir değer seçiniz.` };
        }
        cleaned[q.id] = num;
        break;
      }
      case 'short_text': {
        const txt = sanitizeString(val, 240);
        if (q.required && !txt) {
          return { ok: false, error: `Zorunlu soru yanıtlanmadı: "${q.text}"` };
        }
        cleaned[q.id] = txt || null;
        break;
      }
      case 'open_ended': {
        const txt = sanitizeString(val, 2500);
        if (q.required && !txt) {
          return { ok: false, error: `Zorunlu soru yanıtlanmadı: "${q.text}"` };
        }
        cleaned[q.id] = txt || null;
        break;
      }
    }
  }

  return { ok: true, answers: cleaned };
}

// Neutralize Excel formula injection when exporting user-generated text
export function safeExcelCell(value: string | number | boolean | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 'Doğru' : 'Yanlış';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}
