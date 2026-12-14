import { useMemo } from 'react';
import { ArrowRight, Clock, RotateCcw } from 'lucide-react';
import type { Survey, SurveyDraft } from '../types/survey';
import { calculateProgress } from '../lib/drafts';

interface PublicBentoDirectoryProps {
  surveys: Survey[];
  drafts: Record<string, SurveyDraft>;
  loading: boolean;
  error: string | null;
  onStartSurvey: (survey: Survey) => void;
  onRetry: () => void;
}

function formatValidity(survey: Survey): string {
  if (survey.isPermanent || !survey.expiresAt) return 'Süresiz';
  const dt = new Date(survey.expiresAt);
  const diffDays = Math.ceil((dt.getTime() - Date.now()) / 86400000);
  if (diffDays <= 0) return 'Süresi doldu';
  if (diffDays <= 7) return `Son ${diffDays} gün`;
  return `Son tarih: ${dt.toLocaleDateString('tr-TR')}`;
}

export function PublicBentoDirectory({
  surveys,
  drafts,
  loading,
  error,
  onStartSurvey,
  onRetry,
}: PublicBentoDirectoryProps) {
  const featuredSurveys = useMemo(() => surveys.filter((s) => s.isFeatured), [surveys]);

  const activeDraftList = useMemo(() => {
    return featuredSurveys
      .filter((s) => Boolean(drafts[s.id]))
      .map((s) => ({
        survey: s,
        draft: drafts[s.id],
        progress: calculateProgress(s, drafts[s.id].answers),
      }))
      .sort((a, b) => b.draft.updatedAt - a.draft.updatedAt);
  }, [featuredSurveys, drafts]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 h-56 bg-white border border-[#E2E5EB] rounded-xl p-6 animate-pulse" />
        <div className="lg:col-span-4 h-56 bg-white border border-[#E2E5EB] rounded-xl p-6 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-[#E2E5EB] rounded-xl p-8 text-center">
        <p className="text-base font-semibold text-[#111827] mb-2">Anketler yüklenemedi</p>
        <p className="text-sm text-[#4B5563] mb-6">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2.5 text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors cursor-pointer"
        >
          Tekrar Dene
        </button>
      </div>
    );
  }

  // Hide the "Aktif Anketler" section completely when no featured active survey exists
  if (featuredSurveys.length === 0) {
    return null;
  }

  const primarySurvey = featuredSurveys[0];
  const secondarySurveys = featuredSurveys.slice(1);
  const totalQuestionsAcross = featuredSurveys.reduce((acc, s) => acc + s.questions.length, 0);

  return (
    <section aria-labelledby="active-surveys-heading" className="space-y-6">
      <div>
        <h1
          id="active-surveys-heading"
          className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827]"
        >
          Aktif Anketler
        </h1>
        <p className="mt-1.5 text-sm text-[#4B5563] max-w-2xl">
          Katılım sağlamak istediğiniz anketi seçin. Yanıtlarınız anlık kaydedilir, ara verip daha
          sonra kaldığınız yerden devam edebilirsiniz.
        </p>
      </div>

      {/* Structured 12-Column Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Primary Featured Bento Tile (8 columns) */}
        {(() => {
          const draft = drafts[primarySurvey.id];
          const progress = draft ? calculateProgress(primarySurvey, draft.answers) : null;
          return (
            <article className="lg:col-span-8 bg-white border border-[#E2E5EB] rounded-xl p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] font-mono tabular-nums">
                  <span>Öne Çıkan Anket</span>
                  <span aria-hidden="true">·</span>
                  <span>{primarySurvey.questions.length} soru</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatValidity(primarySurvey)}</span>
                  {primarySurvey.collectDemographics && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Demografik bölüm içerir</span>
                    </>
                  )}
                </div>

                <h2 className="mt-3 text-xl sm:text-2xl font-semibold text-[#111827] leading-snug">
                  {primarySurvey.title}
                </h2>

                <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-[#4B5563] max-w-2xl">
                  {primarySurvey.description || 'Bu araştırma için açıklama eklenmemiştir.'}
                </p>
              </div>

              <div className="mt-8 pt-5 border-t border-[#ECEEF2] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 text-xs text-[#6B7280] font-mono tabular-nums">
                  <span>
                    Tahmini süre: ~{Math.max(1, Math.ceil(primarySurvey.questions.length * 0.4))} dk
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{primarySurvey.responseCount ?? 0} katılımcı</span>
                </div>

                {progress ? (
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono tabular-nums text-[#B45309] font-medium">
                      %{progress.remainingPercent} kaldı
                    </span>
                    <button
                      type="button"
                      onClick={() => onStartSurvey(primarySurvey)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      Kaldığın Yerden Devam Et
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onStartSurvey(primarySurvey)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ankete Başla
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </article>
          );
        })()}

        {/* Companion Side Bento Tile (4 columns): Resume Draft OR Overview */}
        <aside className="lg:col-span-4 bg-white border border-[#E2E5EB] rounded-xl p-6 flex flex-col justify-between">
          {activeDraftList.length > 0 ? (
            <>
              <div>
                <p className="text-xs font-mono text-[#B45309] font-medium">
                  Kayıtlı Taslak Bulundu
                </p>
                <h3 className="mt-2 text-lg font-semibold text-[#111827]">
                  Kaldığınız yerden devam edin
                </h3>
                <p className="mt-1.5 text-sm text-[#4B5563] line-clamp-2">
                  {activeDraftList[0].survey.title}
                </p>

                <div className="mt-5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums mb-1.5">
                    <span className="text-[#111827] font-medium">
                      %{activeDraftList[0].progress.completedPercent} tamamlandı
                    </span>
                    <span className="text-[#6B7280]">
                      %{activeDraftList[0].progress.remainingPercent} kaldı
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#ECEEF2] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1E3A5F]"
                      style={{
                        width: `${activeDraftList[0].progress.completedPercent}%`,
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-[#6B7280] font-mono tabular-nums">
                    {activeDraftList[0].progress.answeredCount} /{' '}
                    {activeDraftList[0].progress.totalCount} soru yanıtlandı
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartSurvey(activeDraftList[0].survey)}
                className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium border border-[#1E3A5F] text-[#1E3A5F] rounded-lg hover:bg-[#1E3A5F] hover:text-white transition-colors cursor-pointer"
              >
                Taslağı Aç
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <div>
                <p className="text-xs font-mono text-[#6B7280]">Katılım Bilgisi</p>
                <h3 className="mt-2 text-lg font-semibold text-[#111827]">
                  Kesintisiz Yanıtlama
                </h3>
                <p className="mt-1.5 text-sm text-[#4B5563] leading-relaxed">
                  Sorular tek seferde yüklenir, sayfalar yenilenmez. Yanıt verirken çıksanız bile
                  kaldığınız yüzde cihazınızda saklanır.
                </p>
              </div>

              <div className="mt-6 pt-5 border-t border-[#ECEEF2] grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#6B7280]">Aktif Anket</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111827]">
                    {featuredSurveys.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#6B7280]">Toplam Soru</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111827]">
                    {totalQuestionsAcross}
                  </p>
                </div>
              </div>
            </>
          )}
        </aside>

        {/* Secondary Featured Survey Bento Tiles */}
        {secondarySurveys.map((survey, idx) => {
          const draft = drafts[survey.id];
          const progress = draft ? calculateProgress(survey, draft.answers) : null;
          const spanClass =
            secondarySurveys.length === 1
              ? 'lg:col-span-12'
              : secondarySurveys.length === 2
                ? 'lg:col-span-6'
                : idx % 3 === 0
                  ? 'lg:col-span-7'
                  : idx % 3 === 1
                    ? 'lg:col-span-5'
                    : 'lg:col-span-12';

          return (
            <article
              key={survey.id}
              className={`${spanClass} bg-white border border-[#E2E5EB] rounded-xl p-6 flex flex-col justify-between hover:border-[#C5CBD6] transition-colors`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] font-mono tabular-nums">
                  <span>{survey.questions.length} soru</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatValidity(survey)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{survey.responseCount ?? 0} yanıt</span>
                </div>

                <h3 className="mt-2.5 text-lg font-semibold text-[#111827] leading-snug">
                  {survey.title}
                </h3>

                <p className="mt-2 text-sm text-[#4B5563] line-clamp-2 leading-relaxed">
                  {survey.description || 'Açıklama bulunmuyor.'}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-[#ECEEF2] flex items-center justify-between gap-3">
                {progress ? (
                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#B45309]">
                    <span>%{progress.completedPercent} tamamlandı</span>
                    <span aria-hidden="true">·</span>
                    <span>%{progress.remainingPercent} kaldı</span>
                  </div>
                ) : (
                  <span className="text-xs text-[#6B7280]">
                    {survey.collectDemographics ? 'Demografik bilgi dahil' : 'Anonim katılım'}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onStartSurvey(survey)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-medium bg-[#111827] text-white rounded-lg hover:bg-[#1E3A5F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {progress ? 'Devam Et' : 'Yanıtla'}
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
