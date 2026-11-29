import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Mic,
  Target,
  FileText,
  Code2,
  Building2,
  Map,
  ArrowRight,
  BarChart3,
  Clock,
} from 'lucide-react';
import { authFetch } from '@/services/api';
import { useAuth } from '@/context/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import {
  PageHeader,
  MetricCard,
  EmptyState,
  ErrorState,
  CardGridSkeleton,
  TableSkeleton,
  StatusBadge,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';

interface AIStats {
  total_sessions: number;
  avg_score: number;
  by_round_type?: Record<string, { count: number; avg: number }>;
  recent_scores?: Array<{
    type: string;
    company?: string | null;
    score: number | null;
    date?: string | null;
  }>;
}

interface PracticeStats {
  stats: {
    total_sessions: number;
    avg_score: number;
    best_score: number;
    total_answers: number;
  };
  charts: {
    trend: { labels: string[]; scores: number[] };
    radar: { labels: string[]; scores: number[] };
    weekly: { labels: string[]; counts: number[] };
  };
  recent_sessions: Array<{
    id: string;
    category: string;
    difficulty: string;
    score: number;
    date: string;
  }>;
}

interface ResumeSummary {
  total_resumes: number;
  total_analyses: number;
  best_score: number;
  avg_score: number;
  latest_scores: {
    overall: number | null;
    ats: number | null;
    technical: number | null;
    project: number | null;
    communication: number | null;
  } | null;
}

interface CodingAnalytics {
  total_problems: number;
  problems_solved: number;
  bookmarks: number;
  due_reviews?: number;
  completion: number;
  easy: { total: number; solved: number };
  medium: { total: number; solved: number };
  hard: { total: number; solved: number };
}

const trendConfig = {
  score: {
    label: 'Score',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig;

const categoryConfig = {
  score: {
    label: 'Avg Score',
    color: 'var(--chart-1)',
  },
} satisfies ChartConfig;

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 70) return 'success';
  if (score >= 45) return 'warning';
  return 'danger';
}

const QUICK_ACTIONS = [
  { to: '/ai-interview', icon: Mic, label: 'Start AI Interview', desc: 'HR, technical, or behavioral' },
  { to: '/company-prep', icon: Building2, label: 'Company Prep', desc: 'Role-calibrated simulations' },
  { to: '/resume', icon: FileText, label: 'Upload Resume', desc: 'ATS score & optimization' },
  { to: '/roadmap', icon: Map, label: 'Open Roadmap', desc: 'Week-by-week study plan' },
];

export default function Dashboard() {
  const { user } = useAuth();
  const [aiStats, setAiStats] = useState<AIStats | null>(null);
  const [practiceStats, setPracticeStats] = useState<PracticeStats | null>(null);
  const [resumeStats, setResumeStats] = useState<ResumeSummary | null>(null);
  const [codingStats, setCodingStats] = useState<CodingAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const results = await Promise.all([
        authFetch('/ai-interview/analytics'),
        authFetch('/interview/analytics'),
        authFetch('/resume/analytics/summary'),
        authFetch('/coding/analytics'),
      ]);

      const anyServerError = results.every((r) => !r.ok);
      if (anyServerError) {
        throw new Error('Could not load dashboard analytics from the server.');
      }

      const [ai, pr, res, cod] = await Promise.all(
        results.map(async (r) => (r.ok ? r.json() : null)),
      );
      setAiStats(ai);
      setPracticeStats(pr);
      setResumeStats(res);
      setCodingStats(cod);
    } catch (err: any) {
      setError(err?.message || 'Unable to fetch analytics data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const firstName = (user?.name || user?.email?.split('@')[0] || 'there').split(' ')[0];

  const aiCount = aiStats?.total_sessions ?? 0;
  const practiceCount = practiceStats?.stats?.total_sessions ?? 0;
  const totalSessions = aiCount + practiceCount;

  const combinedAvgScore = useMemo(() => {
    if (totalSessions === 0) return null;
    const aiWeighted = (aiStats?.avg_score ?? 0) * aiCount;
    const prWeighted = (practiceStats?.stats?.avg_score ?? 0) * practiceCount;
    return Math.round(((aiWeighted + prWeighted) / totalSessions) * 10) / 10;
  }, [aiStats, practiceStats, aiCount, practiceCount, totalSessions]);

  const trendData = useMemo(() => {
    const aiRecent = (aiStats?.recent_scores ?? [])
      .filter((s) => typeof s.score === 'number')
      .slice()
      .reverse()
      .map((s, idx) => ({
        label: s.date ? formatShortDate(s.date) : `AI ${idx + 1}`,
        score: Math.round((s.score ?? 0) * 10) / 10,
      }));

    if (aiRecent.length > 0) return aiRecent;

    const pLabels = practiceStats?.charts?.trend?.labels ?? [];
    const pScores = practiceStats?.charts?.trend?.scores ?? [];
    return pLabels.map((label, idx) => ({
      label,
      score: pScores[idx] ?? 0,
    }));
  }, [aiStats, practiceStats]);

  const categoryData = useMemo(() => {
    const rows: Array<{ category: string; score: number }> = [];
    const roundMap = aiStats?.by_round_type;
    if (roundMap) {
      for (const [k, v] of Object.entries(roundMap)) {
        if (v.count > 0) {
          rows.push({
            category: k === 'hr' ? 'HR' : k.charAt(0).toUpperCase() + k.slice(1),
            score: Math.round(v.avg * 10) / 10,
          });
        }
      }
    }
    if (rows.length === 0 && practiceStats?.charts?.radar) {
      const { labels, scores } = practiceStats.charts.radar;
      labels.forEach((label, idx) => {
        if ((scores[idx] ?? 0) > 0) {
          rows.push({ category: label, score: scores[idx] });
        }
      });
    }
    return rows;
  }, [aiStats, practiceStats]);

  const recentSessions = useMemo(() => {
    const aiRows = (aiStats?.recent_scores ?? []).map((s, i) => ({
      id: `ai-${i}-${s.date ?? ''}`,
      mode: 'Adaptive AI',
      title: `${s.type.toUpperCase()} Interview`,
      company: s.company || 'General',
      score: typeof s.score === 'number' ? Math.round(s.score * 10) / 10 : null,
      date: formatShortDate(s.date),
      sortKey: s.date ? new Date(s.date).getTime() : 0,
    }));

    const practiceRows = (practiceStats?.recent_sessions ?? []).map((s) => ({
      id: `pr-${s.id}`,
      mode: 'Practice',
      title: `${s.category} (${s.difficulty})`,
      company: 'Question Bank',
      score: s.score,
      date: s.date,
      sortKey: s.date && s.date !== '—' ? new Date(s.date).getTime() : 0,
    }));

    return [...aiRows, ...practiceRows]
      .sort((a, b) => b.sortKey - a.sortKey)
      .slice(0, 8);
  }, [aiStats, practiceStats]);

  const hasResumeAnalysis = Boolean(resumeStats && resumeStats.total_analyses > 0 && resumeStats.latest_scores);

  return (
    <AppShell pageTitle="Dashboard">
      <div className="space-y-6">
        <PageHeader
          title={`Welcome back, ${firstName}`}
          description="Your interview performance, resume readiness, and coding progress."
          actions={
            <>
              <Button asChild variant="outline" size="sm">
                <Link to="/resume">Upload Resume</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/ai-interview">
                  Start Interview
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </>
          }
        />

        {error && <ErrorState message={error} onRetry={loadAnalytics} />}

        {loading ? (
          <div className="space-y-6">
            <CardGridSkeleton count={4} />
            <TableSkeleton rows={4} />
          </div>
        ) : (
          <>
            {/* Top KPI Row */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Interview Sessions"
                value={totalSessions}
                hint={
                  totalSessions > 0
                    ? `${aiCount} adaptive · ${practiceCount} practice`
                    : 'No completed sessions yet'
                }
                icon={Mic}
                tone="accent"
              />
              <MetricCard
                label="Average Score"
                value={combinedAvgScore !== null ? `${combinedAvgScore}%` : '—'}
                hint={
                  combinedAvgScore !== null
                    ? 'Across completed sessions'
                    : 'Complete an interview to score'
                }
                icon={Target}
                tone={combinedAvgScore !== null && combinedAvgScore >= 70 ? 'success' : 'default'}
              />
              <MetricCard
                label="Resume Score"
                value={
                  hasResumeAnalysis && resumeStats?.latest_scores?.overall != null
                    ? `${resumeStats.latest_scores.overall}/100`
                    : '—'
                }
                delta={
                  resumeStats && resumeStats.total_resumes > 0
                    ? `${resumeStats.total_resumes} uploaded`
                    : undefined
                }
                hint={
                  hasResumeAnalysis
                    ? `ATS ${resumeStats?.latest_scores?.ats ?? '—'}/100 · Best ${resumeStats?.best_score ?? '—'}`
                    : 'Upload & analyze a PDF resume'
                }
                icon={FileText}
                tone={hasResumeAnalysis ? 'success' : 'default'}
              />
              <MetricCard
                label="Coding Progress"
                value={
                  codingStats
                    ? `${codingStats.problems_solved}/${codingStats.total_problems}`
                    : '—'
                }
                delta={codingStats ? `${codingStats.completion}%` : undefined}
                hint={
                  codingStats
                    ? codingStats.due_reviews && codingStats.due_reviews > 0
                      ? `${codingStats.due_reviews} due for SM-2 review · ${codingStats.easy.solved}E / ${codingStats.medium.solved}M / ${codingStats.hard.solved}H`
                      : `${codingStats.easy.solved} Easy · ${codingStats.medium.solved} Med · ${codingStats.hard.solved} Hard`
                    : 'DSA problem bank'
                }
                icon={Code2}
                tone="default"
              />
            </section>

            {codingStats && (codingStats.due_reviews ?? 0) > 0 && (
              <section className="rounded-lg border border-warning/35 bg-warning/5 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Clock className="size-4 text-warning shrink-0" />
                  <p className="text-xs text-foreground">
                    <strong className="font-semibold">
                      {codingStats.due_reviews} DSA {codingStats.due_reviews === 1 ? 'problem' : 'problems'} due for spaced-repetition review.
                    </strong>{' '}
                    <span className="text-muted-foreground">
                      Re-solve now to lock in retention under your SM-2 schedule.
                    </span>
                  </p>
                </div>
                <Button asChild size="xs" variant="outline" className="shrink-0">
                  <Link to="/coding?tab=review">
                    Review Queue
                    <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </section>
            )}

            {/* Quick Actions */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {QUICK_ACTIONS.map((action) => {
                const Icon = action.icon;
                return (
                  <Link
                    key={action.to}
                    to={action.to}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 hover:border-primary/40 hover:bg-accent/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="size-4 text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{action.label}</p>
                        <p className="text-xs text-muted-foreground truncate">{action.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="size-3.5 text-muted-foreground group-hover:text-foreground shrink-0 transition-colors" />
                  </Link>
                );
              })}
            </section>

            {/* Charts Row */}
            {totalSessions === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="No interview analytics yet"
                description="Once you complete your first adaptive AI interview or practice session, your score trend and category breakdown will appear here."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button asChild size="sm">
                      <Link to="/ai-interview">Start AI Interview</Link>
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <Link to="/company-prep">Browse Companies</Link>
                    </Button>
                  </div>
                }
              />
            ) : (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Card className="lg:col-span-7 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Score Trend</CardTitle>
                    <CardDescription className="text-xs">
                      Recent completed interview scores
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {trendData.length < 2 ? (
                      <div className="h-[220px] flex flex-col items-center justify-center text-center rounded-md border border-dashed border-border px-4">
                        <p className="text-sm font-medium text-foreground">
                          Latest score: <span className="font-mono tabular-nums">{trendData[0]?.score ?? '—'}%</span>
                        </p>
                        <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                          Complete at least two interview sessions to plot a score trend over time.
                        </p>
                      </div>
                    ) : (
                      <ChartContainer config={trendConfig} className="h-[220px] w-full">
                        <AreaChart data={trendData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                          <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={40} />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Area
                            type="monotone"
                            dataKey="score"
                            stroke="var(--color-score)"
                            fill="var(--color-score)"
                            fillOpacity={0.14}
                            strokeWidth={2}
                          />
                        </AreaChart>
                      </ChartContainer>
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-5 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium">Score by Category</CardTitle>
                    <CardDescription className="text-xs">
                      Average performance across interview rounds
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {categoryData.length === 0 ? (
                      <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-md">
                        No scored categories yet.
                      </div>
                    ) : (
                      <ChartContainer config={categoryConfig} className="h-[220px] w-full">
                        <BarChart data={categoryData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis dataKey="category" tickLine={false} axisLine={false} tickMargin={8} />
                          <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={40} />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar dataKey="score" fill="var(--color-score)" radius={[4, 4, 0, 0]} maxBarSize={44} />
                        </BarChart>
                      </ChartContainer>
                    )}
                  </CardContent>
                </Card>
              </section>
            )}

            {/* Bottom Row: Recent Sessions + Resume & Coding Breakdown */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-7 shadow-none">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <div>
                    <CardTitle className="text-sm font-medium">Recent Sessions</CardTitle>
                    <CardDescription className="text-xs">Latest evaluated interviews</CardDescription>
                  </div>
                  <Button asChild variant="ghost" size="xs">
                    <Link to="/ai-interview">New session</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {recentSessions.length === 0 ? (
                    <div className="flex items-center gap-3 rounded-md border border-dashed border-border px-4 py-6 text-xs text-muted-foreground">
                      <Clock className="size-4 shrink-0" />
                      <span>No completed interview sessions yet.</span>
                    </div>
                  ) : (
                    <div className="rounded-md border border-border overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Session</TableHead>
                            <TableHead>Target</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead className="text-right">Score</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {recentSessions.map((row) => (
                            <TableRow key={row.id}>
                              <TableCell className="font-medium">
                                <div>{row.title}</div>
                                <div className="text-[11px] text-muted-foreground">{row.mode}</div>
                              </TableCell>
                              <TableCell className="text-muted-foreground text-xs">{row.company}</TableCell>
                              <TableCell className="text-muted-foreground text-xs">{row.date}</TableCell>
                              <TableCell className="text-right">
                                {row.score !== null ? (
                                  <StatusBadge tone={scoreTone(row.score)} className="font-mono tabular-nums">
                                    {row.score}%
                                  </StatusBadge>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="lg:col-span-5 space-y-4">
                <Card className="shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <div>
                      <CardTitle className="text-sm font-medium">Resume Breakdown</CardTitle>
                      <CardDescription className="text-xs">Latest analyzed resume</CardDescription>
                    </div>
                    <Button asChild variant="ghost" size="xs">
                      <Link to="/resume">Manage</Link>
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {!hasResumeAnalysis || !resumeStats?.latest_scores ? (
                      <div className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground flex items-center justify-between gap-3">
                        <span>No analyzed resume on file yet.</span>
                        <Button asChild variant="outline" size="xs">
                          <Link to="/resume">Upload PDF</Link>
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {[
                          { label: 'ATS Readiness', val: resumeStats.latest_scores.ats ?? 0 },
                          { label: 'Technical Depth', val: resumeStats.latest_scores.technical ?? 0 },
                          { label: 'Projects & Impact', val: resumeStats.latest_scores.project ?? 0 },
                        ].map((item) => (
                          <div key={item.label} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="text-muted-foreground">{item.label}</span>
                              <span className="font-mono tabular-nums text-foreground">{item.val}/100</span>
                            </div>
                            <Progress value={item.val} aria-label={item.label} />
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <div>
                      <CardTitle className="text-sm font-medium">Coding Bank</CardTitle>
                      <CardDescription className="text-xs">Curated DSA progress</CardDescription>
                    </div>
                    <Button asChild variant="ghost" size="xs">
                      <Link to="/coding">Practice</Link>
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {!codingStats ? (
                      <p className="text-xs text-muted-foreground">Coding metrics unavailable.</p>
                    ) : (
                      <div className="space-y-3">
                        {[
                          { label: 'Easy', solved: codingStats.easy.solved, total: codingStats.easy.total },
                          { label: 'Medium', solved: codingStats.medium.solved, total: codingStats.medium.total },
                          { label: 'Hard', solved: codingStats.hard.solved, total: codingStats.hard.total },
                        ].map((tier) => {
                          const pct = tier.total > 0 ? Math.round((tier.solved / tier.total) * 100) : 0;
                          return (
                            <div key={tier.label} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-muted-foreground">{tier.label}</span>
                                <span className="font-mono tabular-nums text-foreground">
                                  {tier.solved}/{tier.total}
                                </span>
                              </div>
                              <Progress value={pct} aria-label={`${tier.label} coding progress`} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
