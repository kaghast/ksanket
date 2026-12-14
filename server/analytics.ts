import type {
  AnswerValue,
  DemographicBreakdown,
  OptionStat,
  QuestionAnalytics,
  Survey,
  SurveyAnalytics,
  SurveyQuestion,
  SurveyResponseRecord,
  TechnicalBreakdown,
} from '../src/types/survey.ts';
import { LIKERT_3_LABELS, LIKERT_5_LABELS, QUESTION_TYPE_LABELS } from '../src/types/survey.ts';
import { safeExcelCell } from './security.ts';
import { buildXlsxWorkbook, type XlsxSheet } from './xlsxBuilder.ts';

function isAnswered(val: AnswerValue | undefined): boolean {
  if (val === undefined || val === null || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function computeMedian(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return round1((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return sorted[mid];
}

function formatAnswerDisplay(q: SurveyQuestion, val: AnswerValue | undefined): string {
  if (!isAnswered(val)) return '';
  if (Array.isArray(val)) return val.join(', ');
  if (q.type === 'true_false') return val ? 'Doğru' : 'Yanlış';
  if (q.type === 'likert_3' && typeof val === 'number') {
    return `${val} - ${LIKERT_3_LABELS[val - 1] ?? ''}`;
  }
  if (q.type === 'likert_5' && typeof val === 'number') {
    return `${val} - ${LIKERT_5_LABELS[val - 1] ?? ''}`;
  }
  return String(val);
}

export function computeSurveyAnalytics(
  survey: Survey,
  responses: SurveyResponseRecord[]
): SurveyAnalytics {
  const totalResponses = responses.length;

  let totalDuration = 0;
  let totalAnsweredSlots = 0;
  const totalPossibleSlots = totalResponses * Math.max(1, survey.questions.length);

  // Daily trend aggregation
  const dailyMap = new Map<string, number>();

  for (const r of responses) {
    totalDuration += r.durationSeconds || 0;
    const dayKey = (r.submittedAt || '').slice(0, 10);
    if (dayKey) {
      dailyMap.set(dayKey, (dailyMap.get(dayKey) ?? 0) + 1);
    }
    for (const q of survey.questions) {
      if (isAnswered(r.answers?.[q.id])) {
        totalAnsweredSlots += 1;
      }
    }
  }

  const dailyTrend = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  const averageDurationSeconds =
    totalResponses > 0 ? Math.round(totalDuration / totalResponses) : 0;
  const completionRate =
    totalResponses > 0 ? round1((totalAnsweredSlots / totalPossibleSlots) * 100) : 0;

  const questionAnalytics: QuestionAnalytics[] = survey.questions.map((q) => {
    let answeredCount = 0;
    const distribution: OptionStat[] = [];
    const numericValues: number[] = [];
    const textResponses: Array<{ responseId: string; submittedAt: string; value: string }> = [];

    if (q.type === 'multiple_choice') {
      const counts = new Map<string, number>();
      for (const opt of q.options ?? []) counts.set(opt, 0);

      for (const r of responses) {
        const val = r.answers?.[q.id];
        if (!isAnswered(val)) continue;
        answeredCount += 1;
        if (Array.isArray(val)) {
          for (const item of val) {
            counts.set(item, (counts.get(item) ?? 0) + 1);
          }
        } else if (typeof val === 'string') {
          counts.set(val, (counts.get(val) ?? 0) + 1);
        }
      }

      for (const [label, count] of counts.entries()) {
        distribution.push({
          label,
          value: label,
          count,
          percentage: answeredCount > 0 ? round1((count / answeredCount) * 100) : 0,
        });
      }
    } else if (q.type === 'true_false') {
      let trueCount = 0;
      let falseCount = 0;
      for (const r of responses) {
        const val = r.answers?.[q.id];
        if (typeof val !== 'boolean') continue;
        answeredCount += 1;
        if (val) trueCount += 1;
        else falseCount += 1;
      }
      distribution.push(
        {
          label: 'Doğru',
          value: 'true',
          count: trueCount,
          percentage: answeredCount > 0 ? round1((trueCount / answeredCount) * 100) : 0,
        },
        {
          label: 'Yanlış',
          value: 'false',
          count: falseCount,
          percentage: answeredCount > 0 ? round1((falseCount / answeredCount) * 100) : 0,
        }
      );
    } else if (
      q.type === 'likert_3' ||
      q.type === 'likert_5' ||
      q.type === 'likert_10' ||
      q.type === 'rating'
    ) {
      const maxScale = q.type === 'likert_3' ? 3 : q.type === 'likert_10' ? 10 : 5;
      const buckets = new Map<number, number>();
      for (let v = 1; v <= maxScale; v += 1) buckets.set(v, 0);

      for (const r of responses) {
        const val = r.answers?.[q.id];
        const num = typeof val === 'number' ? val : Number(val);
        if (!Number.isInteger(num) || num < 1 || num > maxScale) continue;
        answeredCount += 1;
        numericValues.push(num);
        buckets.set(num, (buckets.get(num) ?? 0) + 1);
      }

      for (let v = 1; v <= maxScale; v += 1) {
        const count = buckets.get(v) ?? 0;
        let label = String(v);
        if (q.type === 'likert_3') label = LIKERT_3_LABELS[v - 1];
        else if (q.type === 'likert_5') label = LIKERT_5_LABELS[v - 1];
        else if (q.type === 'rating') label = `${v} Puan`;

        distribution.push({
          label,
          value: v,
          count,
          percentage: answeredCount > 0 ? round1((count / answeredCount) * 100) : 0,
        });
      }
    } else {
      // short_text or open_ended
      const freq = new Map<string, number>();
      for (const r of responses) {
        const val = r.answers?.[q.id];
        if (typeof val !== 'string' || !val.trim()) continue;
        const clean = val.trim();
        answeredCount += 1;
        textResponses.push({
          responseId: r.id,
          submittedAt: r.submittedAt,
          value: clean,
        });
        if (q.type === 'short_text') {
          freq.set(clean, (freq.get(clean) ?? 0) + 1);
        }
      }
      if (q.type === 'short_text') {
        const topEntries = Array.from(freq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10);
        for (const [label, count] of topEntries) {
          distribution.push({
            label,
            value: label,
            count,
            percentage: answeredCount > 0 ? round1((count / answeredCount) * 100) : 0,
          });
        }
      }
    }

    const sortedNums = [...numericValues].sort((a, b) => a - b);
    const avg =
      sortedNums.length > 0
        ? round1(sortedNums.reduce((acc, n) => acc + n, 0) / sortedNums.length)
        : undefined;

    return {
      questionId: q.id,
      text: q.text,
      type: q.type,
      isDemographic: Boolean(q.isDemographic),
      demographicKey: q.demographicKey,
      answeredCount,
      skippedCount: Math.max(0, totalResponses - answeredCount),
      answerRate: totalResponses > 0 ? round1((answeredCount / totalResponses) * 100) : 0,
      distribution,
      average: avg,
      median: sortedNums.length > 0 ? computeMedian(sortedNums) : undefined,
      min: sortedNums.length > 0 ? sortedNums[0] : undefined,
      max: sortedNums.length > 0 ? sortedNums[sortedNums.length - 1] : undefined,
      textResponses: textResponses.length > 0 ? textResponses.slice(0, 100) : undefined,
    };
  });

  let demographics: DemographicBreakdown | null = null;
  if (survey.collectDemographics) {
    const ageQ = questionAnalytics.find((q) => q.demographicKey === 'age');
    const genderQ = questionAnalytics.find((q) => q.demographicKey === 'gender');
    const occQ = questionAnalytics.find((q) => q.demographicKey === 'occupation');
    demographics = {
      age: ageQ?.distribution ?? [],
      gender: genderQ?.distribution ?? [],
      occupation: occQ?.distribution ?? [],
    };
  }

  const buildMetaStats = (selector: (r: SurveyResponseRecord) => string): OptionStat[] => {
    const counts = new Map<string, number>();
    for (const r of responses) {
      const label = selector(r).trim() || 'Bilinmiyor';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([label, count]) => ({
        label,
        value: label,
        count,
        percentage: totalResponses > 0 ? round1((count / totalResponses) * 100) : 0,
      }));
  };

  const technical: TechnicalBreakdown = {
    devices: buildMetaStats((r) => r.meta?.device || 'Bilinmiyor'),
    browsers: buildMetaStats((r) => r.meta?.browser || 'Bilinmiyor'),
    operatingSystems: buildMetaStats((r) => r.meta?.os || 'Bilinmiyor'),
    locations: buildMetaStats((r) => r.meta?.location || 'Bilinmiyor'),
  };

  return {
    survey: { ...survey, responseCount: totalResponses },
    totalResponses,
    averageDurationSeconds,
    completionRate,
    dailyTrend,
    demographics,
    technical,
    questions: questionAnalytics,
    recentResponses: responses.slice(0, 200),
  };
}

export async function generateSurveyExcelBuffer(
  survey: Survey,
  responses: SurveyResponseRecord[]
): Promise<Buffer> {
  const analytics = computeSurveyAnalytics(survey, responses);
  const sheets: XlsxSheet[] = [];

  // ---- Sheet 1: Özet ve İstatistikler ----
  const summaryRows: Array<Array<string | number>> = [
    [
      safeExcelCell(survey.title),
      'Anket Özeti',
      'Toplam Yanıt Sayısı',
      analytics.totalResponses,
      `${analytics.completionRate}%`,
    ],
    [
      safeExcelCell(survey.description),
      'Geçerlilik',
      survey.isPermanent ? 'Süresiz' : `Bitiş: ${survey.expiresAt ?? '-'}`,
      `${analytics.averageDurationSeconds} sn (ort.)`,
      '',
    ],
    ['', '', '', '', ''],
  ];

  for (const qa of analytics.questions) {
    if (qa.average !== undefined) {
      summaryRows.push([
        safeExcelCell(qa.text),
        QUESTION_TYPE_LABELS[qa.type],
        `Ortalama: ${qa.average} | Medyan: ${qa.median ?? '-'}`,
        qa.answeredCount,
        `${qa.answerRate}%`,
      ]);
    }
    if (qa.distribution.length > 0) {
      for (const dist of qa.distribution) {
        summaryRows.push([
          safeExcelCell(qa.text),
          QUESTION_TYPE_LABELS[qa.type],
          safeExcelCell(dist.label),
          dist.count,
          `${dist.percentage}%`,
        ]);
      }
    } else {
      summaryRows.push([
        safeExcelCell(qa.text),
        QUESTION_TYPE_LABELS[qa.type],
        'Açık uçlu yanıt sayısı',
        qa.answeredCount,
        `${qa.answerRate}%`,
      ]);
    }
  }

  sheets.push({
    name: 'Özet ve İstatistikler',
    headers: ['Soru / Bölüm', 'Soru Tipi', 'Seçenek / Metrik', 'Adet / Değer', 'Oran (%)'],
    columnWidths: [46, 22, 32, 16, 14],
    rows: summaryRows,
  });

  // ---- Sheet 2: Ham Yanıtlar ----
  const rawHeaders = [
    'Yanıt No',
    'Gönderim Tarihi',
    'Süre (sn)',
    'Cihaz',
    'İşletim Sistemi',
    'Tarayıcı',
    'IP Adresi',
    'Lokasyon',
    ...survey.questions.map((q) => q.text.slice(0, 60)),
  ];
  const rawWidths = [
    22,
    22,
    12,
    14,
    16,
    16,
    18,
    26,
    ...survey.questions.map((q) => (q.type === 'open_ended' ? 38 : 24)),
  ];
  const rawRows: Array<Array<string | number>> = responses.map((r) => [
    safeExcelCell(r.id),
    new Date(r.submittedAt).toLocaleString('tr-TR'),
    r.durationSeconds ?? 0,
    safeExcelCell(r.meta?.device || 'Bilinmiyor'),
    safeExcelCell(r.meta?.os || 'Bilinmiyor'),
    safeExcelCell(r.meta?.browser || 'Bilinmiyor'),
    safeExcelCell(r.meta?.ip || 'Bilinmiyor'),
    safeExcelCell(r.meta?.location || 'Bilinmiyor'),
    ...survey.questions.map((q) => safeExcelCell(formatAnswerDisplay(q, r.answers?.[q.id]))),
  ]);

  sheets.push({
    name: 'Ham Yanıtlar',
    headers: rawHeaders,
    columnWidths: rawWidths,
    rows: rawRows,
  });

  // ---- Sheet 3: Demografik Dağılım (if enabled) ----
  if (analytics.demographics) {
    const demoRows: Array<Array<string | number>> = [];
    const appendGroup = (category: string, items: OptionStat[]) => {
      for (const item of items) {
        demoRows.push([
          category,
          safeExcelCell(item.label),
          item.count,
          `${item.percentage}%`,
        ]);
      }
    };

    appendGroup('Yaş Aralığı', analytics.demographics.age);
    appendGroup('Cinsiyet', analytics.demographics.gender);
    appendGroup('Meslek (İlk 10)', analytics.demographics.occupation);

    sheets.push({
      name: 'Demografik Dağılım',
      headers: ['Kategori', 'Değer', 'Katılımcı Sayısı', 'Oran (%)'],
      columnWidths: [20, 32, 18, 14],
      rows: demoRows,
    });
  }

  // ---- Sheet 4: Cihaz ve Lokasyon ----
  const techRows: Array<Array<string | number>> = [];
  const appendTech = (category: string, items: OptionStat[]) => {
    for (const item of items) {
      techRows.push([
        category,
        safeExcelCell(item.label),
        item.count,
        `${item.percentage}%`,
      ]);
    }
  };
  appendTech('Cihaz', analytics.technical.devices);
  appendTech('Tarayıcı', analytics.technical.browsers);
  appendTech('İşletim Sistemi', analytics.technical.operatingSystems);
  appendTech('Lokasyon', analytics.technical.locations);

  sheets.push({
    name: 'Cihaz ve Lokasyon',
    headers: ['Kategori', 'Değer', 'Katılımcı Sayısı', 'Oran (%)'],
    columnWidths: [20, 32, 18, 14],
    rows: techRows,
  });

  return buildXlsxWorkbook(sheets);
}
