import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';

// Coolify sunucunuzun genel adresini buraya veya EXPO_PUBLIC_API_URL değişkenine tanımlayın
const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';
const DRAFT_PREFIX = 'anketmetrik_rn_draft_';

const LIKERT_3 = ['Katılmıyorum', 'Kararsızım', 'Katılıyorum'];
const LIKERT_5 = [
  'Kesinlikle Katılmıyorum',
  'Katılmıyorum',
  'Kararsızım',
  'Katılıyorum',
  'Kesinlikle Katılıyorum',
];

function isAnswered(val) {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

export default function App() {
  const [surveys, setSurveys] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [activeSurvey, setActiveSurvey] = useState(null);
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const startedAtRef = useRef(Date.now());
  const sessionIdRef = useRef(`rn_${Date.now().toString(36)}`);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/surveys`);
      const data = await res.json();
      const list = Array.isArray(data.surveys) ? data.surveys : [];
      setSurveys(list);

      const loadedDrafts = {};
      for (const s of list) {
        const raw = await AsyncStorage.getItem(`${DRAFT_PREFIX}${s.id}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.answers && Object.values(parsed.answers).some(isAnswered)) {
            loadedDrafts[s.id] = parsed;
          }
        }
      }
      setDrafts(loadedDrafts);
    } catch {
      setError('Sunucuya bağlanılamadı. API adresini kontrol edin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  // Auto-save progress to AsyncStorage without reloading questions
  useEffect(() => {
    if (!activeSurvey || done) return;
    AsyncStorage.setItem(
      `${DRAFT_PREFIX}${activeSurvey.id}`,
      JSON.stringify({
        surveyId: activeSurvey.id,
        answers,
        step,
        startedAt: startedAtRef.current,
        sessionId: sessionIdRef.current,
      })
    ).catch(() => {});
  }, [activeSurvey, answers, step, done]);

  const openSurvey = async (survey) => {
    setError(null);
    setDone(false);
    const saved = drafts[survey.id];
    if (saved) {
      setAnswers(saved.answers || {});
      setStep(Math.min(saved.step || 0, Math.max(0, survey.questions.length - 1)));
      startedAtRef.current = saved.startedAt || Date.now();
      sessionIdRef.current = saved.sessionId || `rn_${Date.now().toString(36)}`;
    } else {
      setAnswers({});
      setStep(0);
      startedAtRef.current = Date.now();
      sessionIdRef.current = `rn_${Date.now().toString(36)}`;
    }
    setActiveSurvey(survey);
  };

  const progress = useMemo(() => {
    if (!activeSurvey) return { completed: 0, remaining: 100 };
    const total = activeSurvey.questions.length || 1;
    const count = activeSurvey.questions.filter((q) => isAnswered(answers[q.id])).length;
    const completed = Math.round((count / total) * 100);
    return { completed, remaining: Math.max(0, 100 - completed) };
  }, [activeSurvey, answers]);

  const submitSurvey = async () => {
    if (!activeSurvey) return;
    const missingIdx = activeSurvey.questions.findIndex(
      (q) => q.required && !isAnswered(answers[q.id])
    );
    if (missingIdx !== -1) {
      setStep(missingIdx);
      setError(`${missingIdx + 1}. soru zorunludur.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const durationSeconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      const res = await fetch(`${API_BASE_URL}/api/surveys/${activeSurvey.id}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          answers,
          durationSeconds,
        }),
      });
      if (!res.ok) throw new Error('Gönderim başarısız.');
      await AsyncStorage.removeItem(`${DRAFT_PREFIX}${activeSurvey.id}`);
      setDone(true);
    } catch {
      setError('Yanıtınız gönderilemedi. Bağlantınızı kontrol edin.');
    } finally {
      setSubmitting(false);
    }
  };

  if (activeSurvey) {
    const q = activeSurvey.questions[step];
    const currentVal = q ? answers[q.id] : null;
    const setVal = (v) => {
      setError(null);
      setAnswers((prev) => ({ ...prev, [q.id]: v }));
    };

    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="dark" />
        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Pressable
                onPress={() => {
                  setActiveSurvey(null);
                  loadDirectory();
                }}
              >
                <Text style={styles.link}>Kaydet ve Çık</Text>
              </Pressable>
              <Text style={styles.monoText}>
                %{progress.remaining} kaldı · {step + 1}/{activeSurvey.questions.length}
              </Text>
            </View>

            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress.completed}%` }]} />
            </View>

            {done ? (
              <View style={styles.centerBlock}>
                <Text style={styles.title}>Yanıtınız Kaydedildi</Text>
                <Text style={styles.subtitle}>Katılımınız için teşekkür ederiz.</Text>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    setActiveSurvey(null);
                    loadDirectory();
                  }}
                >
                  <Text style={styles.primaryBtnText}>Anketlere Dön</Text>
                </Pressable>
              </View>
            ) : (
              q && (
                <View style={{ marginTop: 20 }}>
                  <Text style={styles.questionText}>
                    {step + 1}. {q.text}
                  </Text>

                  {q.type === 'multiple_choice' &&
                    (q.options || []).map((opt) => {
                      const active = q.allowMultiple
                        ? Array.isArray(currentVal) && currentVal.includes(opt)
                        : currentVal === opt;
                      return (
                        <Pressable
                          key={opt}
                          style={[styles.optionBtn, active && styles.optionBtnActive]}
                          onPress={() => {
                            if (q.allowMultiple) {
                              const arr = Array.isArray(currentVal) ? currentVal : [];
                              setVal(arr.includes(opt) ? arr.filter((x) => x !== opt) : [...arr, opt]);
                            } else {
                              setVal(opt);
                            }
                          }}
                        >
                          <Text style={[styles.optionText, active && styles.optionTextActive]}>
                            {opt}
                          </Text>
                        </Pressable>
                      );
                    })}

                  {q.type === 'true_false' && (
                    <View style={styles.rowGap}>
                      {[
                        { label: 'Doğru', val: true },
                        { label: 'Yanlış', val: false },
                      ].map((item) => (
                        <Pressable
                          key={item.label}
                          style={[
                            styles.optionBtn,
                            { flex: 1 },
                            currentVal === item.val && styles.optionBtnActive,
                          ]}
                          onPress={() => setVal(item.val)}
                        >
                          <Text
                            style={[
                              styles.optionText,
                              { textAlign: 'center' },
                              currentVal === item.val && styles.optionTextActive,
                            ]}
                          >
                            {item.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {(q.type === 'likert_3' || q.type === 'likert_5') &&
                    (q.type === 'likert_3' ? LIKERT_3 : LIKERT_5).map((label, i) => {
                      const score = i + 1;
                      const active = currentVal === score;
                      return (
                        <Pressable
                          key={score}
                          style={[styles.optionBtn, active && styles.optionBtnActive]}
                          onPress={() => setVal(score)}
                        >
                          <Text style={[styles.optionText, active && styles.optionTextActive]}>
                            {score} — {label}
                          </Text>
                        </Pressable>
                      );
                    })}

                  {(q.type === 'likert_10' || q.type === 'rating') && (
                    <View style={styles.scaleGrid}>
                      {Array.from({ length: q.type === 'likert_10' ? 10 : 5 }, (_, i) => i + 1).map(
                        (score) => {
                          const active = currentVal === score;
                          return (
                            <Pressable
                              key={score}
                              style={[styles.scaleCell, active && styles.optionBtnActive]}
                              onPress={() => setVal(score)}
                            >
                              <Text style={[styles.optionText, active && styles.optionTextActive]}>
                                {score}
                              </Text>
                            </Pressable>
                          );
                        }
                      )}
                    </View>
                  )}

                  {(q.type === 'short_text' || q.type === 'open_ended') && (
                    <TextInput
                      style={[styles.input, q.type === 'open_ended' && { height: 120 }]}
                      multiline={q.type === 'open_ended'}
                      value={typeof currentVal === 'string' ? currentVal : ''}
                      onChangeText={setVal}
                      placeholder="Yanıtınızı yazınız..."
                    />
                  )}

                  {error && <Text style={styles.errorText}>{error}</Text>}

                  <View style={[styles.rowBetween, { marginTop: 24 }]}>
                    <Pressable
                      disabled={step === 0}
                      style={[styles.secondaryBtn, step === 0 && { opacity: 0.4 }]}
                      onPress={() => setStep((s) => Math.max(0, s - 1))}
                    >
                      <Text style={styles.secondaryBtnText}>Önceki</Text>
                    </Pressable>

                    {step === activeSurvey.questions.length - 1 ? (
                      <Pressable
                        disabled={submitting}
                        style={styles.primaryBtn}
                        onPress={submitSurvey}
                      >
                        <Text style={styles.primaryBtnText}>
                          {submitting ? 'Gönderiliyor...' : 'Tamamla'}
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        style={styles.primaryBtn}
                        onPress={() => {
                          if (q.required && !isAnswered(currentVal)) {
                            setError('Bu soru zorunludur.');
                            return;
                          }
                          setStep((s) => s + 1);
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Sonraki</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              )
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.brand}>AnketMetrik</Text>
        <Text style={styles.subtitle}>Aktif Araştırmalar ve Anketler</Text>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color="#1E3A5F" />
        ) : error ? (
          <View style={styles.card}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable style={styles.primaryBtn} onPress={loadDirectory}>
              <Text style={styles.primaryBtnText}>Tekrar Dene</Text>
            </Pressable>
          </View>
        ) : (
          surveys.map((survey) => {
            const draft = drafts[survey.id];
            const total = survey.questions.length || 1;
            const answered = draft
              ? survey.questions.filter((q) => isAnswered(draft.answers[q.id])).length
              : 0;
            const remaining = Math.max(0, 100 - Math.round((answered / total) * 100));

            return (
              <View key={survey.id} style={styles.card}>
                <Text style={styles.monoText}>
                  {survey.questions.length} soru · {survey.isPermanent ? 'Süresiz' : 'Süreli'}
                  {draft ? ` · %${remaining} kaldı` : ''}
                </Text>
                <Text style={styles.title}>{survey.title}</Text>
                {survey.description ? (
                  <Text style={styles.body}>{survey.description}</Text>
                ) : null}
                <Pressable style={styles.primaryBtn} onPress={() => openSurvey(survey)}>
                  <Text style={styles.primaryBtnText}>
                    {draft ? 'Kaldığın Yerden Devam Et' : 'Ankete Başla'}
                  </Text>
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F7F9' },
  container: { padding: 16, gap: 12 },
  brand: { fontSize: 24, fontWeight: '700', color: '#111827' },
  subtitle: { fontSize: 14, color: '#4B5563', marginBottom: 8 },
  card: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E5EB',
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    gap: 10,
  },
  title: { fontSize: 18, fontWeight: '600', color: '#111827' },
  body: { fontSize: 14, color: '#4B5563', lineHeight: 20 },
  monoText: { fontSize: 12, color: '#6B7280' },
  link: { fontSize: 14, fontWeight: '500', color: '#1E3A5F' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', gap: 10 },
  progressTrack: { height: 8, backgroundColor: '#EAECEF', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#1E3A5F' },
  questionText: { fontSize: 17, fontWeight: '600', color: '#111827', marginBottom: 14 },
  optionBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E5EB',
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    justifyContent: 'center',
  },
  optionBtnActive: { backgroundColor: '#1E3A5F', borderColor: '#1E3A5F' },
  optionText: { fontSize: 14, color: '#111827' },
  optionTextActive: { color: '#FFFFFF', fontWeight: '600' },
  scaleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  scaleCell: {
    width: '18%',
    minHeight: 46,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E5EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E2E5EB',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    backgroundColor: '#FFFFFF',
    textAlignVertical: 'top',
  },
  primaryBtn: {
    backgroundColor: '#1E3A5F',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#E2E5EB',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  secondaryBtnText: { color: '#111827', fontSize: 14, fontWeight: '500' },
  errorText: { color: '#B91C1C', fontSize: 13, marginTop: 6 },
  centerBlock: { alignItems: 'center', paddingVertical: 24, gap: 12 },
});
