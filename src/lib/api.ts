import type { AnswerValue, Survey, SurveyAnalytics } from '../types/survey';

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  storage: 'sqlite';
}

export interface SurveyInputPayload {
  title: string;
  description: string;
  isPermanent: boolean;
  expiresAt: string | null;
  collectDemographics: boolean;
  isActive: boolean;
  isFeatured: boolean;
  showQuestionMap: boolean;
  completionMessage: string;
  questions: Survey['questions'];
}

async function safeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new Error('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
  }
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `İşlem tamamlanamadı (${res.status}).`;
    throw new Error(message);
  }
  return data as T;
}

function authHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export const api = {
  async getAuthStatus(token: string | null): Promise<AuthStatus> {
    const res = await safeFetch('/api/auth/status', {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return parseJsonSafe<AuthStatus>(res);
  },

  async setupAdmin(password: string): Promise<{ token: string; expiresAt: number }> {
    const res = await safeFetch('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return parseJsonSafe<{ token: string; expiresAt: number }>(res);
  },

  async loginAdmin(password: string): Promise<{ token: string; expiresAt: number }> {
    const res = await safeFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return parseJsonSafe<{ token: string; expiresAt: number }>(res);
  },

  async logoutAdmin(token: string | null): Promise<void> {
    if (!token) return;
    await safeFetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  },

  async listPublicSurveys(): Promise<Survey[]> {
    const res = await safeFetch('/api/surveys');
    const data = await parseJsonSafe<{ surveys: Survey[] }>(res);
    return data.surveys;
  },

  async getPublicSurvey(id: string): Promise<Survey> {
    const res = await safeFetch(`/api/surveys/${encodeURIComponent(id)}`);
    const data = await parseJsonSafe<{ survey: Survey }>(res);
    return data.survey;
  },

  async submitResponse(
    surveyId: string,
    payload: {
      sessionId: string;
      answers: Record<string, AnswerValue>;
      durationSeconds: number;
      timezone?: string;
    }
  ): Promise<{ ok: boolean; responseId: string; submittedAt: string }> {
    const res = await safeFetch(`/api/surveys/${encodeURIComponent(surveyId)}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonSafe<{ ok: boolean; responseId: string; submittedAt: string }>(res);
  },

  async listAdminSurveys(token: string): Promise<Survey[]> {
    const res = await safeFetch('/api/admin/surveys', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await parseJsonSafe<{ surveys: Survey[] }>(res);
    return data.surveys;
  },

  async createSurvey(token: string, payload: SurveyInputPayload): Promise<Survey> {
    const res = await safeFetch('/api/admin/surveys', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe<{ survey: Survey }>(res);
    return data.survey;
  },

  async updateSurvey(token: string, id: string, payload: SurveyInputPayload): Promise<Survey> {
    const res = await safeFetch(`/api/admin/surveys/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    });
    const data = await parseJsonSafe<{ survey: Survey }>(res);
    return data.survey;
  },

  async deleteSurvey(token: string, id: string): Promise<void> {
    const res = await safeFetch(`/api/admin/surveys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await parseJsonSafe<{ ok: boolean }>(res);
  },

  async getSurveyAnalytics(token: string, id: string): Promise<SurveyAnalytics> {
    const res = await safeFetch(`/api/admin/surveys/${encodeURIComponent(id)}/analytics`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await parseJsonSafe<{ analytics: SurveyAnalytics }>(res);
    return data.analytics;
  },

  async downloadSurveyExcel(token: string, id: string, fileSlug: string): Promise<void> {
    const res = await safeFetch(`/api/admin/surveys/${encodeURIComponent(id)}/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(
        typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : 'Excel dışa aktarma sırasında hata oluştu.'
      );
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `anket-rapor-${fileSlug}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
