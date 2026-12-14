import type { AnswerValue, Survey, SurveyDraft } from '../types/survey';

const DRAFT_PREFIX = 'anketmetrik_draft_v1_';

export function isValueAnswered(val: AnswerValue | undefined): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

export function calculateProgress(
  survey: Pick<Survey, 'questions'>,
  answers: Record<string, AnswerValue>
): {
  answeredCount: number;
  totalCount: number;
  completedPercent: number;
  remainingPercent: number;
} {
  const totalCount = survey.questions.length;
  if (totalCount === 0) {
    return { answeredCount: 0, totalCount: 0, completedPercent: 100, remainingPercent: 0 };
  }
  let answeredCount = 0;
  for (const q of survey.questions) {
    if (isValueAnswered(answers[q.id])) {
      answeredCount += 1;
    }
  }
  const completedPercent = Math.round((answeredCount / totalCount) * 100);
  const remainingPercent = Math.max(0, 100 - completedPercent);
  return { answeredCount, totalCount, completedPercent, remainingPercent };
}

export function createSessionId(): string {
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function loadSurveyDraft(surveyId: string): SurveyDraft | null {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_PREFIX}${surveyId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SurveyDraft>;
    if (!parsed || typeof parsed !== 'object' || parsed.surveyId !== surveyId) return null;
    return {
      surveyId,
      sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : createSessionId(),
      answers:
        parsed.answers && typeof parsed.answers === 'object'
          ? (parsed.answers as Record<string, AnswerValue>)
          : {},
      currentIndex: typeof parsed.currentIndex === 'number' ? Math.max(0, parsed.currentIndex) : 0,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveSurveyDraft(draft: SurveyDraft): void {
  try {
    window.localStorage.setItem(`${DRAFT_PREFIX}${draft.surveyId}`, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function clearSurveyDraft(surveyId: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${surveyId}`);
  } catch {
    // Ignore
  }
}

export function listAllSavedDrafts(): Record<string, SurveyDraft> {
  const result: Record<string, SurveyDraft> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DRAFT_PREFIX)) continue;
      const surveyId = key.slice(DRAFT_PREFIX.length);
      const draft = loadSurveyDraft(surveyId);
      if (draft && Object.keys(draft.answers).some((k) => isValueAnswered(draft.answers[k]))) {
        result[surveyId] = draft;
      }
    }
  } catch {
    // Ignore
  }
  return result;
}
