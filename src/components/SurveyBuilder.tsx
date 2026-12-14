import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Eye,
  Plus,
  Save,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { QuestionType, Survey, SurveyQuestion } from '../types/survey';
import {
  createDemographicQuestions,
  LIKERT_3_LABELS,
  LIKERT_5_LABELS,
  QUESTION_TYPE_LABELS,
} from '../types/survey';
import type { SurveyInputPayload } from '../lib/api';
import { SurveyRunner } from './SurveyRunner';

interface SurveyBuilderProps {
  initialSurvey: Survey | null;
  saving: boolean;
  error: string | null;
  onSave: (payload: SurveyInputPayload) => Promise<void>;
  onCancel: () => void;
}

const QUESTION_TYPES_ORDER: QuestionType[] = [
  'multiple_choice',
  'short_text',
  'open_ended',
  'true_false',
  'likert_3',
  'likert_5',
  'likert_10',
  'rating',
];

function createEmptyQuestion(type: QuestionType): SurveyQuestion {
  const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const base: SurveyQuestion = {
    id,
    text: '',
    type,
    required: true,
  };
  if (type === 'multiple_choice') {
    base.options = ['Seçenek 1', 'Seçenek 2'];
    base.allowMultiple = false;
  }
  if (type === 'likert_10') {
    base.scaleMinLabel = 'Hiç katılmıyorum';
    base.scaleMaxLabel = 'Tamamen katılıyorum';
  }
  return base;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function SurveyBuilder({
  initialSurvey,
  saving,
  error,
  onSave,
  onCancel,
}: SurveyBuilderProps) {
  const [title, setTitle] = useState(initialSurvey?.title ?? '');
  const [description, setDescription] = useState(initialSurvey?.description ?? '');
  const [isPermanent, setIsPermanent] = useState(initialSurvey?.isPermanent ?? true);
  const [expiresAtLocal, setExpiresAtLocal] = useState(() =>
    toDatetimeLocalValue(initialSurvey?.expiresAt ?? null)
  );
  const [isActive, setIsActive] = useState(initialSurvey?.isActive ?? true);
  const [isFeatured, setIsFeatured] = useState(initialSurvey?.isFeatured ?? false);
  const [showQuestionMap, setShowQuestionMap] = useState(initialSurvey?.showQuestionMap ?? false);
  const [completionMessage, setCompletionMessage] = useState(
    initialSurvey?.completionMessage ?? ''
  );
  const [collectDemographics, setCollectDemographics] = useState(
    initialSurvey?.collectDemographics ?? false
  );
  const [questions, setQuestions] = useState<SurveyQuestion[]>(() => {
    if (initialSurvey && initialSurvey.questions.length > 0) {
      return initialSurvey.questions;
    }
    return [createEmptyQuestion('multiple_choice')];
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const previewSurvey: Survey = useMemo(
    () => ({
      id: initialSurvey?.id ?? 'preview_draft',
      title: title.trim() || 'Adsız Anket (Ön İzleme)',
      description: description.trim(),
      isPermanent,
      expiresAt: isPermanent || !expiresAtLocal ? null : new Date(expiresAtLocal).toISOString(),
      collectDemographics,
      isActive,
      isFeatured,
      showQuestionMap,
      completionMessage: completionMessage.trim(),
      questions: questions.map((q, idx) => ({
        ...q,
        text: q.text.trim() || `${idx + 1}. Soru (Taslak)`,
        options:
          q.type === 'multiple_choice'
            ? (q.options ?? []).map((o, oIdx) => o.trim() || `Seçenek ${oIdx + 1}`)
            : undefined,
      })),
      createdAt: initialSurvey?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      responseCount: initialSurvey?.responseCount ?? 0,
    }),
    [
      initialSurvey,
      title,
      description,
      isPermanent,
      expiresAtLocal,
      collectDemographics,
      isActive,
      isFeatured,
      showQuestionMap,
      completionMessage,
      questions,
    ]
  );

  const publicShareUrl = initialSurvey
    ? `${window.location.origin}/s/${encodeURIComponent(initialSurvey.id)}`
    : null;

  const handleCopyPublicUrl = () => {
    if (!publicShareUrl) return;
    navigator.clipboard?.writeText(publicShareUrl).catch(() => {});
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleToggleDemographics = (enabled: boolean) => {
    setCollectDemographics(enabled);
    if (enabled) {
      setQuestions((prev) => {
        const hasDemo = prev.some((q) => q.isDemographic);
        if (hasDemo) return prev;
        return [...createDemographicQuestions(), ...prev];
      });
    } else {
      setQuestions((prev) => {
        const remaining = prev.filter((q) => !q.isDemographic);
        return remaining.length > 0 ? remaining : [createEmptyQuestion('multiple_choice')];
      });
    }
  };

  const addQuestion = (type: QuestionType) => {
    setQuestions((prev) => [...prev, createEmptyQuestion(type)]);
  };

  const updateQuestion = (index: number, patch: Partial<SurveyQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q;
        const next: SurveyQuestion = { ...q, ...patch };
        if (patch.type && patch.type !== q.type) {
          if (patch.type === 'multiple_choice' && (!next.options || next.options.length < 2)) {
            next.options = ['Seçenek 1', 'Seçenek 2'];
          }
          if (patch.type === 'likert_10') {
            next.scaleMinLabel = next.scaleMinLabel || 'Hiç katılmıyorum';
            next.scaleMaxLabel = next.scaleMaxLabel || 'Tamamen katılıyorum';
          }
        }
        return next;
      })
    );
  };

  const moveQuestion = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeQuestion = (index: number) => {
    setQuestions((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (!next.some((q) => q.isDemographic)) {
        setCollectDemographics(false);
      }
      return next;
    });
  };

  const updateOption = (qIndex: number, optIndex: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const opts = [...(q.options ?? [])];
        opts[optIndex] = value;
        return { ...q, options: opts };
      })
    );
  };

  const addOption = (qIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const opts = [...(q.options ?? [])];
        opts.push(`Seçenek ${opts.length + 1}`);
        return { ...q, options: opts };
      })
    );
  };

  const removeOption = (qIndex: number, optIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const opts = (q.options ?? []).filter((_, idx) => idx !== optIndex);
        return { ...q, options: opts };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (title.trim().length < 3) {
      setValidationError('Anket adı en az 3 karakter olmalıdır.');
      return;
    }
    if (!isPermanent && !expiresAtLocal) {
      setValidationError('Geçerlilik bitiş tarihi seçiniz veya anketi süresiz yapınız.');
      return;
    }
    if (questions.length === 0) {
      setValidationError('En az bir soru eklemelisiniz.');
      return;
    }
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      if (!q.text.trim()) {
        setValidationError(`${i + 1}. sorunun metni boş bırakılamaz.`);
        return;
      }
      if (q.type === 'multiple_choice') {
        const clean = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (clean.length < 2) {
          setValidationError(`${i + 1}. çoktan seçmeli soruda en az 2 geçerli seçenek olmalıdır.`);
          return;
        }
      }
    }

    const payload: SurveyInputPayload = {
      title: title.trim(),
      description: description.trim(),
      isPermanent,
      expiresAt: isPermanent ? null : new Date(expiresAtLocal).toISOString(),
      collectDemographics,
      isActive,
      isFeatured,
      showQuestionMap,
      completionMessage: completionMessage.trim(),
      questions: questions.map((q) => ({
        ...q,
        text: q.text.trim(),
        description: q.description?.trim() || undefined,
        options:
          q.type === 'multiple_choice'
            ? (q.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      })),
    };

    await onSave(payload);
  };

  if (previewing) {
    return (
      <SurveyRunner
        survey={previewSurvey}
        previewMode
        onExit={() => setPreviewing(false)}
        onSubmitted={() => {}}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5563] bg-white border border-[#E2E5EB] rounded-lg hover:text-[#111827] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Geri
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-[#111827]">
              {initialSurvey ? 'Anketi Düzenle' : 'Yeni Anket Tanımla'}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium bg-white border border-[#1E3A5F] text-[#1E3A5F] rounded-lg hover:bg-[#EEF2F7] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
            Katılımcı Ön İzleme
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            {saving ? 'Kaydediliyor...' : 'Anketi Kaydet'}
          </button>
        </div>
      </div>

      {publicShareUrl && (
        <div className="bg-white border border-[#E2E5EB] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#374151]">Katılımcı Paylaşım Bağlantısı</p>
            <p className="mt-0.5 text-xs font-mono text-[#1E3A5F] truncate">{publicShareUrl}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyPublicUrl}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#F8F9FB] border border-[#E2E5EB] text-[#111827] rounded-lg hover:border-[#1E3A5F] transition-colors whitespace-nowrap cursor-pointer"
            >
              {linkCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                  Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Linki Kopyala
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {(validationError || error) && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]"
        >
          {validationError || error}
        </div>
      )}

      {/* Bento Configuration Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* General Details Bento Tile (7 cols) */}
        <section className="lg:col-span-7 bg-white border border-[#E2E5EB] rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#111827]">Anket Bilgileri</h2>

          <div>
            <label htmlFor="survey-title" className="block text-xs font-medium text-[#374151] mb-1.5">
              Anket Adı
            </label>
            <input
              id="survey-title"
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn. 2026 Müşteri Memnuniyeti Araştırması"
              className="w-full h-11 px-3.5 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="survey-description"
              className="block text-xs font-medium text-[#374151] mb-1.5"
            >
              Detay Bilgisi / Açıklama
            </label>
            <textarea
              id="survey-description"
              rows={3}
              maxLength={1200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Katılımcılara gösterilecek amaç, süre ve gizlilik bilgilendirmesi..."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none resize-y"
            />
          </div>

          <div>
            <label
              htmlFor="survey-completion-message"
              className="block text-xs font-medium text-[#374151] mb-1.5"
            >
              Anket Sonu Mesajı
            </label>
            <textarea
              id="survey-completion-message"
              rows={2}
              maxLength={1000}
              value={completionMessage}
              onChange={(e) => setCompletionMessage(e.target.value)}
              placeholder="Katılımınız için teşekkür ederiz. Yanıtlarınız başarıyla kaydedildi."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none resize-y"
            />
          </div>
        </section>

        {/* Validity & Demographics Bento Tile (5 cols) */}
        <section className="lg:col-span-5 bg-white border border-[#E2E5EB] rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs font-medium text-[#374151] mb-2">Geçerlilik Süresi</p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EAECEF] rounded-lg">
              <button
                type="button"
                onClick={() => setIsPermanent(true)}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  isPermanent ? 'bg-white text-[#111827]' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Süresiz (Sonsuz)
              </button>
              <button
                type="button"
                onClick={() => setIsPermanent(false)}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !isPermanent ? 'bg-white text-[#111827]' : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Bitiş Tarihi Belirle
              </button>
            </div>

            {!isPermanent && (
              <div className="mt-3">
                <label htmlFor="survey-expires" className="block text-xs text-[#6B7280] mb-1">
                  Son Geçerlilik Tarihi ve Saati
                </label>
                <input
                  id="survey-expires"
                  type="datetime-local"
                  required={!isPermanent}
                  value={expiresAtLocal}
                  onChange={(e) => setExpiresAtLocal(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#ECEEF2]">
            <div className="flex items-center gap-2 mb-1.5">
              <UserCheck className="w-4 h-4 text-[#1E3A5F]" aria-hidden="true" />
              <p className="text-xs font-semibold text-[#111827]">
                Demografik bilgiler alınacak mı?
              </p>
            </div>
            <p className="text-xs text-[#6B7280] mb-3">
              Evet seçilirse Yaş, Cinsiyet ve Meslek soruları ankete otomatik olarak eklenir.
            </p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EAECEF] rounded-lg">
              <button
                type="button"
                onClick={() => handleToggleDemographics(true)}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  collectDemographics
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Evet, Otomatik Ekle
              </button>
              <button
                type="button"
                onClick={() => handleToggleDemographics(false)}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !collectDemographics
                    ? 'bg-white text-[#111827]'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                Hayır, Alınmasın
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#ECEEF2] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#374151]">Yayın Durumu</span>
              <label className="inline-flex items-center gap-2 text-xs text-[#111827] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 accent-[#1E3A5F]"
                />
                Katılıma Açık (Aktif)
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-[#374151] block">Öne Çıkan Anket</span>
                <span className="text-[11px] text-[#6B7280]">Anasayfada listelenir</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#111827] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="w-4 h-4 accent-[#1E3A5F]"
                />
                Öne Çıkar
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-medium text-[#374151] block">Soru Haritası</span>
                <span className="text-[11px] text-[#6B7280]">
                  Alt çubukta sabit soru geçişi göster
                </span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#111827] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showQuestionMap}
                  onChange={(e) => setShowQuestionMap(e.target.checked)}
                  className="w-4 h-4 accent-[#1E3A5F]"
                />
                Göster
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* Question Type Quick-Add Palette */}
      <section className="bg-white border border-[#E2E5EB] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-[#111827]">
            Soru Ekle ({questions.length} soru)
          </h2>
          <span className="text-xs text-[#6B7280]">
            Eklemek istediğiniz soru tipini seçin
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {QUESTION_TYPES_ORDER.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => addQuestion(type)}
              className="min-h-[40px] px-3 py-2 text-xs font-medium text-[#111827] bg-[#F8F9FB] border border-[#E2E5EB] rounded-lg hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{QUESTION_TYPE_LABELS[type]}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Questions List */}
      <div className="space-y-3">
        {questions.map((q, index) => (
          <div
            key={q.id}
            className="bg-white border border-[#E2E5EB] rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#ECEEF2]">
              <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#4B5563]">
                <span className="font-semibold text-[#111827]">Soru {index + 1}</span>
                <span aria-hidden="true">·</span>
                <span>{QUESTION_TYPE_LABELS[q.type]}</span>
                {q.isDemographic && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#1E3A5F] font-medium">Otomatik Demografik Soru</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => moveQuestion(index, -1)}
                  disabled={index === 0}
                  aria-label="Soruyu yukarı taşı"
                  className="p-2 rounded-md border border-[#E2E5EB] text-[#4B5563] hover:text-[#111827] disabled:opacity-35 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => moveQuestion(index, 1)}
                  disabled={index === questions.length - 1}
                  aria-label="Soruyu aşağı taşı"
                  className="p-2 rounded-md border border-[#E2E5EB] text-[#4B5563] hover:text-[#111827] disabled:opacity-35 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => removeQuestion(index)}
                  disabled={questions.length === 1}
                  aria-label="Soruyu sil"
                  className="p-2 rounded-md border border-[#E2E5EB] text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-35 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-8">
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Soru Metni
                </label>
                <input
                  type="text"
                  required
                  maxLength={400}
                  value={q.text}
                  onChange={(e) => updateQuestion(index, { text: e.target.value })}
                  placeholder="Sorunuzu buraya yazın..."
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Soru Tipi
                </label>
                <select
                  value={q.type}
                  onChange={(e) =>
                    updateQuestion(index, { type: e.target.value as QuestionType })
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
                >
                  {QUESTION_TYPES_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {QUESTION_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Type-Specific Settings */}
            {q.type === 'multiple_choice' && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#374151]">Seçenekler</span>
                  <label className="inline-flex items-center gap-2 text-xs text-[#4B5563] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(q.allowMultiple)}
                      onChange={(e) =>
                        updateQuestion(index, { allowMultiple: e.target.checked })
                      }
                      className="w-3.5 h-3.5 accent-[#1E3A5F]"
                    />
                    Çoklu seçime izin ver
                  </label>
                </div>

                {(q.options ?? []).map((opt, optIdx) => (
                  <div key={optIdx} className="flex items-center gap-2">
                    <span className="w-6 text-xs font-mono tabular-nums text-[#6B7280] text-right">
                      {optIdx + 1}.
                    </span>
                    <input
                      type="text"
                      value={opt}
                      maxLength={160}
                      onChange={(e) => updateOption(index, optIdx, e.target.value)}
                      placeholder={`Seçenek ${optIdx + 1}`}
                      className="flex-1 h-9 px-3 text-sm bg-white border border-[#E2E5EB] rounded-lg text-[#111827] focus:border-[#1E3A5F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => removeOption(index, optIdx)}
                      disabled={(q.options?.length ?? 0) <= 2}
                      className="px-2.5 h-9 text-xs text-[#6B7280] hover:text-[#B91C1C] disabled:opacity-30 cursor-pointer"
                    >
                      Kaldır
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => addOption(index)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Seçenek Ekle
                </button>
              </div>
            )}

            {q.type === 'likert_3' && (
              <p className="text-xs text-[#6B7280]">
                Ölçek seçenekleri: {LIKERT_3_LABELS.join(' · ')}
              </p>
            )}

            {q.type === 'likert_5' && (
              <p className="text-xs text-[#6B7280]">
                Ölçek seçenekleri: {LIKERT_5_LABELS.join(' · ')}
              </p>
            )}

            {q.type === 'likert_10' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#6B7280] mb-1">1 (Alt Uç) Etiketi</label>
                  <input
                    type="text"
                    value={q.scaleMinLabel ?? ''}
                    maxLength={60}
                    onChange={(e) => updateQuestion(index, { scaleMinLabel: e.target.value })}
                    placeholder="Hiç katılmıyorum"
                    className="w-full h-9 px-3 text-xs bg-white border border-[#E2E5EB] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#6B7280] mb-1">10 (Üst Uç) Etiketi</label>
                  <input
                    type="text"
                    value={q.scaleMaxLabel ?? ''}
                    maxLength={60}
                    onChange={(e) => updateQuestion(index, { scaleMaxLabel: e.target.value })}
                    placeholder="Tamamen katılıyorum"
                    className="w-full h-9 px-3 text-xs bg-white border border-[#E2E5EB] rounded-lg"
                  />
                </div>
              </div>
            )}

            {q.type === 'true_false' && (
              <p className="text-xs text-[#6B7280]">Seçenekler: Doğru · Yanlış</p>
            )}

            {q.type === 'rating' && (
              <p className="text-xs text-[#6B7280]">Katılımcılar 1 ile 5 yıldız arasında puan verir.</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F1F3F5]">
              <input
                type="text"
                value={q.description ?? ''}
                maxLength={300}
                onChange={(e) => updateQuestion(index, { description: e.target.value })}
                placeholder="İsteğe bağlı yardımcı açıklama..."
                className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-[#F8F9FB] border border-[#E2E5EB] rounded-lg text-[#4B5563] focus:bg-white focus:border-[#1E3A5F] focus:outline-none"
              />

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={q.required}
                  onChange={(e) => updateQuestion(index, { required: e.target.checked })}
                  className="w-4 h-4 accent-[#1E3A5F]"
                />
                Zorunlu soru
              </label>
            </div>
          </div>
        ))}
      </div>
    </form>
  );
}
