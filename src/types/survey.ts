export type QuestionType =
  | 'multiple_choice'
  | 'open_ended'
  | 'short_text'
  | 'true_false'
  | 'likert_3'
  | 'likert_5'
  | 'likert_10'
  | 'rating';

export type DemographicField = 'age' | 'gender' | 'occupation';

export interface SurveyQuestion {
  id: string;
  text: string;
  description?: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  allowMultiple?: boolean;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  isDemographic?: boolean;
  demographicKey?: DemographicField;
}

export interface Survey {
  id: string;
  title: string;
  description: string;
  isPermanent: boolean;
  expiresAt: string | null;
  collectDemographics: boolean;
  isActive: boolean;
  isFeatured: boolean;
  showQuestionMap: boolean;
  completionMessage: string;
  questions: SurveyQuestion[];
  createdAt: string;
  updatedAt: string;
  responseCount?: number;
}

export type AnswerValue = string | number | boolean | string[] | null;

export interface ParticipantMeta {
  ip: string;
  location: string;
  country: string;
  city: string;
  device: string;
  os: string;
  browser: string;
  timezone?: string;
}

export interface SurveyResponseRecord {
  id: string;
  surveyId: string;
  sessionId: string;
  answers: Record<string, AnswerValue>;
  durationSeconds: number;
  submittedAt: string;
  meta?: ParticipantMeta;
}

export interface SurveyDraft {
  surveyId: string;
  sessionId: string;
  answers: Record<string, AnswerValue>;
  currentIndex: number;
  startedAt: number;
  updatedAt: number;
}

export interface OptionStat {
  label: string;
  value: string | number;
  count: number;
  percentage: number;
}

export interface QuestionAnalytics {
  questionId: string;
  text: string;
  type: QuestionType;
  isDemographic: boolean;
  demographicKey?: DemographicField;
  answeredCount: number;
  skippedCount: number;
  answerRate: number;
  distribution: OptionStat[];
  average?: number;
  median?: number;
  min?: number;
  max?: number;
  textResponses?: Array<{
    responseId: string;
    submittedAt: string;
    value: string;
  }>;
}

export interface DemographicBreakdown {
  age: OptionStat[];
  gender: OptionStat[];
  occupation: OptionStat[];
}

export interface TechnicalBreakdown {
  devices: OptionStat[];
  browsers: OptionStat[];
  operatingSystems: OptionStat[];
  locations: OptionStat[];
}

export interface SurveyAnalytics {
  survey: Survey;
  totalResponses: number;
  averageDurationSeconds: number;
  completionRate: number;
  dailyTrend: Array<{ date: string; count: number }>;
  demographics: DemographicBreakdown | null;
  technical: TechnicalBreakdown;
  questions: QuestionAnalytics[];
  recentResponses: SurveyResponseRecord[];
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Çoktan Seçmeli',
  open_ended: 'Açık Uçlu (Paragraf)',
  short_text: 'Açık Uçlu (Tek Satır)',
  true_false: 'Doğru / Yanlış',
  likert_3: "3'lü Likert",
  likert_5: "5'li Likert",
  likert_10: "10'lu Likert",
  rating: 'Puanlama (1-5)',
};

export const LIKERT_3_LABELS = ['Katılmıyorum', 'Kararsızım', 'Katılıyorum'];

export const LIKERT_5_LABELS = [
  'Kesinlikle Katılmıyorum',
  'Katılmıyorum',
  'Kararsızım',
  'Katılıyorum',
  'Kesinlikle Katılıyorum',
];

export function createDemographicQuestions(): SurveyQuestion[] {
  return [
    {
      id: 'demo_age',
      text: 'Yaş aralığınız nedir?',
      type: 'multiple_choice',
      required: true,
      allowMultiple: false,
      options: ['18 - 24', '25 - 34', '35 - 44', '45 - 54', '55 ve üzeri'],
      isDemographic: true,
      demographicKey: 'age',
    },
    {
      id: 'demo_gender',
      text: 'Cinsiyetiniz nedir?',
      type: 'multiple_choice',
      required: true,
      allowMultiple: false,
      options: ['Kadın', 'Erkek', 'Belirtmek istemiyorum'],
      isDemographic: true,
      demographicKey: 'gender',
    },
    {
      id: 'demo_occupation',
      text: 'Mesleğiniz / Çalışma durumunuz nedir?',
      type: 'short_text',
      required: true,
      description: 'Örn. Yazılım Mühendisi, Öğretmen, Öğrenci, Kamu Personeli',
      isDemographic: true,
      demographicKey: 'occupation',
    },
  ];
}
