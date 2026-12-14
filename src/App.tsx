import { useCallback, useEffect, useState } from 'react';
import type { Survey, SurveyDraft } from './types/survey';
import { api, type AuthStatus } from './lib/api';
import { listAllSavedDrafts } from './lib/drafts';
import { PublicBentoDirectory } from './components/PublicBentoDirectory';
import { SurveyRunner } from './components/SurveyRunner';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AdminDashboard } from './components/AdminDashboard';

function isAdminPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '');
  return normalized === '/admin' || normalized.startsWith('/admin/');
}

function extractDirectSurveyId(pathname: string, search: string): string | null {
  const slugMatch = pathname.match(/^\/s\/([a-zA-Z0-9_-]{3,80})\/?$/);
  if (slugMatch?.[1]) {
    return decodeURIComponent(slugMatch[1]);
  }
  const params = new URLSearchParams(search);
  const queryId = params.get('survey');
  if (queryId && /^[a-zA-Z0-9_-]{3,80}$/.test(queryId)) {
    return queryId;
  }
  return null;
}

export default function App() {
  const [inAdminRoute, setInAdminRoute] = useState<boolean>(() =>
    isAdminPath(window.location.pathname)
  );
  const [publicSurveys, setPublicSurveys] = useState<Survey[]>([]);
  const [surveysLoading, setSurveysLoading] = useState(true);
  const [surveysError, setSurveysError] = useState<string | null>(null);

  const [activeSurvey, setActiveSurvey] = useState<Survey | null>(null);
  const [directLinkLoading, setDirectLinkLoading] = useState<boolean>(() =>
    Boolean(
      !isAdminPath(window.location.pathname) &&
        extractDirectSurveyId(window.location.pathname, window.location.search)
    )
  );
  const [directLinkError, setDirectLinkError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, SurveyDraft>>(() => listAllSavedDrafts());

  // Admin session token held strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    needsSetup: false,
    storage: 'sqlite',
  });

  const refreshDrafts = useCallback(() => {
    setDrafts(listAllSavedDrafts());
  }, []);

  const fetchPublicSurveys = useCallback(async () => {
    setSurveysLoading(true);
    setSurveysError(null);
    try {
      const list = await api.listPublicSurveys();
      setPublicSurveys(list);
      return list;
    } catch (err) {
      setSurveysError(err instanceof Error ? err.message : 'Anketler alınamadı.');
      return [];
    } finally {
      setSurveysLoading(false);
    }
  }, []);

  const openSurveyById = useCallback(async (surveyId: string) => {
    setDirectLinkLoading(true);
    setDirectLinkError(null);
    try {
      const single = await api.getPublicSurvey(surveyId);
      setActiveSurvey(single);
    } catch (err) {
      setActiveSurvey(null);
      setDirectLinkError(
        err instanceof Error ? err.message : 'Bu anket bulunamadı veya artık aktif değil.'
      );
    } finally {
      setDirectLinkLoading(false);
    }
  }, []);

  const refreshAuthStatus = useCallback(async (token: string | null) => {
    try {
      const status = await api.getAuthStatus(token);
      setAuthStatus(status);
      if (!status.authenticated && token) {
        setAdminToken(null);
      }
    } catch {
      // Ignore transient status check errors
    }
  }, []);

  // Sync browser back/forward navigation with /admin and /s/<id>
  useEffect(() => {
    const onPopState = () => {
      const nextAdmin = isAdminPath(window.location.pathname);
      setInAdminRoute(nextAdmin);
      if (nextAdmin) {
        setActiveSurvey(null);
        setDirectLinkError(null);
        refreshAuthStatus(adminToken);
        return;
      }

      const directId = extractDirectSurveyId(window.location.pathname, window.location.search);
      if (directId) {
        void openSurveyById(directId);
      } else {
        setActiveSurvey(null);
        setDirectLinkError(null);
        refreshDrafts();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [adminToken, refreshAuthStatus, openSurveyById, refreshDrafts]);

  // Initial load + handle direct shared survey link (/s/<id> or ?survey=<id>)
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (isAdminPath(window.location.pathname)) {
        await refreshAuthStatus(null);
        if (active) {
          setSurveysLoading(false);
          setDirectLinkLoading(false);
        }
        return;
      }

      const directId = extractDirectSurveyId(window.location.pathname, window.location.search);
      if (directId) {
        await openSurveyById(directId);
        if (active) {
          void fetchPublicSurveys();
        }
        return;
      }

      await fetchPublicSurveys();
    };
    void init();
    return () => {
      active = false;
    };
  }, [fetchPublicSurveys, refreshAuthStatus, openSurveyById]);

  const handleStartSurvey = (survey: Survey) => {
    setDirectLinkError(null);
    setActiveSurvey(survey);
    window.history.pushState({}, '', `/s/${encodeURIComponent(survey.id)}`);
  };

  const handleExitRunner = () => {
    refreshDrafts();
    setActiveSurvey(null);
    setDirectLinkError(null);
    window.history.pushState({}, '', '/');
  };

  const handleSurveySubmitted = () => {
    refreshDrafts();
    void fetchPublicSurveys();
  };

  const handleAdminAuthenticated = (token: string) => {
    setAdminToken(token);
    setAuthStatus((prev) => ({ ...prev, authenticated: true, needsSetup: false }));
  };

  const handleLeaveAdmin = async (shouldLogout: boolean) => {
    if (shouldLogout) {
      await api.logoutAdmin(adminToken);
      setAdminToken(null);
      setAuthStatus((prev) => ({ ...prev, authenticated: false }));
    }
    window.history.pushState({}, '', '/');
    setInAdminRoute(false);
    setActiveSurvey(null);
    setDirectLinkError(null);
    void fetchPublicSurveys();
  };

  const hasFeaturedSurveys = publicSurveys.some((s) => s.isFeatured);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#111827]">
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {inAdminRoute ? (
          adminToken ? (
            <AdminDashboard
              token={adminToken}
              storageMode={authStatus.storage}
              onLogout={() => handleLeaveAdmin(true)}
              onSurveysChanged={fetchPublicSurveys}
            />
          ) : (
            <AdminAuthGate
              needsSetup={authStatus.needsSetup}
              onAuthenticated={handleAdminAuthenticated}
              onBack={() => handleLeaveAdmin(false)}
            />
          )
        ) : directLinkLoading ? (
          <div className="max-w-3xl mx-auto bg-white border border-[#E2E5EB] rounded-xl p-8 animate-pulse space-y-4">
            <div className="h-5 w-40 bg-[#EAECEF] rounded" />
            <div className="h-8 w-3/4 bg-[#EAECEF] rounded" />
            <div className="h-32 w-full bg-[#F3F4F6] rounded-lg" />
          </div>
        ) : directLinkError ? (
          <div className="max-w-xl mx-auto bg-white border border-[#E2E5EB] rounded-xl p-8 text-center">
            <p className="text-base font-semibold text-[#111827]">Ankete ulaşılamadı</p>
            <p className="mt-2 text-sm text-[#4B5563]">{directLinkError}</p>
            <button
              type="button"
              onClick={handleExitRunner}
              className="mt-6 px-5 py-2.5 text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors cursor-pointer"
            >
              Anasayfaya Dön
            </button>
          </div>
        ) : activeSurvey ? (
          <SurveyRunner
            key={activeSurvey.id}
            survey={activeSurvey}
            onExit={handleExitRunner}
            onSubmitted={handleSurveySubmitted}
          />
        ) : (
          <div className="space-y-8">
            <div className="flex items-center justify-between">
              <span
                className="text-lg font-bold tracking-tight text-[#111827]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                AnketMetrik
              </span>
            </div>

            <PublicBentoDirectory
              surveys={publicSurveys}
              drafts={drafts}
              loading={surveysLoading}
              error={surveysError}
              onStartSurvey={handleStartSurvey}
              onRetry={fetchPublicSurveys}
            />

            {!surveysLoading && !surveysError && !hasFeaturedSurveys && (
              <div className="bg-white border border-[#E2E5EB] rounded-xl p-10 sm:p-12 text-center max-w-2xl mx-auto">
                <p className="text-base font-semibold text-[#111827]">
                  Şu anda yayında öne çıkan bir anket bulunmuyor
                </p>
                <p className="mt-2 text-sm text-[#4B5563]">
                  Yeni bir anket paylaşıldığında veya size özel bir anket bağlantısı gönderildiğinde
                  katılım sağlayabilirsiniz.
                </p>
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-[#E2E5EB] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7280]">
          <span>© {new Date().getFullYear()} AnketMetrik</span>
          <span>Kurumsal Anket ve Raporlama Sistemi</span>
        </div>
      </footer>
    </div>
  );
}
