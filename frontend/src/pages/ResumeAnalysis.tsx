import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Download,
  Eye,
  Loader2,
  RefreshCcw,
  Sparkles,
  FileText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, extractApiError } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import {
  PageHeader,
  MetricCard,
  EmptyState,
  ErrorState,
  PageSkeleton,
  StatusBadge,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { cn } from '@/lib/utils';

const COMPANIES = ['Google', 'Amazon', 'Microsoft', 'Netflix', 'Meta', 'Apple', 'Stripe', 'TCS', 'Infosys'];
const ROLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'AI Engineer',
  'Data Engineer',
  'SDE',
];
const PDF_TEMPLATES = [
  { key: 'faang', label: 'FAANG', desc: 'Compact engineering layout' },
  { key: 'classic', label: 'Classic ATS', desc: 'Recruiter-safe single column' },
  { key: 'minimal', label: 'Minimal', desc: 'Monochrome clean typography' },
  { key: 'executive', label: 'Executive', desc: 'Senior leadership emphasis' },
];
const Q_TABS = ['All', 'technical', 'hr', 'behavioral', 'project', 'coding'];

const radarConfig = {
  score: { label: 'Score', color: 'var(--chart-1)' },
} satisfies ChartConfig;

const catBarConfig = {
  count: { label: 'Skills', color: 'var(--chart-1)' },
} satisfies ChartConfig;

function scoreTone(s?: number | null): 'success' | 'warning' | 'danger' | 'neutral' {
  if (s == null) return 'neutral';
  if (s >= 75) return 'success';
  if (s >= 50) return 'warning';
  return 'danger';
}

function metricTone(s?: number | null): 'success' | 'warning' | 'danger' | 'default' {
  if (s == null) return 'default';
  if (s >= 75) return 'success';
  if (s >= 50) return 'warning';
  return 'danger';
}

function severityTone(sev?: string): 'danger' | 'warning' | 'accent' | 'neutral' {
  const v = (sev || '').toLowerCase();
  if (v === 'critical' || v === 'high') return 'danger';
  if (v === 'medium') return 'warning';
  if (v === 'low') return 'accent';
  return 'neutral';
}

export default function ResumeAnalysis() {
  const { id } = useParams();
  const [a, setA] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [optHistory, setOptHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Re-analyze state
  const [showReanalyze, setShowReanalyze] = useState(false);
  const [targetRole, setTargetRole] = useState('');
  const [targetCompany, setTargetCompany] = useState('');
  const [analyzing, setAnalyzing] = useState(false);

  // Questions filter
  const [qTab, setQTab] = useState('All');

  // Optimization state
  const [optCompany, setOptCompany] = useState('Google');
  const [optRole, setOptRole] = useState(ROLES[5]);
  const [optTemplate, setOptTemplate] = useState('faang');
  const [optimizing, setOptimizing] = useState(false);
  const [optResult, setOptResult] = useState<any>(null);
  const [optError, setOptError] = useState('');

  // Preview modal state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(0.75);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [anRes, qRes, optRes] = await Promise.all([
        authFetch(`/resume/${id}/analysis`),
        authFetch(`/resume/${id}/questions`),
        authFetch(`/resume/${id}/optimizations`),
      ]);
      if (!anRes.ok && anRes.status !== 404) {
        throw new Error(`Failed to load analysis (${anRes.status})`);
      }
      const an = anRes.ok ? await anRes.json() : null;
      const q = qRes.ok ? await qRes.json() : [];
      const opts = optRes.ok ? await optRes.json() : [];
      setA(an);
      setQuestions(Array.isArray(q) ? q : []);
      setOptHistory(Array.isArray(opts) ? opts : []);
      if (an?.target_role) setTargetRole(an.target_role);
      if (an?.target_company) setTargetCompany(an.target_company);
    } catch (err: any) {
      setError(err?.message || 'Unable to load resume analysis.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const reanalyze = async () => {
    setAnalyzing(true);
    try {
      const res = await authFetch(`/resume/${id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({
          target_role: targetRole.trim() || null,
          target_company: targetCompany.trim() || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new Error(extractApiError(d, 'Re-analysis failed.'));
      }
      const d = await res.json();
      setA(d.analysis);
      const qr = await authFetch(`/resume/${id}/questions`);
      if (qr.ok) setQuestions(await qr.json());
      setShowReanalyze(false);
      toast.success('Resume re-analyzed');
    } catch (err: any) {
      toast.error(err?.message || 'Re-analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const runOptimize = async () => {
    if (!optCompany.trim() || !optRole) return;
    setOptimizing(true);
    setOptError('');
    setOptResult(null);
    try {
      const res = await authFetch(`/resume/${id}/optimize`, {
        method: 'POST',
        body: JSON.stringify({
          target_company: optCompany.trim(),
          target_role: optRole,
          template: optTemplate,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new Error(extractApiError(d, 'Optimization failed.'));
      }
      const d = await res.json();
      setOptResult(d);
      setOptHistory((prev) => [
        {
          id: d.optimization_id,
          target_company: d.company,
          target_role: d.role,
          original_ats_score: d.original_ats_score,
          optimized_ats_score: d.optimized_ats_score,
          ats_improvement: d.ats_improvement,
          has_pdf: d.has_pdf,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      toast.success(`Optimized resume for ${d.company}`);
    } catch (err: any) {
      setOptError(err?.message || 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  };

  const loadPreview = async (optId: string) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewHtml('');
    try {
      const res = await authFetch(`/resume/${id}/optimization/${optId}/preview`);
      if (!res.ok) throw new Error('Preview failed to load.');
      setPreviewHtml(await res.text());
    } catch (err: any) {
      setPreviewHtml(
        `<div style="font-family:sans-serif;padding:24px;color:#b91c1c;">${err?.message || 'Preview unavailable.'}</div>`,
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const downloadPDF = async (optId: string) => {
    try {
      const res = await authFetch(`/resume/${id}/optimization/${optId}/pdf`);
      if (!res.ok) {
        toast.error('PDF file is not available for this optimization.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `resume_optimized_${optId}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success('PDF downloaded');
    } catch {
      toast.error('Download failed.');
    }
  };

  const downloadReportJson = () => {
    if (!a) return;
    const blob = new Blob([JSON.stringify(a, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement('a');
    el.href = url;
    el.download = `resume-analysis-${id}.json`;
    el.click();
    URL.revokeObjectURL(url);
  };

  const radarData = useMemo(() => {
    if (!a) return [];
    return [
      { metric: 'Overall', score: Math.round(a.overall_score || 0) },
      { metric: 'ATS', score: Math.round(a.ats_score || 0) },
      { metric: 'Technical', score: Math.round(a.technical_score || 0) },
      { metric: 'Projects', score: Math.round(a.project_score || 0) },
      { metric: 'Comm.', score: Math.round(a.communication_score || 0) },
      { metric: 'Readability', score: Math.round(a.readability_score || 0) },
      { metric: 'Experience', score: Math.round(a.experience_score || 0) },
    ];
  }, [a]);

  const detectedSections = useMemo(() => {
    if (!a) return [];
    const checks = [
      { label: 'Summary', present: Boolean(a.summary_text && a.summary_text.trim().length > 0) },
      { label: 'Skills', present: Array.isArray(a.skills) && a.skills.length > 0 },
      { label: 'Experience', present: Array.isArray(a.experience) && a.experience.length > 0 },
      { label: 'Projects', present: Array.isArray(a.projects) && a.projects.length > 0 },
      { label: 'Education', present: Array.isArray(a.education) && a.education.length > 0 },
      { label: 'Certifications', present: Array.isArray(a.certifications) && a.certifications.length > 0 },
      { label: 'Achievements', present: Array.isArray(a.achievements) && a.achievements.length > 0 },
    ];
    return checks.filter((c) => c.present).map((c) => c.label);
  }, [a]);

  const skillCategoryData = useMemo(() => {
    const cats = a?.skill_gap_analysis?.skill_categories;
    if (!cats || typeof cats !== 'object') return [];
    return Object.entries(cats).map(([key, value]) => ({
      category: key.replace(/_/g, ' '),
      count: Number(value) || 0,
    }));
  }, [a]);

  const filteredQ = useMemo(
    () => (qTab === 'All' ? questions : questions.filter((q) => q.category === qTab)),
    [questions, qTab],
  );

  if (loading) {
    return (
      <AppShell pageTitle="Resume Analysis">
        <PageSkeleton />
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell pageTitle="Resume Analysis">
        <div className="space-y-4">
          <PageHeader
            breadcrumbs={[{ label: 'Resume', to: '/resume' }, { label: 'Analysis' }]}
            title="Resume Analysis"
          />
          <ErrorState message={error} onRetry={loadAll} />
        </div>
      </AppShell>
    );
  }

  if (!a) {
    return (
      <AppShell pageTitle="Resume Analysis">
        <div className="space-y-6">
          <PageHeader
            breadcrumbs={[{ label: 'Resume', to: '/resume' }, { label: 'Analysis' }]}
            title="Resume Analysis"
          />
          <EmptyState
            icon={FileText}
            title="No analysis found for this resume"
            description="Run an analysis from the Resume Manager or trigger one right now."
            action={
              <div className="flex gap-2">
                <Button variant="outline" asChild size="sm">
                  <Link to="/resume">
                    <ArrowLeft className="size-3.5" />
                    Back to Resumes
                  </Link>
                </Button>
                <Button size="sm" onClick={reanalyze} disabled={analyzing}>
                  {analyzing && <Loader2 className="size-3.5 animate-spin" />}
                  Analyze Now
                </Button>
              </div>
            }
          />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell pageTitle="Resume Analysis">
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Workspace', to: '/dashboard' },
            { label: 'Resume', to: '/resume' },
            { label: 'Analysis' },
          ]}
          title="Resume Analysis & Optimization"
          description={
            a.skill_gap_analysis?.target_role
              ? `Calibrated for ${a.skill_gap_analysis.target_role}${a.target_company ? ` · ${a.target_company}` : ''}`
              : 'ATS readiness, skill gaps, generated interview questions, and company-tailored PDF exports.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowReanalyze((v) => !v)}>
                <RefreshCcw className="size-3.5" />
                Re-analyze
              </Button>
              <Button variant="outline" size="sm" onClick={downloadReportJson}>
                <Download className="size-3.5" />
                Export JSON
              </Button>
            </div>
          }
        />

        {showReanalyze && (
          <Card className="shadow-none">
            <CardContent className="pt-5 flex flex-col sm:flex-row gap-3 items-end">
              <div className="flex-1 w-full space-y-1.5">
                <Label htmlFor="re-role">Target Role (optional)</Label>
                <Input
                  id="re-role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  placeholder="e.g. Backend Engineer"
                />
              </div>
              <div className="flex-1 w-full space-y-1.5">
                <Label htmlFor="re-company">Target Company (optional)</Label>
                <Input
                  id="re-company"
                  value={targetCompany}
                  onChange={(e) => setTargetCompany(e.target.value)}
                  placeholder="e.g. Google"
                />
              </div>
              <Button onClick={reanalyze} disabled={analyzing} className="shrink-0">
                {analyzing && <Loader2 className="size-4 animate-spin" />}
                {analyzing ? 'Analyzing…' : 'Run Analysis'}
              </Button>
            </CardContent>
          </Card>
        )}

        <Tabs defaultValue="overview">
          <div className="overflow-x-auto pb-1">
            <TabsList className="inline-flex w-max min-w-full sm:min-w-0 justify-start">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="ats">ATS &amp; Keywords</TabsTrigger>
              <TabsTrigger value="skills">Skill Gap</TabsTrigger>
              <TabsTrigger value="feedback">Suggestions &amp; Roadmap</TabsTrigger>
              <TabsTrigger value="questions">Questions ({questions.length})</TabsTrigger>
              <TabsTrigger value="optimize">Optimize &amp; PDF</TabsTrigger>
            </TabsList>
          </div>

          {/* OVERVIEW */}
          <TabsContent value="overview" className="pt-4 space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Overall Score"
                value={a.overall_score != null ? `${Math.round(a.overall_score)}/100` : '—'}
                tone={metricTone(a.overall_score)}
              />
              <MetricCard
                label="ATS Score"
                value={a.ats_score != null ? `${Math.round(a.ats_score)}/100` : '—'}
                tone={metricTone(a.ats_score)}
              />
              <MetricCard
                label="Technical Score"
                value={a.technical_score != null ? `${Math.round(a.technical_score)}/100` : '—'}
                tone={metricTone(a.technical_score)}
              />
              <MetricCard
                label="Hiring Readiness"
                value={a.confidence_score != null ? `${Math.round(a.confidence_score)}%` : '—'}
                tone={metricTone(a.confidence_score)}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-5 shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Dimension Profile</CardTitle>
                  <CardDescription className="text-xs">Scores across 7 evaluation axes</CardDescription>
                </CardHeader>
                <CardContent>
                  <ChartContainer config={radarConfig} className="h-[260px] w-full">
                    <RadarChart data={radarData}>
                      <PolarGrid />
                      <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11 }} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Radar
                        dataKey="score"
                        stroke="var(--color-score)"
                        fill="var(--color-score)"
                        fillOpacity={0.2}
                        strokeWidth={2}
                      />
                    </RadarChart>
                  </ChartContainer>
                </CardContent>
              </Card>

              <div className="lg:col-span-7 space-y-4">
                <Card className="shadow-none">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium">Sections Found &amp; Missing</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div>
                      <p className="text-xs text-muted-foreground mb-2">Detected sections</p>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedSections.length === 0 ? (
                          <span className="text-xs text-muted-foreground">No structured sections detected.</span>
                        ) : (
                          detectedSections.map((sec) => (
                            <StatusBadge key={sec} tone="success">
                              <CheckCircle2 className="size-3" />
                              {sec}
                            </StatusBadge>
                          ))
                        )}
                      </div>
                    </div>

                    {Array.isArray(a.missing_sections) && a.missing_sections.length > 0 && (
                      <div className="pt-2 border-t border-border/60">
                        <p className="text-xs text-muted-foreground mb-2">Missing or thin sections</p>
                        <div className="flex flex-wrap gap-1.5">
                          {a.missing_sections.map((m: string, idx: number) => (
                            <StatusBadge key={idx} tone="warning">
                              <AlertCircle className="size-3" />
                              {m}
                            </StatusBadge>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Card className="shadow-none">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-success">Strengths</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {!a.strengths?.length ? (
                        <p className="text-muted-foreground">No strengths recorded.</p>
                      ) : (
                        a.strengths.map((s: any, i: number) => (
                          <div key={i} className="rounded-md border border-border px-3 py-2 flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-foreground">{s.area}</p>
                              <p className="text-muted-foreground mt-0.5">{s.detail}</p>
                            </div>
                            {s.score != null && (
                              <span className="font-mono tabular-nums font-medium text-success">{s.score}</span>
                            )}
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  <Card className="shadow-none">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium text-destructive">Weaknesses</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {!a.weaknesses?.length ? (
                        <p className="text-muted-foreground">No major weaknesses flagged.</p>
                      ) : (
                        a.weaknesses.map((w: any, i: number) => (
                          <div key={i} className="rounded-md border border-border px-3 py-2 flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-foreground">{w.area}</p>
                              <p className="text-muted-foreground mt-0.5">{w.detail}</p>
                            </div>
                            {w.score != null && (
                              <span className="font-mono tabular-nums font-medium text-destructive">{w.score}</span>
                            )}
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              </div>
            </div>

            {Array.isArray(a.skills) && a.skills.length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Detected Skills ({a.skills.length})</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-1.5">
                  {a.skills.map((skill: string, idx: number) => (
                    <StatusBadge key={idx} tone="neutral">
                      {skill}
                    </StatusBadge>
                  ))}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {/* ATS & KEYWORDS */}
          <TabsContent value="ats" className="pt-4 space-y-6">
            {a.ats_breakdown && Object.keys(a.ats_breakdown).length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-3 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-medium">ATS Score Breakdown</CardTitle>
                    <CardDescription className="text-xs">Component weights contributing to your ATS score</CardDescription>
                  </div>
                  <StatusBadge tone={scoreTone(a.ats_score)} className="font-mono tabular-nums">
                    {Math.round(a.ats_score || 0)}/100
                  </StatusBadge>
                </CardHeader>
                <CardContent className="space-y-3">
                  {Object.entries(a.ats_breakdown).map(([k, v]: [string, any]) => {
                    const pct = v?.max ? Math.round((v.score / v.max) * 100) : 0;
                    return (
                      <div key={k} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-foreground">{v.label || k}</span>
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {v.score}/{v.max}
                          </span>
                        </div>
                        <Progress value={pct} aria-label={v.label || k} />
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {Array.isArray(a.ats_issues) && a.ats_issues.length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">ATS Issues ({a.ats_issues.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {a.ats_issues.map((issue: any, idx: number) => {
                    const item = typeof issue === 'string' ? { issue, severity: 'medium', fix: '' } : issue;
                    return (
                      <div key={idx} className="rounded-lg border border-border p-3 space-y-1 text-xs">
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={severityTone(item.severity)} className="uppercase text-[10px]">
                            {item.severity}
                          </StatusBadge>
                          <span className="font-medium text-sm text-foreground">{item.issue}</span>
                        </div>
                        {item.fix && <p className="text-muted-foreground pl-1">{item.fix}</p>}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {a.keyword_analysis && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="shadow-none">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-medium text-success">
                      Keywords Present ({a.keyword_analysis.present?.length || 0})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-1.5">
                    {(a.keyword_analysis.present || []).map((k: string, i: number) => (
                      <StatusBadge key={i} tone="success">{k}</StatusBadge>
                    ))}
                  </CardContent>
                </Card>

                <Card className="shadow-none">
                  <CardHeader className="pb-3 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm font-medium text-destructive">
                      Missing Keywords ({a.keyword_analysis.missing?.length || 0})
                    </CardTitle>
                    {a.keyword_analysis.relevance_score != null && (
                      <span className="text-xs font-mono text-muted-foreground">
                        Relevance: {a.keyword_analysis.relevance_score}%
                      </span>
                    )}
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-1.5">
                    {(a.keyword_analysis.missing || []).map((k: string, i: number) => (
                      <StatusBadge key={i} tone="danger">{k}</StatusBadge>
                    ))}
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          {/* SKILL GAP */}
          <TabsContent value="skills" className="pt-4 space-y-6">
            {a.skill_gap_analysis && (
              <Card className="shadow-none">
                <CardHeader className="pb-3 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-medium">
                      Role Skill Match · {a.skill_gap_analysis.target_role || 'Target Role'}
                    </CardTitle>
                    <CardDescription className="text-xs">Matched vs missing technical skills</CardDescription>
                  </div>
                  <StatusBadge tone={scoreTone(a.skill_gap_analysis.match_percentage)} className="font-mono tabular-nums">
                    {a.skill_gap_analysis.match_percentage ?? 0}%
                  </StatusBadge>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Progress
                    value={a.skill_gap_analysis.match_percentage ?? 0}
                    aria-label="Skill match percentage"
                  />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-success">
                        Matched ({a.skill_gap_analysis.matched_skills?.length || 0})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(a.skill_gap_analysis.matched_skills || []).map((s: string, i: number) => (
                          <StatusBadge key={i} tone="success">{s}</StatusBadge>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-destructive">
                        Missing ({a.skill_gap_analysis.missing_skills?.length || 0})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {(a.skill_gap_analysis.missing_skills || []).map((s: string, i: number) => (
                          <StatusBadge key={i} tone="danger">{s}</StatusBadge>
                        ))}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {skillCategoryData.length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Skill Coverage by Category</CardTitle>
                </CardHeader>
                <CardContent>
                  <ChartContainer config={catBarConfig} className="h-[240px] w-full">
                    <BarChart data={skillCategoryData} layout="vertical" margin={{ left: 16, right: 16 }}>
                      <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                      <XAxis type="number" tickLine={false} axisLine={false} />
                      <YAxis dataKey="category" type="category" width={110} tickLine={false} axisLine={false} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={24} />
                    </BarChart>
                  </ChartContainer>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {/* SUGGESTIONS & ROADMAP */}
          <TabsContent value="feedback" className="pt-4 space-y-6">
            {Array.isArray(a.suggestions) && a.suggestions.length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Actionable Suggestions ({a.suggestions.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {a.suggestions.map((s: any, idx: number) => (
                    <div key={idx} className="rounded-lg border border-border p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={severityTone(s.priority)} className="uppercase text-[10px]">
                            {s.priority}
                          </StatusBadge>
                          <span className="text-sm font-medium text-foreground">{s.title}</span>
                        </div>
                        {s.impact && <span className="text-xs font-medium text-success">{s.impact}</span>}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{s.description}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {Array.isArray(a.improvement_roadmap) && a.improvement_roadmap.length > 0 && (
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Resume Improvement Plan</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-border">
                  {a.improvement_roadmap.map((step: any, idx: number) => (
                    <div key={idx} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                      <span className="size-6 rounded-md bg-primary/10 text-primary font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                        {step.step || idx + 1}
                      </span>
                      <div className="space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{step.title}</span>
                          {step.impact && <StatusBadge tone="accent">{step.impact} impact</StatusBadge>}
                          {step.effort && <span className="text-xs text-muted-foreground">{step.effort}</span>}
                        </div>
                        <p className="text-xs text-muted-foreground">{step.description}</p>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {/* RESUME-BASED QUESTIONS */}
          <TabsContent value="questions" className="pt-4 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {Q_TABS.map((t) => {
                const count =
                  t === 'All' ? questions.length : questions.filter((q) => q.category === t).length;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setQTab(t)}
                    className={cn(
                      'px-3 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer capitalize',
                      qTab === t
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t} ({count})
                  </button>
                );
              })}
            </div>

            {filteredQ.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No questions in this category"
                description="Switch to All or re-analyze your resume to regenerate tailored interview prompts."
              />
            ) : (
              <div className="space-y-2.5">
                {filteredQ.map((q, idx) => (
                  <Card key={q.id || idx} className="shadow-none">
                    <CardContent className="py-3.5 flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-sm text-foreground leading-relaxed">{q.question_text}</p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="capitalize">{q.category}</span>
                          {q.source_detail && <span>· from {q.source_detail}</span>}
                        </div>
                      </div>
                      <StatusBadge tone={q.difficulty === 'hard' ? 'danger' : q.difficulty === 'medium' ? 'warning' : 'success'} className="shrink-0 capitalize">
                        {q.difficulty}
                      </StatusBadge>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* OPTIMIZE & EXPORT */}
          <TabsContent value="optimize" className="pt-4 space-y-6">
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  Optimize for Target Company
                </CardTitle>
                <CardDescription className="text-xs">
                  Tailor summary, skills, and bullet framing for a target company and generate an ATS-friendly PDF.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {optError && <ErrorState title="Optimization failed" message={optError} />}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="opt-company">Target Company</Label>
                    <Select value={optCompany} onValueChange={setOptCompany}>
                      <SelectTrigger id="opt-company">
                        <SelectValue placeholder="Select company" />
                      </SelectTrigger>
                      <SelectContent>
                        {COMPANIES.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="opt-role">Target Role</Label>
                    <Select value={optRole} onValueChange={setOptRole}>
                      <SelectTrigger id="opt-role">
                        <SelectValue placeholder="Select role" />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLES.map((r) => (
                          <SelectItem key={r} value={r}>{r}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>PDF Template</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {PDF_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.key}
                        type="button"
                        onClick={() => setOptTemplate(tpl.key)}
                        className={cn(
                          'text-left rounded-lg border p-3 transition-colors cursor-pointer',
                          optTemplate === tpl.key
                            ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                            : 'border-border bg-background hover:bg-muted/40',
                        )}
                      >
                        <p className="text-xs font-semibold text-foreground">{tpl.label}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">{tpl.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button onClick={runOptimize} disabled={optimizing}>
                    {optimizing && <Loader2 className="size-4 animate-spin" />}
                    {optimizing ? 'Optimizing & building PDF…' : 'Generate Optimized Resume'}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {optResult && (
              <Card className="shadow-none">
                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-sm font-medium">
                      Latest Optimization · {optResult.company} ({optResult.role})
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {optResult.optimization_summary || 'Tailored summary, keywords, and experience bullets.'}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="outline" size="sm" onClick={() => loadPreview(optResult.optimization_id)}>
                      <Eye className="size-3.5" />
                      Preview Template
                    </Button>
                    {optResult.has_pdf && (
                      <Button size="sm" onClick={() => downloadPDF(optResult.optimization_id)}>
                        <Download className="size-3.5" />
                        Download PDF
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <MetricCard label="Original ATS" value={optResult.original_ats_score ?? '—'} />
                    <MetricCard label="Optimized ATS" value={optResult.optimized_ats_score ?? '—'} tone="success" />
                    <MetricCard
                      label="ATS Improvement"
                      value={
                        optResult.ats_improvement != null
                          ? `+${optResult.ats_improvement}`
                          : '—'
                      }
                      tone="accent"
                    />
                  </div>

                  {optResult.optimized_summary && (
                    <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs space-y-1">
                      <p className="font-medium text-foreground">Tailored Summary</p>
                      <p className="text-muted-foreground leading-relaxed">{optResult.optimized_summary}</p>
                    </div>
                  )}

                  {Array.isArray(optResult.added_keywords) && optResult.added_keywords.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Added Keywords</p>
                      <div className="flex flex-wrap gap-1.5">
                        {optResult.added_keywords.map((kw: string, i: number) => (
                          <StatusBadge key={i} tone="success">{kw}</StatusBadge>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Optimization Version History */}
            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">Optimization History ({optHistory.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {optHistory.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No optimizations generated for this resume yet.
                  </p>
                ) : (
                  <div className="rounded-md border border-border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Target</TableHead>
                          <TableHead>ATS Score</TableHead>
                          <TableHead>Created</TableHead>
                          <TableHead className="text-right">Export</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {optHistory.map((opt) => (
                          <TableRow key={opt.id}>
                            <TableCell className="font-medium">
                              {opt.target_company}
                              <div className="text-[11px] text-muted-foreground">{opt.target_role}</div>
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {opt.original_ats_score ?? '—'} → {opt.optimized_ats_score ?? '—'}
                              {opt.ats_improvement != null && (
                                <span className="text-success ml-1.5">(+{opt.ats_improvement})</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {opt.created_at ? new Date(opt.created_at).toLocaleDateString() : '—'}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button variant="outline" size="xs" onClick={() => loadPreview(opt.id)}>
                                  <Eye className="size-3" />
                                  Preview
                                </Button>
                                {opt.has_pdf && (
                                  <Button variant="outline" size="xs" onClick={() => downloadPDF(opt.id)}>
                                    <Download className="size-3" />
                                    PDF
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* HTML Template Preview Dialog */}
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col">
            <DialogHeader className="flex flex-row items-center justify-between gap-4 pr-6">
              <div>
                <DialogTitle>Resume Template Preview</DialogTitle>
                <DialogDescription>Rendered HTML template used for PDF export</DialogDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setPreviewZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
                  aria-label="Zoom out"
                >
                  <ZoomOut className="size-3.5" />
                </Button>
                <span className="text-xs font-mono tabular-nums w-12 text-center">
                  {Math.round(previewZoom * 100)}%
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setPreviewZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))}
                  aria-label="Zoom in"
                >
                  <ZoomIn className="size-3.5" />
                </Button>
              </div>
            </DialogHeader>

            <div className="flex-1 min-h-[460px] overflow-auto rounded-lg border border-border bg-muted/40 p-4">
              {previewLoading ? (
                <div className="h-[420px] flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Rendering preview…
                </div>
              ) : (
                <div
                  style={{
                    transform: `scale(${previewZoom})`,
                    transformOrigin: 'top center',
                  }}
                >
                  <iframe
                    title="Optimized resume preview"
                    srcDoc={previewHtml}
                    className="w-full h-[760px] bg-white rounded border border-border"
                  />
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  );
}
