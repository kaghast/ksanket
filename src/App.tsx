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

export default function App() {
  const [inAdminRoute, setInAdminRoute] = useState<boolean>(() =>
    isAdminPath(window.location.pathname)
  );
  const [publicSurveys, setPublicSurveys] = useState<Survey[]>([]);
  const [surveysLoading, setSurveysLoading] = useState(true);
  const [surveysError, setSurveysError] = useState<string | null>(null);

  const [activeSurvey, setActiveSurvey] = useState<Survey | null>(null);
  const [drafts, setDrafts] = useState<Record<string, SurveyDraft>>(() => listAllSavedDrafts());

  // Admin session token held strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    needsSetup: false,
    storage: 'file',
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

  // Sync browser back/forward navigation with /admin slug
  useEffect(() => {
    const onPopState = () => {
      const nextAdmin = isAdminPath(window.location.pathname);
      setInAdminRoute(nextAdmin);
      if (nextAdmin) {
        setActiveSurvey(null);
        refreshAuthStatus(adminToken);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [adminToken, refreshAuthStatus]);

  // Initial load + handle direct shared survey link (?survey=<id>) on non-admin routes
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (isAdminPath(window.location.pathname)) {
        await refreshAuthStatus(null);
        if (active) setSurveysLoading(false);
        return;
      }

      const list = await fetchPublicSurveys();
      if (!active) return;

      const params = new URLSearchParams(window.location.search);
      const linkedSurveyId = params.get('survey');
      if (linkedSurveyId) {
        const match = list.find((s) => s.id === linkedSurveyId);
        if (match) {
          setActiveSurvey(match);
        } else {
          try {
            const single = await api.getPublicSurvey(linkedSurveyId);
            if (active) {
              setActiveSurvey(single);
            }
          } catch {
            // Invalid or expired direct link — remain on homepage
          }
        }
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [fetchPublicSurveys, refreshAuthStatus]);

  const handleStartSurvey = (survey: Survey) => {
    setActiveSurvey(survey);
    const url = new URL(window.location.href);
    url.searchParams.set('survey', survey.id);
    window.history.replaceState({}, '', url.toString());
  };

  const handleExitRunner = () => {
    refreshDrafts();
    setActiveSurvey(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('survey');
    window.history.replaceState({}, '', url.toString());
  };

  const handleSurveySubmitted = () => {
    refreshDrafts();
    fetchPublicSurveys();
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
    fetchPublicSurveys();
  };

  const hasFeaturedSurveys = publicSurveys.some((s) => s.isFeatured);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#111827]">
      {/* Main Content Container — No Header Menu, No Admin Buttons on Homepage */}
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
