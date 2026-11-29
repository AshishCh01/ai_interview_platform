import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Building2, ArrowRight, Clock, ListChecks } from 'lucide-react';
import { authFetch } from '@/services/api';
import { cn } from '@/lib/utils';
import { AppShell } from '@/components/layout/AppShell';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  CardGridSkeleton,
  StatusBadge,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';

interface CompanyItem {
  name: string;
  logo?: string;
  roles: string[];
  difficulty: string;
  rounds: string[];
}

function difficultyTone(diff: string): 'success' | 'warning' | 'danger' | 'neutral' {
  const d = diff.toLowerCase();
  if (d.includes('beginner') || d === 'easy') return 'success';
  if (d.includes('intermediate') || d === 'medium') return 'warning';
  if (d.includes('advanced') || d === 'hard') return 'danger';
  return 'neutral';
}

function CompanyMark({ name, logo }: { name: string; logo?: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(logo ? 'loading' : 'error');
  const initials = name.slice(0, 2).toUpperCase();

  return (
    <div
      className={
        status === 'loaded'
          ? 'size-10 rounded-lg border border-border bg-white p-1.5 flex items-center justify-center shrink-0'
          : 'size-10 rounded-lg border border-border bg-muted flex items-center justify-center text-xs font-semibold text-foreground shrink-0'
      }
    >
      {status !== 'loaded' && <span>{initials}</span>}
      {logo && status !== 'error' && (
        <img
          src={logo}
          alt={name}
          className={status === 'loaded' ? 'w-full h-full object-contain' : 'hidden'}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth > 0) setStatus('loaded');
            else setStatus('error');
          }}
          onError={() => setStatus('error')}
        />
      )}
    </div>
  );
}

export default function CompanySelection() {
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCompany, setSelectedCompany] = useState<CompanyItem | null>(null);
  const [role, setRole] = useState('');
  const [roundType, setRoundType] = useState('');
  const [mode, setMode] = useState<'questions' | 'timed'>('questions');
  const [numQ, setNumQ] = useState<number[]>([5]);
  const [durationMins, setDurationMins] = useState<number>(30);
  const navigate = useNavigate();

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/ai-interview/companies');
      if (!res.ok) throw new Error(`Failed to load companies (${res.status})`);
      const data = await res.json();
      setCompanies(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load companies.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCompanies();
  }, [loadCompanies]);

  const filtered = useMemo(
    () =>
      companies.filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) ||
          c.roles.some((r) => r.toLowerCase().includes(search.toLowerCase())),
      ),
    [companies, search],
  );

  const openCompanyModal = (company: CompanyItem) => {
    setSelectedCompany(company);
    setRole(company.roles[0] || 'SDE');
    setRoundType(company.rounds[0] || 'Technical');
  };

  const startInterview = () => {
    if (!selectedCompany || !role || !roundType) return;
    const lower = roundType.trim().toLowerCase();
    const mappedRound =
      lower === 'hr'
        ? 'hr'
        : lower === 'system design' || lower === 'system_design'
          ? 'system_design'
          : lower === 'dsa' || lower === 'coding'
            ? 'dsa'
            : lower === 'technical' || lower === 'aptitude'
              ? 'technical'
              : 'behavioral';

    const params = new URLSearchParams({
      company: selectedCompany.name,
      role,
      difficulty: selectedCompany.difficulty,
      mode,
    });
    if (mode === 'timed') {
      params.set('duration', String(durationMins));
    } else {
      params.set('questions', String(numQ[0]));
    }

    navigate(`/ai-interview/${mappedRound}?${params.toString()}`);
  };

  return (
    <AppShell pageTitle="Company Prep">
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Workspace', to: '/dashboard' },
            { label: 'AI Interview', to: '/ai-interview' },
            { label: 'Company Prep' },
          ]}
          title="Company-Specific Prep"
          description="Select a company to configure a calibrated mock round with role-specific expectations and difficulty."
          actions={
            <div className="relative w-full sm:w-64">
              <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search company or role…"
                aria-label="Search companies"
                className="pl-8 h-8 text-xs"
              />
            </div>
          }
        />

        {error && <ErrorState message={error} onRetry={loadCompanies} />}

        {loading ? (
          <CardGridSkeleton count={8} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No matching companies"
            description="Try clearing your search filter to view all supported company profiles."
            action={
              search ? (
                <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map((company) => (
              <Card
                key={company.name}
                className="shadow-none hover:border-primary/40 transition-colors cursor-pointer flex flex-col justify-between"
                onClick={() => openCompanyModal(company)}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CompanyMark name={company.name} logo={company.logo} />
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-semibold truncate">
                          {company.name}
                        </CardTitle>
                        <StatusBadge tone={difficultyTone(company.difficulty)} className="mt-1">
                          {company.difficulty}
                        </StatusBadge>
                      </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground mb-1.5">Roles</p>
                    <div className="flex flex-wrap gap-1">
                      {company.roles.slice(0, 3).map((r) => (
                        <span
                          key={r}
                          className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                        >
                          {r}
                        </span>
                      ))}
                      {company.roles.length > 3 && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          +{company.roles.length - 3}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-muted-foreground mb-1">Rounds</p>
                    <p className="text-xs text-foreground/80 truncate">
                      {company.rounds.join(' · ')}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Dialog open={Boolean(selectedCompany)} onOpenChange={(open) => !open && setSelectedCompany(null)}>
          <DialogContent>
            {selectedCompany && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-3">
                    <CompanyMark name={selectedCompany.name} logo={selectedCompany.logo} />
                    <div>
                      <DialogTitle>{selectedCompany.name} Mock Interview</DialogTitle>
                      <DialogDescription>
                        Difficulty: {selectedCompany.difficulty}
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <div className="space-y-4 py-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="company-role">Target Role</Label>
                    <Select value={role} onValueChange={setRole}>
                      <SelectTrigger id="company-role">
                        <SelectValue placeholder="Select role" />
                      </SelectTrigger>
                      <SelectContent>
                        {selectedCompany.roles.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="company-round">Interview Round</Label>
                    <Select value={roundType} onValueChange={setRoundType}>
                      <SelectTrigger id="company-round">
                        <SelectValue placeholder="Select round" />
                      </SelectTrigger>
                      <SelectContent>
                        {selectedCompany.rounds.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label>Session Mode</Label>
                      <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                        <button
                          type="button"
                          onClick={() => setMode('questions')}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                            mode === 'questions'
                              ? 'bg-background text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <ListChecks className="size-3" />
                          Questions
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode('timed')}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                            mode === 'timed'
                              ? 'bg-background text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Clock className="size-3" />
                          Timed
                        </button>
                      </div>
                    </div>

                    {mode === 'questions' ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { count: 3, label: '3Q' },
                              { count: 5, label: '5Q' },
                              { count: 10, label: '10Q' },
                              { count: 15, label: '15Q' },
                            ].map((p) => (
                              <button
                                key={p.count}
                                type="button"
                                onClick={() => setNumQ([p.count])}
                                className={cn(
                                  'px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer',
                                  numQ[0] === p.count
                                    ? 'border-primary bg-primary/10 text-primary'
                                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                          <span className="font-mono tabular-nums text-foreground font-medium">
                            {numQ[0]} {numQ[0] === 1 ? 'question' : 'questions'}
                          </span>
                        </div>
                        <Slider value={numQ} onValueChange={setNumQ} min={1} max={20} step={1} />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          {[15, 30, 45].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setDurationMins(mins)}
                              className={cn(
                                'px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                                durationMins === mins
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : 'border-border bg-background text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {mins} min
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Time-boxed {durationMins}-minute mock round; wraps up when timer expires.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setSelectedCompany(null)}>
                    Cancel
                  </Button>
                  <Button onClick={startInterview}>
                    Start Interview
                    <ArrowRight className="size-4" />
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  );
}
