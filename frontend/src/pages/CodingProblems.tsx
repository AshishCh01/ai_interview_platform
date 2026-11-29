import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  HardDrive,
  Info,
  Layers,
  Lightbulb,
  Loader2,
  Map as MapIcon,
  Play,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Terminal,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, extractApiError } from '@/services/api';
import { useTheme } from '@/context/ThemeContext';
import {
  runInBrowserSandbox,
  type ComparatorType,
  type SandboxLanguage,
  type SandboxRunResponse,
  type SandboxTestCase,
} from '@/lib/sandbox';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

const CATEGORIES = [
  { key: 'all', label: 'All Topics' },
  { key: 'arrays', label: 'Arrays & Matrices' },
  { key: 'binary_search', label: 'Binary Search' },
  { key: 'strings', label: 'Strings' },
  { key: 'linked_lists', label: 'Linked Lists' },
  { key: 'stacks_queues', label: 'Stacks & Queues' },
  { key: 'trees', label: 'Trees & BST' },
  { key: 'tries', label: 'Tries' },
  { key: 'graphs', label: 'Graphs' },
  { key: 'heaps', label: 'Heaps & Priority Queue' },
  { key: 'backtracking', label: 'Backtracking' },
  { key: 'greedy', label: 'Greedy' },
  { key: 'dynamic_programming', label: 'Dynamic Programming' },
  { key: 'bit_manipulation', label: 'Bit Manipulation' },
  { key: 'design', label: 'Design' },
];

const COMPANIES = [
  'all',
  'Google',
  'Amazon',
  'Meta',
  'Microsoft',
  'Apple',
  'Goldman Sachs',
  'Uber',
  'Bloomberg',
  'Adobe',
  'DoorDash',
  'LinkedIn',
];

const LANGUAGES = [
  { key: 'python', label: 'Python' },
  { key: 'javascript', label: 'JavaScript' },
  { key: 'typescript', label: 'TypeScript' },
  { key: 'cpp', label: 'C++' },
  { key: 'java', label: 'Java' },
] as const;

type EditorLanguage = (typeof LANGUAGES)[number]['key'];

interface ProblemLinks {
  leetcode?: string;
  gfg?: string;
  hackerrank?: string;
}

interface ProblemSummary {
  id: number;
  title: string;
  category: string;
  difficulty: 'easy' | 'medium' | 'hard' | string;
  tags?: string[];
  companies?: string[];
  links?: ProblemLinks;
  bookmarked?: boolean;
  solved?: boolean;
}

interface ProblemExample {
  input: string;
  output: string;
  explanation?: string;
}

interface ProblemDetail extends ProblemSummary {
  description: string;
  examples?: ProblemExample[];
  constraints?: string[];
  hints?: string[];
  approach?: string;
  time_complexity?: string;
  space_complexity?: string;
}

interface CodingAnalytics {
  total_problems: number;
  problems_solved: number;
  bookmarks: number;
  due_reviews?: number;
  completion: number;
  easy?: { total: number; solved: number };
  medium?: { total: number; solved: number };
  hard?: { total: number; solved: number };
}

interface RunnerMeta {
  problem_id: number;
  has_tests: boolean;
  function_name: string;
  starter_python: string;
  starter_js: string;
  starter_ts: string;
  comparator: ComparatorType;
  sample_cases: SandboxTestCase[];
  test_cases: SandboxTestCase[];
}

interface ReviewQueueItem {
  problem_id: number;
  title: string;
  category: string;
  difficulty: string;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  confidence_rating: string;
  next_review_at: string;
  is_due: boolean;
}

interface ReviewQueueData {
  due_now: ReviewQueueItem[];
  upcoming: ReviewQueueItem[];
  due_count: number;
}

interface RoadmapWeek {
  week: number;
  title: string;
  topics: string[];
  problems: number[];
}

interface CompanyPath {
  focus: string[];
  problems: number[];
  tips: string;
}

interface CodeReviewResult {
  score: number;
  time_complexity: string;
  space_complexity: string;
  feedback: string;
  edge_cases: string[];
  bugs: string[];
  eval_source?: 'gemini' | 'fallback' | string;
}

const draftStorageKey = (problemId: number, lang: EditorLanguage) =>
  `probeai:coding:draft:${problemId}:${lang}`;
const notesStorageKey = (problemId: number) => `probeai:coding:notes:${problemId}`;

function difficultyTone(diff: string): 'success' | 'warning' | 'danger' {
  if (diff === 'easy') return 'success';
  if (diff === 'medium') return 'warning';
  return 'danger';
}

function formatCategory(cat: string): string {
  const found = CATEGORIES.find((c) => c.key === cat);
  if (found) return found.label;
  return cat.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function getStarterTemplate(title: string, lang: EditorLanguage): string {
  const slug = title.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  switch (lang) {
    case 'python':
      return `# ${slug}\n# Draft your approach here, then run/submit in LeetCode or GFG.\n\ndef solve():\n    pass\n`;
    case 'javascript':
      return `// ${slug}\n// Draft your approach here, then run/submit in LeetCode or GFG.\n\nfunction solve() {\n  \n}\n`;
    case 'typescript':
      return `// ${slug}\n// Draft your approach here, then run/submit in LeetCode or GFG.\n\nexport function solve(): void {\n  \n}\n`;
    case 'cpp':
      return `// ${slug}\n#include <bits/stdc++.h>\nusing namespace std;\n\nclass Solution {\npublic:\n    void solve() {\n        \n    }\n};\n`;
    case 'java':
      return `// ${slug}\nclass Solution {\n    public void solve() {\n        \n    }\n}\n`;
  }
}

export default function CodingProblems() {
  const { theme } = useTheme();
  const [searchParams] = useSearchParams();

  const resolveCategoryParam = (raw: string | null): string => {
    if (!raw) return 'all';
    const norm = raw.trim().toLowerCase();
    if (CATEGORIES.some((c) => c.key === norm)) return norm;
    const aliases: Record<string, string> = {
      array: 'arrays',
      graph: 'graphs',
      tree: 'trees',
      string: 'strings',
      dp: 'dynamic_programming',
      heap: 'heaps',
      trie: 'tries',
    };
    return aliases[norm] || 'all';
  };

  const initialCat = resolveCategoryParam(searchParams.get('category'));
  const initialSearch = searchParams.get('search') || '';

  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [analytics, setAnalytics] = useState<CodingAnalytics | null>(null);
  const [roadmap, setRoadmap] = useState<RoadmapWeek[]>([]);
  const [companyPaths, setCompanyPaths] = useState<Record<string, CompanyPath>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [tab, setTab] = useState(() => searchParams.get('tab') || 'problems');
  const [diff, setDiff] = useState('all');
  const [cat, setCat] = useState(initialCat);
  const [company, setCompany] = useState('all');
  const [search, setSearch] = useState(initialSearch);

  useEffect(() => {
    const qCat = searchParams.get('category');
    const qSearch = searchParams.get('search');
    const qTab = searchParams.get('tab');
    if (qTab === 'review' || qTab === 'problems' || qTab === 'roadmap' || qTab === 'companies' || qTab === 'bookmarks') {
      setTab(qTab);
    }
    if (qCat !== null || qSearch !== null) {
      setTab('problems');
      if (qCat !== null) setCat(resolveCategoryParam(qCat));
      if (qSearch !== null) setSearch(qSearch);
    }
  }, [searchParams]);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ProblemDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [language, setLanguage] = useState<EditorLanguage>('python');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notesByProblem, setNotesByProblem] = useState<Record<number, string>>({});
  const [draftSyncState, setDraftSyncState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [solvingId, setSolvingId] = useState<number | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewResult, setReviewResult] = useState<CodeReviewResult | null>(null);
  const [runnerMeta, setRunnerMeta] = useState<RunnerMeta | null>(null);
  const [runningMode, setRunningMode] = useState<'run' | 'submit' | null>(null);
  const [sandboxStatus, setSandboxStatus] = useState('');
  const [runOutput, setRunOutput] = useState<SandboxRunResponse | null>(null);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueData | null>(null);
  const [confidenceSaving, setConfidenceSaving] = useState<string | null>(null);
  const [confidenceSaved, setConfidenceSaved] = useState<{
    rating: string;
    interval_days: number;
    next_review_at: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, aRes, rRes, cRes, qRes] = await Promise.all([
        authFetch('/coding/problems'),
        authFetch('/coding/analytics'),
        authFetch('/coding/roadmap'),
        authFetch('/coding/company-paths'),
        authFetch('/coding/review-queue'),
      ]);
      if (!pRes.ok) {
        const errData = await pRes.json().catch(() => null);
        throw new Error(extractApiError(errData, 'Failed to load coding problems.'));
      }
      const [pData, aData, rData, cData, qData] = await Promise.all([
        pRes.json(),
        aRes.ok ? aRes.json() : null,
        rRes.ok ? rRes.json() : [],
        cRes.ok ? cRes.json() : {},
        qRes.ok ? qRes.json() : null,
      ]);
      setProblems(Array.isArray(pData) ? pData : []);
      setAnalytics(aData);
      setRoadmap(Array.isArray(rData) ? rData : []);
      setCompanyPaths(
        cData && typeof cData === 'object' ? (cData as Record<string, CompanyPath>) : {},
      );
      setReviewQueue(qData && typeof qData === 'object' ? (qData as ReviewQueueData) : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to coding service.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [loadData]);

  const scheduleDraftSync = useCallback(
    (problemId: number, lang: EditorLanguage, codeVal?: string, notesVal?: string) => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      setDraftSyncState('saving');
      syncTimerRef.current = setTimeout(async () => {
        try {
          const res = await authFetch(`/coding/problems/${problemId}/draft`, {
            method: 'PUT',
            body: JSON.stringify({
              language: lang,
              ...(codeVal !== undefined ? { code: codeVal } : {}),
              ...(notesVal !== undefined ? { notes: notesVal } : {}),
            }),
          });
          setDraftSyncState(res.ok ? 'saved' : 'idle');
        } catch {
          setDraftSyncState('idle');
        }
      }, 700);
    },
    [],
  );

  const openProblemDetail = async (id: number) => {
    setSelectedId(id);
    setDetailLoading(true);
    setReviewResult(null);
    setRunnerMeta(null);
    setRunOutput(null);
    setSandboxStatus('');
    setConfidenceSaved(null);
    setDraftSyncState('idle');

    // Immediate localStorage restore per (problem_id, language) + notes
    const localDrafts: Record<string, string> = {};
    for (const l of LANGUAGES) {
      try {
        const stored = localStorage.getItem(draftStorageKey(id, l.key));
        if (stored !== null) {
          localDrafts[`${id}:${l.key}`] = stored;
        }
      } catch {
        // ignore storage quota/privacy errors
      }
    }
    let localNotes: string | null = null;
    try {
      localNotes = localStorage.getItem(notesStorageKey(id));
    } catch {
      localNotes = null;
    }

    if (Object.keys(localDrafts).length > 0) {
      setDrafts((prev) => ({ ...prev, ...localDrafts }));
    }
    if (localNotes !== null) {
      setNotesByProblem((prev) => ({ ...prev, [id]: localNotes as string }));
    }

    try {
      const [res, draftRes, runnerRes] = await Promise.all([
        authFetch(`/coding/problems/${id}`),
        authFetch(`/coding/problems/${id}/draft`),
        authFetch(`/coding/problems/${id}/runner`),
      ]);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Could not load problem details.'));
        return;
      }
      const summary = problems.find((p) => p.id === id);
      setDetail({ ...summary, ...(data as ProblemDetail) });
      if (runnerRes.ok) {
        const runnerData = await runnerRes.json().catch(() => null);
        if (runnerData && typeof runnerData === 'object') {
          setRunnerMeta(runnerData as RunnerMeta);
        }
      }

      if (draftRes.ok) {
        const draftData = await draftRes.json().catch(() => null);
        if (draftData && typeof draftData === 'object') {
          const serverCodes =
            draftData.codes && typeof draftData.codes === 'object'
              ? (draftData.codes as Record<string, string>)
              : {};
          const mergedDrafts: Record<string, string> = {};
          for (const [langKey, codeStr] of Object.entries(serverCodes)) {
            const stateKey = `${id}:${langKey}`;
            if (localDrafts[stateKey] === undefined && typeof codeStr === 'string' && codeStr) {
              mergedDrafts[stateKey] = codeStr;
              try {
                localStorage.setItem(draftStorageKey(id, langKey as EditorLanguage), codeStr);
              } catch {
                // ignore
              }
            }
          }
          if (Object.keys(mergedDrafts).length > 0) {
            setDrafts((prev) => ({ ...prev, ...mergedDrafts }));
          }
          if (localNotes === null && typeof draftData.notes === 'string') {
            setNotesByProblem((prev) => ({ ...prev, [id]: draftData.notes }));
            try {
              localStorage.setItem(notesStorageKey(id), draftData.notes);
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      toast.error('Network error while loading problem.');
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleSolved = async (prob: ProblemSummary) => {
    const id = prob.id;
    setSolvingId(id);
    try {
      const activeKey = `${id}:${language}`;
      const codeForSub = drafts[activeKey] ?? '';
      const res = await authFetch(`/coding/problems/${id}/solve`, {
        method: 'POST',
        body: JSON.stringify({
          language,
          code: codeForSub,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Failed to update solved status.'));
        return;
      }
      const nextSolved = Boolean(data?.solved);
      setProblems((prev) =>
        prev.map((p) => (p.id === id ? { ...p, solved: nextSolved } : p)),
      );
      setDetail((prev) => (prev && prev.id === id ? { ...prev, solved: nextSolved } : prev));

      // Re-sync analytics cleanly from server (with optimistic fallback)
      const aRes = await authFetch('/coding/analytics').catch(() => null);
      if (aRes && aRes.ok) {
        setAnalytics(await aRes.json());
      } else {
        setAnalytics((prev) => {
          if (!prev) return prev;
          const delta = nextSolved ? 1 : -1;
          const solvedTotal = Math.max(0, prev.problems_solved + delta);
          const diffKey = prob.difficulty as 'easy' | 'medium' | 'hard';
          const updatedBucket = prev[diffKey]
            ? { ...prev[diffKey]!, solved: Math.max(0, prev[diffKey]!.solved + delta) }
            : prev[diffKey];
          return {
            ...prev,
            problems_solved: solvedTotal,
            completion: Math.round((solvedTotal / Math.max(prev.total_problems, 1)) * 1000) / 10,
            ...(diffKey === 'easy' || diffKey === 'medium' || diffKey === 'hard'
              ? { [diffKey]: updatedBucket }
              : {}),
          };
        });
      }
      toast.success(nextSolved ? 'Marked as solved' : 'Marked as unsolved');
    } catch {
      toast.error('Unable to update solved status.');
    } finally {
      setSolvingId(null);
    }
  };

  const toggleBookmark = async (id: number) => {
    try {
      const res = await authFetch('/coding/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problem_id: id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Failed to update bookmark.'));
        return;
      }
      const nextBookmarked = Boolean(data?.bookmarked);
      setProblems((prev) =>
        prev.map((p) => (p.id === id ? { ...p, bookmarked: nextBookmarked } : p)),
      );
      setDetail((prev) =>
        prev && prev.id === id ? { ...prev, bookmarked: nextBookmarked } : prev,
      );
      setAnalytics((prev) =>
        prev
          ? {
              ...prev,
              bookmarks: Math.max(0, prev.bookmarks + (nextBookmarked ? 1 : -1)),
            }
          : prev,
      );
      toast.success(nextBookmarked ? 'Problem bookmarked' : 'Bookmark removed');
    } catch {
      toast.error('Unable to update bookmark.');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return problems
      .filter((p) => diff === 'all' || p.difficulty === diff)
      .filter((p) => cat === 'all' || p.category === cat)
      .filter((p) => company === 'all' || p.companies?.includes(company))
      .filter(
        (p) =>
          !q ||
          p.title.toLowerCase().includes(q) ||
          p.tags?.some((t) => t.toLowerCase().includes(q)),
      );
  }, [problems, diff, cat, company, search]);

  const bookmarkedProblems = useMemo(
    () => problems.filter((p) => p.bookmarked),
    [problems],
  );

  const isBrowserSupportedLang =
    language === 'python' || language === 'javascript' || language === 'typescript';

  const getStarterForLang = (title: string, lang: EditorLanguage): string => {
    if (runnerMeta) {
      if (lang === 'python' && runnerMeta.starter_python) return runnerMeta.starter_python;
      if (lang === 'javascript' && runnerMeta.starter_js) return runnerMeta.starter_js;
      if (lang === 'typescript' && runnerMeta.starter_ts) return runnerMeta.starter_ts;
    }
    return getStarterTemplate(title, lang);
  };

  const draftKey = detail ? `${detail.id}:${language}` : '';
  const currentCode = detail
    ? drafts[draftKey] ?? getStarterForLang(detail.title, language)
    : '';
  const currentNotes = detail ? notesByProblem[detail.id] ?? '' : '';

  const refreshQueueAndAnalytics = async () => {
    const [aRes, qRes] = await Promise.all([
      authFetch('/coding/analytics').catch(() => null),
      authFetch('/coding/review-queue').catch(() => null),
    ]);
    if (aRes && aRes.ok) setAnalytics(await aRes.json());
    if (qRes && qRes.ok) setReviewQueue(await qRes.json());
  };

  const handleRunSampleTests = async () => {
    if (!detail || runningMode || !isBrowserSupportedLang) return;
    if (!currentCode.trim()) {
      toast.error('Write some code before running.');
      return;
    }
    setRunningMode('run');
    setRunOutput(null);
    setSandboxStatus(
      language === 'python' ? 'Initializing Python (Pyodide)...' : `Running ${language} sandbox…`,
    );
    try {
      const hasTests = Boolean(runnerMeta?.has_tests && (runnerMeta.sample_cases?.length ?? 0) > 0);
      const res = await runInBrowserSandbox({
        language: language as SandboxLanguage,
        code: currentCode,
        functionName: runnerMeta?.function_name || 'solve',
        cases: hasTests ? runnerMeta!.sample_cases : [],
        comparator: runnerMeta?.comparator || 'exact',
        mode: hasTests ? 'tests' : 'playground',
        timeoutMs: 3000,
        onStatus: setSandboxStatus,
      });
      setRunOutput(res);
      if (res.timedOut) {
        toast.error(res.error || 'Execution timed out.');
      } else if (res.error) {
        toast.error('Execution error — inspect the console panel.');
      } else if (res.mode === 'tests') {
        if (res.allPassed) {
          toast.success(`All ${res.totalCases} sample cases passed (${res.runtimeMs} ms)`);
        } else {
          toast.warning(`${res.passedCases}/${res.totalCases} sample cases passed`);
        }
      } else {
        toast.success(`Playground run finished (${res.runtimeMs} ms)`);
      }
    } finally {
      setRunningMode(null);
      setSandboxStatus('');
    }
  };

  const handleSubmitSolution = async () => {
    if (!detail || runningMode || !isBrowserSupportedLang) return;
    if (!runnerMeta?.has_tests || runnerMeta.test_cases.length === 0) {
      toast.info('No automated test suite for this problem yet — use Run Code or Mark Solved.');
      return;
    }
    if (!currentCode.trim()) {
      toast.error('Write some code before submitting.');
      return;
    }
    setRunningMode('submit');
    setRunOutput(null);
    setSandboxStatus(
      language === 'python' ? 'Initializing Python (Pyodide)...' : `Judging ${runnerMeta.test_cases.length} cases…`,
    );
    try {
      const res = await runInBrowserSandbox({
        language: language as SandboxLanguage,
        code: currentCode,
        functionName: runnerMeta.function_name,
        cases: runnerMeta.test_cases,
        comparator: runnerMeta.comparator || 'exact',
        mode: 'tests',
        timeoutMs: 3000,
        onStatus: setSandboxStatus,
      });
      setRunOutput(res);

      const submitRes = await authFetch(`/coding/problems/${detail.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          language,
          code: currentCode,
          passed_cases: res.passedCases,
          total_cases: res.totalCases,
          runtime_ms: Math.max(0, Math.round(res.runtimeMs)),
          status: res.error || res.timedOut ? 'error' : undefined,
        }),
      });
      const subData = await submitRes.json().catch(() => null);
      if (!submitRes.ok) {
        toast.error(extractApiError(subData, 'Could not record submission.'));
        return;
      }

      if (subData?.accepted) {
        setProblems((prev) =>
          prev.map((p) => (p.id === detail.id ? { ...p, solved: true } : p)),
        );
        setDetail((prev) => (prev && prev.id === detail.id ? { ...prev, solved: true } : prev));
        if (subData.review_schedule) {
          setConfidenceSaved({
            rating: subData.review_schedule.confidence_rating || 'good',
            interval_days: subData.review_schedule.interval_days ?? 1,
            next_review_at: subData.review_schedule.next_review_at,
          });
        }
        await refreshQueueAndAnalytics();
        toast.success(`Accepted! ${res.passedCases}/${res.totalCases} test cases passed.`);
      } else {
        toast.error(
          res.timedOut
            ? 'Time Limit Exceeded (3000ms).'
            : `${res.passedCases}/${res.totalCases} test cases passed.`,
        );
      }
    } finally {
      setRunningMode(null);
      setSandboxStatus('');
    }
  };

  const handleConfidenceRating = async (rating: 'again' | 'hard' | 'good' | 'easy') => {
    if (!detail || confidenceSaving) return;
    setConfidenceSaving(rating);
    try {
      const res = await authFetch(`/coding/problems/${detail.id}/confidence`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Failed to update SM-2 schedule.'));
        return;
      }
      setConfidenceSaved({
        rating,
        interval_days: data.interval_days,
        next_review_at: data.next_review_at,
      });
      await refreshQueueAndAnalytics();
      toast.success(`Next review scheduled in ${data.interval_days} day${data.interval_days === 1 ? '' : 's'}`);
    } catch {
      toast.error('Network error while saving confidence rating.');
    } finally {
      setConfidenceSaving(null);
    }
  };

  const handleCodeChange = (val: string | undefined) => {
    if (!detail) return;
    const nextCode = val ?? '';
    setDrafts((prev) => ({
      ...prev,
      [draftKey]: nextCode,
    }));
    try {
      localStorage.setItem(draftStorageKey(detail.id, language), nextCode);
    } catch {
      // ignore storage errors
    }
    scheduleDraftSync(detail.id, language, nextCode, undefined);
  };

  const handleNotesChange = (nextNotes: string) => {
    if (!detail) return;
    setNotesByProblem((prev) => ({ ...prev, [detail.id]: nextNotes }));
    try {
      localStorage.setItem(notesStorageKey(detail.id), nextNotes);
    } catch {
      // ignore storage errors
    }
    scheduleDraftSync(detail.id, language, undefined, nextNotes);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      toast.success('Code copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard access denied.');
    }
  };

  const handleResetCode = () => {
    if (!detail) return;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
    try {
      localStorage.removeItem(draftStorageKey(detail.id, language));
    } catch {
      // ignore
    }
    scheduleDraftSync(detail.id, language, '', undefined);
    toast.info('Reset scratchpad to starter template');
  };

  const handleAiReview = async () => {
    if (!detail || reviewLoading) return;
    if (!currentCode.trim()) {
      toast.error('Write some code before requesting an AI code review.');
      return;
    }
    setReviewLoading(true);
    try {
      const res = await authFetch(`/coding/problems/${detail.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ language, code: currentCode }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Code review failed.'));
        return;
      }
      setReviewResult(data as CodeReviewResult);
    } catch {
      toast.error('Network error while running code review.');
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <AppShell pageTitle="Coding Prep">
      <div className="space-y-6">
        <PageHeader
          title="Coding Prep & DSA Workspace"
          description="Curated interview coding problems with complexity analysis, structured hints, company preparation tracks, and an in-browser Monaco scratchpad."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Coding Prep' },
            ...(detail && selectedId ? [{ label: detail.title }] : []),
          ]}
          actions={
            selectedId ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                }}
              >
                <ArrowLeft className="size-3.5" />
                Back to Problem List
              </Button>
            ) : null
          }
        />

        {error && <ErrorState message={error} onRetry={loadData} />}

        {loading && <CardGridSkeleton count={4} />}

        {!loading && !error && (
          <>
            {/* Analytics Strip */}
            {analytics && !selectedId && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <MetricCard
                  label="Total Problems"
                  value={analytics.total_problems}
                  hint={`${Object.keys(companyPaths).length} company tracks`}
                  icon={Code2}
                  tone="accent"
                />
                <MetricCard
                  label="Solved"
                  value={analytics.problems_solved}
                  hint={`${analytics.completion}% completed`}
                  icon={CheckCircle2}
                  tone="success"
                />
                <MetricCard
                  label="Easy"
                  value={`${analytics.easy?.solved ?? 0}/${analytics.easy?.total ?? 0}`}
                  hint="Foundational patterns"
                  tone="success"
                />
                <MetricCard
                  label="Medium"
                  value={`${analytics.medium?.solved ?? 0}/${analytics.medium?.total ?? 0}`}
                  hint="Core interview bar"
                  tone="warning"
                />
                <MetricCard
                  label="Hard & Bookmarks"
                  value={`${analytics.hard?.solved ?? 0}/${analytics.hard?.total ?? 0}`}
                  hint={`${analytics.bookmarks ?? bookmarkedProblems.length} bookmarked`}
                  icon={Bookmark}
                  tone="danger"
                />
              </div>
            )}

            {/* ── PROBLEM DETAIL + LAZY MONACO WORKSPACE ──────────────────── */}
            {selectedId ? (
              detailLoading || !detail ? (
                <CardGridSkeleton count={2} className="lg:grid-cols-2" />
              ) : (
                <div className="space-y-4">
                  {/* Sandbox availability banner */}
                  <div
                    role="status"
                    className="rounded-lg border border-border bg-muted/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <Info className="size-4 text-primary shrink-0 mt-0.5" />
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {isBrowserSupportedLang ? (
                          <>
                            <strong className="font-medium text-foreground">
                              In-browser sandbox active ({language === 'python' ? 'Python WASM via Pyodide' : language === 'typescript' ? 'TypeScript Web Worker' : 'JavaScript Web Worker'}).
                            </strong>{' '}
                            {runnerMeta?.has_tests
                              ? `Run sample cases or submit against ${runnerMeta.test_cases.length} automated tests locally with 3s timeout protection.`
                              : 'Playground mode: execute code & inspect stdout locally, or mark solved manually.'}
                          </>
                        ) : (
                          <>
                            <strong className="font-medium text-foreground">
                              In-browser execution supports Python, JS, and TS; C++/Java will unlock with Judge0.
                            </strong>{' '}
                            Use Monaco as a scratchpad or run on LeetCode/GFG.
                          </>
                        )}
                      </p>
                    </div>
                    {detail.links && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {detail.links.leetcode && (
                          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                            <a href={detail.links.leetcode} target="_blank" rel="noreferrer">
                              LeetCode
                              <ArrowUpRight className="size-3" />
                            </a>
                          </Button>
                        )}
                        {detail.links.gfg && (
                          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                            <a href={detail.links.gfg} target="_blank" rel="noreferrer">
                              GFG
                              <ArrowUpRight className="size-3" />
                            </a>
                          </Button>
                        )}
                        {detail.links.hackerrank && (
                          <Button variant="outline" size="sm" asChild className="h-7 text-xs">
                            <a href={detail.links.hackerrank} target="_blank" rel="noreferrer">
                              HackerRank
                              <ArrowUpRight className="size-3" />
                            </a>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Left: Prompt, Examples, Hints, Approach */}
                    <Card className="lg:col-span-6 shadow-none">
                      <CardHeader className="pb-3 border-b border-border/60">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono text-muted-foreground">
                                #{detail.id}
                              </span>
                              <StatusBadge tone={difficultyTone(detail.difficulty)} className="capitalize">
                                {detail.difficulty}
                              </StatusBadge>
                              <StatusBadge tone="neutral">
                                {formatCategory(detail.category)}
                              </StatusBadge>
                              {detail.solved && <StatusBadge tone="success">Solved</StatusBadge>}
                            </div>
                            <CardTitle className="text-lg">{detail.title}</CardTitle>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                            <Button
                              variant={detail.solved ? 'secondary' : 'default'}
                              size="sm"
                              disabled={solvingId === detail.id}
                              onClick={() => toggleSolved(detail)}
                              aria-label={detail.solved ? 'Mark problem as unsolved' : 'Mark problem as solved'}
                              className={cn(
                                detail.solved &&
                                  'border border-success/40 bg-success/10 text-success hover:bg-success/20',
                              )}
                            >
                              {solvingId === detail.id ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="size-3.5" />
                              )}
                              {detail.solved ? 'Solved' : 'Mark Solved'}
                            </Button>
                            <Button
                              variant={detail.bookmarked ? 'secondary' : 'outline'}
                              size="sm"
                              onClick={() => toggleBookmark(detail.id)}
                              aria-label={detail.bookmarked ? 'Remove bookmark' : 'Bookmark problem'}
                            >
                              <Bookmark
                                className={cn(
                                  'size-3.5',
                                  detail.bookmarked && 'fill-primary text-primary',
                                )}
                              />
                              {detail.bookmarked ? 'Bookmarked' : 'Bookmark'}
                            </Button>
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="pt-4 space-y-5">
                        <p className="text-sm text-foreground leading-relaxed whitespace-pre-line">
                          {detail.description}
                        </p>

                        {detail.examples && detail.examples.length > 0 && (
                          <div className="space-y-2.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Examples
                            </p>
                            {detail.examples.map((ex, i) => (
                              <div
                                key={i}
                                className="rounded-md border border-border bg-muted/30 p-3 space-y-1 text-xs font-mono"
                              >
                                <div>
                                  <span className="text-muted-foreground">Input: </span>
                                  <span className="text-foreground">{ex.input}</span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Output: </span>
                                  <span className="text-success font-medium">{ex.output}</span>
                                </div>
                                {ex.explanation && (
                                  <p className="text-muted-foreground font-sans pt-1">
                                    {ex.explanation}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {detail.constraints && detail.constraints.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Constraints
                            </p>
                            <ul className="list-disc list-inside text-xs text-muted-foreground space-y-1">
                              {detail.constraints.map((c, i) => (
                                <li key={i} className="font-mono">
                                  {c}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <Accordion type="multiple" className="border-t border-border/60 pt-2">
                          {detail.hints && detail.hints.length > 0 && (
                            <AccordionItem value="hints">
                              <AccordionTrigger className="text-sm py-3">
                                <span className="inline-flex items-center gap-2">
                                  <Lightbulb className="size-4 text-warning" />
                                  Hints ({detail.hints.length})
                                </span>
                              </AccordionTrigger>
                              <AccordionContent className="space-y-2">
                                {detail.hints.map((h, hi) => (
                                  <div
                                    key={hi}
                                    className="rounded-md border border-border bg-muted/25 p-2.5 text-xs text-foreground"
                                  >
                                    <span className="font-semibold text-muted-foreground mr-1.5">
                                      Hint {hi + 1}:
                                    </span>
                                    {h}
                                  </div>
                                ))}
                              </AccordionContent>
                            </AccordionItem>
                          )}

                          {detail.approach && (
                            <AccordionItem value="approach" className="border-b-0">
                              <AccordionTrigger className="text-sm py-3">
                                <span className="inline-flex items-center gap-2">
                                  <Layers className="size-4 text-primary" />
                                  Optimal Approach & Complexity
                                </span>
                              </AccordionTrigger>
                              <AccordionContent className="space-y-3">
                                <pre className="rounded-md border border-border bg-muted/25 p-3 text-xs text-foreground whitespace-pre-wrap font-sans leading-relaxed">
                                  {detail.approach}
                                </pre>
                                <div className="flex flex-wrap gap-2">
                                  {detail.time_complexity && (
                                    <StatusBadge tone="success">
                                      <Clock className="size-3" />
                                      Time: {detail.time_complexity}
                                    </StatusBadge>
                                  )}
                                  {detail.space_complexity && (
                                    <StatusBadge tone="accent">
                                      <HardDrive className="size-3" />
                                      Space: {detail.space_complexity}
                                    </StatusBadge>
                                  )}
                                </div>
                              </AccordionContent>
                            </AccordionItem>
                          )}
                        </Accordion>
                      </CardContent>
                    </Card>

                    {/* Right: Lazy-loaded Monaco Scratchpad, AI Review & Personal Notes */}
                    <div className="lg:col-span-6 space-y-4">
                    <Card className="shadow-none overflow-hidden">
                      <CardHeader className="pb-3 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Terminal className="size-4 text-primary" />
                          <CardTitle className="text-sm font-semibold">Solution Scratchpad</CardTitle>
                          {draftSyncState === 'saving' && (
                            <span className="text-[11px] text-muted-foreground">Saving…</span>
                          )}
                          {draftSyncState === 'saved' && (
                            <span className="text-[11px] text-success">Saved</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Select
                            value={language}
                            onValueChange={(v) => setLanguage(v as EditorLanguage)}
                          >
                            <SelectTrigger className="w-32 h-8 text-xs" aria-label="Editor language">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {LANGUAGES.map((l) => (
                                <SelectItem key={l.key} value={l.key}>
                                  {l.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={handleCopyCode}
                          >
                            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                            {copied ? 'Copied' : 'Copy'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={handleResetCode}
                          >
                            <RotateCcw className="size-3.5" />
                            Reset
                          </Button>
                        </div>
                      </CardHeader>

                      <CardContent className="p-0">
                        <div className="h-[420px] w-full border-b border-border/60 bg-background">
                          <Suspense
                            fallback={
                              <div className="p-4 space-y-2">
                                <Skeleton className="h-4 w-48" />
                                <Skeleton className="h-[360px] w-full" />
                              </div>
                            }
                          >
                            <MonacoEditor
                              height="420px"
                              language={language}
                              theme={theme === 'dark' ? 'vs-dark' : 'light'}
                              value={currentCode}
                              onChange={handleCodeChange}
                              options={{
                                minimap: { enabled: false },
                                fontSize: 13,
                                lineNumbersMinChars: 3,
                                scrollBeyondLastLine: false,
                                automaticLayout: true,
                                padding: { top: 12, bottom: 12 },
                              }}
                            />
                          </Suspense>
                        </div>

                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-muted/20">
                          <span className="text-[11px] text-muted-foreground">
                            {isBrowserSupportedLang
                              ? sandboxStatus || 'Executes safely inside an isolated browser Web Worker (3s limit).'
                              : 'In-browser execution supports Python, JS, and TS; C++/Java will unlock with Judge0.'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={handleRunSampleTests}
                              disabled={!isBrowserSupportedLang || runningMode !== null}
                              title={
                                isBrowserSupportedLang
                                  ? runnerMeta?.has_tests
                                    ? 'Run sample test cases in browser'
                                    : 'Run code in Playground mode'
                                  : 'In-browser execution supports Python, JS, and TS'
                              }
                            >
                              {runningMode === 'run' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Play className="size-3.5" />
                              )}
                              {runningMode === 'run'
                                ? 'Running…'
                                : runnerMeta?.has_tests
                                  ? 'Run Sample Tests'
                                  : 'Run Code'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={handleAiReview}
                              disabled={reviewLoading}
                            >
                              {reviewLoading ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="size-3.5 text-primary" />
                              )}
                              {reviewLoading ? 'Reviewing…' : 'AI Code Review'}
                            </Button>
                            <Button
                              size="sm"
                              onClick={handleSubmitSolution}
                              disabled={
                                !isBrowserSupportedLang ||
                                !runnerMeta?.has_tests ||
                                runningMode !== null
                              }
                              title={
                                !isBrowserSupportedLang
                                  ? 'In-browser execution supports Python, JS, and TS'
                                  : !runnerMeta?.has_tests
                                    ? 'No automated test suite yet — use Run Code or Mark Solved'
                                    : 'Run full test suite and persist submission'
                              }
                            >
                              {runningMode === 'submit' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Send className="size-3.5" />
                              )}
                              {runningMode === 'submit' ? 'Submitting…' : 'Submit Solution'}
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>

                    {(sandboxStatus || runOutput) && (
                      <Card className="shadow-none">
                        <CardHeader className="pb-2.5 flex flex-row items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Terminal className="size-4 text-primary" />
                            <CardTitle className="text-sm font-semibold">
                              Test Results &amp; Console
                            </CardTitle>
                            {runOutput && (
                              <StatusBadge
                                tone={
                                  runOutput.timedOut || runOutput.error
                                    ? 'danger'
                                    : runOutput.mode === 'playground'
                                      ? 'neutral'
                                      : runOutput.allPassed
                                        ? 'success'
                                        : 'warning'
                                }
                              >
                                {runOutput.timedOut
                                  ? 'Timed Out'
                                  : runOutput.error
                                    ? 'Runtime Error'
                                    : runOutput.mode === 'playground'
                                      ? 'Playground Output'
                                      : `${runOutput.passedCases}/${runOutput.totalCases} Passed`}
                              </StatusBadge>
                            )}
                          </div>
                          {runOutput && (
                            <span className="text-xs font-mono tabular-nums text-muted-foreground">
                              {runOutput.runtimeMs} ms
                            </span>
                          )}
                        </CardHeader>
                        <CardContent className="space-y-3 text-xs">
                          {sandboxStatus && !runOutput && (
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Loader2 className="size-3.5 animate-spin text-primary" />
                              <span>{sandboxStatus}</span>
                            </div>
                          )}

                          {runOutput?.error && (
                            <div className="rounded-md border border-destructive/40 bg-destructive-subtle/40 p-3 font-mono text-destructive whitespace-pre-wrap">
                              {runOutput.error}
                            </div>
                          )}

                          {runOutput && runOutput.results.length > 0 && (
                            <div className="space-y-2">
                              {runOutput.results.map((tc) => (
                                <div
                                  key={tc.index}
                                  className={cn(
                                    'rounded-md border p-2.5 space-y-1',
                                    tc.passed
                                      ? 'border-success/30 bg-success/5'
                                      : 'border-destructive/30 bg-destructive-subtle/20',
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium inline-flex items-center gap-1.5">
                                      {tc.passed ? (
                                        <CheckCircle2 className="size-3.5 text-success" />
                                      ) : (
                                        <XCircle className="size-3.5 text-destructive" />
                                      )}
                                      Case {tc.index}
                                    </span>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      {tc.runtimeMs} ms
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] text-muted-foreground break-all">
                                    Input: <span className="text-foreground">{JSON.stringify(tc.input)}</span>
                                  </div>
                                  <div className="font-mono text-[11px] text-muted-foreground break-all">
                                    Expected:{' '}
                                    <span className="text-success">{JSON.stringify(tc.expected)}</span>
                                    {!tc.passed && !tc.error && (
                                      <>
                                        {' · '}Actual:{' '}
                                        <span className="text-destructive">
                                          {JSON.stringify(tc.actual)}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  {tc.error && (
                                    <div className="font-mono text-[11px] text-destructive">
                                      Error: {tc.error}
                                    </div>
                                  )}
                                  {tc.stdout && (
                                    <pre className="font-mono text-[11px] bg-muted/50 rounded p-1.5 whitespace-pre-wrap text-foreground">
                                      {tc.stdout}
                                    </pre>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {runOutput && runOutput.stdout && runOutput.results.length === 0 && (
                            <pre className="font-mono text-xs bg-muted/40 border border-border rounded-md p-3 whitespace-pre-wrap text-foreground">
                              {runOutput.stdout}
                            </pre>
                          )}
                        </CardContent>
                      </Card>
                    )}

                    {(detail.solved || runOutput?.allPassed) && (
                      <Card className="shadow-none">
                        <CardHeader className="pb-2">
                          <CardTitle className="text-sm font-semibold flex items-center gap-2">
                            <CalendarClock className="size-4 text-primary" />
                            Spaced Repetition Confidence (SM-2)
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Rate how easy this problem felt to schedule your next review interval.
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-2.5">
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                { key: 'again', label: 'Again', tone: 'outline' as const },
                                { key: 'hard', label: 'Hard', tone: 'outline' as const },
                                { key: 'good', label: 'Good', tone: 'secondary' as const },
                                { key: 'easy', label: 'Easy', tone: 'default' as const },
                              ] as const
                            ).map((btn) => (
                              <Button
                                key={btn.key}
                                type="button"
                                size="sm"
                                variant={btn.tone}
                                disabled={confidenceSaving !== null}
                                onClick={() => handleConfidenceRating(btn.key)}
                              >
                                {confidenceSaving === btn.key && (
                                  <Loader2 className="size-3.5 animate-spin" />
                                )}
                                {btn.label}
                              </Button>
                            ))}
                          </div>
                          {confidenceSaved && (
                            <p className="text-xs text-muted-foreground">
                              Scheduled (<span className="font-medium capitalize">{confidenceSaved.rating}</span>) — next review in{' '}
                              <span className="font-mono font-medium text-foreground">
                                {confidenceSaved.interval_days} day{confidenceSaved.interval_days === 1 ? '' : 's'}
                              </span>.
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    )}

                    {reviewResult && (
                      <Card className="shadow-none border-primary/30">
                        <CardHeader className="pb-2.5 flex flex-row items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Sparkles className="size-4 text-primary" />
                            <CardTitle className="text-sm font-semibold">AI Code Review</CardTitle>
                            <StatusBadge tone="neutral">
                              {reviewResult.eval_source === 'gemini' ? 'Gemini AI' : 'Static Fallback'}
                            </StatusBadge>
                          </div>
                          <StatusBadge
                            tone={
                              reviewResult.score >= 75
                                ? 'success'
                                : reviewResult.score >= 45
                                  ? 'warning'
                                  : 'danger'
                            }
                            className="font-mono tabular-nums"
                          >
                            {reviewResult.score}/100
                          </StatusBadge>
                        </CardHeader>
                        <CardContent className="space-y-3 text-xs">
                          <div className="flex flex-wrap gap-2">
                            <StatusBadge tone="success">
                              <Clock className="size-3" />
                              Time: {reviewResult.time_complexity}
                            </StatusBadge>
                            <StatusBadge tone="accent">
                              <HardDrive className="size-3" />
                              Space: {reviewResult.space_complexity}
                            </StatusBadge>
                          </div>
                          <p className="text-sm text-foreground/90 leading-relaxed">
                            {reviewResult.feedback}
                          </p>
                          {reviewResult.bugs.length > 0 && (
                            <div className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive-subtle/40 p-3">
                              <p className="font-medium text-destructive flex items-center gap-1.5">
                                <AlertTriangle className="size-3.5" />
                                Potential Bugs &amp; Issues
                              </p>
                              <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                                {reviewResult.bugs.map((b, idx) => (
                                  <li key={idx}>{b}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {reviewResult.edge_cases.length > 0 && (
                            <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3">
                              <p className="font-medium text-foreground">Edge Cases to Verify</p>
                              <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                                {reviewResult.edge_cases.map((ec, idx) => (
                                  <li key={idx}>{ec}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    )}

                    <Card className="shadow-none">
                      <CardHeader className="pb-2.5">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2">
                          <StickyNote className="size-4 text-primary" />
                          Personal Notes
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Jot down key invariants, complexity trade-offs, or mistakes to revisit. Syncs automatically.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Textarea
                          aria-label="Personal notes for this problem"
                          rows={4}
                          value={currentNotes}
                          onChange={(e) => handleNotesChange(e.target.value)}
                          placeholder="e.g., Hash map gives O(n) time / O(n) space; watch out for duplicate indices..."
                        />
                      </CardContent>
                    </Card>
                    </div>
                  </div>
                </div>
              )
            ) : (
              /* ── TABS OVERVIEW (PROBLEMS, ROADMAP, COMPANIES, BOOKMARKS) ── */
              <Tabs value={tab} onValueChange={setTab} className="space-y-4">
                <div className="overflow-x-auto pb-1">
                  <TabsList className="inline-flex w-max min-w-full sm:min-w-0">
                    <TabsTrigger value="problems">
                      Problems ({problems.length})
                    </TabsTrigger>
                    <TabsTrigger value="roadmap">
                      DSA Roadmap ({roadmap.length})
                    </TabsTrigger>
                    <TabsTrigger value="companies">
                      Company Paths ({Object.keys(companyPaths).length})
                    </TabsTrigger>
                    <TabsTrigger value="bookmarks">
                      Bookmarks ({bookmarkedProblems.length})
                    </TabsTrigger>
                    <TabsTrigger value="review">
                      Due for Review ({reviewQueue?.due_count ?? 0})
                    </TabsTrigger>
                  </TabsList>
                </div>

                {/* ── PROBLEMS LIST ──────────────────────────────────────── */}
                <TabsContent value="problems" className="space-y-4">
                  <Card className="shadow-none">
                    <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="coding-search" className="text-xs text-muted-foreground">
                          Search Title or Tag
                        </Label>
                        <div className="relative">
                          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                          <Input
                            id="coding-search"
                            placeholder="Two Sum, dp, hash-map…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="pl-8 h-9"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="coding-diff" className="text-xs text-muted-foreground">
                          Difficulty
                        </Label>
                        <Select value={diff} onValueChange={setDiff}>
                          <SelectTrigger id="coding-diff" className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Levels</SelectItem>
                            <SelectItem value="easy">Easy</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="hard">Hard</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="coding-cat" className="text-xs text-muted-foreground">
                          Topic
                        </Label>
                        <Select value={cat} onValueChange={setCat}>
                          <SelectTrigger id="coding-cat" className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {CATEGORIES.map((c) => (
                              <SelectItem key={c.key} value={c.key}>
                                {c.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="coding-company" className="text-xs text-muted-foreground">
                          Company Tag
                        </Label>
                        <Select value={company} onValueChange={setCompany}>
                          <SelectTrigger id="coding-company" className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {COMPANIES.map((c) => (
                              <SelectItem key={c} value={c}>
                                {c === 'all' ? 'All Companies' : c}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </CardContent>
                  </Card>

                  {filtered.length === 0 ? (
                    <EmptyState
                      icon={Search}
                      title="No matching problems"
                      description="Adjust your difficulty, topic, company filter, or search query."
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setDiff('all');
                            setCat('all');
                            setCompany('all');
                            setSearch('');
                          }}
                        >
                          Clear Filters
                        </Button>
                      }
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {filtered.map((p) => (
                        <Card
                          key={p.id}
                          className="shadow-none hover:border-primary/40 transition-colors"
                        >
                          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-2 min-w-0 flex-1">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <span className="text-xs font-mono text-muted-foreground w-7">
                                  #{p.id}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openProblemDetail(p.id)}
                                  className="text-sm font-semibold text-foreground hover:text-primary transition-colors text-left"
                                >
                                  {p.title}
                                </button>
                                <StatusBadge tone={difficultyTone(p.difficulty)} className="capitalize">
                                  {p.difficulty}
                                </StatusBadge>
                                <StatusBadge tone="neutral">
                                  {formatCategory(p.category)}
                                </StatusBadge>
                                {p.solved && <StatusBadge tone="success">Solved</StatusBadge>}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 sm:pl-9">
                                {p.tags?.map((t) => (
                                  <span
                                    key={t}
                                    className="text-[11px] px-2 py-0.5 rounded bg-muted text-muted-foreground"
                                  >
                                    {t}
                                  </span>
                                ))}
                                {p.companies?.slice(0, 3).map((co) => (
                                  <span
                                    key={co}
                                    className="text-[11px] px-2 py-0.5 rounded border border-border text-muted-foreground"
                                  >
                                    {co}
                                  </span>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 sm:pl-0 pl-9">
                              {p.links?.leetcode && (
                                <Button variant="ghost" size="sm" asChild className="h-8 text-xs">
                                  <a href={p.links.leetcode} target="_blank" rel="noreferrer">
                                    LeetCode
                                    <ArrowUpRight className="size-3" />
                                  </a>
                                </Button>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs"
                                onClick={() => openProblemDetail(p.id)}
                              >
                                <Code2 className="size-3.5" />
                                Open
                              </Button>
                              <Button
                                variant={p.bookmarked ? 'secondary' : 'ghost'}
                                size="icon"
                                className="size-8"
                                aria-label={p.bookmarked ? `Remove bookmark for ${p.title}` : `Bookmark ${p.title}`}
                                onClick={() => toggleBookmark(p.id)}
                              >
                                <Bookmark
                                  className={cn(
                                    'size-4',
                                    p.bookmarked && 'fill-primary text-primary',
                                  )}
                                />
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* ── DSA ROADMAP TAB ────────────────────────────────────── */}
                <TabsContent value="roadmap" className="space-y-3">
                  {roadmap.length === 0 ? (
                    <EmptyState
                      icon={MapIcon}
                      title="No DSA roadmap tracks available"
                      description="Check back once problem tracks finish loading."
                    />
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {roadmap.map((week) => {
                        const weekProblems = week.problems
                          .map((pid) => problems.find((p) => p.id === pid))
                          .filter((p): p is ProblemSummary => Boolean(p));
                        const solvedInWeek = weekProblems.filter((p) => p.solved).length;

                        return (
                          <Card key={week.week} className="shadow-none">
                            <CardHeader className="pb-3">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="size-8 rounded-md border border-border bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold tabular-nums">
                                    W{week.week}
                                  </span>
                                  <div>
                                    <CardTitle className="text-base">{week.title}</CardTitle>
                                    <CardDescription className="text-xs">
                                      {week.topics.join(' · ')}
                                    </CardDescription>
                                  </div>
                                </div>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {solvedInWeek}/{weekProblems.length}
                                </span>
                              </div>
                            </CardHeader>
                            <CardContent className="space-y-3">
                              <Progress
                                value={
                                  weekProblems.length
                                    ? Math.round((solvedInWeek / weekProblems.length) * 100)
                                    : 0
                                }
                                className="h-1.5"
                              />
                              <div className="flex flex-wrap gap-1.5">
                                {weekProblems.map((p) => (
                                  <Button
                                    key={p.id}
                                    variant={p.solved ? 'secondary' : 'outline'}
                                    size="sm"
                                    className={cn(
                                      'h-7 text-xs gap-1.5',
                                      p.solved && 'border-success/40 bg-success/10',
                                    )}
                                    onClick={() => openProblemDetail(p.id)}
                                  >
                                    {p.solved && <CheckCircle2 className="size-3 text-success shrink-0" />}
                                    <span>{p.title}</span>
                                    <span
                                      className={cn(
                                        'text-[10px] capitalize',
                                        p.difficulty === 'easy'
                                          ? 'text-success'
                                          : p.difficulty === 'medium'
                                            ? 'text-warning'
                                            : 'text-destructive',
                                      )}
                                    >
                                      {p.difficulty}
                                    </span>
                                  </Button>
                                ))}
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </TabsContent>

                {/* ── COMPANY PATHS TAB ──────────────────────────────────── */}
                <TabsContent value="companies" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {Object.entries(companyPaths).map(([name, info]) => {
                    const companyProblems = info.problems
                      .map((pid) => problems.find((p) => p.id === pid))
                      .filter((p): p is ProblemSummary => Boolean(p));

                    return (
                      <Card key={name} className="shadow-none">
                        <CardHeader className="pb-3">
                          <div className="flex items-center gap-2.5">
                            <span className="size-8 rounded-md border border-border bg-muted flex items-center justify-center text-muted-foreground">
                              <Building2 className="size-4" />
                            </span>
                            <div>
                              <CardTitle className="text-base">{name}</CardTitle>
                              <CardDescription className="text-xs">
                                {companyProblems.length} curated interview problems
                              </CardDescription>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {info.tips}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {info.focus.map((f) => (
                              <StatusBadge key={f} tone="accent">
                                {f}
                              </StatusBadge>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {companyProblems.map((p) => (
                              <Button
                                key={p.id}
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => openProblemDetail(p.id)}
                              >
                                {p.title}
                              </Button>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </TabsContent>

                {/* ── BOOKMARKS TAB ──────────────────────────────────────── */}
                <TabsContent value="bookmarks" className="space-y-3">
                  {bookmarkedProblems.length === 0 ? (
                    <EmptyState
                      icon={Bookmark}
                      title="No bookmarked problems yet"
                      description="Bookmark problems from the list to build a quick revision queue."
                      action={
                        <Button variant="outline" size="sm" onClick={() => setTab('problems')}>
                          Browse Problems
                        </Button>
                      }
                    />
                  ) : (
                    bookmarkedProblems.map((p) => (
                      <Card key={p.id} className="shadow-none">
                        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-xs font-mono text-muted-foreground">#{p.id}</span>
                            <button
                              type="button"
                              onClick={() => openProblemDetail(p.id)}
                              className="text-sm font-semibold text-foreground hover:text-primary transition-colors"
                            >
                              {p.title}
                            </button>
                            <StatusBadge tone={difficultyTone(p.difficulty)} className="capitalize">
                              {p.difficulty}
                            </StatusBadge>
                          </div>

                          <div className="flex items-center gap-2">
                            {p.links?.leetcode && (
                              <Button variant="ghost" size="sm" asChild className="h-8 text-xs">
                                <a href={p.links.leetcode} target="_blank" rel="noreferrer">
                                  LeetCode
                                  <ArrowUpRight className="size-3" />
                                </a>
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs"
                              onClick={() => openProblemDetail(p.id)}
                            >
                              Open Workspace
                            </Button>
                            <Button
                              variant="secondary"
                              size="icon"
                              className="size-8"
                              aria-label={`Remove bookmark for ${p.title}`}
                              onClick={() => toggleBookmark(p.id)}
                            >
                              <Bookmark className="size-4 fill-primary text-primary" />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))
                  )}
                </TabsContent>

                {/* ── DUE FOR REVIEW (SM-2) TAB ──────────────────────────── */}
                <TabsContent value="review" className="space-y-4">
                  {!reviewQueue || (reviewQueue.due_now.length === 0 && reviewQueue.upcoming.length === 0) ? (
                    <EmptyState
                      icon={CalendarClock}
                      title="No spaced repetition reviews scheduled yet"
                      description="Submit a passing solution or rate your confidence (Again, Hard, Good, Easy) on any solved problem to build your SM-2 review queue."
                      action={
                        <Button variant="outline" size="sm" onClick={() => setTab('problems')}>
                          Browse Problems
                        </Button>
                      }
                    />
                  ) : (
                    <>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-foreground">
                            Due Now ({reviewQueue.due_now.length})
                          </h3>
                        </div>
                        {reviewQueue.due_now.length === 0 ? (
                          <Card className="shadow-none">
                            <CardContent className="p-4 text-xs text-muted-foreground">
                              You&apos;re all caught up! No problems are due right now.
                            </CardContent>
                          </Card>
                        ) : (
                          reviewQueue.due_now.map((item) => (
                            <Card key={item.problem_id} className="shadow-none border-warning/30">
                              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-mono text-muted-foreground">
                                      #{item.problem_id}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openProblemDetail(item.problem_id)}
                                      className="text-sm font-semibold text-foreground hover:text-primary"
                                    >
                                      {item.title}
                                    </button>
                                    <StatusBadge tone={difficultyTone(item.difficulty)} className="capitalize">
                                      {item.difficulty}
                                    </StatusBadge>
                                    <StatusBadge tone="warning">Due Now</StatusBadge>
                                  </div>
                                  <p className="text-xs text-muted-foreground">
                                    {formatCategory(item.category)} · Last rating: {item.confidence_rating} · Ease {item.ease_factor} · Interval {item.interval_days}d
                                  </p>
                                </div>
                                <Button
                                  size="sm"
                                  className="h-8 text-xs shrink-0"
                                  onClick={() => openProblemDetail(item.problem_id)}
                                >
                                  Review Now
                                </Button>
                              </CardContent>
                            </Card>
                          ))
                        )}
                      </div>

                      {reviewQueue.upcoming.length > 0 && (
                        <div className="space-y-2.5 pt-2">
                          <h3 className="text-sm font-semibold text-foreground">
                            Upcoming Reviews ({reviewQueue.upcoming.length})
                          </h3>
                          {reviewQueue.upcoming.map((item) => (
                            <Card key={item.problem_id} className="shadow-none">
                              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-mono text-muted-foreground">
                                      #{item.problem_id}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openProblemDetail(item.problem_id)}
                                      className="text-sm font-semibold text-foreground hover:text-primary"
                                    >
                                      {item.title}
                                    </button>
                                    <StatusBadge tone={difficultyTone(item.difficulty)} className="capitalize">
                                      {item.difficulty}
                                    </StatusBadge>
                                    <StatusBadge tone="neutral">
                                      Next in {item.interval_days}d
                                    </StatusBadge>
                                  </div>
                                  <p className="text-xs text-muted-foreground">
                                    {formatCategory(item.category)} · Last rating: {item.confidence_rating} · Ease {item.ease_factor}
                                  </p>
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 text-xs shrink-0"
                                  onClick={() => openProblemDetail(item.problem_id)}
                                >
                                  Open
                                </Button>
                              </CardContent>
                            </Card>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </TabsContent>
              </Tabs>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
