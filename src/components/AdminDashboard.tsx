import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  Edit3,
  LogOut,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Survey, SurveyAnalytics } from '../types/survey';
import { api, type SurveyInputPayload } from '../lib/api';
import { SurveyBuilder } from './SurveyBuilder';
import { AnalyticsReport } from './AnalyticsReport';

interface AdminDashboardProps {
  token: string;
  storageMode: 'mongodb' | 'file';
  initialCreateMode?: boolean;
  onCreateModeConsumed?: () => void;
  onLogout: () => void;
  onSurveysChanged: () => void;
}

type AdminSubView = 'list' | 'create' | 'edit' | 'report';

export function AdminDashboard({
  token,
  storageMode,
  initialCreateMode,
  onCreateModeConsumed,
  onLogout,
  onSurveysChanged,
}: AdminDashboardProps) {
  const [subView, setSubView] = useState<AdminSubView>(initialCreateMode ? 'create' : 'list');
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingSurvey, setEditingSurvey] = useState<Survey | null>(null);
  const [saving, setSaving] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const [reportSurveyId, setReportSurveyId] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<SurveyAnalytics | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (initialCreateMode) {
      setEditingSurvey(null);
      setBuilderError(null);
      setSubView('create');
      onCreateModeConsumed?.();
    }
  }, [initialCreateMode, onCreateModeConsumed]);

  const loadSurveys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listAdminSurveys(token);
      setSurveys(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anketler alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadSurveys();
  }, [loadSurveys]);

  const loadAnalytics = useCallback(
    async (surveyId: string) => {
      setReportSurveyId(surveyId);
      setSubView('report');
      setReportLoading(true);
      setReportError(null);
      try {
        const data = await api.getSurveyAnalytics(token, surveyId);
        setAnalytics(data);
      } catch (err) {
        setReportError(err instanceof Error ? err.message : 'Rapor yüklenemedi.');
      } finally {
        setReportLoading(false);
      }
    },
    [token]
  );

  const handleSaveSurvey = async (payload: SurveyInputPayload) => {
    setSaving(true);
    setBuilderError(null);
    try {
      if (subView === 'edit' && editingSurvey) {
        await api.updateSurvey(token, editingSurvey.id, payload);
      } else {
        await api.createSurvey(token, payload);
      }
      await loadSurveys();
      onSurveysChanged();
      setSubView('list');
      setEditingSurvey(null);
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'Anket kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteSurvey(token, id);
      setConfirmDeleteId(null);
      await loadSurveys();
      onSurveysChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anket silinemedi.');
    }
  };

  const handleExportExcel = async (id: string) => {
    setExportingId(id);
    try {
      await api.downloadSurveyExcel(token, id, id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel indirilemedi.');
    } finally {
      setExportingId(null);
    }
  };

  const handleCopyShareLink = (id: string) => {
    const url = `${window.location.origin}${window.location.pathname}?survey=${encodeURIComponent(id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const stats = useMemo(() => {
    const totalResponses = surveys.reduce((acc, s) => acc + (s.responseCount ?? 0), 0);
    const activeCount = surveys.filter((s) => {
      if (!s.isActive) return false;
      if (!s.isPermanent && s.expiresAt && new Date(s.expiresAt).getTime() < Date.now()) {
        return false;
      }
      return true;
    }).length;
    const demoCount = surveys.filter((s) => s.collectDemographics).length;
    return { totalResponses, activeCount, demoCount };
  }, [surveys]);

  if (subView === 'create' || subView === 'edit') {
    return (
      <SurveyBuilder
        initialSurvey={subView === 'edit' ? editingSurvey : null}
        saving={saving}
        error={builderError}
        onSave={handleSaveSurvey}
        onCancel={() => {
          setSubView('list');
          setEditingSurvey(null);
          setBuilderError(null);
        }}
      />
    );
  }

  if (subView === 'report' && reportSurveyId) {
    return (
      <AnalyticsReport
        analytics={analytics}
        loading={reportLoading}
        exporting={exportingId === reportSurveyId}
        error={reportError}
        onBack={() => setSubView('list')}
        onRefresh={() => loadAnalytics(reportSurveyId)}
        onExportExcel={() => handleExportExcel(reportSurveyId)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Admin Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Yönetici Paneli</h1>
          <p className="mt-1 text-xs font-mono text-[#6B7280]">
            Depolama: {storageMode === 'mongodb' ? 'MongoDB' : 'Yerel Dosya Veritabanı'} ·{' '}
            {surveys.length} kayıtlı anket
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingSurvey(null);
              setBuilderError(null);
              setSubView('create');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[40px] text-xs font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Yeni Anket Oluştur
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] text-xs font-medium bg-white border border-[#E2E5EB] text-[#4B5563] rounded-lg hover:text-[#111827] transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Çıkış
          </button>
        </div>
      </div>

      {/* 3-Column Bento KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Yayında Olan Anketler</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#111827]">
            {stats.activeCount} / {surveys.length}
          </p>
        </div>
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Toplam Toplanan Yanıt</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#111827]">
            {stats.totalResponses}
          </p>
        </div>
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Demografik Modül Aktif</p>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#111827]">
            {stats.demoCount} anket
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      {/* Survey Management Table */}
      <section className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-[#F3F4F6] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : surveys.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-base font-semibold text-[#111827]">Henüz anket tanımlanmadı</p>
            <p className="mt-1.5 text-sm text-[#4B5563]">
              İlk anketinizi oluşturarak soru tiplerini ve geçerlilik süresini belirleyin.
            </p>
            <button
              type="button"
              onClick={() => setSubView('create')}
              className="mt-5 px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded-lg cursor-pointer"
            >
              İlk Anketi Oluştur
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FB] border-b border-[#E2E5EB] text-xs text-[#4B5563]">
                  <th className="py-3 px-5 font-semibold">Anket Adı</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Durum</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Geçerlilik</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Soru</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Yanıt</th>
                  <th className="py-3 px-5 font-semibold text-right whitespace-nowrap">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF2]">
                {surveys.map((s) => {
                  const expired =
                    !s.isPermanent &&
                    s.expiresAt !== null &&
                    new Date(s.expiresAt).getTime() < Date.now();
                  const statusLabel = !s.isActive
                    ? 'Pasif'
                    : expired
                      ? 'Süresi Doldu'
                      : 'Aktif';
                  const statusClass = !s.isActive
                    ? 'text-[#6B7280]'
                    : expired
                      ? 'text-[#B91C1C]'
                      : 'text-[#15803D]';

                  return (
                    <tr key={s.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-3.5 px-5 max-w-sm">
                        <p className="font-medium text-[#111827] truncate">{s.title}</p>
                        <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                          {s.isFeatured ? 'Öne Çıkan' : 'Bağlantı ile erişim'} ·{' '}
                          {s.collectDemographics ? 'Demografik bilgi dahil' : 'Standart'} ·{' '}
                          {new Date(s.createdAt).toLocaleDateString('tr-TR')}
                        </p>
                      </td>
                      <td className={`py-3.5 px-4 text-xs font-medium whitespace-nowrap ${statusClass}`}>
                        {statusLabel}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                        {s.isPermanent
                          ? 'Süresiz'
                          : s.expiresAt
                            ? new Date(s.expiresAt).toLocaleDateString('tr-TR')
                            : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-right text-[#111827]">
                        {s.questions.length}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-right font-semibold text-[#111827]">
                        {s.responseCount ?? 0}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => loadAnalytics(s.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#EEF2F7] text-[#1E3A5F] rounded-md hover:bg-[#1E3A5F] hover:text-white transition-colors cursor-pointer"
                          >
                            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                            Rapor
                          </button>

                          <button
                            type="button"
                            onClick={() => handleExportExcel(s.id)}
                            disabled={exportingId === s.id}
                            title="Excel (.xlsx) İndir"
                            aria-label="Excel İndir"
                            className="p-1.5 rounded-md border border-[#E2E5EB] text-[#374151] hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyShareLink(s.id)}
                            title="Anket linkini kopyala"
                            aria-label="Anket linkini kopyala"
                            className="p-1.5 rounded-md border border-[#E2E5EB] text-[#374151] hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors cursor-pointer"
                          >
                            {copiedId === s.id ? (
                              <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingSurvey(s);
                              setBuilderError(null);
                              setSubView('edit');
                            }}
                            title="Düzenle"
                            aria-label="Düzenle"
                            className="p-1.5 rounded-md border border-[#E2E5EB] text-[#374151] hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          {confirmDeleteId === s.id ? (
                            <button
                              type="button"
                              onClick={() => handleDelete(s.id)}
                              className="px-2 py-1.5 text-xs font-medium bg-[#B91C1C] text-white rounded-md cursor-pointer"
                            >
                              Onayla
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(s.id)}
                              title="Sil"
                              aria-label="Sil"
                              className="p-1.5 rounded-md border border-[#E2E5EB] text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
