import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  FileText,
  Flag,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Map as MapIcon,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, extractApiError } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import {
  CardGridSkeleton,
  EmptyState,
  ErrorState,
  MetricCard,
  PageHeader,
  StatusBadge,
} from '@/components/shared';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { cn } from '@/lib/utils';

const DEFAULT_COMPANIES = [
  'Product Company',
  'Google',
  'Amazon',
  'Microsoft',
  'Meta',
  'Apple',
  'Startup',
  'Service Company',
];

const ROLES = [
  'SDE',
  'Backend Engineer',
  'Full Stack Engineer',
  'Frontend Engineer',
  'ML Engineer',
  'Data Engineer',
  'DevOps Engineer',
];

const WEEK_OPTIONS = ['4', '6', '8', '10', '12'];

const TOPIC_ICON_MAP: Record<string, LucideIcon> = {
  dsa: Code2,
  dbms: Database,
  os: HardDrive,
  cn: Globe,
  oops: Layers,
  system_design: Building2,
  aptitude: Cpu,
  communication: MessageSquare,
  behavioral: Users,
  web_dev: Globe,
  resume: FileText,
};

const TOPIC_LABELS: Record<string, string> = {
  all: 'All Curated Topics',
  dsa: 'Data Structures & Algorithms',
  dbms: 'Database Management',
  os: 'Operating Systems',
  cn: 'Computer Networks',
  oops: 'Object-Oriented Design',
  system_design: 'System Design',
  communication: 'Communication',
  behavioral: 'Behavioral Interviews',
};

interface FocusTopic {
  key?: string;
  name: string;
}

interface DailyTaskItem {
  id?: string;
  type: string;
  title: string;
  duration?: string;
  topic?: string;
}

interface ProfileCoverage {
  has_coding?: boolean;
  has_resume?: boolean;
  has_interviews?: boolean;
  coding_score?: number;
  resume_score?: number;
  interview_score?: number;
}

interface DailySchedule {
  day: number;
  day_label: string;
  tasks: DailyTaskItem[];
}

interface WeeklyPlan {
  week: number;
  phase: string;
  focus_topics?: Array<FocusTopic | string>;
  daily_tasks?: DailySchedule[];
  goals?: string[];
  coding_target: number;
}

interface WeaknessItem {
  topic: string;
  subtopic?: string;
  score: number;
  reason: string;
  priority: 'critical' | 'high' | 'medium' | 'low' | string;
}

interface MilestoneItem {
  week: number;
  title: string;
  desc: string;
}

interface ResourceItem {
  title: string;
  url: string;
  type: string;
  level?: string;
  topic?: string;
  topic_name?: string;
  reason?: string;
}

interface CompanyInfo {
  primary?: string[];
  coding_level?: string;
  interview_rounds?: number;
}

interface RoadmapData {
  roadmap_id?: string;
  completed_task_ids?: string[];
  target_company: string;
  target_role: string;
  total_weeks: number;
  readiness_score: number;
  profile_coverage?: ProfileCoverage;
  weaknesses?: WeaknessItem[];
  weekly_plan?: WeeklyPlan[];
  resources?: ResourceItem[];
  company_info?: CompanyInfo;
  milestones?: MilestoneItem[];
  generated_at?: string;
  source?: string;
}

const weaknessChartConfig: ChartConfig = {
  score: {
    label: 'Readiness %',
    color: 'var(--chart-1)',
  },
};

function priorityTone(priority: string): 'danger' | 'warning' | 'accent' | 'neutral' {
  switch (priority) {
    case 'critical':
      return 'danger';
    case 'high':
      return 'warning';
    case 'medium':
      return 'accent';
    default:
      return 'neutral';
  }
}

function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 70) return 'success';
  if (score >= 40) return 'warning';
  return 'danger';
}

function taskDotClass(type: string): string {
  switch (type) {
    case 'study':
      return 'bg-primary';
    case 'practice':
      return 'bg-success';
    case 'revision':
      return 'bg-warning';
    default:
      return 'bg-muted-foreground';
  }
}

function formatTopicLabel(topic: string): string {
  return TOPIC_LABELS[topic] || topic.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function Roadmap() {
  const [searchParams] = useSearchParams();
  const initialCompany = useMemo(() => {
    const param = searchParams.get('company');
    if (param && DEFAULT_COMPANIES.includes(param)) return param;
    return 'Product Company';
  }, [searchParams]);

  const initialRole = useMemo(() => {
    const param = searchParams.get('role');
    if (param && ROLES.includes(param)) return param;
    return 'SDE';
  }, [searchParams]);

  const [companies, setCompanies] = useState<string[]>(DEFAULT_COMPANIES);
  const [company, setCompany] = useState(initialCompany);
  const [role, setRole] = useState(initialRole);
  const [weeks, setWeeks] = useState('8');

  const [tab, setTab] = useState('overview');
  const [roadmap, setRoadmap] = useState<RoadmapData | null>(null);
  const [completedTasks, setCompletedTasks] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  const [resourceFilter, setResourceFilter] = useState<'recommended' | string>('recommended');
  const [catalogResources, setCatalogResources] = useState<ResourceItem[] | null>(null);
  const [loadingResources, setLoadingResources] = useState(false);

  const loadCompanies = useCallback(async () => {
    try {
      const res = await authFetch('/roadmap/companies');
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object') {
          const keys = Object.keys(data);
          if (keys.length > 0) setCompanies(keys);
        }
      }
    } catch {
      // Keep defaults
    }
  }, []);

  const applyRoadmap = useCallback((data: RoadmapData, syncSelectors = false) => {
    setRoadmap(data);
    setCompletedTasks(new Set(data.completed_task_ids || []));
    if (syncSelectors) {
      if (data.target_company) setCompany(data.target_company);
      if (data.target_role) setRole(data.target_role);
      if (data.total_weeks) setWeeks(String(data.total_weeks));
    }
  }, []);

  const generate = useCallback(
    async (targetCo = company, targetRole = role, totalWeeks = weeks) => {
      setGenerating(true);
      setError('');
      try {
        const res = await authFetch(
          `/roadmap/generate?company=${encodeURIComponent(targetCo)}&role=${encodeURIComponent(
            targetRole,
          )}&weeks=${encodeURIComponent(totalWeeks)}`,
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setError(extractApiError(data, 'Failed to generate preparation roadmap.'));
          return;
        }
        applyRoadmap(data as RoadmapData);
      } catch {
        setError('Unable to reach the server. Please verify your connection.');
      } finally {
        setLoading(false);
        setGenerating(false);
      }
    },
    [company, role, weeks, applyRoadmap],
  );

  useEffect(() => {
    loadCompanies();
    const hasExplicitParams = searchParams.has('company') || searchParams.has('role');

    (async () => {
      try {
        const latestRes = await authFetch('/roadmap/latest');
        if (latestRes.ok) {
          const latest = (await latestRes.json()) as RoadmapData;
          const matchesQuery =
            !hasExplicitParams ||
            (latest.target_company === initialCompany && latest.target_role === initialRole);
          if (matchesQuery) {
            applyRoadmap(latest, true);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to generate
      }
      await generate(initialCompany, initialRole, '8');
    })();
    // Intentionally run once on mount with initial query parameters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleTask = async (taskId: string) => {
    if (!roadmap?.roadmap_id) return;
    const nextCompleted = !completedTasks.has(taskId);
    setCompletedTasks((prev) => {
      const next = new Set(prev);
      if (nextCompleted) next.add(taskId);
      else next.delete(taskId);
      return next;
    });

    try {
      const res = await authFetch(`/roadmap/${roadmap.roadmap_id}/tasks`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: taskId, completed: nextCompleted }),
      });
      if (!res.ok) {
        throw new Error('Failed to save');
      }
      const data = await res.json();
      setCompletedTasks(new Set(data.completed_task_ids || []));
    } catch {
      setCompletedTasks((prev) => {
        const rollback = new Set(prev);
        if (nextCompleted) rollback.delete(taskId);
        else rollback.add(taskId);
        return rollback;
      });
      toast.error('Could not save task progress.');
    }
  };

  const handleResourceFilterChange = async (nextFilter: string) => {
    setResourceFilter(nextFilter);
    if (nextFilter === 'recommended') {
      setCatalogResources(null);
      return;
    }
    setLoadingResources(true);
    try {
      const res = await authFetch(`/roadmap/resources?topic=${encodeURIComponent(nextFilter)}`);
      if (res.ok) {
        const data = await res.json();
        setCatalogResources(Array.isArray(data) ? data : []);
      }
    } catch {
      setCatalogResources([]);
    } finally {
      setLoadingResources(false);
    }
  };

  const weaknesses = roadmap?.weaknesses ?? [];
  const weeklyPlan = roadmap?.weekly_plan ?? [];
  const milestones = roadmap?.milestones ?? [];
  const displayedResources =
    resourceFilter === 'recommended' ? roadmap?.resources ?? [] : catalogResources ?? [];

  const coverage = roadmap?.profile_coverage;
  const missingPillars = useMemo(() => {
    if (!coverage) {
      if ((roadmap?.readiness_score ?? 0) === 0 && weaknesses.every((w) => (w.score ?? 0) === 0)) {
        return ['coding problems', 'a resume analysis', 'mock interviews'];
      }
      return [];
    }
    const items: string[] = [];
    if (!coverage.has_coding) items.push('coding problems');
    if (!coverage.has_resume) items.push('a resume analysis');
    if (!coverage.has_interviews) items.push('mock interviews');
    return items;
  }, [coverage, roadmap?.readiness_score, weaknesses]);

  const totalTasksCount = useMemo(() => {
    return weeklyPlan.reduce(
      (sum, week) =>
        sum + (week.daily_tasks?.reduce((dSum, d) => dSum + (d.tasks?.length || 0), 0) || 0),
      0,
    );
  }, [weeklyPlan]);

  const weaknessChartData = useMemo(() => {
    return weaknesses.slice(0, 7).map((w) => ({
      topic: w.subtopic ? `${w.topic.toUpperCase()} · ${w.subtopic}` : formatTopicLabel(w.topic),
      score: Math.round(w.score ?? 0),
    }));
  }, [weaknesses]);

  return (
    <AppShell pageTitle="Roadmap">
      <div className="space-y-6">
        <PageHeader
          title="Preparation Roadmap"
          description="Personalized week-by-week preparation schedule built from your coding history, resume score, and interview performance."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Roadmap' },
          ]}
          actions={
            roadmap ? (
              <div className="flex items-center gap-2">
                <StatusBadge tone={roadmap.source === 'gemini' ? 'accent' : 'neutral'}>
                  {roadmap.source === 'gemini' ? 'AI customized' : 'Structured plan'}
                </StatusBadge>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/coding">
                    <Code2 className="size-3.5" />
                    Practice Coding
                  </Link>
                </Button>
              </div>
            ) : null
          }
        />

        {/* Config Bar */}
        <Card className="shadow-none">
          <CardContent className="p-4 flex flex-col lg:flex-row lg:items-end gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <div className="space-y-1.5">
                <Label htmlFor="roadmap-company" className="text-xs text-muted-foreground">
                  Target Company / Track
                </Label>
                <Select value={company} onValueChange={setCompany}>
                  <SelectTrigger id="roadmap-company" className="w-full h-9">
                    <SelectValue placeholder="Select company" />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="roadmap-role" className="text-xs text-muted-foreground">
                  Target Role
                </Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger id="roadmap-role" className="w-full h-9">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="roadmap-weeks" className="text-xs text-muted-foreground">
                  Timeline (Weeks)
                </Label>
                <Select value={weeks} onValueChange={setWeeks}>
                  <SelectTrigger id="roadmap-weeks" className="w-full h-9">
                    <SelectValue placeholder="Select duration" />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEK_OPTIONS.map((w) => (
                      <SelectItem key={w} value={w}>
                        {w} Weeks
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              onClick={() => generate(company, role, weeks)}
              disabled={generating}
              className="shrink-0 h-9"
            >
              {generating ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Building Plan…
                </>
              ) : (
                <>
                  <Sparkles className="size-4" />
                  Generate Roadmap
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {error && (
          <ErrorState
            message={error}
            onRetry={() => generate(company, role, weeks)}
          />
        )}

        {(loading || generating) && !roadmap && !error && <CardGridSkeleton count={4} />}

        {roadmap && (
          <div className={cn('space-y-6', generating && 'opacity-65 pointer-events-none transition-opacity')}>
            {missingPillars.length > 0 && (
              <div className="rounded-lg border border-border bg-muted/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Target className="size-4 text-primary shrink-0 mt-0.5" />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Readiness uses baseline defaults for {missingPillars.join(', ')} because no completed activity was detected there yet. Complete those to refine your score.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!coverage?.has_coding && (
                    <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                      <Link to="/coding">Practice Coding</Link>
                    </Button>
                  )}
                  {!coverage?.has_resume && (
                    <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                      <Link to="/resume">Analyze Resume</Link>
                    </Button>
                  )}
                  {!coverage?.has_interviews && (
                    <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                      <Link to="/ai-interview">Start Mock</Link>
                    </Button>
                  )}
                </div>
              </div>
            )}

            {/* KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Readiness Score"
                value={`${Math.round(roadmap.readiness_score ?? 0)}%`}
                hint={`${roadmap.target_company} · ${roadmap.target_role}`}
                icon={Target}
                tone={scoreTone(roadmap.readiness_score ?? 0)}
              />
              <MetricCard
                label="Plan Duration"
                value={`${roadmap.total_weeks} wks`}
                hint={`${weeklyPlan.length} structured phases`}
                icon={Calendar}
                tone="accent"
              />
              <MetricCard
                label="Focus Weaknesses"
                value={weaknesses.length}
                hint={`${weaknesses.filter((w) => w.priority === 'critical' || w.priority === 'high').length} high/critical priority`}
                icon={ShieldAlert}
                tone="warning"
              />
              <MetricCard
                label="Curated Resources"
                value={roadmap.resources?.length ?? 0}
                hint="Matched to weak areas"
                icon={BookOpen}
                tone="success"
              />
            </div>

            <Tabs value={tab} onValueChange={setTab} className="space-y-4">
              <div className="overflow-x-auto pb-1">
                <TabsList className="inline-flex w-max min-w-full sm:min-w-0">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="weekly">
                    Weekly Plan ({weeklyPlan.length})
                  </TabsTrigger>
                  <TabsTrigger value="weaknesses">
                    Weaknesses ({weaknesses.length})
                  </TabsTrigger>
                  <TabsTrigger value="resources">Resources</TabsTrigger>
                </TabsList>
              </div>

              {/* ── OVERVIEW ─────────────────────────────────────────────── */}
              <TabsContent value="overview" className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Target Profile */}
                  <Card className="lg:col-span-5 shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">
                        {roadmap.target_company} — {roadmap.target_role}
                      </CardTitle>
                      <CardDescription>Expected bar and primary evaluation pillars</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="rounded-md border border-border bg-muted/25 p-3 text-center">
                          <p className="text-lg font-semibold tabular-nums text-foreground">
                            {roadmap.company_info?.interview_rounds ?? '—'}
                          </p>
                          <p className="text-[11px] text-muted-foreground">Rounds</p>
                        </div>
                        <div className="rounded-md border border-border bg-muted/25 p-3 text-center">
                          <p className="text-sm font-semibold capitalize text-foreground pt-1">
                            {roadmap.company_info?.coding_level || 'medium'}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">Coding Bar</p>
                        </div>
                        <div className="rounded-md border border-border bg-muted/25 p-3 text-center">
                          <p className="text-lg font-semibold tabular-nums text-foreground">
                            {roadmap.company_info?.primary?.length ?? 0}
                          </p>
                          <p className="text-[11px] text-muted-foreground">Pillars</p>
                        </div>
                      </div>

                      {roadmap.company_info?.primary && roadmap.company_info.primary.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            Primary Evaluation Topics
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {roadmap.company_info.primary.map((t) => (
                              <StatusBadge key={t} tone="accent">
                                {formatTopicLabel(t)}
                              </StatusBadge>
                            ))}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Milestones */}
                  <Card className="lg:col-span-7 shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base flex items-center gap-2">
                        <Flag className="size-4 text-primary" />
                        Checkpoints & Milestones
                      </CardTitle>
                      <CardDescription>
                        Target checkpoints across your {roadmap.total_weeks}-week timeline
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {milestones.length > 0 ? (
                        <div className="space-y-3">
                          {milestones.map((m, idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-3 rounded-lg border border-border p-3"
                            >
                              <StatusBadge tone="accent" className="shrink-0 tabular-nums mt-0.5">
                                Week {m.week}
                              </StatusBadge>
                              <div className="space-y-0.5 min-w-0">
                                <p className="text-sm font-medium text-foreground">{m.title}</p>
                                <p className="text-xs text-muted-foreground">{m.desc}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">No milestones defined.</p>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Weak Areas Snapshot */}
                <Card className="shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">Priority Weak Areas</CardTitle>
                      <CardDescription>
                        Topics ranked by urgency based on your platform activity
                      </CardDescription>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setTab('weaknesses')}>
                      View All
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {weaknesses.slice(0, 5).map((w, idx) => {
                      const Icon = TOPIC_ICON_MAP[w.topic] || Target;
                      return (
                        <div
                          key={idx}
                          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-border p-3"
                        >
                          <div className="flex items-center gap-2.5 flex-1 min-w-0">
                            <span className="size-7 rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                              <Icon className="size-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-foreground">
                                  {formatTopicLabel(w.topic)}
                                  {w.subtopic ? ` — ${w.subtopic}` : ''}
                                </span>
                                <StatusBadge tone={priorityTone(w.priority)} className="capitalize">
                                  {w.priority}
                                </StatusBadge>
                              </div>
                              <p className="text-xs text-muted-foreground truncate mt-0.5">
                                {w.reason}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 sm:w-44 shrink-0">
                            <Progress value={Math.min(100, w.score)} className="h-1.5 flex-1" />
                            <span className="text-xs font-semibold tabular-nums w-9 text-right">
                              {w.score}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ── WEEKLY PLAN ──────────────────────────────────────────── */}
              <TabsContent value="weekly" className="space-y-4">
                {weeklyPlan.length > 0 && totalTasksCount > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-foreground">
                        Weekly Task Progress ({completedTasks.size}/{totalTasksCount} completed)
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Click any daily task below to save your progress to your account.
                      </p>
                    </div>
                    <div className="flex items-center gap-3 sm:w-48">
                      <Progress
                        value={Math.round((completedTasks.size / totalTasksCount) * 100)}
                        className="h-1.5 flex-1"
                      />
                      <span className="text-xs font-semibold tabular-nums">
                        {Math.round((completedTasks.size / totalTasksCount) * 100)}%
                      </span>
                    </div>
                  </div>
                )}
                {weeklyPlan.length === 0 ? (
                  <EmptyState
                    icon={MapIcon}
                    title="No weekly schedule generated"
                    description="Try regenerating your roadmap with a different timeline."
                  />
                ) : (
                  <Accordion
                    type="single"
                    collapsible
                    defaultValue={`week-${weeklyPlan[0]?.week ?? 1}`}
                    className="space-y-3"
                  >
                    {weeklyPlan.map((week) => {
                      const weekTaskIds =
                        week.daily_tasks?.flatMap(
                          (d) =>
                            d.tasks?.map(
                              (t, ti) => t.id || `w${week.week}-d${d.day}-t${ti}`,
                            ) || [],
                        ) || [];
                      const weekDoneCount = weekTaskIds.filter((id) =>
                        completedTasks.has(id),
                      ).length;

                      return (
                      <AccordionItem
                        key={week.week}
                        value={`week-${week.week}`}
                        className="rounded-lg border border-border bg-card px-4"
                      >
                        <AccordionTrigger className="hover:no-underline py-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 flex-1 pr-3 text-left">
                            <div className="flex items-center gap-3">
                              <div className="size-9 rounded-md border border-border bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold tabular-nums shrink-0">
                                W{week.week}
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-foreground">{week.phase}</p>
                                <div className="flex flex-wrap gap-1.5 mt-1">
                                  {week.focus_topics?.map((t, i) => {
                                    const label = typeof t === 'string' ? formatTopicLabel(t) : t.name;
                                    return (
                                      <span
                                        key={`${label}-${i}`}
                                        className="text-[11px] px-2 py-0.5 rounded-md bg-muted text-muted-foreground"
                                      >
                                        {label}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 self-start sm:self-center">
                              {weekTaskIds.length > 0 && (
                                <StatusBadge tone={weekDoneCount === weekTaskIds.length ? 'success' : 'accent'}>
                                  {weekDoneCount}/{weekTaskIds.length} done
                                </StatusBadge>
                              )}
                              <StatusBadge tone="neutral">
                                Target: {week.coding_target} problems
                              </StatusBadge>
                            </div>
                          </div>
                        </AccordionTrigger>

                        <AccordionContent className="pt-1 pb-4 space-y-4 border-t border-border/60">
                          {week.goals && week.goals.length > 0 && (
                            <div className="space-y-2 pt-2">
                              <p className="text-xs font-medium text-muted-foreground">Weekly Goals</p>
                              <ul className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                {week.goals.map((g, gi) => (
                                  <li
                                    key={gi}
                                    className="rounded-md border border-border bg-muted/25 px-3 py-2 text-xs text-foreground flex items-start gap-2"
                                  >
                                    <CheckCircle2 className="size-3.5 text-success shrink-0 mt-0.5" />
                                    <span>{g}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {week.daily_tasks && week.daily_tasks.length > 0 && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-medium text-muted-foreground">
                                  7-Day Schedule
                                </p>
                                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="size-2 rounded-full bg-primary" /> Study
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="size-2 rounded-full bg-success" /> Practice
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="size-2 rounded-full bg-warning" /> Revision
                                  </span>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2">
                                {week.daily_tasks.map((day) => (
                                  <div
                                    key={day.day}
                                    className="rounded-md border border-border bg-background/60 p-2.5 space-y-2"
                                  >
                                    <p className="text-xs font-semibold text-primary">
                                      {day.day_label}
                                    </p>
                                    <div className="space-y-1.5">
                                      {day.tasks?.map((task, ti) => {
                                        const taskId = task.id || `w${week.week}-d${day.day}-t${ti}`;
                                        const isDone = completedTasks.has(taskId);
                                        return (
                                          <button
                                            key={taskId}
                                            type="button"
                                            role="checkbox"
                                            aria-checked={isDone}
                                            disabled={!roadmap?.roadmap_id}
                                            onClick={() => toggleTask(taskId)}
                                            className="w-full text-left group rounded px-1 py-1 -mx-1 hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                          >
                                            <div className="flex items-start gap-1.5 text-[11px] leading-snug">
                                              <span
                                                className={cn(
                                                  'size-3.5 rounded-[3px] border flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                                                  isDone
                                                    ? 'bg-primary border-primary text-primary-foreground'
                                                    : 'border-border bg-background group-hover:border-primary/60',
                                                )}
                                              >
                                                {isDone && <Check className="size-2.5" />}
                                              </span>
                                              <span
                                                className={cn(
                                                  'flex-1',
                                                  isDone ? 'line-through text-muted-foreground' : 'text-foreground',
                                                )}
                                              >
                                                {task.title}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 pl-5 mt-0.5 text-[10px] text-muted-foreground">
                                              <span
                                                className={cn(
                                                  'size-1.5 rounded-full shrink-0',
                                                  taskDotClass(task.type),
                                                )}
                                              />
                                              {task.duration && <span>{task.duration}</span>}
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </AccordionContent>
                      </AccordionItem>
                      );
                    })}
                  </Accordion>
                )}
              </TabsContent>

              {/* ── WEAKNESSES ───────────────────────────────────────────── */}
              <TabsContent value="weaknesses" className="space-y-4">
                {weaknessChartData.length > 0 && (
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Readiness by Area</CardTitle>
                      <CardDescription>
                        Lower scores indicate topics receiving the highest schedule weight
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ChartContainer config={weaknessChartConfig} className="h-64 w-full">
                        <BarChart
                          data={weaknessChartData}
                          layout="vertical"
                          margin={{ left: 24, right: 20, top: 4, bottom: 4 }}
                        >
                          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                          <XAxis type="number" domain={[0, 100]} tickLine={false} axisLine={false} />
                          <YAxis
                            type="category"
                            dataKey="topic"
                            width={150}
                            tickLine={false}
                            axisLine={false}
                          />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar dataKey="score" fill="var(--color-score)" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ChartContainer>
                    </CardContent>
                  </Card>
                )}

                <div className="space-y-3">
                  {weaknesses.map((w, idx) => {
                    const Icon = TOPIC_ICON_MAP[w.topic] || Target;
                    return (
                      <Card key={idx} className="shadow-none">
                        <CardContent className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <span className="size-8 rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0 mt-0.5">
                                <Icon className="size-4" />
                              </span>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-sm font-semibold text-foreground">
                                    {formatTopicLabel(w.topic)}
                                    {w.subtopic ? ` — ${w.subtopic}` : ''}
                                  </p>
                                  <StatusBadge tone={priorityTone(w.priority)} className="capitalize">
                                    {w.priority}
                                  </StatusBadge>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">{w.reason}</p>
                              </div>
                            </div>
                            <span className="text-base font-semibold tabular-nums text-foreground">
                              {w.score}%
                            </span>
                          </div>
                          <Progress value={Math.min(100, w.score)} className="h-1.5" />
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </TabsContent>

              {/* ── RESOURCES ────────────────────────────────────────────── */}
              <TabsContent value="resources" className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Study Library</h2>
                    <p className="text-xs text-muted-foreground">
                      Filter between your personalized recommendations or browse all topic guides
                    </p>
                  </div>
                  <Select value={resourceFilter} onValueChange={handleResourceFilterChange}>
                    <SelectTrigger className="w-full sm:w-64 h-9">
                      <SelectValue placeholder="Filter resources" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="recommended">Recommended for Your Gaps</SelectItem>
                      {Object.entries(TOPIC_LABELS).map(([key, label]) => (
                        <SelectItem key={key} value={key}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {loadingResources ? (
                  <CardGridSkeleton count={4} className="lg:grid-cols-2" />
                ) : displayedResources.length === 0 ? (
                  <EmptyState
                    icon={BookOpen}
                    title="No resources found for this topic"
                    description="Switch back to Recommended or browse All Curated Topics."
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleResourceFilterChange('all')}
                      >
                        Browse All Resources
                      </Button>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {displayedResources.map((r, idx) => (
                      <a
                        key={`${r.url}-${idx}`}
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                        className="group rounded-lg border border-border bg-card p-4 hover:border-primary/40 hover:bg-muted/25 transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <p className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                            {r.title}
                          </p>
                          {(r.topic_name || r.topic) && (
                            <p className="text-xs text-muted-foreground">
                              {r.topic_name || formatTopicLabel(r.topic || '')}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            <StatusBadge tone="accent" className="capitalize">
                              {r.type}
                            </StatusBadge>
                            {r.level && (
                              <StatusBadge tone="neutral" className="capitalize">
                                {r.level}
                              </StatusBadge>
                            )}
                          </div>
                          {r.reason && (
                            <p className="text-[11px] text-muted-foreground pt-0.5">{r.reason}</p>
                          )}
                        </div>
                        <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-foreground shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </AppShell>
  );
}
