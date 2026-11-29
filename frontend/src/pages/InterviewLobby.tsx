import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  Cpu,
  MessageSquare,
  Mic,
  ArrowRight,
  Building2,
  BookOpen,
  History,
  Check,
  Code2,
  Layers,
  Clock,
  ListChecks,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const ROUNDS = [
  {
    key: 'hr',
    icon: Users,
    title: 'HR Interview',
    desc: 'Communication clarity, career trajectory, role alignment, and cultural fit.',
    focus: 'Background & Motivation',
  },
  {
    key: 'technical',
    icon: Cpu,
    title: 'Technical Interview',
    desc: 'Core CS fundamentals, APIs, databases, debugging, and engineering trade-offs.',
    focus: 'Core Engineering',
  },
  {
    key: 'dsa',
    icon: Code2,
    title: 'DSA Round',
    desc: 'Algorithms, data structures, Big-O optimization, and edge-case walkthroughs.',
    focus: 'Algorithms & Complexity',
  },
  {
    key: 'system_design',
    icon: Layers,
    title: 'System Design',
    desc: 'Scalable architecture, sharding, caching, queues, and reliability trade-offs.',
    focus: 'Distributed Architecture',
  },
  {
    key: 'behavioral',
    icon: MessageSquare,
    title: 'Behavioral Interview',
    desc: 'Conflict resolution, ownership, and project delivery using the STAR method.',
    focus: 'Leadership & Execution',
  },
];

const QUESTION_PRESETS = [
  { count: 3, label: '3Q Quick', sub: '~8m' },
  { count: 5, label: '5Q Standard', sub: '~15m' },
  { count: 10, label: '10Q Deep', sub: '~30m' },
  { count: 15, label: '15Q Full', sub: '~45m' },
];

const TIMED_PRESETS = [15, 30, 45];

export default function InterviewLobby() {
  const [selected, setSelected] = useState<string>('technical');
  const [mode, setMode] = useState<'questions' | 'timed'>('questions');
  const [numQ, setNumQ] = useState<number[]>([5]);
  const [durationMins, setDurationMins] = useState<number>(30);
  const navigate = useNavigate();

  const selectedRound = ROUNDS.find((r) => r.key === selected);

  const handleStart = () => {
    if (!selected) return;
    if (mode === 'timed') {
      navigate(`/ai-interview/${selected}?mode=timed&duration=${durationMins}`);
    } else {
      navigate(`/ai-interview/${selected}?mode=questions&questions=${numQ[0]}`);
    }
  };

  return (
    <AppShell pageTitle="AI Interview">
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Workspace', to: '/dashboard' }, { label: 'AI Interview' }]}
          title="Adaptive AI Interview"
          description="Select an interview round and question count. The LangGraph interviewer adapts difficulty and follow-ups based on your answers and uploaded resume."
          actions={
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/interview-history">
                  <History className="size-3.5" />
                  History
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/company-prep">
                  <Building2 className="size-3.5" />
                  Company Prep
                </Link>
              </Button>
            </div>
          }
        />

        {/* Round Cards */}
        <section className="space-y-2.5">
          <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            1. Choose Round Type
          </Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {ROUNDS.map((round) => {
              const Icon = round.icon;
              const isSelected = selected === round.key;
              return (
                <button
                  key={round.key}
                  type="button"
                  onClick={() => setSelected(round.key)}
                  className={cn(
                    'text-left rounded-xl border p-5 transition-colors flex flex-col justify-between gap-4 cursor-pointer',
                    isSelected
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                      : 'border-border bg-card hover:bg-accent/40',
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'size-9 rounded-lg border flex items-center justify-center',
                          isSelected
                            ? 'border-primary/30 bg-primary/10 text-primary'
                            : 'border-border bg-muted text-muted-foreground',
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      {isSelected && (
                        <StatusBadge tone="accent">
                          <Check className="size-3" />
                          Selected
                        </StatusBadge>
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{round.title}</h3>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {round.desc}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Focus: {round.focus}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Session Configuration */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-7 shadow-none">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-sm font-medium">Session Length &amp; Mode</CardTitle>
                  <CardDescription className="text-xs">
                    {mode === 'questions'
                      ? 'Choose a quick preset or set 1 to 20 adaptive questions'
                      : 'Time-boxed session — interviewer wraps up when the timer expires'}
                  </CardDescription>
                </div>
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                  <button
                    type="button"
                    onClick={() => setMode('questions')}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                      mode === 'questions'
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <ListChecks className="size-3.5" />
                    Questions
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('timed')}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                      mode === 'timed'
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Clock className="size-3.5" />
                    Timed
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {mode === 'questions' ? (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex flex-wrap gap-2">
                      {QUESTION_PRESETS.map((p) => (
                        <button
                          key={p.count}
                          type="button"
                          onClick={() => setNumQ([p.count])}
                          className={cn(
                            'px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                            numQ[0] === p.count
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {p.label}{' '}
                          <span className="text-[10px] opacity-75 font-mono">{p.sub}</span>
                        </button>
                      ))}
                    </div>
                    <span className="text-xl font-semibold font-mono tabular-nums text-foreground">
                      {numQ[0]}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        {numQ[0] === 1 ? 'question' : 'questions'}
                      </span>
                    </span>
                  </div>
                  <Slider
                    value={numQ}
                    onValueChange={setNumQ}
                    min={1}
                    max={20}
                    step={1}
                    aria-label="Number of questions"
                  />
                  <div className="flex justify-between text-[11px] font-mono text-muted-foreground">
                    <span>1 (Warm-up)</span>
                    <span>5 (Standard)</span>
                    <span>10 (Deep)</span>
                    <span>20 (Marathon)</span>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex flex-wrap gap-2">
                      {TIMED_PRESETS.map((mins) => (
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
                    <span className="text-xl font-semibold font-mono tabular-nums text-foreground">
                      {durationMins}{' '}
                      <span className="text-xs font-normal text-muted-foreground">minutes</span>
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    The interviewer dynamically adapts difficulty and topics throughout your {durationMins}-minute time box and concludes cleanly when time is up.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5 shadow-none flex flex-col justify-between">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Mic className="size-4 text-primary" />
                Voice &amp; Streaming Ready
              </CardTitle>
              <CardDescription className="text-xs leading-relaxed">
                Questions stream over WebSocket with automatic REST fallback. Answer by typing or browser voice dictation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={handleStart} disabled={!selected} className="w-full">
                {selectedRound ? `Start ${selectedRound.title}` : 'Select a round'}
                <ArrowRight className="size-4" />
              </Button>
            </CardContent>
          </Card>
        </section>

        {/* Alternative modes */}
        <Card className="shadow-none bg-muted/30">
          <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BookOpen className="size-4 text-muted-foreground shrink-0" />
              <div className="text-xs">
                <p className="font-medium text-foreground">Looking for timed question-bank practice instead?</p>
                <p className="text-muted-foreground">
                  Practice fixed questions by topic (DSA, System Design, SQL, Python, JS) with instant AI grading.
                </p>
              </div>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to="/practice-interview">Open Practice Bank</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
