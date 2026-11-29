import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Compass,
  FileText,
  GitCompare,
  History,
  IndianRupee,
  Laptop,
  Layers,
  Loader2,
  Map as MapIcon,
  Mic,
  Rocket,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { cn } from '@/lib/utils';

const ROLES = [
  'SDE',
  'Backend Engineer',
  'Full Stack Engineer',
  'Frontend Engineer',
  'ML Engineer',
  'Data Engineer',
  'DevOps Engineer',
];

const EXPERIENCE_OPTIONS = [
  { value: '0', label: 'Fresher / Intern (0 yrs)' },
  { value: '1', label: '1+ Year Experience' },
  { value: '2', label: '2+ Years Experience' },
  { value: '3', label: '3+ Years Experience' },
  { value: '5', label: '5+ Years Experience' },
  { value: '7', label: '7+ Years Experience' },
];

const TIERS = ['All', 'FAANG', 'Product', 'Startup', 'Service'] as const;

const SALARY_COMPANIES = [
  'Google',
  'Amazon',
  'Microsoft',
  'Meta',
  'Netflix',
  'Adobe',
  'Flipkart',
  'Razorpay',
  'Zomato',
  'Swiggy',
  'Paytm',
  'Infosys',
  'TCS',
];

interface SalaryInr {
  intern?: [number, number];
  fresher?: [number, number];
  experienced?: [number, number];
}

interface CompanyMatch {
  company: string;
  role: string;
  tier: string;
  accent?: string;
  fit_score: number;
  hiring_probability: number;
  skill_match: number;
  company_skill_match?: number;
  role_skill_match?: number;
  ats_match: number;
  technical_readiness: number;
  role_compatibility?: number;
  seniority_match?: number;
  missing_skills?: string[];
  culture?: string[];
  interview_rounds: number;
  coding_level: string;
  salary_inr?: SalaryInr;
  why_good_fit?: string[];
  improvement_tips?: string[];
}

interface SkillGapAnalysis {
  target_role?: string;
  required_skills?: string[];
  matched_skills?: string[];
  missing_skills?: string[];
  match_percentage?: number;
  weak_areas?: unknown[];
  missing_keywords?: string[];
  weak_interview_topics?: string[];
  severity?: string;
}

interface LearningRec {
  skill: string;
  resource: string;
  url: string;
  type: string;
}

interface HiringFactor {
  score: number;
  weight: string;
}

interface HiringProbability {
  hiring_probability: number;
  placement_readiness?: string;
  coding_success_rate?: number;
  factors?: Record<string, HiringFactor>;
}

interface SalaryPrediction {
  company: string;
  experience_years?: number;
  intern_monthly_inr?: [number, number];
  fresher_annual_inr?: [number, number];
  experienced_annual_inr?: [number, number];
  estimated_low?: number;
  estimated_high?: number;
  currency?: string;
}

interface AIInsight {
  title: string;
  description: string;
  type: 'strength' | 'warning' | 'opportunity' | string;
}

interface TopRecommendation {
  company: string;
  role: string;
  reason: string;
  action: string;
}

interface PrepPlanItem {
  topic: string;
  priority: string;
  resources: string;
  days_needed: number;
}

interface ProjectIdea {
  title: string;
  tech_stack?: string[];
  impact: string;
}

interface JobMatchReport {
  report_id?: string;
  top_company_matches?: CompanyMatch[];
  skill_gap_analysis?: SkillGapAnalysis;
  learning_recommendations?: LearningRec[];
  hiring_probability?: HiringProbability;
  salary_predictions?: SalaryPrediction[];
  target_role?: string;
  experience_years?: number;
  remote_suitability_score?: number;
  startup_fit_score?: number;
  product_company_fit?: number;
  top_match_company?: string;
  top_match_score?: number;
  source?: string;
  ai_insights?: AIInsight[];
  career_summary?: string;
  top_3_recommendations?: TopRecommendation[];
  interview_prep_plan?: PrepPlanItem[];
  project_ideas?: ProjectIdea[];
}

interface MatchHistoryItem {
  id: string;
  target_role: string;
  top_match_company: string;
  top_match_score: number;
  hiring_probability: number;
  source: string;
  created_at?: string | null;
}

interface SavedCompanyItem {
  id: string;
  company: string;
  role: string;
  fit_score: number;
  saved_at?: string | null;
  accent?: string;
}

const factorChartConfig: ChartConfig = {
  score: {
    label: 'Score',
    color: 'var(--chart-1)',
  },
};

const salaryChartConfig: ChartConfig = {
  low: {
    label: 'Range Min',
    color: 'var(--chart-2)',
  },
  high: {
    label: 'Range Max',
    color: 'var(--chart-1)',
  },
};

const compareChartConfig: ChartConfig = {
  fit_score: {
    label: 'Fit Score',
    color: 'var(--chart-1)',
  },
  hiring_probability: {
    label: 'Hiring Prob',
    color: 'var(--chart-2)',
  },
  skill_match: {
    label: 'Skill Match',
    color: 'var(--chart-3)',
  },
};

function scoreTone(v: number): 'success' | 'warning' | 'danger' {
  if (v >= 75) return 'success';
  if (v >= 50) return 'warning';
  return 'danger';
}

function scoreTextClass(v: number): string {
  if (v >= 75) return 'text-success';
  if (v >= 50) return 'text-warning';
  return 'text-destructive';
}

function formatInrCompact(val: number, monthly = false): string {
  if (monthly) {
    return `₹${Math.round(val / 1000)}K/mo`;
  }
  return `₹${(val / 100000).toFixed(1)}L/yr`;
}

function formatInrRange(range: [number, number] | undefined, monthly = false): string {
  if (!range || range.length < 2) return '—';
  if (monthly) {
    return `₹${Math.round(range[0] / 1000)}K–${Math.round(range[1] / 1000)}K/mo`;
  }
  return `₹${(range[0] / 100000).toFixed(1)}L–${(range[1] / 100000).toFixed(1)}L/yr`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function CompanyInitial({ name, accent }: { name: string; accent?: string }) {
  const letters = name.slice(0, 2).toUpperCase();
  return (
    <div
      className="size-9 rounded-md border border-border bg-muted/60 flex items-center justify-center text-xs font-semibold tracking-tight text-foreground shrink-0 relative"
      aria-hidden="true"
    >
      {letters}
      {accent && (
        <span
          className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card"
          style={{ backgroundColor: accent }}
        />
      )}
    </div>
  );
}

export default function JobMatching() {
  const navigate = useNavigate();
  const [role, setRole] = useState('SDE');
  const [exp, setExp] = useState('0');
  const [tab, setTab] = useState('overview');
  const [tierFilter, setTierFilter] = useState<(typeof TIERS)[number]>('All');

  const [report, setReport] = useState<JobMatchReport | null>(null);
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<SavedCompanyItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [missingResume, setMissingResume] = useState(false);
  const [error, setError] = useState('');

  const [compareList, setCompareList] = useState<string[]>([]);
  const [compareResult, setCompareResult] = useState<{ comparisons: CompanyMatch[]; role: string } | null>(null);
  const [comparing, setComparing] = useState(false);

  const [savingCompany, setSavingCompany] = useState<string | null>(null);

  const [estimateCompany, setEstimateCompany] = useState('Google');
  const [estimateData, setEstimateData] = useState<SalaryPrediction | null>(null);
  const [estimatingSalary, setEstimatingSalary] = useState(false);

  const loadMetadata = useCallback(async () => {
    try {
      const [histRes, favRes] = await Promise.all([
        authFetch('/job-match/history'),
        authFetch('/job-match/favorites/list'),
      ]);
      if (histRes.ok) {
        const histData = await histRes.json();
        setHistory(Array.isArray(histData) ? histData : []);
      }
      if (favRes.ok) {
        const favData = await favRes.json();
        setFavorites(Array.isArray(favData) ? favData : []);
      }
    } catch {
      // Non-fatal metadata load
    }
  }, []);

  const generate = useCallback(
    async (targetRole = role, experienceYears = Number(exp)) => {
      setGenerating(true);
      setError('');
      setMissingResume(false);
      try {
        const res = await authFetch('/job-match/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target_role: targetRole,
            experience_years: experienceYears,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const msg = extractApiError(data, 'Could not generate job match report.');
          if (res.status === 400 && msg.toLowerCase().includes('resume')) {
            setMissingResume(true);
          } else {
            setError(msg);
          }
          return;
        }
        setReport(data as JobMatchReport);
        const top = (data as JobMatchReport)?.top_company_matches;
        if (top && top.length >= 2) {
          setCompareList((prev) => (prev.length >= 2 ? prev : [top[0].company, top[1].company]));
          setEstimateCompany(top[0].company);
        }
        loadMetadata();
      } catch {
        setError('Unable to reach the server. Please verify your connection.');
      } finally {
        setLoading(false);
        setGenerating(false);
      }
    },
    [role, exp, loadMetadata],
  );

  useEffect(() => {
    loadMetadata();
    generate('SDE', 0);
    // Intentionally run once on mount with default parameters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadHistoricalReport = async (reportId: string) => {
    if (!reportId) return;
    setGenerating(true);
    setError('');
    try {
      const res = await authFetch(`/job-match/${reportId}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Failed to load saved report.'));
        return;
      }
      setReport(data as JobMatchReport);
      if (data?.target_role) setRole(data.target_role);
      if (typeof data?.experience_years === 'number') setExp(String(data.experience_years));
      setTab('overview');
    } catch {
      toast.error('Failed to load report.');
    } finally {
      setGenerating(false);
    }
  };

  const savedSet = useMemo(() => new Set(favorites.map((f) => f.company)), [favorites]);

  const launchTailoredMock = (co: {
    company: string;
    role: string;
    tier?: string;
    coding_level?: string;
    matched_skills?: string[];
    missing_skills?: string[];
  }) => {
    const yrs = Number(exp) || 0;
    const expLevel =
      yrs === 0 ? 'student_intern' : yrs <= 1 ? 'fresher' : yrs <= 4 ? 'mid' : 'senior';
    const jdLines = [
      `Target Company: ${co.company}`,
      `Target Role: ${co.role || role}`,
      co.tier ? `Company Tier: ${co.tier}` : null,
      co.coding_level ? `Expected Technical Bar: ${co.coding_level}` : null,
      co.matched_skills?.length ? `Candidate Strengths: ${co.matched_skills.join(', ')}` : null,
      co.missing_skills?.length ? `Priority Skill Gaps to Probe: ${co.missing_skills.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    const params = new URLSearchParams({
      company: co.company,
      role: co.role || role,
      experience_level: expLevel,
      questions: '5',
    });
    navigate(`/ai-interview/technical?${params.toString()}`, {
      state: { jobDescription: jdLines },
    });
  };

  const toggleSaveCompany = async (co: { company: string; role: string; fit_score: number }) => {
    setSavingCompany(co.company);
    const alreadySaved = savedSet.has(co.company);
    try {
      if (alreadySaved) {
        const res = await authFetch(`/job-match/favorites/${encodeURIComponent(co.company)}`, {
          method: 'DELETE',
        });
        if (!res.ok) {
          toast.error('Could not remove company from saved list.');
          return;
        }
        setFavorites((prev) => prev.filter((item) => item.company !== co.company));
        toast.success(`Removed ${co.company} from saved companies`);
      } else {
        const res = await authFetch('/job-match/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            company: co.company,
            role: co.role,
            fit_score: co.fit_score,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          toast.error(extractApiError(data, 'Could not save company.'));
          return;
        }
        setFavorites((prev) => [
          {
            id: data?.id || co.company,
            company: co.company,
            role: co.role,
            fit_score: co.fit_score,
            saved_at: new Date().toISOString(),
          },
          ...prev.filter((item) => item.company !== co.company),
        ]);
        toast.success(`Saved ${co.company}`);
      }
    } catch {
      toast.error('Network error while updating saved companies.');
    } finally {
      setSavingCompany(null);
    }
  };

  const toggleCompare = (companyName: string) => {
    setCompareList((prev) => {
      if (prev.includes(companyName)) {
        return prev.filter((c) => c !== companyName);
      }
      if (prev.length >= 4) {
        toast.info('You can compare up to 4 companies at a time.');
        return prev;
      }
      return [...prev, companyName];
    });
  };

  const runCompare = async () => {
    if (compareList.length < 2) {
      toast.error('Select at least 2 companies to compare.');
      return;
    }
    setComparing(true);
    try {
      const res = await authFetch('/job-match/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companies: compareList, role }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Comparison failed.'));
        return;
      }
      setCompareResult(data);
    } catch {
      toast.error('Network error while comparing companies.');
    } finally {
      setComparing(false);
    }
  };

  const runSalaryEstimate = async () => {
    setEstimatingSalary(true);
    try {
      const res = await authFetch(
        `/job-match/salary/estimate?company=${encodeURIComponent(estimateCompany)}&experience=${exp}`,
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Could not fetch salary estimate.'));
        return;
      }
      setEstimateData(data);
    } catch {
      toast.error('Network error fetching salary estimate.');
    } finally {
      setEstimatingSalary(false);
    }
  };

  const hp = report?.hiring_probability;
  const gaps = report?.skill_gap_analysis;
  const matches = report?.top_company_matches ?? [];
  const expNum = Number(report?.experience_years ?? exp);

  const filteredMatches = useMemo(() => {
    if (tierFilter === 'All') return matches;
    return matches.filter((m) => m.tier === tierFilter);
  }, [matches, tierFilter]);

  const factorChartData = useMemo(() => {
    if (!hp?.factors) return [];
    return Object.entries(hp.factors).map(([key, item]) => ({
      factor: key
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      score: Math.round(item.score ?? 0),
      weight: item.weight,
    }));
  }, [hp]);

  const salaryChartData = useMemo(() => {
    const preds = report?.salary_predictions ?? [];
    return preds.map((s) => {
      const range =
        expNum === 0
          ? s.intern_monthly_inr
          : expNum <= 2
            ? s.fresher_annual_inr
            : s.experienced_annual_inr;
      const divisor = expNum === 0 ? 1000 : 100000;
      const low = range ? Number((range[0] / divisor).toFixed(1)) : 0;
      const high = range ? Number((range[1] / divisor).toFixed(1)) : 0;
      return {
        company: s.company,
        low,
        high,
      };
    });
  }, [report?.salary_predictions, expNum]);

  const compareChartData = useMemo(() => {
    if (!compareResult?.comparisons) return [];
    return compareResult.comparisons.map((co) => ({
      company: co.company,
      fit_score: Math.round(co.fit_score || 0),
      hiring_probability: Math.round(co.hiring_probability || 0),
      skill_match: Math.round(co.skill_match || 0),
    }));
  }, [compareResult]);

  return (
    <AppShell pageTitle="Job Match">
      <div className="space-y-6">
        <PageHeader
          title="Job Match & Fit Analysis"
          description="Ranked company compatibility, hiring probability, compensation bands, and skill gaps grounded in your latest resume and interview metrics."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Job Match' },
          ]}
          actions={
            report ? (
              <div className="flex items-center gap-2">
                <StatusBadge tone={report.source === 'gemini' ? 'accent' : 'neutral'}>
                  {report.source === 'gemini' ? 'AI enriched' : 'Heuristic match'}
                </StatusBadge>
                <Button variant="outline" size="sm" asChild>
                  <Link
                    to={`/roadmap?company=${encodeURIComponent(
                      report.top_match_company && report.top_match_company !== 'N/A'
                        ? report.top_match_company
                        : 'Product Company',
                    )}&role=${encodeURIComponent(role)}`}
                  >
                    <MapIcon className="size-3.5" />
                    Build Roadmap
                  </Link>
                </Button>
              </div>
            ) : null
          }
        />

        {/* Configuration Bar */}
        <Card className="shadow-none">
          <CardContent className="p-4 flex flex-col lg:flex-row lg:items-end gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 flex-1">
              <div className="space-y-1.5">
                <Label htmlFor="job-match-role" className="text-xs text-muted-foreground">
                  Target Role
                </Label>
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger id="job-match-role" className="w-full h-9">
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
                <Label htmlFor="job-match-exp" className="text-xs text-muted-foreground">
                  Experience Level
                </Label>
                <Select value={exp} onValueChange={setExp}>
                  <SelectTrigger id="job-match-exp" className="w-full h-9">
                    <SelectValue placeholder="Select experience" />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPERIENCE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="job-match-history" className="text-xs text-muted-foreground">
                  Past Reports ({history.length})
                </Label>
                <Select
                  value={report?.report_id || ''}
                  onValueChange={loadHistoricalReport}
                  disabled={history.length === 0 || generating}
                >
                  <SelectTrigger id="job-match-history" className="w-full h-9">
                    <SelectValue
                      placeholder={history.length ? 'Load previous report' : 'No saved history'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {history.map((h) => (
                      <SelectItem key={h.id} value={h.id}>
                        {h.target_role} · {h.top_match_company} ({Math.round(h.top_match_score)}%)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              onClick={() => generate(role, Number(exp))}
              disabled={generating}
              className="shrink-0 h-9"
            >
              {generating ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Analyzing Fit…
                </>
              ) : (
                <>
                  <Sparkles className="size-4" />
                  Generate Match Report
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {error && (
          <ErrorState
            message={error}
            onRetry={() => generate(role, Number(exp))}
          />
        )}

        {missingResume && !generating && (
          <EmptyState
            icon={FileText}
            title="Analyze a resume to unlock job matching"
            description="Job matching scores company requirements, ATS alignment, and skill gaps against your latest analyzed resume."
            action={
              <Button asChild>
                <Link to="/resume">Upload & Analyze Resume</Link>
              </Button>
            }
          />
        )}

        {(loading || generating) && !report && !missingResume && !error && (
          <CardGridSkeleton count={4} />
        )}

        {report && !missingResume && (
          <div className={cn('space-y-6', generating && 'opacity-65 pointer-events-none transition-opacity')}>
            {/* Metric Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Top Company Match"
                value={`${Math.round(report.top_match_score ?? 0)}%`}
                hint={report.top_match_company || '—'}
                icon={Target}
                tone="accent"
              />
              <MetricCard
                label="Hiring Probability"
                value={`${Math.round(hp?.hiring_probability ?? 0)}%`}
                hint={hp?.placement_readiness || 'Estimated readiness'}
                icon={TrendingUp}
                tone={scoreTone(hp?.hiring_probability ?? 0)}
              />
              <MetricCard
                label="Startup Fit"
                value={`${Math.round(report.startup_fit_score ?? 0)}%`}
                hint="Project & execution readiness"
                icon={Rocket}
                tone="success"
              />
              <MetricCard
                label="Remote Suitability"
                value={`${Math.round(report.remote_suitability_score ?? 0)}%`}
                hint="Technical & communication signal"
                icon={Laptop}
                tone="default"
              />
            </div>

            {report.career_summary && (
              <Card className="shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <Compass className="size-4 text-primary" />
                    Career Fit Summary
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {report.career_summary}
                  </p>
                </CardContent>
              </Card>
            )}

            <Tabs value={tab} onValueChange={setTab} className="space-y-4">
              <div className="overflow-x-auto pb-1">
                <TabsList className="inline-flex w-max min-w-full sm:min-w-0">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="companies">
                    Companies ({matches.length})
                  </TabsTrigger>
                  <TabsTrigger value="gaps">Skill Gaps</TabsTrigger>
                  <TabsTrigger value="salary">Salary</TabsTrigger>
                  <TabsTrigger value="recs">Prep Plan</TabsTrigger>
                  <TabsTrigger value="compare">
                    Compare ({compareList.length})
                  </TabsTrigger>
                  <TabsTrigger value="saved">
                    Saved ({favorites.length})
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* ── OVERVIEW ─────────────────────────────────────────────── */}
              <TabsContent value="overview" className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <Card className="lg:col-span-7 shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Hiring Probability Factors</CardTitle>
                      <CardDescription>
                        Weighted contribution across resume, ATS, interview, technical depth, and communication.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {factorChartData.length > 0 ? (
                        <ChartContainer config={factorChartConfig} className="h-64 w-full">
                          <BarChart
                            data={factorChartData}
                            layout="vertical"
                            margin={{ left: 16, right: 20, top: 4, bottom: 4 }}
                          >
                            <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                            <XAxis type="number" domain={[0, 100]} tickLine={false} axisLine={false} />
                            <YAxis
                              type="category"
                              dataKey="factor"
                              width={120}
                              tickLine={false}
                              axisLine={false}
                            />
                            <ChartTooltip content={<ChartTooltipContent />} />
                            <Bar dataKey="score" fill="var(--color-score)" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ChartContainer>
                      ) : (
                        <p className="text-sm text-muted-foreground py-8 text-center">
                          No factor breakdown available for this report.
                        </p>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="lg:col-span-5 shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Signal Weights</CardTitle>
                      <CardDescription>Individual factor scores and weighting</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {hp?.factors &&
                        Object.entries(hp.factors).map(([key, item]) => (
                          <div key={key} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium capitalize text-foreground">
                                {key.replace(/_/g, ' ')}{' '}
                                <span className="text-muted-foreground font-normal">
                                  ({item.weight})
                                </span>
                              </span>
                              <span className={cn('font-semibold tabular-nums', scoreTextClass(item.score ?? 0))}>
                                {Math.round(item.score ?? 0)}%
                              </span>
                            </div>
                            <Progress value={Math.min(100, item.score ?? 0)} className="h-1.5" />
                          </div>
                        ))}
                    </CardContent>
                  </Card>
                </div>

                {report.ai_insights && report.ai_insights.length > 0 && (
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Recruiter Insights</CardTitle>
                      <CardDescription>Targeted observations generated from your profile</CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {report.ai_insights.map((ins, i) => (
                        <div
                          key={i}
                          className="rounded-lg border border-border bg-muted/25 p-3.5 flex items-start gap-3"
                        >
                          {ins.type === 'strength' ? (
                            <CheckCircle2 className="size-4 text-success shrink-0 mt-0.5" />
                          ) : ins.type === 'warning' ? (
                            <ShieldAlert className="size-4 text-warning shrink-0 mt-0.5" />
                          ) : (
                            <Target className="size-4 text-primary shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium text-foreground">{ins.title}</p>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {ins.description}
                            </p>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {report.top_3_recommendations && report.top_3_recommendations.length > 0 && (
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Top Recommended Targets</CardTitle>
                      <CardDescription>Prioritized roles and immediate next actions</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {report.top_3_recommendations.map((rec, i) => (
                        <div
                          key={i}
                          className="rounded-lg border border-border p-3.5 flex items-start gap-3"
                        >
                          <div className="size-7 rounded-md bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold shrink-0 tabular-nums">
                            {i + 1}
                          </div>
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {rec.company}
                              </span>
                              <span className="text-xs text-muted-foreground">{rec.role}</span>
                            </div>
                            <p className="text-xs text-muted-foreground">{rec.reason}</p>
                            {rec.action && (
                              <p className="text-xs font-medium text-primary pt-0.5">
                                Next: {rec.action}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── COMPANIES ────────────────────────────────────────────── */}
              <TabsContent value="companies" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TIERS.map((tier) => (
                      <Button
                        key={tier}
                        variant={tierFilter === tier ? 'default' : 'outline'}
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setTierFilter(tier)}
                      >
                        {tier}
                      </Button>
                    ))}
                  </div>
                  {compareList.length >= 2 && (
                    <Button size="sm" variant="secondary" onClick={() => setTab('compare')}>
                      <GitCompare className="size-3.5" />
                      Compare Selected ({compareList.length})
                    </Button>
                  )}
                </div>

                {filteredMatches.length === 0 ? (
                  <EmptyState
                    icon={Building2}
                    title={`No ${tierFilter} companies in top matches`}
                    description="Switch back to All tiers or adjust your target role and experience."
                    action={
                      <Button variant="outline" size="sm" onClick={() => setTierFilter('All')}>
                        Show All Companies
                      </Button>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredMatches.map((co) => {
                      const isSaved = savedSet.has(co.company);
                      const inCompare = compareList.includes(co.company);
                      return (
                        <Card key={co.company} className="shadow-none flex flex-col">
                          <CardHeader className="pb-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <CompanyInitial name={co.company} accent={co.accent} />
                                <div className="min-w-0">
                                  <CardTitle className="text-base truncate">{co.company}</CardTitle>
                                  <CardDescription className="text-xs truncate">
                                    {co.role} · {co.tier} · {co.interview_rounds} rounds ({co.coding_level})
                                  </CardDescription>
                                </div>
                              </div>
                              <StatusBadge tone={scoreTone(co.fit_score)}>
                                {Math.round(co.fit_score)}% fit
                              </StatusBadge>
                            </div>
                          </CardHeader>

                          <CardContent className="space-y-4 flex-1 flex flex-col">
                            <div className="space-y-2">
                              {[
                                ['Skill Match', co.skill_match],
                                ['ATS Match', co.ats_match],
                                ['Technical Readiness', co.technical_readiness],
                                ['Hiring Probability', co.hiring_probability],
                              ].map(([label, val]) => {
                                const num = Number(val || 0);
                                return (
                                  <div key={String(label)} className="grid grid-cols-[118px_1fr_40px] items-center gap-2 text-xs">
                                    <span className="text-muted-foreground truncate">{label}</span>
                                    <Progress value={Math.min(100, num)} className="h-1.5" />
                                    <span className={cn('text-right font-medium tabular-nums', scoreTextClass(num))}>
                                      {Math.round(num)}%
                                    </span>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div className="rounded-md border border-border bg-muted/25 px-3 py-2">
                                <p className="text-[11px] text-muted-foreground">Intern / mo</p>
                                <p className="text-xs font-semibold tabular-nums text-foreground mt-0.5">
                                  {formatInrRange(co.salary_inr?.intern, true)}
                                </p>
                              </div>
                              <div className="rounded-md border border-border bg-muted/25 px-3 py-2">
                                <p className="text-[11px] text-muted-foreground">
                                  {expNum > 2 ? 'Experienced / yr' : 'Fresher / yr'}
                                </p>
                                <p className="text-xs font-semibold tabular-nums text-foreground mt-0.5">
                                  {formatInrRange(
                                    expNum > 2 ? co.salary_inr?.experienced : co.salary_inr?.fresher,
                                    false,
                                  )}
                                </p>
                              </div>
                            </div>

                            {co.missing_skills && co.missing_skills.length > 0 && (
                              <div className="space-y-1.5">
                                <p className="text-[11px] font-medium text-muted-foreground">
                                  Skill gaps to close
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {co.missing_skills.slice(0, 5).map((s) => (
                                    <span
                                      key={s}
                                      className="inline-flex items-center rounded-md border border-destructive/25 bg-destructive-subtle px-2 py-0.5 text-[11px] text-destructive"
                                    >
                                      {s}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="flex items-center gap-2 pt-2 mt-auto border-t border-border/60">
                              <Button
                                variant={isSaved ? 'secondary' : 'outline'}
                                size="sm"
                                className="flex-1 h-8 text-xs"
                                disabled={savingCompany === co.company}
                                onClick={() => toggleSaveCompany(co)}
                              >
                                {isSaved ? (
                                  <>
                                    <BookmarkCheck className="size-3.5 text-primary" />
                                    Saved
                                  </>
                                ) : (
                                  <>
                                    <Bookmark className="size-3.5" />
                                    Save
                                  </>
                                )}
                              </Button>
                              <Button
                                variant={inCompare ? 'default' : 'outline'}
                                size="sm"
                                className="flex-1 h-8 text-xs"
                                onClick={() => toggleCompare(co.company)}
                              >
                                <GitCompare className="size-3.5" />
                                {inCompare ? 'Selected' : 'Compare'}
                              </Button>
                              <Button
                                size="sm"
                                className="flex-1 h-8 text-xs"
                                onClick={() => launchTailoredMock(co)}
                              >
                                <Mic className="size-3.5" />
                                Launch Mock
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </TabsContent>

              {/* ── SKILL GAPS ───────────────────────────────────────────── */}
              <TabsContent value="gaps" className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <MetricCard
                    label="Role Skill Coverage"
                    value={`${Math.round(gaps?.match_percentage ?? 0)}%`}
                    hint={`Severity: ${gaps?.severity || 'Medium'}`}
                    icon={Layers}
                    tone={scoreTone(gaps?.match_percentage ?? 0)}
                  />
                  <MetricCard
                    label="Missing Required Skills"
                    value={gaps?.missing_skills?.length ?? 0}
                    hint={`Out of ${gaps?.required_skills?.length ?? 0} core skills`}
                    icon={ShieldAlert}
                    tone={(gaps?.missing_skills?.length ?? 0) > 2 ? 'danger' : 'warning'}
                  />
                  <MetricCard
                    label="Missing ATS Keywords"
                    value={gaps?.missing_keywords?.length ?? 0}
                    hint="Detected in resume scan"
                    icon={FileText}
                    tone="default"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Missing Skills</CardTitle>
                      <CardDescription>
                        Skills expected for {gaps?.target_role || role} not yet detected on your resume
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {gaps?.missing_skills && gaps.missing_skills.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {gaps.missing_skills.map((s) => (
                            <StatusBadge key={s} tone="danger">
                              {s}
                            </StatusBadge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          All core skills for {gaps?.target_role || role} are covered.
                        </p>
                      )}
                    </CardContent>
                  </Card>

                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Matched Skills</CardTitle>
                      <CardDescription>
                        Verified overlaps between your resume and target role
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {gaps?.matched_skills && gaps.matched_skills.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {gaps.matched_skills.map((s) => (
                            <StatusBadge key={s} tone="success">
                              {s}
                            </StatusBadge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          No direct skill matches detected for this role yet.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {((gaps?.missing_keywords?.length ?? 0) > 0 ||
                  (gaps?.weak_interview_topics?.length ?? 0) > 0 ||
                  (gaps?.weak_areas?.length ?? 0) > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {gaps?.missing_keywords && gaps.missing_keywords.length > 0 && (
                      <Card className="shadow-none">
                        <CardHeader>
                          <CardTitle className="text-base">Missing ATS Keywords</CardTitle>
                          <CardDescription>
                            Consider incorporating authentic experience with these terms
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-wrap gap-1.5">
                          {gaps.missing_keywords.map((kw) => (
                            <StatusBadge key={kw} tone="accent">
                              {kw}
                            </StatusBadge>
                          ))}
                        </CardContent>
                      </Card>
                    )}

                    {gaps?.weak_interview_topics && gaps.weak_interview_topics.length > 0 && (
                      <Card className="shadow-none">
                        <CardHeader>
                          <CardTitle className="text-base">Interview Focus Topics</CardTitle>
                          <CardDescription>
                            Areas flagged from past interview scores
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-wrap gap-1.5">
                          {gaps.weak_interview_topics.map((t) => (
                            <StatusBadge key={t} tone="warning">
                              {t}
                            </StatusBadge>
                          ))}
                        </CardContent>
                      </Card>
                    )}

                    {gaps?.weak_areas && gaps.weak_areas.length > 0 && (
                      <Card className="shadow-none md:col-span-2">
                        <CardHeader>
                          <CardTitle className="text-base">Resume Weak Areas</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          {gaps.weak_areas.map((w, idx) => (
                            <div
                              key={idx}
                              className="rounded-md border border-border bg-muted/25 px-3 py-2 text-xs text-foreground"
                            >
                              {typeof w === 'string' ? w : JSON.stringify(w)}
                            </div>
                          ))}
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}
              </TabsContent>

              {/* ── SALARY ───────────────────────────────────────────────── */}
              <TabsContent value="salary" className="space-y-4">
                <Card className="shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2">
                      <IndianRupee className="size-4 text-primary" />
                      Compensation Bands by Top Match
                    </CardTitle>
                    <CardDescription>
                      {expNum === 0
                        ? 'Estimated internship stipends (₹K / month)'
                        : expNum <= 2
                          ? 'Estimated entry-level annual packages (₹ Lakhs / year)'
                          : 'Estimated experienced annual packages (₹ Lakhs / year)'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {salaryChartData.length > 0 ? (
                      <ChartContainer config={salaryChartConfig} className="h-64 w-full">
                        <BarChart data={salaryChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis dataKey="company" tickLine={false} axisLine={false} />
                          <YAxis tickLine={false} axisLine={false} />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar dataKey="low" fill="var(--color-low)" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="high" fill="var(--color-high)" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ChartContainer>
                    ) : (
                      <p className="text-sm text-muted-foreground py-8 text-center">
                        No salary predictions returned.
                      </p>
                    )}
                  </CardContent>
                </Card>

                <Card className="shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Company Compensation Breakdown</CardTitle>
                    <CardDescription>
                      Personalized estimates weighted by your technical score
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Company</TableHead>
                          <TableHead>Intern / Month</TableHead>
                          <TableHead>Fresher / Year</TableHead>
                          <TableHead>Experienced / Year</TableHead>
                          <TableHead className="text-right">Your Estimate</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(report.salary_predictions ?? []).map((s) => (
                          <TableRow key={s.company}>
                            <TableCell className="font-medium">{s.company}</TableCell>
                            <TableCell className="tabular-nums text-muted-foreground">
                              {formatInrRange(s.intern_monthly_inr, true)}
                            </TableCell>
                            <TableCell className="tabular-nums text-muted-foreground">
                              {formatInrRange(s.fresher_annual_inr, false)}
                            </TableCell>
                            <TableCell className="tabular-nums text-muted-foreground">
                              {formatInrRange(s.experienced_annual_inr, false)}
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums text-foreground">
                              {s.estimated_low && s.estimated_high
                                ? `${formatInrCompact(s.estimated_low, expNum === 0)} – ${formatInrCompact(s.estimated_high, expNum === 0)}`
                                : '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* On-demand single-company estimator */}
                <Card className="shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Specific Company Estimate</CardTitle>
                    <CardDescription>
                      Check expected compensation for any company in the database at {exp} year(s) experience
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <Select value={estimateCompany} onValueChange={setEstimateCompany}>
                        <SelectTrigger className="w-52 h-9">
                          <SelectValue placeholder="Pick a company" />
                        </SelectTrigger>
                        <SelectContent>
                          {SALARY_COMPANIES.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9"
                        disabled={estimatingSalary}
                        onClick={runSalaryEstimate}
                      >
                        {estimatingSalary ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Briefcase className="size-3.5" />
                        )}
                        Estimate {estimateCompany}
                      </Button>
                    </div>

                    {estimateData && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-border bg-muted/25 p-4">
                        <div>
                          <p className="text-xs text-muted-foreground">Estimated Range ({estimateData.company})</p>
                          <p className="text-base font-semibold tabular-nums mt-0.5">
                            {estimateData.estimated_low && estimateData.estimated_high
                              ? `${formatInrCompact(estimateData.estimated_low, Number(exp) === 0)} – ${formatInrCompact(estimateData.estimated_high, Number(exp) === 0)}`
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Intern Band</p>
                          <p className="text-sm font-medium tabular-nums mt-0.5">
                            {formatInrRange(estimateData.intern_monthly_inr, true)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Fresher / Experienced</p>
                          <p className="text-sm font-medium tabular-nums mt-0.5">
                            {formatInrRange(estimateData.fresher_annual_inr, false)}
                          </p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ── PREP & RESOURCES ─────────────────────────────────────── */}
              <TabsContent value="recs" className="space-y-4">
                <Card className="shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Learning Resources for Missing Skills</CardTitle>
                    <CardDescription>
                      Curated study links tailored to the gaps detected for {role}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {report.learning_recommendations && report.learning_recommendations.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {report.learning_recommendations.map((rec, i) => (
                          <a
                            key={i}
                            href={rec.url}
                            target="_blank"
                            rel="noreferrer"
                            className="group rounded-lg border border-border p-3.5 hover:border-primary/40 hover:bg-muted/30 transition-colors flex items-start justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-foreground capitalize">
                                  {rec.skill}
                                </span>
                                <StatusBadge tone="neutral" className="capitalize">
                                  {rec.type}
                                </StatusBadge>
                              </div>
                              <p className="text-xs text-muted-foreground truncate">
                                {rec.resource}
                              </p>
                            </div>
                            <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-foreground shrink-0 mt-0.5" />
                          </a>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No missing-skill resources needed for this role.
                      </p>
                    )}
                  </CardContent>
                </Card>

                {report.interview_prep_plan && report.interview_prep_plan.length > 0 && (
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Focused Interview Prep Plan</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      {report.interview_prep_plan.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <StatusBadge
                                tone={
                                  item.priority === 'high'
                                    ? 'danger'
                                    : item.priority === 'medium'
                                      ? 'warning'
                                      : 'neutral'
                                }
                                className="capitalize"
                              >
                                {item.priority}
                              </StatusBadge>
                              <span className="text-sm font-medium text-foreground">
                                {item.topic}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">{item.resources}</p>
                          </div>
                          <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                            {item.days_needed} days
                          </span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {report.project_ideas && report.project_ideas.length > 0 && (
                  <Card className="shadow-none">
                    <CardHeader>
                      <CardTitle className="text-base">Profile-Boosting Project Ideas</CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {report.project_ideas.map((proj, idx) => (
                        <div key={idx} className="rounded-lg border border-border p-3.5 space-y-2">
                          <p className="text-sm font-semibold text-foreground">{proj.title}</p>
                          {proj.tech_stack && proj.tech_stack.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {proj.tech_stack.map((tech) => (
                                <StatusBadge key={tech} tone="accent">
                                  {tech}
                                </StatusBadge>
                              ))}
                            </div>
                          )}
                          <p className="text-xs text-muted-foreground">{proj.impact}</p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── COMPARE ──────────────────────────────────────────────── */}
              <TabsContent value="compare" className="space-y-4">
                <Card className="shadow-none">
                  <CardHeader>
                    <CardTitle className="text-base">Side-by-Side Company Comparison</CardTitle>
                    <CardDescription>
                      Select 2 to 4 companies to compare fit, readiness, and interview requirements for {role}.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {SALARY_COMPANIES.map((name) => {
                        const selected = compareList.includes(name);
                        return (
                          <Button
                            key={name}
                            variant={selected ? 'default' : 'outline'}
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => toggleCompare(name)}
                          >
                            {selected ? `✓ ${name}` : name}
                          </Button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-3">
                      <Button
                        size="sm"
                        disabled={compareList.length < 2 || comparing}
                        onClick={runCompare}
                      >
                        {comparing ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            Comparing…
                          </>
                        ) : (
                          <>
                            <GitCompare className="size-3.5" />
                            Compare {compareList.length} Companies
                          </>
                        )}
                      </Button>
                      {compareList.length > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setCompareList([]);
                            setCompareResult(null);
                          }}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {compareResult?.comparisons && compareResult.comparisons.length > 0 && (
                  <>
                    <Card className="shadow-none">
                      <CardHeader>
                        <CardTitle className="text-base">Score Comparison</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <ChartContainer config={compareChartConfig} className="h-64 w-full">
                          <BarChart data={compareChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                            <CartesianGrid vertical={false} strokeDasharray="3 3" />
                            <XAxis dataKey="company" tickLine={false} axisLine={false} />
                            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
                            <ChartTooltip content={<ChartTooltipContent />} />
                            <Bar dataKey="fit_score" fill="var(--color-fit_score)" radius={[4, 4, 0, 0]} />
                            <Bar
                              dataKey="hiring_probability"
                              fill="var(--color-hiring_probability)"
                              radius={[4, 4, 0, 0]}
                            />
                            <Bar dataKey="skill_match" fill="var(--color-skill_match)" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ChartContainer>
                      </CardContent>
                    </Card>

                    <Card className="shadow-none">
                      <CardContent className="p-0 overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="w-44">Metric</TableHead>
                              {compareResult.comparisons.map((co) => (
                                <TableHead key={co.company} className="text-center">
                                  <div className="font-semibold text-foreground">{co.company}</div>
                                  <div className="text-[11px] font-normal text-muted-foreground">
                                    {co.tier}
                                  </div>
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(
                              [
                                ['Fit Score', 'fit_score'],
                                ['Hiring Probability', 'hiring_probability'],
                                ['Skill Match', 'skill_match'],
                                ['ATS Match', 'ats_match'],
                                ['Technical Readiness', 'technical_readiness'],
                                ['Role Compatibility', 'role_compatibility'],
                              ] as const
                            ).map(([label, key]) => {
                              const best = Math.max(
                                ...compareResult.comparisons.map((c) => Number(c[key] || 0)),
                              );
                              return (
                                <TableRow key={key}>
                                  <TableCell className="text-muted-foreground font-medium">
                                    {label}
                                  </TableCell>
                                  {compareResult.comparisons.map((co) => {
                                    const val = Math.round(Number(co[key] || 0));
                                    const isBest = val === Math.round(best);
                                    return (
                                      <TableCell key={co.company} className="text-center tabular-nums">
                                        <span
                                          className={cn(
                                            'font-semibold',
                                            scoreTextClass(val),
                                            isBest && 'underline decoration-primary underline-offset-4',
                                          )}
                                        >
                                          {val}%
                                        </span>
                                      </TableCell>
                                    );
                                  })}
                                </TableRow>
                              );
                            })}
                            <TableRow>
                              <TableCell className="text-muted-foreground font-medium">
                                Coding Bar
                              </TableCell>
                              {compareResult.comparisons.map((co) => (
                                <TableCell key={co.company} className="text-center capitalize">
                                  {co.coding_level}
                                </TableCell>
                              ))}
                            </TableRow>
                            <TableRow>
                              <TableCell className="text-muted-foreground font-medium">
                                Interview Rounds
                              </TableCell>
                              {compareResult.comparisons.map((co) => (
                                <TableCell key={co.company} className="text-center tabular-nums">
                                  {co.interview_rounds}
                                </TableCell>
                              ))}
                            </TableRow>
                            <TableRow>
                              <TableCell className="text-muted-foreground font-medium">
                                Fresher Salary
                              </TableCell>
                              {compareResult.comparisons.map((co) => (
                                <TableCell key={co.company} className="text-center tabular-nums">
                                  {formatInrRange(co.salary_inr?.fresher, false)}
                                </TableCell>
                              ))}
                            </TableRow>
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>
                  </>
                )}
              </TabsContent>

              {/* ── SAVED COMPANIES ──────────────────────────────────────── */}
              <TabsContent value="saved" className="space-y-4">
                {favorites.length === 0 ? (
                  <EmptyState
                    icon={Bookmark}
                    title="No saved companies yet"
                    description="Save target companies from the Companies tab to track your shortlist and launch preparation roadmaps."
                    action={
                      <Button variant="outline" size="sm" onClick={() => setTab('companies')}>
                        Browse Companies
                      </Button>
                    }
                  />
                ) : (
                  <Card className="shadow-none">
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">Saved Companies</CardTitle>
                        <CardDescription>
                          Shortlisted targets synced with your account
                        </CardDescription>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const picks = favorites.slice(0, 4).map((f) => f.company);
                          if (picks.length >= 2) {
                            setCompareList(picks);
                            setTab('compare');
                          } else {
                            toast.info('Save at least 2 companies to compare them.');
                          }
                        }}
                      >
                        <GitCompare className="size-3.5" />
                        Compare Saved
                      </Button>
                    </CardHeader>
                    <CardContent className="p-0 overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Company</TableHead>
                            <TableHead>Target Role</TableHead>
                            <TableHead>Fit Score</TableHead>
                            <TableHead>Saved On</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {favorites.map((fav) => (
                            <TableRow key={fav.id || fav.company}>
                              <TableCell className="font-medium">
                                <div className="flex items-center gap-2.5">
                                  <CompanyInitial name={fav.company} accent={fav.accent} />
                                  <span>{fav.company}</span>
                                </div>
                              </TableCell>
                              <TableCell className="text-muted-foreground">{fav.role}</TableCell>
                              <TableCell>
                                <StatusBadge tone={scoreTone(fav.fit_score)}>
                                  {Math.round(fav.fit_score)}%
                                </StatusBadge>
                              </TableCell>
                              <TableCell className="text-muted-foreground text-xs">
                                {formatDate(fav.saved_at)}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <Button variant="ghost" size="sm" asChild className="h-8 text-xs">
                                    <Link
                                      to={`/roadmap?company=${encodeURIComponent(fav.company)}&role=${encodeURIComponent(fav.role || role)}`}
                                    >
                                      <History className="size-3.5" />
                                      Roadmap
                                    </Link>
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-destructive hover:text-destructive"
                                    disabled={savingCompany === fav.company}
                                    onClick={() => toggleSaveCompany(fav)}
                                    aria-label={`Remove ${fav.company} from saved`}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </AppShell>
  );
}
