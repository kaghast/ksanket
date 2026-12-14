import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AnswerValue,
  ParticipantMeta,
  Survey,
  SurveyQuestion,
  SurveyResponseRecord,
} from '../src/types/survey.ts';
import type { ValidatedSurveyInput } from './security.ts';

interface SurveyRow {
  id: string;
  title: string;
  description: string;
  is_permanent: number;
  expires_at: string | null;
  collect_demographics: number;
  is_active: number;
  is_featured: number;
  show_question_map: number;
  completion_message: string;
  questions_json: string;
  created_at: string;
  updated_at: string;
  response_count?: number;
}

interface ResponseRow {
  id: string;
  survey_id: string;
  session_id: string;
  answers_json: string;
  meta_json: string;
  duration_seconds: number;
  submitted_at: string;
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
  const dbFile = path.resolve(dataDir, 'anketmetrik.db');
  if (!dbFile.startsWith(dataDir + path.sep)) {
    throw new Error('SQLite veritabanı yolu izin verilen dizin dışında.');
  }
  return { dataDir, dbFile };
}

function mapSurveyRow(row: SurveyRow): Survey {
  let questions: SurveyQuestion[] = [];
  try {
    const parsed = JSON.parse(row.questions_json);
    if (Array.isArray(parsed)) questions = parsed as SurveyQuestion[];
  } catch {
    questions = [];
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    isPermanent: Boolean(row.is_permanent),
    expiresAt: row.expires_at ?? null,
    collectDemographics: Boolean(row.collect_demographics),
    isActive: Boolean(row.is_active),
    isFeatured: Boolean(row.is_featured),
    showQuestionMap: Boolean(row.show_question_map),
    completionMessage: typeof row.completion_message === 'string' ? row.completion_message : '',
    questions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    responseCount: typeof row.response_count === 'number' ? row.response_count : 0,
  };
}

function mapResponseRow(row: ResponseRow): SurveyResponseRecord {
  let answers: Record<string, AnswerValue> = {};
  try {
    const parsed = JSON.parse(row.answers_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      answers = parsed as Record<string, AnswerValue>;
    }
  } catch {
    answers = {};
  }

  let meta: ParticipantMeta | undefined;
  try {
    if (row.meta_json) {
      const parsedMeta = JSON.parse(row.meta_json);
      if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
        meta = parsedMeta as ParticipantMeta;
      }
    }
  } catch {
    meta = undefined;
  }

  return {
    id: row.id,
    surveyId: row.survey_id,
    sessionId: row.session_id,
    answers,
    durationSeconds: row.duration_seconds ?? 0,
    submittedAt: row.submitted_at,
    meta,
  };
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

class SurveyStore {
  private db: DatabaseSync | null = null;
  private cache = new Map<string, { value: unknown; expiresAt: number }>();

  private requireDb(): DatabaseSync {
    if (!this.db) {
      throw new Error('SQLite veritabanı henüz başlatılmadı.');
    }
    return this.db;
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached(key: string, value: unknown, ttlMs = 10000): void {
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  private invalidateCache(): void {
    this.cache.clear();
  }

  async init(): Promise<void> {
    const { dataDir, dbFile } = ensureConfinedDbPath();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const db = new DatabaseSync(dbFile);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS admin_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS surveys (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_permanent INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT,
        collect_demographics INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        is_featured INTEGER NOT NULL DEFAULT 0,
        show_question_map INTEGER NOT NULL DEFAULT 0,
        completion_message TEXT NOT NULL DEFAULT '',
        questions_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS responses (
        id TEXT PRIMARY KEY,
        survey_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        answers_json TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        submitted_at TEXT NOT NULL,
        FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_surveys_public
        ON surveys (is_active, is_featured, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_responses_survey_time
        ON responses (survey_id, submitted_at DESC);
    `);

    // Safe non-destructive schema migrations for existing SQLite databases on Coolify
    ensureColumn(db, 'surveys', 'show_question_map', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(db, 'surveys', 'completion_message', "TEXT NOT NULL DEFAULT ''");
    ensureColumn(db, 'responses', 'meta_json', "TEXT NOT NULL DEFAULT '{}'");

    this.db = db;
    console.log(`[AnketMetrik] SQLite veritabanı hazır: ${dbFile}`);
  }

  async close(): Promise<void> {
    if (this.db) {
      try {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore checkpoint error on shutdown
      }
      this.db.close();
      this.db = null;
    }
  }

  getStorageMode(): 'sqlite' {
    return 'sqlite';
  }

  // ---- Admin Password Hash Persistence ----

  async getAdminPasswordHash(): Promise<string | null> {
    const db = this.requireDb();
    const row = db
      .prepare('SELECT value FROM admin_settings WHERE key = ?')
      .get('admin_password_hash') as { value?: string } | undefined;
    return typeof row?.value === 'string' ? row.value : null;
  }

  async setAdminPasswordHashIfUnset(hash: string): Promise<boolean> {
    const db = this.requireDb();
    const result = db
      .prepare(
        'INSERT OR IGNORE INTO admin_settings (key, value, updated_at) VALUES (?, ?, ?)'
      )
      .run('admin_password_hash', hash, new Date().toISOString());
    return Number(result.changes) > 0;
  }

  // ---- Surveys ----

  isSurveyExpired(survey: Survey): boolean {
    if (survey.isPermanent || !survey.expiresAt) return false;
    return new Date(survey.expiresAt).getTime() < Date.now();
  }

  async listPublicSurveys(): Promise<Survey[]> {
    const cached = this.getCached<Survey[]>('public:surveys');
    if (cached) return cached;

    const db = this.requireDb();
    const rows = db
      .prepare(
        `
        SELECT s.*,
               (SELECT COUNT(*) FROM responses r WHERE r.survey_id = s.id) AS response_count
        FROM surveys s
        WHERE s.is_active = 1 AND s.is_featured = 1
        ORDER BY s.created_at DESC
        `
      )
      .all() as unknown as SurveyRow[];

    const surveys = rows.map(mapSurveyRow).filter((s) => !this.isSurveyExpired(s));
    this.setCached('public:surveys', surveys, 8000);
    return surveys;
  }

  async listAllSurveysAdmin(): Promise<Survey[]> {
    const db = this.requireDb();
    const rows = db
      .prepare(
        `
        SELECT s.*,
               (SELECT COUNT(*) FROM responses r WHERE r.survey_id = s.id) AS response_count
        FROM surveys s
        ORDER BY s.created_at DESC
        `
      )
      .all() as unknown as SurveyRow[];

    return rows.map(mapSurveyRow);
  }

  async getSurveyById(id: string): Promise<Survey | null> {
    const cacheKey = `survey:${id}`;
    const cached = this.getCached<Survey>(cacheKey);
    if (cached) return cached;

    const db = this.requireDb();
    const row = db
      .prepare(
        `
        SELECT s.*,
               (SELECT COUNT(*) FROM responses r WHERE r.survey_id = s.id) AS response_count
        FROM surveys s
        WHERE s.id = ?
        `
      )
      .get(id) as unknown as SurveyRow | undefined;

    if (!row) return null;
    const survey = mapSurveyRow(row);
    this.setCached(cacheKey, survey, 8000);
    return survey;
  }

  async createSurvey(input: ValidatedSurveyInput): Promise<Survey> {
    const db = this.requireDb();
    const now = new Date().toISOString();
    const id = `srv_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    db.prepare(
      `
      INSERT INTO surveys (
        id, title, description, is_permanent, expires_at,
        collect_demographics, is_active, is_featured,
        show_question_map, completion_message,
        questions_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      id,
      input.title,
      input.description,
      input.isPermanent ? 1 : 0,
      input.expiresAt,
      input.collectDemographics ? 1 : 0,
      input.isActive ? 1 : 0,
      input.isFeatured ? 1 : 0,
      input.showQuestionMap ? 1 : 0,
      input.completionMessage,
      JSON.stringify(input.questions),
      now,
      now
    );

    this.invalidateCache();
    return {
      id,
      title: input.title,
      description: input.description,
      isPermanent: input.isPermanent,
      expiresAt: input.expiresAt,
      collectDemographics: input.collectDemographics,
      isActive: input.isActive,
      isFeatured: input.isFeatured,
      showQuestionMap: input.showQuestionMap,
      completionMessage: input.completionMessage,
      questions: input.questions as SurveyQuestion[],
      createdAt: now,
      updatedAt: now,
      responseCount: 0,
    };
  }

  async updateSurvey(id: string, input: ValidatedSurveyInput): Promise<Survey | null> {
    const db = this.requireDb();
    const now = new Date().toISOString();

    const result = db
      .prepare(
        `
        UPDATE surveys
        SET title = ?,
            description = ?,
            is_permanent = ?,
            expires_at = ?,
            collect_demographics = ?,
            is_active = ?,
            is_featured = ?,
            show_question_map = ?,
            completion_message = ?,
            questions_json = ?,
            updated_at = ?
        WHERE id = ?
        `
      )
      .run(
        input.title,
        input.description,
        input.isPermanent ? 1 : 0,
        input.expiresAt,
        input.collectDemographics ? 1 : 0,
        input.isActive ? 1 : 0,
        input.isFeatured ? 1 : 0,
        input.showQuestionMap ? 1 : 0,
        input.completionMessage,
        JSON.stringify(input.questions),
        now,
        id
      );

    if (Number(result.changes) === 0) return null;
    this.invalidateCache();
    return this.getSurveyById(id);
  }

  async deleteSurvey(id: string): Promise<boolean> {
    const db = this.requireDb();
    const result = db.prepare('DELETE FROM surveys WHERE id = ?').run(id);
    if (Number(result.changes) === 0) return false;
    this.invalidateCache();
    return true;
  }

  // ---- Responses ----

  async addResponse(
    surveyId: string,
    sessionId: string,
    answers: Record<string, AnswerValue>,
    durationSeconds: number,
    meta?: ParticipantMeta
  ): Promise<SurveyResponseRecord> {
    const db = this.requireDb();
    const id = `resp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const submittedAt = new Date().toISOString();
    const cleanDuration = Math.max(0, Math.min(86400, Math.round(durationSeconds)));

    db.prepare(
      `
      INSERT INTO responses (
        id, survey_id, session_id, answers_json, meta_json, duration_seconds, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      id,
      surveyId,
      sessionId,
      JSON.stringify(answers),
      JSON.stringify(meta ?? {}),
      cleanDuration,
      submittedAt
    );

    this.invalidateCache();
    return {
      id,
      surveyId,
      sessionId,
      answers,
      durationSeconds: cleanDuration,
      submittedAt,
      meta,
    };
  }

  async getResponsesForSurvey(surveyId: string): Promise<SurveyResponseRecord[]> {
    const db = this.requireDb();
    const rows = db
      .prepare(
        `
        SELECT id, survey_id, session_id, answers_json, meta_json, duration_seconds, submitted_at
        FROM responses
        WHERE survey_id = ?
        ORDER BY submitted_at DESC
        `
      )
      .all(surveyId) as unknown as ResponseRow[];

    return rows.map(mapResponseRow);
  }
}

export const surveyStore = new SurveyStore();
