import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import type {
  AnswerValue,
  Survey,
  SurveyQuestion,
  SurveyResponseRecord,
} from '../src/types/survey.ts';
import type { ValidatedSurveyInput } from './security.ts';

// ---------------------------------------------------------------------------
// Mongoose Schemas (Production MongoDB Backend)
// ---------------------------------------------------------------------------

const QuestionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    text: { type: String, required: true, maxlength: 400 },
    description: { type: String, maxlength: 300 },
    type: {
      type: String,
      required: true,
      enum: [
        'multiple_choice',
        'open_ended',
        'short_text',
        'true_false',
        'likert_3',
        'likert_5',
        'likert_10',
        'rating',
      ],
    },
    required: { type: Boolean, default: false },
    options: [{ type: String }],
    allowMultiple: { type: Boolean, default: false },
    scaleMinLabel: { type: String },
    scaleMaxLabel: { type: String },
    isDemographic: { type: Boolean, default: false },
    demographicKey: { type: String, enum: ['age', 'gender', 'occupation'] },
  },
  { _id: false }
);

const SurveySchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 1200 },
    isPermanent: { type: Boolean, default: true },
    expiresAt: { type: String, default: null },
    collectDemographics: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    questions: { type: [QuestionSchema], required: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const ResponseSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    surveyId: { type: String, required: true, index: true },
    sessionId: { type: String, required: true, index: true },
    answers: { type: mongoose.Schema.Types.Mixed, required: true },
    durationSeconds: { type: Number, default: 0 },
    submittedAt: { type: String, required: true, index: true },
  },
  { versionKey: false }
);

ResponseSchema.index({ surveyId: 1, submittedAt: -1 });

const AdminSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const SurveyModel = mongoose.models.Survey || mongoose.model('Survey', SurveySchema);
const ResponseModel =
  mongoose.models.SurveyResponse || mongoose.model('SurveyResponse', ResponseSchema);
const AdminSettingModel =
  mongoose.models.AdminSetting || mongoose.model('AdminSetting', AdminSettingSchema);

// ---------------------------------------------------------------------------
// Local File Fallback Schema (Zero-Overhead Preview Store — No Dummy Data)
// ---------------------------------------------------------------------------

interface LocalDatabase {
  adminPasswordHash: string | null;
  surveys: Survey[];
  responses: SurveyResponseRecord[];
}

function resolveDataDir(): string {
  const custom = process.env.DATA_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.resolve(process.cwd(), 'data');
}

function ensureConfinedDbPath(): { dataDir: string; dbFile: string } {
  const dataDir = resolveDataDir();
  const dbFile = path.resolve(dataDir, 'survey-db.json');
  if (!dbFile.startsWith(dataDir + path.sep)) {
    throw new Error('Veri dosyası yolu izin verilen dizin dışında.');
  }
  return { dataDir, dbFile };
}

class SurveyStore {
  private mode: 'mongodb' | 'file' = 'file';
  private localDb: LocalDatabase = { adminPasswordHash: null, surveys: [], responses: [] };
  private cache = new Map<string, { value: unknown; expiresAt: number }>();
  private writeLock: Promise<void> = Promise.resolve();

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached(key: string, value: unknown, ttlMs = 15000): void {
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  private invalidateCache(prefix?: string): void {
    if (!prefix) {
      this.cache.clear();
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  async init(): Promise<void> {
    const mongoUri = process.env.MONGODB_URI?.trim();
    if (mongoUri) {
      const maxAttempts = 10;
      let lastError: unknown = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          await mongoose.connect(mongoUri, {
            maxPoolSize: 10,
            minPoolSize: 1,
            serverSelectionTimeoutMS: 5000,
            socketTimeoutMS: 30000,
          });
          this.mode = 'mongodb';
          console.log('[AnketMetrik] MongoDB bağlantısı aktif.');
          return;
        } catch (err) {
          lastError = err;
          const waitMs = Math.min(5000, attempt * 1000);
          console.warn(
            `[AnketMetrik] MongoDB bağlantısı bekleniyor (${attempt}/${maxAttempts}), ${waitMs}ms sonra tekrar denenecek...`
          );
          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, waitMs));
          }
        }
      }

      // Never silently fall back to an empty local store when MONGODB_URI is configured
      throw new Error(
        `MongoDB bağlantısı ${maxAttempts} denemede kurulamadı. Veri kaybını önlemek için başlatma durduruldu: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`
      );
    }

    this.mode = 'file';
    const { dataDir, dbFile } = ensureConfinedDbPath();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(dbFile)) {
      try {
        const raw = fs.readFileSync(dbFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
        this.localDb = {
          adminPasswordHash:
            typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
          surveys: Array.isArray(parsed.surveys)
            ? parsed.surveys.map((s) => ({ ...s, isFeatured: Boolean(s.isFeatured) }))
            : [],
          responses: Array.isArray(parsed.responses) ? parsed.responses : [],
        };
      } catch (err) {
        // Backup corrupted file instead of overwriting user data silently
        const backupPath = `${dbFile}.corrupt-${Date.now()}`;
        try {
          fs.copyFileSync(dbFile, backupPath);
        } catch {
          // Ignore backup error
        }
        console.error('[AnketMetrik] Yerel veritabanı okunamadı, yedek oluşturuldu:', err);
        this.localDb = { adminPasswordHash: null, surveys: [], responses: [] };
        await this.persistLocalDb();
      }
    } else {
      this.localDb = { adminPasswordHash: null, surveys: [], responses: [] };
      await this.persistLocalDb();
    }
    console.log(`[AnketMetrik] Yerel kalıcı depolama aktif: ${dbFile}`);
  }

  async close(): Promise<void> {
    await this.writeLock;
    if (this.mode === 'mongodb' && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }

  getStorageMode(): 'mongodb' | 'file' {
    return this.mode;
  }

  private async persistLocalDb(): Promise<void> {
    if (this.mode !== 'file') return;
    const { dbFile } = ensureConfinedDbPath();
    const tmpPath = `${dbFile}.tmp`;
    const serialized = JSON.stringify(this.localDb, null, 2);

    this.writeLock = this.writeLock.then(async () => {
      await fs.promises.writeFile(tmpPath, serialized, 'utf8');
      await fs.promises.rename(tmpPath, dbFile);
    });
    return this.writeLock;
  }

  // ---- Admin Password Hash Persistence ----

  async getAdminPasswordHash(): Promise<string | null> {
    if (this.mode === 'mongodb') {
      const doc = (await AdminSettingModel.findOne({ key: 'admin_password_hash' }).lean()) as {
        value?: string;
      } | null;
      return doc?.value ?? null;
    }
    return this.localDb.adminPasswordHash;
  }

  async setAdminPasswordHashIfUnset(hash: string): Promise<boolean> {
    if (this.mode === 'mongodb') {
      try {
        const res = await AdminSettingModel.updateOne(
          { key: 'admin_password_hash' },
          {
            $setOnInsert: {
              key: 'admin_password_hash',
              value: hash,
              updatedAt: new Date().toISOString(),
            },
          },
          { upsert: true }
        );
        return res.upsertedCount > 0;
      } catch {
        return false;
      }
    }
    if (this.localDb.adminPasswordHash) return false;
    this.localDb.adminPasswordHash = hash;
    await this.persistLocalDb();
    return true;
  }

  // ---- Surveys ----

  isSurveyExpired(survey: Survey): boolean {
    if (survey.isPermanent || !survey.expiresAt) return false;
    return new Date(survey.expiresAt).getTime() < Date.now();
  }

  // Public homepage lists ONLY active, non-expired surveys marked as featured (isFeatured: true)
  async listPublicSurveys(): Promise<Survey[]> {
    const cached = this.getCached<Survey[]>('public:surveys');
    if (cached) return cached;

    let surveys: Survey[];
    let countsMap = new Map<string, number>();

    if (this.mode === 'mongodb') {
      const docs = (await SurveyModel.find({ isActive: true, isFeatured: true })
        .sort({ createdAt: -1 })
        .lean()) as unknown as Survey[];
      surveys = docs.filter((s) => !this.isSurveyExpired(s));

      const agg = (await ResponseModel.aggregate([
        { $group: { _id: '$surveyId', count: { $sum: 1 } } },
      ])) as Array<{ _id: string; count: number }>;
      countsMap = new Map(agg.map((item) => [item._id, item.count]));
    } else {
      surveys = this.localDb.surveys
        .filter((s) => s.isActive && s.isFeatured && !this.isSurveyExpired(s))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      for (const r of this.localDb.responses) {
        countsMap.set(r.surveyId, (countsMap.get(r.surveyId) ?? 0) + 1);
      }
    }

    const enriched = surveys.map((s) => ({
      ...s,
      responseCount: countsMap.get(s.id) ?? 0,
    }));
    this.setCached('public:surveys', enriched, 10000);
    return enriched;
  }

  async listAllSurveysAdmin(): Promise<Survey[]> {
    let surveys: Survey[];
    let countsMap = new Map<string, number>();

    if (this.mode === 'mongodb') {
      surveys = (await SurveyModel.find({}).sort({ createdAt: -1 }).lean()) as unknown as Survey[];
      const agg = (await ResponseModel.aggregate([
        { $group: { _id: '$surveyId', count: { $sum: 1 } } },
      ])) as Array<{ _id: string; count: number }>;
      countsMap = new Map(agg.map((item) => [item._id, item.count]));
    } else {
      surveys = [...this.localDb.surveys].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const r of this.localDb.responses) {
        countsMap.set(r.surveyId, (countsMap.get(r.surveyId) ?? 0) + 1);
      }
    }

    return surveys.map((s) => ({
      ...s,
      isFeatured: Boolean(s.isFeatured),
      responseCount: countsMap.get(s.id) ?? 0,
    }));
  }

  async getSurveyById(id: string): Promise<Survey | null> {
    const cacheKey = `survey:${id}`;
    const cached = this.getCached<Survey>(cacheKey);
    if (cached) return cached;

    let survey: Survey | null = null;
    if (this.mode === 'mongodb') {
      const doc = (await SurveyModel.findOne({ id }).lean()) as unknown as Survey | null;
      if (doc) {
        const count = await ResponseModel.countDocuments({ surveyId: id });
        survey = { ...doc, isFeatured: Boolean(doc.isFeatured), responseCount: count };
      }
    } else {
      const found = this.localDb.surveys.find((s) => s.id === id);
      if (found) {
        const count = this.localDb.responses.filter((r) => r.surveyId === id).length;
        survey = { ...found, isFeatured: Boolean(found.isFeatured), responseCount: count };
      }
    }

    if (survey) {
      this.setCached(cacheKey, survey, 10000);
    }
    return survey;
  }

  async createSurvey(input: ValidatedSurveyInput): Promise<Survey> {
    const now = new Date().toISOString();
    const id = `srv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const survey: Survey = {
      id,
      title: input.title,
      description: input.description,
      isPermanent: input.isPermanent,
      expiresAt: input.expiresAt,
      collectDemographics: input.collectDemographics,
      isActive: input.isActive,
      isFeatured: input.isFeatured,
      questions: input.questions as SurveyQuestion[],
      createdAt: now,
      updatedAt: now,
      responseCount: 0,
    };

    if (this.mode === 'mongodb') {
      await SurveyModel.create(survey);
    } else {
      this.localDb.surveys.unshift(survey);
      await this.persistLocalDb();
    }

    this.invalidateCache();
    return survey;
  }

  async updateSurvey(id: string, input: ValidatedSurveyInput): Promise<Survey | null> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const updated = (await SurveyModel.findOneAndUpdate(
        { id },
        {
          $set: {
            title: input.title,
            description: input.description,
            isPermanent: input.isPermanent,
            expiresAt: input.expiresAt,
            collectDemographics: input.collectDemographics,
            isActive: input.isActive,
            isFeatured: input.isFeatured,
            questions: input.questions,
            updatedAt: now,
          },
        },
        { new: true }
      ).lean()) as unknown as Survey | null;

      if (!updated) return null;
      this.invalidateCache();
      const count = await ResponseModel.countDocuments({ surveyId: id });
      return { ...updated, isFeatured: Boolean(updated.isFeatured), responseCount: count };
    }

    const idx = this.localDb.surveys.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const prev = this.localDb.surveys[idx];
    const updated: Survey = {
      ...prev,
      title: input.title,
      description: input.description,
      isPermanent: input.isPermanent,
      expiresAt: input.expiresAt,
      collectDemographics: input.collectDemographics,
      isActive: input.isActive,
      isFeatured: input.isFeatured,
      questions: input.questions,
      updatedAt: now,
    };
    this.localDb.surveys[idx] = updated;
    await this.persistLocalDb();
    this.invalidateCache();
    const count = this.localDb.responses.filter((r) => r.surveyId === id).length;
    return { ...updated, responseCount: count };
  }

  async deleteSurvey(id: string): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const res = await SurveyModel.deleteOne({ id });
      if (res.deletedCount === 0) return false;
      await ResponseModel.deleteMany({ surveyId: id });
      this.invalidateCache();
      return true;
    }

    const prevLen = this.localDb.surveys.length;
    this.localDb.surveys = this.localDb.surveys.filter((s) => s.id !== id);
    if (this.localDb.surveys.length === prevLen) return false;
    this.localDb.responses = this.localDb.responses.filter((r) => r.surveyId !== id);
    await this.persistLocalDb();
    this.invalidateCache();
    return true;
  }

  // ---- Responses ----

  async addResponse(
    surveyId: string,
    sessionId: string,
    answers: Record<string, AnswerValue>,
    durationSeconds: number
  ): Promise<SurveyResponseRecord> {
    const record: SurveyResponseRecord = {
      id: `resp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      surveyId,
      sessionId,
      answers,
      durationSeconds: Math.max(0, Math.min(86400, Math.round(durationSeconds))),
      submittedAt: new Date().toISOString(),
    };

    if (this.mode === 'mongodb') {
      await ResponseModel.create(record);
    } else {
      this.localDb.responses.unshift(record);
      await this.persistLocalDb();
    }

    this.invalidateCache();
    return record;
  }

  async getResponsesForSurvey(surveyId: string): Promise<SurveyResponseRecord[]> {
    if (this.mode === 'mongodb') {
      return (await ResponseModel.find({ surveyId })
        .sort({ submittedAt: -1 })
        .lean()) as unknown as SurveyResponseRecord[];
    }
    return this.localDb.responses
      .filter((r) => r.surveyId === surveyId)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }
}

export const surveyStore = new SurveyStore();
