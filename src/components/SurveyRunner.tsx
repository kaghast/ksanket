import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  RotateCcw,
  Star,
} from 'lucide-react';
import type { AnswerValue, Survey, SurveyQuestion } from '../types/survey';
import { LIKERT_3_LABELS, LIKERT_5_LABELS, QUESTION_TYPE_LABELS } from '../types/survey';
import {
  calculateProgress,
  clearSurveyDraft,
  createSessionId,
  isValueAnswered,
  loadSurveyDraft,
  saveSurveyDraft,
} from '../lib/drafts';
import { api } from '../lib/api';

interface SurveyRunnerProps {
  survey: Survey;
  previewMode?: boolean;
  onExit: () => void;
  onSubmitted: () => void;
}

interface QuestionInputProps {
  question: SurveyQuestion;
  value: AnswerValue;
  onChange: (value: AnswerValue) => void;
}

// Static sticky header block — stays unchanged at top while questions transition underneath
const StickySurveyHeader = memo(function StickySurveyHeader({
  title,
  description,
  completedPercent,
  remainingPercent,
  currentStep,
  totalSteps,
  previewMode,
  savedFeedback,
  onSaveAndExit,
}: {
  title: string;
  description: string;
  completedPercent: number;
  remainingPercent: number;
  currentStep: number;
  totalSteps: number;
  previewMode: boolean;
  savedFeedback: boolean;
  onSaveAndExit: () => void;
}) {
  return (
    <header className="sticky top-0 z-20 bg-white border border-[#E2E5EB] rounded-xl px-5 sm:px-7 py-4 sm:py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onSaveAndExit}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#4B5563] hover:text-[#111827] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {previewMode
            ? 'Tasarıma Dön'
            : savedFeedback
              ? 'İlerleme kaydedildi...'
              : 'Kaydet ve Çık'}
        </button>

        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#4B5563]">
          <span>
            {currentStep} / {totalSteps}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-[#1E3A5F]">%{remainingPercent} kaldı</span>
        </div>
      </div>

      <div className="mt-3">
        <h1 className="text-lg sm:text-xl font-semibold text-[#111827] leading-snug">{title}</h1>
        {description && (
          <p className="mt-1 text-xs sm:text-sm text-[#4B5563] leading-relaxed">{description}</p>
        )}
      </div>

      <div
        className="mt-4 w-full h-1.5 bg-[#EAECEF] rounded-full overflow-hidden"
        role="progressbar"
        aria-valuenow={completedPercent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-[#1E3A5F] transition-all duration-200"
          style={{ width: `${completedPercent}%` }}
        />
      </div>
    </header>
  );
});

// Memoized question renderer so questions never flicker, reset, or re-fetch during navigation
const QuestionInput = memo(function QuestionInput({
  question,
  value,
  onChange,
}: QuestionInputProps) {
  switch (question.type) {
    case 'multiple_choice': {
      const options = question.options ?? [];
      if (question.allowMultiple) {
        const selected = Array.isArray(value) ? value : [];
        const toggleOption = (opt: string) => {
          if (selected.includes(opt)) {
            onChange(selected.filter((x) => x !== opt));
          } else {
            onChange([...selected, opt]);
          }
        };
        return (
          <div className="space-y-2.5" role="group" aria-label={question.text}>
            <p className="text-xs text-[#6B7280]">Birden fazla seçenek işaretleyebilirsiniz.</p>
            {options.map((opt) => {
              const active = selected.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleOption(opt)}
                  className={`w-full min-h-[48px] px-4 py-3 text-left text-sm rounded-lg border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    active
                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                      : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                  }`}
                >
                  <span>{opt}</span>
                  <span
                    className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                      active ? 'border-white bg-white text-[#1E3A5F]' : 'border-[#CBD5E1]'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
          </div>
        );
      }

      return (
        <div className="space-y-2.5" role="radiogroup" aria-label={question.text}>
          {options.map((opt) => {
            const active = value === opt;
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(opt)}
                className={`w-full min-h-[48px] px-4 py-3 text-left text-sm rounded-lg border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                  active
                    ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                    : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                }`}
              >
                <span>{opt}</span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    active ? 'border-white bg-white' : 'border-[#CBD5E1]'
                  }`}
                >
                  {active && <span className="w-2 h-2 rounded-full bg-[#1E3A5F]" />}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    case 'true_false': {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup">
          {[
            { label: 'Doğru', val: true },
            { label: 'Yanlış', val: false },
          ].map((item) => {
            const active = value === item.val;
            return (
              <button
                key={item.label}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(item.val)}
                className={`min-h-[56px] px-5 py-4 text-sm font-semibold rounded-lg border transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  active
                    ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                    : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                }`}
              >
                {active && <Check className="w-4 h-4" aria-hidden="true" />}
                {item.label}
              </button>
            );
          })}
        </div>
      );
    }

    case 'likert_3': {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5" role="radiogroup">
          {LIKERT_3_LABELS.map((label, index) => {
            const score = index + 1;
            const active = value === score;
            return (
              <button
                key={score}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(score)}
                className={`min-h-[56px] px-4 py-3 rounded-lg border text-center transition-colors flex flex-col items-center justify-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                    : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                }`}
              >
                <span className="text-xs font-mono tabular-nums opacity-75">{score}</span>
                <span className="text-sm font-medium">{label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    case 'likert_5': {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2" role="radiogroup">
          {LIKERT_5_LABELS.map((label, index) => {
            const score = index + 1;
            const active = value === score;
            return (
              <button
                key={score}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(score)}
                className={`min-h-[60px] px-3 py-3 rounded-lg border text-left sm:text-center transition-colors flex sm:flex-col items-center sm:justify-center gap-2 sm:gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                    : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                }`}
              >
                <span className="text-xs font-mono tabular-nums font-semibold">{score}</span>
                <span className="text-xs leading-tight">{label}</span>
              </button>
            );
          })}
        </div>
      );
    }

    case 'likert_10': {
      return (
        <div className="space-y-3" role="radiogroup">
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((score) => {
              const active = value === score;
              return (
                <button
                  key={score}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange(score)}
                  className={`min-h-[48px] rounded-lg border font-mono tabular-nums text-sm font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                      : 'bg-white border-[#E2E5EB] text-[#111827] hover:border-[#9CA3AF]'
                  }`}
                >
                  {score}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-xs text-[#6B7280]">
            <span>1 — {question.scaleMinLabel || 'En Düşük'}</span>
            <span>10 — {question.scaleMaxLabel || 'En Yüksek'}</span>
          </div>
        </div>
      );
    }

    case 'rating': {
      const current = typeof value === 'number' ? value : 0;
      return (
        <div className="space-y-3" role="radiogroup">
          <div className="flex flex-wrap items-center gap-2.5">
            {[1, 2, 3, 4, 5].map((score) => {
              const filled = score <= current;
              const selected = score === current;
              return (
                <button
                  key={score}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(score)}
                  className={`min-w-[56px] min-h-[56px] px-3 py-2 rounded-lg border flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                      : filled
                        ? 'bg-[#EEF2F7] border-[#1E3A5F] text-[#1E3A5F]'
                        : 'bg-white border-[#E2E5EB] text-[#4B5563] hover:border-[#9CA3AF]'
                  }`}
                >
                  <Star
                    className={`w-5 h-5 ${filled ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-mono tabular-nums">{score}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#6B7280] font-mono tabular-nums">
            {current > 0 ? `Seçilen puan: ${current} / 5` : '1 ile 5 arasında puan seçiniz'}
          </p>
        </div>
      );
    }

    case 'short_text': {
      const str = typeof value === 'string' ? value : '';
      return (
        <div className="space-y-1.5">
          <input
            type="text"
            value={str}
            maxLength={240}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Yanıtınızı tek satır olarak yazınız..."
            className="w-full min-h-[48px] px-4 py-3 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] placeholder:text-[#6B7280] focus:border-[#1E3A5F] focus:outline-none"
          />
          <p className="text-xs text-[#6B7280] text-right font-mono tabular-nums">
            {str.length} / 240
          </p>
        </div>
      );
    }

    case 'open_ended': {
      const str = typeof value === 'string' ? value : '';
      return (
        <div className="space-y-1.5">
          <textarea
            rows={5}
            value={str}
            maxLength={2500}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Görüş ve açıklamalarınızı detaylı olarak yazabilirsiniz..."
            className="w-full px-4 py-3 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] placeholder:text-[#6B7280] focus:border-[#1E3A5F] focus:outline-none resize-y"
          />
          <p className="text-xs text-[#6B7280] text-right font-mono tabular-nums">
            {str.length} / 2500
          </p>
        </div>
      );
    }
  }
});

export function SurveyRunner({
  survey,
  previewMode = false,
  onExit,
  onSubmitted,
}: SurveyRunnerProps) {
  const initialDraft = useMemo(
    () => (previewMode ? null : loadSurveyDraft(survey.id)),
    [survey.id, previewMode]
  );
  const [resumedNotice, setResumedNotice] = useState<boolean>(() =>
    Boolean(
      initialDraft && Object.values(initialDraft.answers).some((v) => isValueAnswered(v))
    )
  );
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(
    () => initialDraft?.answers ?? {}
  );
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (!initialDraft) return 0;
    return Math.min(initialDraft.currentIndex, Math.max(0, survey.questions.length - 1));
  });
  const [submitting, setSubmitting] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const sessionIdRef = useRef<string>(initialDraft?.sessionId ?? createSessionId());
  const startedAtRef = useRef<number>(initialDraft?.startedAt ?? Date.now());

  const currentQuestion = survey.questions[currentIndex];
  const progress = useMemo(() => calculateProgress(survey, answers), [survey, answers]);

  // Auto-save progress to localStorage silently (disabled in previewMode)
  useEffect(() => {
    if (previewMode || submittedAt) return;
    saveSurveyDraft({
      surveyId: survey.id,
      sessionId: sessionIdRef.current,
      answers,
      currentIndex,
      startedAt: startedAtRef.current,
      updatedAt: Date.now(),
    });
  }, [survey.id, answers, currentIndex, submittedAt, previewMode]);

  const handleAnswerChange = useCallback(
    (val: AnswerValue) => {
      if (!currentQuestion) return;
      setErrorMessage(null);
      setAnswers((prev) => ({
        ...prev,
        [currentQuestion.id]: val,
      }));
    },
    [currentQuestion]
  );

  const handleNext = () => {
    if (!currentQuestion) return;
    if (currentQuestion.required && !isValueAnswered(answers[currentQuestion.id])) {
      setErrorMessage('Devam etmek için bu zorunlu soruyu yanıtlamanız gerekiyor.');
      return;
    }
    setErrorMessage(null);
    if (currentIndex < survey.questions.length - 1) {
      setCurrentIndex((i) => i + 1);
    }
  };

  const handlePrev = () => {
    setErrorMessage(null);
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    }
  };

  const handleReset = () => {
    clearSurveyDraft(survey.id);
    sessionIdRef.current = createSessionId();
    startedAtRef.current = Date.now();
    setAnswers({});
    setCurrentIndex(0);
    setResumedNotice(false);
    setErrorMessage(null);
  };

  const handleSaveAndExit = useCallback(() => {
    if (previewMode) {
      onExit();
      return;
    }
    saveSurveyDraft({
      surveyId: survey.id,
      sessionId: sessionIdRef.current,
      answers,
      currentIndex,
      startedAt: startedAtRef.current,
      updatedAt: Date.now(),
    });
    setSavedFeedback(true);
    setTimeout(() => {
      onExit();
    }, 220);
  }, [previewMode, onExit, survey.id, answers, currentIndex]);

  const handleSubmit = async () => {
    const firstMissingIndex = survey.questions.findIndex(
      (q) => q.required && !isValueAnswered(answers[q.id])
    );
    if (firstMissingIndex !== -1) {
      setCurrentIndex(firstMissingIndex);
      setErrorMessage(
        `${firstMissingIndex + 1}. soru zorunludur. Lütfen yanıtladıktan sonra gönderin.`
      );
      return;
    }

    if (previewMode) {
      setSubmittedAt(new Date().toISOString());
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const durationSeconds = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      let timezone: string | undefined;
      try {
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        timezone = undefined;
      }

      const result = await api.submitResponse(survey.id, {
        sessionId: sessionIdRef.current,
        answers,
        durationSeconds,
        timezone,
      });
      clearSurveyDraft(survey.id);
      setSubmittedAt(result.submittedAt);
      onSubmitted();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Yanıt gönderilemedi. Lütfen tekrar deneyin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const customCompletionText =
    survey.completionMessage?.trim() ||
    `"${survey.title}" anketine katılımınız için teşekkür ederiz. Yanıtlarınız başarıyla kaydedildi.`;

  if (submittedAt) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-[#E2E5EB] rounded-xl p-8 sm:p-10 text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#ECFDF3] text-[#15803D] flex items-center justify-center">
          <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-2xl font-semibold text-[#111827]">
          {previewMode ? 'Ön İzleme · Anket Sonu Ekranı' : 'Yanıtınız Kaydedildi'}
        </h2>
        <p className="mt-3 text-sm sm:text-base text-[#374151] leading-relaxed whitespace-pre-line">
          {customCompletionText}
        </p>
        <p className="mt-4 text-xs font-mono tabular-nums text-[#6B7280]">
          {previewMode
            ? 'Ön izleme oturumu (yanıtlar kaydedilmez)'
            : new Date(submittedAt).toLocaleString('tr-TR')}
        </p>
        <div className="mt-8 flex items-center justify-center gap-3">
          {previewMode && (
            <button
              type="button"
              onClick={() => {
                setSubmittedAt(null);
                setAnswers({});
                setCurrentIndex(0);
              }}
              className="px-4 py-2.5 min-h-[44px] text-sm font-medium border border-[#E2E5EB] text-[#111827] rounded-lg hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              Ön İzlemeyi Tekrarla
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="px-5 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors cursor-pointer"
          >
            {previewMode ? 'Tasarım Ekranına Dön' : 'Anasayfaya Dön'}
          </button>
        </div>
      </div>
    );
  }

  const isLastStep = currentIndex === survey.questions.length - 1;

  return (
    <div className={`max-w-3xl mx-auto space-y-4 ${survey.showQuestionMap ? 'pb-24' : ''}`}>
      {previewMode && (
        <div className="bg-white border border-[#1E3A5F] rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-[#111827]">
            <span className="font-semibold text-[#1E3A5F]">Katılımcı Ön İzleme</span>
            <span className="text-[#6B7280] ml-2">Verilen yanıtlar kaydedilmez.</span>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="px-3.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors whitespace-nowrap cursor-pointer"
          >
            Tasarım Ekranına Dön
          </button>
        </div>
      )}

      {/* Fixed/Sticky Survey Header — Does not reset when questions change */}
      <StickySurveyHeader
        title={survey.title}
        description={survey.description}
        completedPercent={progress.completedPercent}
        remainingPercent={progress.remainingPercent}
        currentStep={currentIndex + 1}
        totalSteps={survey.questions.length}
        previewMode={previewMode}
        savedFeedback={savedFeedback}
        onSaveAndExit={handleSaveAndExit}
      />

      {/* Focused Single-Column Question Card */}
      <section className="bg-white border border-[#E2E5EB] rounded-xl p-6 sm:p-8">
        {resumedNotice && (
          <div className="mb-6 px-4 py-3 rounded-lg bg-[#F8F9FB] border border-[#E2E5EB] flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563]">
            <span>Önceki oturumunuzdaki yanıtlar yüklendi.</span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 font-medium text-[#1E3A5F] hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Baştan Başla
            </button>
          </div>
        )}

        {currentQuestion && (
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] font-mono">
              {currentQuestion.isDemographic && (
                <>
                  <span className="text-[#1E3A5F] font-medium">Demografik Bilgi</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>{QUESTION_TYPE_LABELS[currentQuestion.type]}</span>
              <span aria-hidden="true">·</span>
              <span>{currentQuestion.required ? 'Zorunlu' : 'İsteğe bağlı'}</span>
            </div>

            <h2 className="mt-2.5 text-lg sm:text-xl font-semibold text-[#111827] leading-snug">
              {currentIndex + 1}. {currentQuestion.text}
            </h2>

            {currentQuestion.description && (
              <p className="mt-1.5 text-sm text-[#6B7280]">{currentQuestion.description}</p>
            )}

            <div className="mt-6">
              <QuestionInput
                question={currentQuestion}
                value={answers[currentQuestion.id] ?? null}
                onChange={handleAnswerChange}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-8 pt-5 border-t border-[#ECEEF2] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handlePrev}
            disabled={currentIndex === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-sm font-medium rounded-lg border border-[#E2E5EB] text-[#111827] hover:bg-[#F3F4F6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Önceki
          </button>

          {isLastStep ? (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              {submitting ? 'Gönderiliyor...' : 'Anketi Tamamla ve Gönder'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors cursor-pointer"
            >
              Sonraki Soru
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {/* Fixed Bottom Question Map Footer — Rendered ONLY if enabled by Admin */}
      {survey.showQuestionMap && (
        <nav
          aria-label="Soru haritası"
          className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E2E5EB]"
        >
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-[#6B7280] whitespace-nowrap shrink-0">
              Sorular ({progress.answeredCount}/{progress.totalCount})
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
              {survey.questions.map((q, idx) => {
                const answered = isValueAnswered(answers[q.id]);
                const active = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setCurrentIndex(idx);
                    }}
                    title={`${idx + 1}. ${q.text}`}
                    className={`min-w-[36px] h-9 px-2 rounded-md text-xs font-mono tabular-nums font-medium border transition-colors shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#1E3A5F] border-[#1E3A5F] text-white'
                        : answered
                          ? 'bg-[#EEF2F7] border-[#CBD5E1] text-[#1E3A5F]'
                          : 'bg-white border-[#E2E5EB] text-[#4B5563] hover:border-[#9CA3AF]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      )}
    </div>
  );
}
