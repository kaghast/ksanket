import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { computeSurveyAnalytics, generateSurveyExcelBuffer } from './server/analytics.ts';
import {
  createRateLimiter,
  createSessionToken,
  extractBearerToken,
  hashPassword,
  isSafeId,
  requireAdmin,
  revokeSessionToken,
  sanitizeString,
  timingSafeStringCompare,
  validateResponseAnswers,
  validateSurveyPayload,
  verifyPassword,
  verifySessionToken,
} from './server/security.ts';
import { collectParticipantMeta } from './server/clientMeta.ts';
import { surveyStore } from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  await surveyStore.init();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Lightweight security headers (compatible with AI Studio iframe & Coolify reverse proxy)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Optional strict CORS for separate React Native / external web client if configured via CORS_ORIGIN
  const allowedOrigin = process.env.CORS_ORIGIN?.trim();
  if (allowedOrigin) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '256kb' }));

  const authRateLimit = createRateLimiter(15 * 60 * 1000, 30);
  const submitRateLimit = createRateLimiter(60 * 1000, 30);

  // -------------------------------------------------------------------------
  // Healthcheck (for Coolify zero-downtime deployment)
  // -------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: surveyStore.getStorageMode(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // -------------------------------------------------------------------------
  // Admin Authentication (ENV override OR one-time first-run claim flow)
  // -------------------------------------------------------------------------
  app.get('/api/auth/status', async (req, res) => {
    const envPasswordSet = Boolean(process.env.ADMIN_PASSWORD?.trim());
    const storedHash = envPasswordSet ? null : await surveyStore.getAdminPasswordHash();
    const needsSetup = !envPasswordSet && !storedHash;
    const token = extractBearerToken(req);
    const authenticated = Boolean(token && verifySessionToken(token));

    res.json({
      authenticated,
      needsSetup,
      storage: surveyStore.getStorageMode(),
    });
  });

  app.post('/api/auth/setup', authRateLimit, async (req, res) => {
    if (process.env.ADMIN_PASSWORD?.trim()) {
      res.status(403).json({ error: 'Yönetici şifresi sunucu ortam değişkeni ile tanımlanmış.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Şifre en az 6, en fazla 128 karakter olmalıdır.' });
      return;
    }

    const hashed = hashPassword(password);
    const claimed = await surveyStore.setAdminPasswordHashIfUnset(hashed);
    if (!claimed) {
      res.status(409).json({ error: 'Yönetici şifresi zaten belirlenmiş. Lütfen giriş yapın.' });
      return;
    }

    const session = createSessionToken();
    res.status(201).json({ token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/auth/login', authRateLimit, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password) {
      res.status(400).json({ error: 'Lütfen yönetici şifresini girin.' });
      return;
    }

    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    let valid = false;

    if (envPassword) {
      valid = timingSafeStringCompare(password, envPassword);
    } else {
      const storedHash = await surveyStore.getAdminPasswordHash();
      if (!storedHash) {
        res.status(409).json({ error: 'Önce ilk kurulum üzerinden yönetici şifresi belirleyin.' });
        return;
      }
      valid = verifyPassword(password, storedHash);
    }

    if (!valid) {
      res.status(401).json({ error: 'Şifre hatalı. Lütfen tekrar deneyin.' });
      return;
    }

    const session = createSessionToken();
    res.json({ token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Public Survey Routes (Low-overhead, cached reads)
  // -------------------------------------------------------------------------
  app.get('/api/surveys', async (_req, res) => {
    try {
      const surveys = await surveyStore.listPublicSurveys();
      res.setHeader('Cache-Control', 'public, max-age=5');
      res.json({ surveys });
    } catch {
      res.status(500).json({ error: 'Anket listesi alınırken bir hata oluştu.' });
    }
  });

  app.get('/api/surveys/:id', async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    try {
      const survey = await surveyStore.getSurveyById(id);
      if (!survey) {
        res.status(404).json({ error: 'Anket bulunamadı.' });
        return;
      }
      if (!survey.isActive || surveyStore.isSurveyExpired(survey)) {
        res.status(410).json({ error: 'Bu anket artık aktif değil veya geçerlilik süresi dolmuş.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=5');
      res.json({ survey });
    } catch {
      res.status(500).json({ error: 'Anket bilgisi alınırken hata oluştu.' });
    }
  });

  app.post('/api/surveys/:id/responses', submitRateLimit, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    try {
      const survey = await surveyStore.getSurveyById(id);
      if (!survey) {
        res.status(404).json({ error: 'Anket bulunamadı.' });
        return;
      }
      if (!survey.isActive || surveyStore.isSurveyExpired(survey)) {
        res.status(410).json({ error: 'Bu anketin yanıt kabul süresi sona ermiştir.' });
        return;
      }

      const validated = validateResponseAnswers(survey.questions, req.body?.answers);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const sessionId =
        sanitizeString(req.body?.sessionId, 80) || `anon_${Date.now().toString(36)}`;
      const durationSeconds =
        typeof req.body?.durationSeconds === 'number' && Number.isFinite(req.body.durationSeconds)
          ? req.body.durationSeconds
          : 0;

      const participantMeta = await collectParticipantMeta(req, req.body?.timezone);

      const saved = await surveyStore.addResponse(
        survey.id,
        sessionId,
        validated.answers,
        durationSeconds,
        participantMeta
      );
      res.status(201).json({ ok: true, responseId: saved.id, submittedAt: saved.submittedAt });
    } catch {
      res.status(500).json({ error: 'Yanıtınız kaydedilirken beklenmeyen bir hata oluştu.' });
    }
  });

  // -------------------------------------------------------------------------
  // Protected Admin Routes (CRUD, Analytics, Excel Export)
  // -------------------------------------------------------------------------
  app.get('/api/admin/surveys', requireAdmin, async (_req, res) => {
    try {
      const surveys = await surveyStore.listAllSurveysAdmin();
      res.json({ surveys });
    } catch {
      res.status(500).json({ error: 'Yönetici anket listesi alınamadı.' });
    }
  });

  app.post('/api/admin/surveys', requireAdmin, async (req, res) => {
    const validated = validateSurveyPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    try {
      const survey = await surveyStore.createSurvey(validated.data);
      res.status(201).json({ survey });
    } catch {
      res.status(500).json({ error: 'Anket oluşturulurken bir hata oluştu.' });
    }
  });

  app.put('/api/admin/surveys/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    const validated = validateSurveyPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    try {
      const updated = await surveyStore.updateSurvey(id, validated.data);
      if (!updated) {
        res.status(404).json({ error: 'Güncellenecek anket bulunamadı.' });
        return;
      }
      res.json({ survey: updated });
    } catch {
      res.status(500).json({ error: 'Anket güncellenirken bir hata oluştu.' });
    }
  });

  app.delete('/api/admin/surveys/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    try {
      const removed = await surveyStore.deleteSurvey(id);
      if (!removed) {
        res.status(404).json({ error: 'Silinecek anket bulunamadı.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'Anket silinirken bir hata oluştu.' });
    }
  });

  app.get('/api/admin/surveys/:id/analytics', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    try {
      const survey = await surveyStore.getSurveyById(id);
      if (!survey) {
        res.status(404).json({ error: 'Anket bulunamadı.' });
        return;
      }
      const responses = await surveyStore.getResponsesForSurvey(id);
      const analytics = computeSurveyAnalytics(survey, responses);
      res.json({ analytics });
    } catch {
      res.status(500).json({ error: 'Rapor hesaplanırken bir hata oluştu.' });
    }
  });

  app.get('/api/admin/surveys/:id/export', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Geçersiz anket kimliği.' });
      return;
    }
    try {
      const survey = await surveyStore.getSurveyById(id);
      if (!survey) {
        res.status(404).json({ error: 'Anket bulunamadı.' });
        return;
      }
      const responses = await surveyStore.getResponsesForSurvey(id);
      const buffer = await generateSurveyExcelBuffer(survey, responses);
      const safeFilename = survey.id.replace(/[^a-zA-Z0-9_-]/g, '');

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="anket-rapor-${safeFilename}.xlsx"`
      );
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Excel dosyası oluşturulurken bir hata oluştu.' });
    }
  });

  // -------------------------------------------------------------------------
  // Vite Dev Middleware or Static Production Bundle
  // -------------------------------------------------------------------------
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          maxAge: '7d',
          index: false,
        })
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Global error handler so unexpected errors return JSON instead of dropping the socket
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[AnketMetrik] Sunucu hatası:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Sunucu tarafında beklenmeyen bir hata oluştu.' });
      }
    }
  );

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[AnketMetrik] Sunucu http://0.0.0.0:${PORT} adresinde hazır.`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[AnketMetrik] ${signal} alındı, veriler kaydedilip kapatılıyor...`);
    httpServer.close(async () => {
      try {
        await surveyStore.close();
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

startServer().catch((err) => {
  console.error('[AnketMetrik] Sunucu başlatılamadı:', err);
  process.exit(1);
});
