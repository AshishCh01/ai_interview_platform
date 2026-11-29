import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  ChevronRight,
  RotateCcw,
  BarChart2,
  Lightbulb,
  Loader2,
  History,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, extractApiError } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import {
  PageHeader,
  MetricCard,
  ErrorState,
  StatusBadge,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

const CATEGORIES = [
  { key: 'all', label: 'Mixed Topics' },
  { key: 'dsa', label: 'DSA' },
  { key: 'system_design', label: 'System Design' },
  { key: 'behavioral', label: 'Behavioral' },
  { key: 'javascript', label: 'JavaScript' },
  { key: 'python', label: 'Python' },
  { key: 'sql', label: 'SQL' },
];

const DIFFS = [
  { key: 'all', label: 'Mixed' },
  { key: 'easy', label: 'Easy' },
  { key: 'medium', label: 'Medium' },
  { key: 'hard', label: 'Hard' },
];

interface PracticeQuestion {
  id: string;
  text: string;
  category: string;
  difficulty: string;
  hint?: string | null;
}

interface PracticeSession {
  session_id: string;
  category: string;
  difficulty: string;
  num_questions: number;
  requested_questions?: number;
  bank_available?: number;
  ai_generated_count?: number;
  truncated?: boolean;
  questions: PracticeQuestion[];
}

interface AvailabilityInfo {
  category: string;
  difficulty: string;
  available: number;
  total_bank: number;
  ai_topup_supported?: boolean;
  by_category?: Record<string, number>;
  by_difficulty?: Record<string, number>;
}

interface AnswerFeedback {
  ai_score: number;
  ai_feedback: string;
  strengths?: string[];
  missing_concepts?: string[];
  eval_source?: 'gemini' | 'fallback' | string;
  question?: { text: string; sample_answer?: string | null };
}

function diffTone(d: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (d === 'easy') return 'success';
  if (d === 'medium') return 'warning';
  if (d === 'hard') return 'danger';
  return 'neutral';
}

function scoreTone(v: number): 'success' | 'warning' | 'danger' {
  if (v >= 70) return 'success';
  if (v >= 45) return 'warning';
  return 'danger';
}

export default function PracticeInterview() {
  const [phase, setPhase] = useState<'setup' | 'interview' | 'finished'>('setup');
  const [cat, setCat] = useState('all');
  const [diff, setDiff] = useState('all');
  const [numQ, setNumQ] = useState<number[]>([5]);
  const [allowAiTopup, setAllowAiTopup] = useState(true);
  const [availability, setAvailability] = useState<AvailabilityInfo | null>(null);
  const [availLoading, setAvailLoading] = useState(false);
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [qIdx, setQIdx] = useState(0);
  const [answer, setAnswer] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [answers, setAnswers] = useState<Array<{ q: string; score: number; feedback: string }>>([]);
  const [timer, setTimer] = useState(120);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const navigate = useNavigate();

  useEffect(() => {
    if (phase !== 'setup') return;
    let cancelled = false;
    setAvailLoading(true);
    authFetch(
      `/interview/availability?category=${encodeURIComponent(cat)}&difficulty=${encodeURIComponent(diff)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AvailabilityInfo | null) => {
        if (!cancelled && data) {
          setAvailability(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAvailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [phase, cat, diff]);

  const effectiveMaxQ =
    !allowAiTopup && availability && availability.available > 0
      ? Math.min(20, availability.available)
      : 20;

  useEffect(() => {
    if (numQ[0] > effectiveMaxQ) {
      setNumQ([effectiveMaxQ]);
    }
  }, [effectiveMaxQ, numQ]);

  useEffect(() => {
    if (phase !== 'interview') return;
    timerRef.current = setInterval(() => {
      setTimer((t) => {
        if (t <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [phase, qIdx]);

  const startSession = async () => {
    setStarting(true);
    setError('');
    try {
      const res = await authFetch('/interview/sessions', {
        method: 'POST',
        body: JSON.stringify({
          category: cat,
          difficulty: diff,
          num_questions: numQ[0],
          allow_ai_topup: allowAiTopup,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(extractApiError(err, `Failed to start session (${res.status})`));
      }
      const data: PracticeSession = await res.json();
      if (data.ai_generated_count && data.ai_generated_count > 0) {
        toast.success(
          `Loaded ${data.bank_available ?? 0} bank + ${data.ai_generated_count} AI-generated questions.`,
        );
      } else if (data.truncated) {
        toast.info(
          `Started with ${data.num_questions} available questions (requested ${data.requested_questions ?? numQ[0]}).`,
        );
      }
      setSession(data);
      setPhase('interview');
      setQIdx(0);
      setAnswer('');
      setFeedback(null);
      setAnswers([]);
      setShowHint(false);
      setTimer(120);
      startTimeRef.current = Date.now();
    } catch (err: any) {
      setError(err?.message || 'Unable to start practice session.');
    } finally {
      setStarting(false);
    }
  };

  const submitAnswer = async () => {
    if (!session || submitting) return;
    if (answer.trim().length < 3) {
      setError('Please enter at least 3 characters before submitting.');
      return;
    }
    setError('');
    setSubmitting(true);
    if (timerRef.current) clearInterval(timerRef.current);

    const q = session.questions[qIdx];
    const timeTaken = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    try {
      const res = await authFetch(`/interview/sessions/${session.session_id}/answer`, {
        method: 'POST',
        body: JSON.stringify({ question_id: q.id, user_answer: answer.trim(), time_taken: timeTaken }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(extractApiError(err, `Failed to submit answer (${res.status})`));
      }
      const data: AnswerFeedback = await res.json();
      setFeedback(data);
      setAnswers((prev) => [...prev, { q: q.text, score: data.ai_score, feedback: data.ai_feedback }]);
    } catch (err: any) {
      setError(err?.message || 'Unable to evaluate answer.');
    } finally {
      setSubmitting(false);
    }
  };

  const finishSession = async () => {
    if (!session) return;
    try {
      const res = await authFetch(`/interview/sessions/${session.session_id}/finish`, {
        method: 'POST',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(extractApiError(err, 'Failed to finalize session'));
      }
      setPhase('finished');
    } catch (err: any) {
      setError(err?.message || 'Could not finalize practice session.');
    }
  };

  const nextQuestion = () => {
    if (!session) return;
    if (qIdx >= session.questions.length - 1) {
      finishSession();
      return;
    }
    setQIdx((i) => i + 1);
    setAnswer('');
    setFeedback(null);
    setShowHint(false);
    setError('');
    setTimer(120);
    startTimeRef.current = Date.now();
  };

  const avgScore = answers.length
    ? Math.round((answers.reduce((s, a) => s + a.score, 0) / answers.length) * 10) / 10
    : 0;
  const mm = String(Math.floor(timer / 60)).padStart(2, '0');
  const ss = String(timer % 60).padStart(2, '0');

  return (
    <AppShell pageTitle="Practice Bank">
      <div className="max-w-4xl mx-auto space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Workspace', to: '/dashboard' },
            { label: 'Practice Bank' },
          ]}
          title="Question Bank Practice"
          description="Timed technical and behavioral questions with instant scoring and sample reference answers."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/interview-history">
                <History className="size-3.5" />
                Session History
              </Link>
            </Button>
          }
        />

        {error && <ErrorState message={error} />}

        {/* SETUP */}
        {phase === 'setup' && (
          <div className="space-y-4">
            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">Topic Category</CardTitle>
                <CardDescription className="text-xs">
                  Filter questions by domain or practice a mixed set
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setCat(c.key)}
                      className={cn(
                        'px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                        cat === c.key
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Difficulty</CardTitle>
                  <CardDescription className="text-xs">Target complexity</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {DIFFS.map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setDiff(d.key)}
                        className={cn(
                          'px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                          diff === d.key
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-medium">Questions</CardTitle>
                      <CardDescription className="text-xs">
                        {availLoading
                          ? 'Checking bank availability…'
                          : availability
                            ? `${availability.available} matching in bank (max ${effectiveMaxQ})`
                            : '1 to 20 questions'}
                      </CardDescription>
                    </div>
                    <span className="text-lg font-semibold font-mono tabular-nums">{numQ[0]}</span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[3, 5, 10, 15].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={!allowAiTopup && availability !== null && preset > effectiveMaxQ}
                        onClick={() => setNumQ([Math.min(preset, effectiveMaxQ)])}
                        className={cn(
                          'px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                          numQ[0] === preset
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {preset}Q
                      </button>
                    ))}
                  </div>
                  <Slider
                    value={numQ}
                    onValueChange={setNumQ}
                    min={1}
                    max={effectiveMaxQ}
                    step={1}
                    aria-label="Number of practice questions"
                  />
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                    <div className="text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">AI Top-Up</span> when bank is short
                    </div>
                    <Switch
                      checked={allowAiTopup}
                      onCheckedChange={setAllowAiTopup}
                      aria-label="Allow AI top-up for missing questions"
                    />
                  </div>
                  {availability && availability.available < numQ[0] && (
                    <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                      <AlertCircle className="size-3.5 text-warning shrink-0 mt-0.5" />
                      <span>
                        Only <strong>{availability.available}</strong> matching{' '}
                        {availability.available === 1 ? 'question' : 'questions'} in bank.{' '}
                        {allowAiTopup && availability.ai_topup_supported
                          ? `AI will generate ${numQ[0] - availability.available} more on start.`
                          : allowAiTopup
                            ? 'AI top-up will fill the gap if Gemini is configured; otherwise the session will use available questions.'
                            : 'Turn on AI Top-Up or lower the count.'}
                      </span>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="flex justify-end">
              <Button
                onClick={startSession}
                disabled={starting || (availability !== null && availability.available === 0 && !allowAiTopup)}
              >
                {starting && <Loader2 className="size-4 animate-spin" />}
                {starting ? 'Preparing session…' : 'Start Practice Session'}
              </Button>
            </div>
          </div>
        )}

        {/* INTERVIEW */}
        {phase === 'interview' && session && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>
                    Question {qIdx + 1} of {session.questions.length}
                  </span>
                  <span className="font-mono tabular-nums">
                    {Math.round(((qIdx + (feedback ? 1 : 0)) / session.questions.length) * 100)}%
                  </span>
                </div>
                <Progress
                  value={((qIdx + (feedback ? 1 : 0)) / session.questions.length) * 100}
                  aria-label="Practice session progress"
                />
              </div>

              <div
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-mono tabular-nums shrink-0',
                  timer <= 20
                    ? 'border-destructive/40 bg-destructive-subtle text-destructive'
                    : 'border-border bg-card text-foreground',
                )}
              >
                <Clock className="size-3.5" />
                {mm}:{ss}
              </div>
            </div>

            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <StatusBadge tone="neutral">{session.questions[qIdx].category}</StatusBadge>
                    <StatusBadge tone={diffTone(session.questions[qIdx].difficulty)}>
                      {session.questions[qIdx].difficulty}
                    </StatusBadge>
                  </div>
                  {session.questions[qIdx].hint && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setShowHint((h) => !h)}
                    >
                      <Lightbulb className="size-3.5" />
                      {showHint ? 'Hide hint' : 'Show hint'}
                    </Button>
                  )}
                </div>
                <CardTitle className="text-base font-medium leading-relaxed pt-2">
                  {session.questions[qIdx].text}
                </CardTitle>
                {showHint && session.questions[qIdx].hint && (
                  <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/40 px-3 py-2 mt-2">
                    Hint: {session.questions[qIdx].hint}
                  </p>
                )}
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="practice-answer">Your Answer</Label>
                  <Textarea
                    id="practice-answer"
                    rows={6}
                    disabled={Boolean(feedback)}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder="Explain your reasoning clearly…"
                  />
                </div>

                <div className="flex justify-end">
                  {!feedback ? (
                    <Button onClick={submitAnswer} disabled={submitting || answer.trim().length < 3}>
                      {submitting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      {submitting ? 'Evaluating…' : 'Submit Answer'}
                    </Button>
                  ) : (
                    <Button onClick={nextQuestion}>
                      {qIdx >= session.questions.length - 1 ? 'Finish Session' : 'Next Question'}
                      <ChevronRight className="size-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            {feedback && (
              <Card className="shadow-none">
                <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-sm font-medium">Evaluation</CardTitle>
                    {feedback.eval_source && (
                      <StatusBadge tone="neutral">
                        <Sparkles className="size-3" />
                        {feedback.eval_source === 'gemini' ? 'Gemini AI' : 'Fallback Rubric'}
                      </StatusBadge>
                    )}
                  </div>
                  <StatusBadge tone={scoreTone(feedback.ai_score)} className="font-mono tabular-nums">
                    {feedback.ai_score}/100
                  </StatusBadge>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-muted-foreground leading-relaxed">{feedback.ai_feedback}</p>
                  {((feedback.strengths && feedback.strengths.length > 0) ||
                    (feedback.missing_concepts && feedback.missing_concepts.length > 0)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {feedback.strengths && feedback.strengths.length > 0 && (
                        <div className="rounded-md border border-border bg-muted/25 p-3 space-y-1.5 text-xs">
                          <p className="font-medium text-success">Strengths Covered</p>
                          <div className="flex flex-wrap gap-1.5">
                            {feedback.strengths.map((s, idx) => (
                              <StatusBadge key={idx} tone="success">
                                {s}
                              </StatusBadge>
                            ))}
                          </div>
                        </div>
                      )}
                      {feedback.missing_concepts && feedback.missing_concepts.length > 0 && (
                        <div className="rounded-md border border-border bg-muted/25 p-3 space-y-1.5 text-xs">
                          <p className="font-medium text-warning">Missing Concepts</p>
                          <div className="flex flex-wrap gap-1.5">
                            {feedback.missing_concepts.map((m, idx) => (
                              <StatusBadge key={idx} tone="warning">
                                {m}
                              </StatusBadge>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {feedback.question?.sample_answer && (
                    <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1">
                      <p className="font-medium text-foreground">Reference Answer</p>
                      <p className="text-muted-foreground leading-relaxed">
                        {feedback.question.sample_answer}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* FINISHED */}
        {phase === 'finished' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <MetricCard
                label="Session Average"
                value={`${avgScore}/100`}
                tone={scoreTone(avgScore)}
                hint="Recorded to your dashboard analytics"
              />
              <MetricCard
                label="Questions Completed"
                value={answers.length}
                hint={`Category: ${cat === 'all' ? 'Mixed' : cat}`}
              />
            </div>

            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">Question Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border">
                {answers.map((a, idx) => (
                  <div key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-foreground">
                        {idx + 1}. {a.q}
                      </p>
                      <StatusBadge tone={scoreTone(a.score)} className="font-mono tabular-nums shrink-0">
                        {a.score}/100
                      </StatusBadge>
                    </div>
                    <p className="text-xs text-muted-foreground">{a.feedback}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="flex flex-wrap gap-3">
              <Button onClick={() => navigate('/dashboard')}>
                <BarChart2 className="size-4" />
                Back to Dashboard
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setPhase('setup');
                  setSession(null);
                  setAnswers([]);
                  setFeedback(null);
                }}
              >
                <RotateCcw className="size-4" />
                New Practice Set
              </Button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
