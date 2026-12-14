import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowLeft, Download, RefreshCw, Search } from 'lucide-react';
import type { AnswerValue, QuestionAnalytics, SurveyAnalytics } from '../types/survey';
import { LIKERT_3_LABELS, LIKERT_5_LABELS, QUESTION_TYPE_LABELS } from '../types/survey';

interface AnalyticsReportProps {
  analytics: SurveyAnalytics | null;
  loading: boolean;
  exporting: boolean;
  error: string | null;
  onBack: () => void;
  onRefresh: () => void;
  onExportExcel: () => void;
}

// Serious flat institutional data palette
const CHART_COLORS = ['#1E3A5F', '#3B5B82', '#5C7A9E', '#839BB8', '#A8B9CE', '#CBD5E1'];

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} sn`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} dk ${s} sn`;
}

function formatCellValue(type: QuestionAnalytics['type'], val: AnswerValue | undefined): string {
  if (val === undefined || val === null || val === '') return '—';
  if (Array.isArray(val)) return val.join(', ');
  if (type === 'true_false') return val ? 'Doğru' : 'Yanlış';
  if (type === 'likert_3' && typeof val === 'number') return `${val} (${LIKERT_3_LABELS[val - 1]})`;
  if (type === 'likert_5' && typeof val === 'number') return `${val} (${LIKERT_5_LABELS[val - 1]})`;
  return String(val);
}

export function AnalyticsReport({
  analytics,
  loading,
  exporting,
  error,
  onBack,
  onRefresh,
  onExportExcel,
}: AnalyticsReportProps) {
  const [activeTab, setActiveTab] = useState<'charts' | 'table'>('charts');
  const [tableSearch, setTableSearch] = useState('');

  const filteredResponses = useMemo(() => {
    if (!analytics) return [];
    const q = tableSearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return analytics.recentResponses;
    return analytics.recentResponses.filter((r) => {
      if (r.id.toLocaleLowerCase('tr-TR').includes(q)) return true;
      const metaFields = [
        r.meta?.ip,
        r.meta?.location,
        r.meta?.device,
        r.meta?.os,
        r.meta?.browser,
      ];
      if (
        metaFields.some((m) =>
          String(m ?? '')
            .toLocaleLowerCase('tr-TR')
            .includes(q)
        )
      ) {
        return true;
      }
      return Object.values(r.answers).some((v) =>
        String(v ?? '')
          .toLocaleLowerCase('tr-TR')
          .includes(q)
      );
    });
  }, [analytics, tableSearch]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-14 bg-white border border-[#E2E5EB] rounded-xl animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-[#E2E5EB] rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E2E5EB] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div className="bg-white border border-[#E2E5EB] rounded-xl p-8 text-center">
        <p className="text-base font-semibold text-[#111827]">Rapor yüklenemedi</p>
        <p className="mt-1.5 text-sm text-[#4B5563]">{error ?? 'Bilinmeyen bir hata oluştu.'}</p>
        <div className="mt-5 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-xs font-medium border border-[#E2E5EB] rounded-lg text-[#111827] cursor-pointer"
          >
            Geri Dön
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded-lg cursor-pointer"
          >
            Tekrar Dene
          </button>
        </div>
      </div>
    );
  }

  const { survey } = analytics;

  return (
    <div className="space-y-6">
      {/* Report Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#4B5563] bg-white border border-[#E2E5EB] rounded-lg hover:text-[#111827] transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Anketler
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-[#111827] leading-snug">
              {survey.title}
            </h1>
            <p className="mt-1 text-xs font-mono tabular-nums text-[#6B7280]">
              {survey.questions.length} soru ·{' '}
              {survey.isPermanent
                ? 'Süresiz'
                : `Bitiş: ${new Date(survey.expiresAt!).toLocaleDateString('tr-TR')}`}{' '}
              · {analytics.totalResponses} kayıtlı yanıt
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] text-xs font-medium bg-white border border-[#E2E5EB] text-[#111827] rounded-lg hover:bg-[#F3F4F6] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Yenile
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            disabled={exporting}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-medium bg-[#1E3A5F] text-white rounded-lg hover:bg-[#162C49] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exporting ? 'Hazırlanıyor...' : 'Excel (.xlsx) Olarak İndir'}
          </button>
        </div>
      </div>

      {/* 4-Column Bento KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Toplam Yanıt</p>
          <p className="mt-2 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#111827]">
            {analytics.totalResponses}
          </p>
        </div>
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Soru Yanıtlama Oranı</p>
          <p className="mt-2 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#111827]">
            %{analytics.completionRate}
          </p>
        </div>
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Ortalama Tamamlama Süresi</p>
          <p className="mt-2 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-[#111827]">
            {formatDuration(analytics.averageDurationSeconds)}
          </p>
        </div>
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-5">
          <p className="text-xs text-[#6B7280]">Demografik Kırılım</p>
          <p className="mt-2 text-lg sm:text-xl font-semibold text-[#111827]">
            {survey.collectDemographics ? 'Aktif (3 alan)' : 'Kapalı'}
          </p>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#EAECEF] rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('charts')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'charts'
                ? 'bg-white text-[#111827]'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            Grafikler ve Soru Analizi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('table')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'table'
                ? 'bg-white text-[#111827]'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            Ham Yanıt Tablosu ({analytics.totalResponses})
          </button>
        </div>

        {activeTab === 'table' && (
          <div className="relative min-w-[220px]">
            <Search
              className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Yanıtlarda ara..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#E2E5EB] rounded-lg focus:border-[#1E3A5F] focus:outline-none"
            />
          </div>
        )}
      </div>

      {analytics.totalResponses === 0 ? (
        <div className="bg-white border border-[#E2E5EB] rounded-xl p-10 text-center">
          <p className="text-base font-semibold text-[#111827]">Henüz yanıt toplanmadı</p>
          <p className="mt-1.5 text-sm text-[#4B5563]">
            Katılımcılar bu anketi yanıtladıkça grafikler, demografik dağılımlar ve Excel tablosu
            burada otomatik oluşacaktır.
          </p>
        </div>
      ) : activeTab === 'charts' ? (
        <div className="space-y-6">
          {/* Trend + Demographics Bento Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Daily Trend Chart */}
            <section
              className={`${
                analytics.demographics ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-[#E2E5EB] rounded-xl p-6`}
            >
              <h2 className="text-sm font-semibold text-[#111827]">Günlük Katılım Dağılımı</h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Tarihlere göre tamamlanan yanıt sayısı
              </p>
              <div className="mt-5 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.dailyTrend}
                    margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF2" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#6B7280' }}
                      axisLine={{ stroke: '#E2E5EB' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#6B7280' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E2E5EB',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Yanıt" fill="#1E3A5F" radius={[4, 4, 0, 0]} maxBarSize={38} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Demographic Gender Donut Bento Tile */}
            {analytics.demographics && (
              <section className="lg:col-span-5 bg-white border border-[#E2E5EB] rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Demografik Özet · Cinsiyet
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">Katılımcı dağılımı</p>
                </div>

                <div className="h-44 w-full mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.demographics.gender}
                        dataKey="count"
                        nameKey="label"
                        innerRadius={44}
                        outerRadius={70}
                        paddingAngle={2}
                      >
                        {analytics.demographics.gender.map((entry, idx) => (
                          <Cell
                            key={entry.label}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E2E5EB',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[#ECEEF2]">
                  {analytics.demographics.gender.map((item, idx) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="flex items-center gap-2 text-[#374151]">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        {item.label}
                      </span>
                      <span className="font-mono tabular-nums text-[#111827] font-medium">
                        {item.count} (%{item.percentage})
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Participant Device, Browser, OS & Location Bento Grid */}
          {analytics.technical && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
              {/* Device Breakdown */}
              <section className="lg:col-span-4 bg-white border border-[#E2E5EB] rounded-xl p-6">
                <h2 className="text-sm font-semibold text-[#111827]">Cihaz Dağılımı</h2>
                <p className="text-xs text-[#6B7280] mt-0.5">Katılımcı cihaz türleri</p>
                <div className="mt-4 space-y-2.5">
                  {analytics.technical.devices.map((item) => (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#111827] font-medium">{item.label}</span>
                        <span className="font-mono tabular-nums text-[#4B5563]">
                          {item.count} (%{item.percentage})
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#EAECEF] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#1E3A5F]"
                          style={{ width: `${item.percentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {analytics.technical.operatingSystems.length > 0 && (
                  <div className="mt-5 pt-4 border-t border-[#ECEEF2]">
                    <p className="text-xs font-medium text-[#4B5563] mb-2">İşletim Sistemi</p>
                    <div className="space-y-1.5">
                      {analytics.technical.operatingSystems.slice(0, 5).map((item) => (
                        <div key={item.label} className="flex items-center justify-between text-xs">
                          <span className="text-[#374151]">{item.label}</span>
                          <span className="font-mono tabular-nums text-[#111827]">
                            {item.count} (%{item.percentage})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Browser Breakdown */}
              <section className="lg:col-span-4 bg-white border border-[#E2E5EB] rounded-xl p-6">
                <h2 className="text-sm font-semibold text-[#111827]">Tarayıcı Dağılımı</h2>
                <p className="text-xs text-[#6B7280] mt-0.5">Kullanılan web tarayıcıları</p>
                <div className="mt-4 h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.technical.browsers.slice(0, 6)}
                      margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF2" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#4B5563' }}
                        axisLine={{ stroke: '#E2E5EB' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#6B7280' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value) => [`${value} katılımcı`, 'Adet']}
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E2E5EB',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" fill="#3B5B82" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 pt-3 border-t border-[#ECEEF2] space-y-1.5">
                  {analytics.technical.browsers.slice(0, 5).map((item) => (
                    <div key={item.label} className="flex items-center justify-between text-xs">
                      <span className="text-[#374151]">{item.label}</span>
                      <span className="font-mono tabular-nums text-[#111827]">
                        {item.count} (%{item.percentage})
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Location Breakdown */}
              <section className="md:col-span-2 lg:col-span-4 bg-white border border-[#E2E5EB] rounded-xl p-6">
                <h2 className="text-sm font-semibold text-[#111827]">Lokasyon Dağılımı</h2>
                <p className="text-xs text-[#6B7280] mt-0.5">Şehir ve ülke bazlı katılım</p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-[#6B7280] border-b border-[#ECEEF2]">
                        <th className="py-1.5 text-left font-medium">Lokasyon</th>
                        <th className="py-1.5 text-right font-medium">Adet</th>
                        <th className="py-1.5 text-right font-medium">Oran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F4F6]">
                      {analytics.technical.locations.slice(0, 8).map((loc) => (
                        <tr key={loc.label}>
                          <td className="py-2 text-[#111827] pr-2">{loc.label}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-[#374151]">
                            {loc.count}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[#1E3A5F] font-medium">
                            %{loc.percentage}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* Per-Question Analytics Bento Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {analytics.questions.map((qa, idx) => {
              const isTextOnly = qa.type === 'open_ended';
              const colSpan =
                qa.type === 'likert_10' || isTextOnly ? 'lg:col-span-12' : 'lg:col-span-6';

              return (
                <article
                  key={qa.questionId}
                  className={`${colSpan} bg-white border border-[#E2E5EB] rounded-xl p-6 flex flex-col justify-between`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#6B7280]">
                      <span>
                        Soru {idx + 1} · {QUESTION_TYPE_LABELS[qa.type]}
                        {qa.isDemographic ? ' · Demografik' : ''}
                      </span>
                      <span>
                        {qa.answeredCount} yanıt (%{qa.answerRate})
                      </span>
                    </div>

                    <h3 className="mt-2 text-base font-semibold text-[#111827] leading-snug">
                      {qa.text}
                    </h3>

                    {qa.average !== undefined && (
                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-[#374151]">
                        <span>
                          Ortalama: <strong className="text-[#1E3A5F]">{qa.average}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Medyan: <strong>{qa.median}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Min / Maks: <strong>{qa.min}</strong> / <strong>{qa.max}</strong>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Chart or Open-Ended List */}
                  {qa.distribution.length > 0 ? (
                    <div className="mt-5 space-y-5">
                      <div className="h-52 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={qa.distribution}
                            margin={{ top: 8, right: 8, left: -20, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF2" vertical={false} />
                            <XAxis
                              dataKey="label"
                              tick={{ fontSize: 11, fill: '#4B5563' }}
                              interval={0}
                              angle={qa.distribution.length > 5 && qa.type !== 'likert_10' ? -15 : 0}
                              textAnchor={
                                qa.distribution.length > 5 && qa.type !== 'likert_10'
                                  ? 'end'
                                  : 'middle'
                              }
                              height={qa.distribution.length > 5 && qa.type !== 'likert_10' ? 46 : 28}
                              axisLine={{ stroke: '#E2E5EB' }}
                              tickLine={false}
                            />
                            <YAxis
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: '#6B7280' }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              formatter={(value) => [`${value} yanıt`, 'Adet']}
                              contentStyle={{
                                backgroundColor: '#FFFFFF',
                                borderColor: '#E2E5EB',
                                borderRadius: '8px',
                                fontSize: '12px',
                              }}
                            />
                            <Bar dataKey="count" fill="#1E3A5F" radius={[4, 4, 0, 0]} maxBarSize={42} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Compact Breakdown Table */}
                      <div className="overflow-x-auto border-t border-[#ECEEF2] pt-3">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-[#6B7280] border-b border-[#ECEEF2]">
                              <th className="py-1.5 text-left font-medium">Seçenek</th>
                              <th className="py-1.5 text-right font-medium">Adet</th>
                              <th className="py-1.5 text-right font-medium">Oran</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F3F4F6]">
                            {qa.distribution.map((row) => (
                              <tr key={String(row.value)}>
                                <td className="py-1.5 text-[#111827] pr-3">{row.label}</td>
                                <td className="py-1.5 text-right font-mono tabular-nums text-[#374151]">
                                  {row.count}
                                </td>
                                <td className="py-1.5 text-right font-mono tabular-nums text-[#1E3A5F] font-medium">
                                  %{row.percentage}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-[#ECEEF2] border-t border-[#ECEEF2] max-h-64 overflow-y-auto">
                      {(qa.textResponses ?? []).length === 0 ? (
                        <p className="py-4 text-xs text-[#6B7280]">Bu soruya yazılı yanıt verilmedi.</p>
                      ) : (
                        (qa.textResponses ?? []).map((tr) => (
                          <div key={tr.responseId} className="py-2.5 flex items-start justify-between gap-4">
                            <p className="text-sm text-[#111827] leading-relaxed">{tr.value}</p>
                            <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
                              {new Date(tr.submittedAt).toLocaleDateString('tr-TR')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        /* High-Density Raw Responses Data Table */
        <section className="bg-white border border-[#E2E5EB] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FB] border-b border-[#E2E5EB] text-[#4B5563]">
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Tarih</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap text-right">Süre</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Cihaz / OS</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Tarayıcı</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">IP Adresi</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Lokasyon</th>
                  {survey.questions.map((q, idx) => (
                    <th key={q.id} className="py-3 px-4 font-semibold min-w-[160px]">
                      <span className="font-mono text-[#6B7280] mr-1">S{idx + 1}.</span>
                      <span className="line-clamp-1">{q.text}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF2]">
                {filteredResponses.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 px-4 font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                      {new Date(r.submittedAt).toLocaleString('tr-TR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-[#4B5563] whitespace-nowrap">
                      {r.durationSeconds} sn
                    </td>
                    <td className="py-3 px-4 text-[#111827] whitespace-nowrap">
                      {r.meta?.device || '—'} · {r.meta?.os || '—'}
                    </td>
                    <td className="py-3 px-4 text-[#374151] whitespace-nowrap">
                      {r.meta?.browser || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                      {r.meta?.ip || '—'}
                    </td>
                    <td className="py-3 px-4 text-[#111827] whitespace-nowrap">
                      {r.meta?.location || '—'}
                    </td>
                    {survey.questions.map((q) => (
                      <td key={q.id} className="py-3 px-4 text-[#111827] align-top">
                        {formatCellValue(q.type, r.answers?.[q.id])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
