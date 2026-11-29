import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MotionConfig, motion } from 'framer-motion';
import {
  ArrowRight,
  Mic,
  FileText,
  Building2,
  Target,
  Map,
  Code2,
  Sun,
  Moon,
  CheckCircle2,
  Activity,
  ChevronRight,
} from 'lucide-react';
import { BRAND } from '@/config/brand';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { BrandLogo } from '@/components/BrandLogo';
import { MetricCard, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

const FEATURES = [
  {
    icon: Mic,
    title: 'Adaptive AI Interviewer',
    description:
      'Practice HR, technical, and behavioral rounds with a LangGraph agent that adapts question depth and follow-ups over WebSocket with REST fallback.',
  },
  {
    icon: FileText,
    title: 'Resume Analysis & Optimization',
    description:
      'Upload a PDF resume for ATS scoring, section checks, tailored interview questions, and company-specific optimization with downloadable PDF templates.',
  },
  {
    icon: Building2,
    title: 'Company-Specific Prep',
    description:
      'Select target companies and engineering roles to calibrate interview rounds, difficulty progression, and post-session feedback.',
  },
  {
    icon: Target,
    title: 'Job Matching & Skill Gaps',
    description:
      'Compare company fit scores, salary estimates, and missing technical skills based on your resume and practice history.',
  },
  {
    icon: Map,
    title: 'Personalized Study Roadmap',
    description:
      'Generate a week-by-week preparation schedule with milestones and curated resources focused on your weakest topics.',
  },
  {
    icon: Code2,
    title: 'Coding & Delivery Tools',
    description:
      'Browse curated DSA problems by topic and company with hints and complexity notes, plus private browser-side speech and expression feedback.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Upload your resume',
    description: 'Optionally upload a PDF resume so the platform extracts your projects, skills, and ATS gaps.',
  },
  {
    step: '02',
    title: 'Pick round or company',
    description: 'Choose HR, technical, or behavioral mode, or target a specific company and engineering role.',
  },
  {
    step: '03',
    title: 'Interview in real time',
    description: 'Respond by voice or keyboard while the agent evaluates depth and adjusts follow-up difficulty.',
  },
  {
    step: '04',
    title: 'Close gaps with a roadmap',
    description: 'Review per-answer feedback, inspect job fit, and follow a multi-week plan built from your results.',
  },
];

const FAQS = [
  {
    q: 'How does the AI interviewer adapt during a session?',
    a: 'Each interview runs on a LangGraph state machine on the backend. It uses your selected round, company difficulty, and optional resume context to stream questions, evaluate responses, and step difficulty up or down when needed.',
  },
  {
    q: 'Does ProbeAI run and judge code submissions?',
    a: 'No. The Coding Prep workspace provides curated DSA problems, hints, optimal approaches, time/space complexity explanations, and company paths, without an automated code execution sandbox.',
  },
  {
    q: 'Is my webcam video or microphone audio stored on the server for emotion and speech tools?',
    a: 'No. Both the Emotion Lab (face-api.js) and Speech Confidence analyzer (Web Speech API) run strictly inside your browser for live practice and do not upload media or persist recordings to the backend.',
  },
  {
    q: 'What happens if the WebSocket connection drops mid-interview?',
    a: 'The interview room automatically attempts to reconnect and falls back to REST endpoints so you can continue answering and finish your evaluation without losing session state.',
  },
];

const FADE_UP = {
  initial: { opacity: 0, y: 10 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-40px' },
  transition: { duration: 0.35, ease: 'easeOut' as const },
};

export default function Landing() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [previewTab, setPreviewTab] = useState('interview');

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        {/* Top Navigation */}
        <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <Link to="/" className="shrink-0 focus-visible:outline-none">
              <BrandLogo size="sm" showWordmark />
            </Link>

            <nav aria-label="Landing navigation" className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
              <a href="#features" className="hover:text-foreground transition-colors">Features</a>
              <a href="#preview" className="hover:text-foreground transition-colors">Preview</a>
              <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
              <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>

              {user ? (
                <Button asChild size="sm">
                  <Link to="/dashboard">
                    Open Dashboard
                    <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/login">Sign in</Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link to="/register">
                      Get started
                      <ArrowRight className="size-3.5" />
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1">
          {/* Hero Section */}
          <section className="border-b border-border/70">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
              <div className="max-w-3xl space-y-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-primary" />
                  <span>Adaptive mock interviews &amp; career prep</span>
                </div>

                <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-foreground leading-[1.12]">
                  Prepare for technical interviews with structured AI feedback.
                </h1>

                <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl">
                  {BRAND.name} brings together an adaptive LangGraph interviewer, ATS resume analysis,
                  company-matched prep, and personalized study roadmaps in one calm workspace.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {user ? (
                    <Button asChild size="lg">
                      <Link to="/dashboard">
                        Go to Dashboard
                        <ArrowRight className="size-4" />
                      </Link>
                    </Button>
                  ) : (
                    <>
                      <Button asChild size="lg">
                        <Link to="/register">
                          Create free account
                          <ArrowRight className="size-4" />
                        </Link>
                      </Button>
                      <Button asChild variant="outline" size="lg">
                        <Link to="/login">Sign in</Link>
                      </Button>
                    </>
                  )}
                  <a
                    href="#preview"
                    className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground px-2 py-2 transition-colors"
                  >
                    Inspect workspace preview
                    <ChevronRight className="size-4" />
                  </a>
                </div>

                <p className="text-xs text-muted-foreground pt-2">
                  Real-time WebSocket interview streaming with REST fallback · PDF resume optimization · Browser-local speech &amp; expression practice
                </p>
              </div>
            </div>
          </section>

          {/* Interactive Product Preview (Built from real UI primitives) */}
          <section id="preview" className="border-b border-border/70 bg-surface-elevated/40">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
              <motion.div {...FADE_UP} className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium uppercase tracking-wider text-primary">Product Preview</p>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                      Built for signal, not clutter.
                    </h2>
                  </div>
                  <StatusBadge tone="neutral">Illustrative sample view</StatusBadge>
                </div>

                <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                  {/* Mock App Top Bar */}
                  <div className="h-11 px-4 border-b border-border bg-sidebar flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <BrandLogo size="sm" showWordmark />
                      <span className="text-muted-foreground/40 text-xs">/</span>
                      <span className="text-xs font-medium text-muted-foreground">Workspace Preview</span>
                    </div>
                    <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-1.5 rounded-full bg-success" />
                        WebSocket ready
                      </span>
                    </div>
                  </div>

                  <div className="p-4 sm:p-6">
                    <Tabs value={previewTab} onValueChange={setPreviewTab}>
                      <TabsList className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex">
                        <TabsTrigger value="interview">Interview Room</TabsTrigger>
                        <TabsTrigger value="resume">Resume ATS</TabsTrigger>
                        <TabsTrigger value="roadmap">Roadmap</TabsTrigger>
                      </TabsList>

                      <TabsContent value="interview" className="pt-5">
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                          <div className="lg:col-span-2 space-y-3 rounded-lg border border-border bg-background p-4">
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/60">
                              <span className="text-xs font-medium text-muted-foreground">
                                Technical Round · Question 2 of 5
                              </span>
                              <StatusBadge tone="accent">Topic: Caching &amp; Consistency</StatusBadge>
                            </div>
                            <div className="space-y-3 text-sm">
                              <div className="rounded-md bg-muted/60 border border-border/70 p-3">
                                <p className="text-[11px] font-medium text-muted-foreground mb-1">Interviewer</p>
                                <p className="text-foreground leading-relaxed">
                                  When introducing a Redis read-through cache in front of PostgreSQL, how would you prevent stale reads after an update?
                                </p>
                              </div>
                              <div className="rounded-md bg-primary/5 border border-primary/20 p-3">
                                <p className="text-[11px] font-medium text-primary mb-1">Candidate Response</p>
                                <p className="text-foreground/90 leading-relaxed">
                                  I would invalidate the cache key immediately after committing the database write, and pair it with a short TTL as a safety net for failed invalidations.
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-3 rounded-lg border border-border bg-background p-4">
                            <p className="text-xs font-medium text-muted-foreground">Agent State</p>
                            <div className="space-y-2.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Difficulty</span>
                                <StatusBadge tone="warning">Medium → Hard</StatusBadge>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Last Decision</span>
                                <span className="font-mono text-foreground">probe_edge_case</span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Delivery</span>
                                <span className="inline-flex items-center gap-1 text-success">
                                  <Activity className="size-3" />
                                  Voice + Text
                                </span>
                              </div>
                            </div>
                            <div className="pt-2 border-t border-border/60 space-y-1.5">
                              <div className="flex justify-between text-xs">
                                <span className="text-muted-foreground">Session Progress</span>
                                <span className="font-mono tabular-nums">40%</span>
                              </div>
                              <Progress value={40} aria-label="Sample interview session progress" />
                            </div>
                          </div>
                        </div>
                      </TabsContent>

                      <TabsContent value="resume" className="pt-5 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <MetricCard label="Overall Score" value="82" hint="Strong project quantification" tone="accent" />
                          <MetricCard label="ATS Readiness" value="88%" hint="All core sections detected" tone="success" />
                          <MetricCard label="Suggested Edits" value="4" hint="Targeted action items" tone="warning" />
                        </div>
                        <div className="rounded-lg border border-border bg-background p-4 space-y-2.5">
                          <p className="text-xs font-medium text-muted-foreground">Section Check</p>
                          <div className="flex flex-wrap gap-2">
                            {['Experience', 'Projects', 'Technical Skills', 'Education'].map((sec) => (
                              <StatusBadge key={sec} tone="success">
                                <CheckCircle2 className="size-3" />
                                {sec}
                              </StatusBadge>
                            ))}
                            <StatusBadge tone="warning">Missing: Measurable latency impact</StatusBadge>
                          </div>
                        </div>
                      </TabsContent>

                      <TabsContent value="roadmap" className="pt-5">
                        <div className="rounded-lg border border-border bg-background overflow-hidden">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Week</TableHead>
                                <TableHead>Focus Area</TableHead>
                                <TableHead>Milestone</TableHead>
                                <TableHead>Priority</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              <TableRow>
                                <TableCell className="font-mono text-xs">Week 1</TableCell>
                                <TableCell className="font-medium">Trees &amp; Graph Traversal</TableCell>
                                <TableCell className="text-muted-foreground">BFS/DFS patterns + 1 mock round</TableCell>
                                <TableCell><StatusBadge tone="danger">Critical</StatusBadge></TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell className="font-mono text-xs">Week 2</TableCell>
                                <TableCell className="font-medium">System Design Fundamentals</TableCell>
                                <TableCell className="text-muted-foreground">Caching, queues, &amp; rate limiting</TableCell>
                                <TableCell><StatusBadge tone="warning">High</StatusBadge></TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell className="font-mono text-xs">Week 3</TableCell>
                                <TableCell className="font-medium">Behavioral STAR Stories</TableCell>
                                <TableCell className="text-muted-foreground">4 structured project narratives</TableCell>
                                <TableCell><StatusBadge tone="accent">Medium</StatusBadge></TableCell>
                              </TableRow>
                            </TableBody>
                          </Table>
                        </div>
                      </TabsContent>
                    </Tabs>
                  </div>
                </div>
              </motion.div>
            </div>
          </section>

          {/* The Problem It Solves */}
          <section className="border-b border-border/70">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                <div className="lg:col-span-5 space-y-3">
                  <p className="text-xs font-medium uppercase tracking-wider text-primary">Why ProbeAI</p>
                  <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                    Static prep tools miss how real interviews flow.
                  </h2>
                  <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                    Candidates usually juggle disconnected tools: a PDF checklist here, random coding prompts there, and fixed question banks that never follow up on weak explanations.
                  </p>
                </div>

                <div className="lg:col-span-7 divide-y divide-border rounded-xl border border-border bg-card">
                  <div className="p-5 flex items-start gap-4">
                    <span className="text-xs font-mono text-muted-foreground pt-0.5">01</span>
                    <div>
                      <h3 className="text-sm font-semibold">Context-aware questioning</h3>
                      <p className="text-sm text-muted-foreground mt-1">
                        Your uploaded resume feeds directly into the interview agent so technical and project questions reflect what you actually built.
                      </p>
                    </div>
                  </div>
                  <div className="p-5 flex items-start gap-4">
                    <span className="text-xs font-mono text-muted-foreground pt-0.5">02</span>
                    <div>
                      <h3 className="text-sm font-semibold">Visible agent reasoning</h3>
                      <p className="text-sm text-muted-foreground mt-1">
                        See the active topic, current difficulty tier, and the agent&apos;s last transition instead of guessing why a follow-up appeared.
                      </p>
                    </div>
                  </div>
                  <div className="p-5 flex items-start gap-4">
                    <span className="text-xs font-mono text-muted-foreground pt-0.5">03</span>
                    <div>
                      <h3 className="text-sm font-semibold">Closed-loop preparation</h3>
                      <p className="text-sm text-muted-foreground mt-1">
                        Interview scores, resume gaps, and target company expectations flow directly into job matching and your weekly study roadmap.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Features Grid */}
          <section id="features" className="border-b border-border/70">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-10">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-primary">Capabilities</p>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Everything needed from resume review to final round.
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-px bg-border border border-border rounded-xl overflow-hidden">
                {FEATURES.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div key={feat.title} className="bg-card p-6 space-y-2.5">
                      <Icon className="size-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">{feat.title}</h3>
                      <p className="text-sm text-muted-foreground leading-relaxed">{feat.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* How It Works */}
          <section id="how-it-works" className="border-b border-border/70 bg-surface-elevated/40">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-10">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-primary">Workflow</p>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Four steps from setup to targeted practice.
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {STEPS.map((s) => (
                  <div key={s.step} className="space-y-2 pt-4 border-t-2 border-border">
                    <span className="text-xs font-mono font-medium text-primary">{s.step}</span>
                    <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">{s.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section id="faq" className="border-b border-border/70">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 sm:py-20 space-y-8">
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-primary">FAQ</p>
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  Common questions
                </h2>
              </div>

              <Accordion type="single" collapsible className="border border-border rounded-xl bg-card px-5">
                {FAQS.map((item, idx) => (
                  <AccordionItem key={item.q} value={`faq-${idx}`} className={idx === FAQS.length - 1 ? 'border-b-0' : ''}>
                    <AccordionTrigger className="text-left text-sm font-medium">
                      {item.q}
                    </AccordionTrigger>
                    <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
                      {item.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </section>

          {/* Final CTA */}
          <section>
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
              <Card className="shadow-none">
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-1">
                    <CardTitle className="text-xl sm:text-2xl">
                      Ready to run your first mock interview?
                    </CardTitle>
                    <CardDescription className="text-sm">
                      Create an account to start an adaptive AI interview or analyze your resume.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {user ? (
                      <Button asChild size="lg">
                        <Link to="/dashboard">
                          Open Dashboard
                          <ArrowRight className="size-4" />
                        </Link>
                      </Button>
                    ) : (
                      <>
                        <Button asChild variant="outline" size="lg">
                          <Link to="/login">Sign in</Link>
                        </Button>
                        <Button asChild size="lg">
                          <Link to="/register">
                            Get started
                            <ArrowRight className="size-4" />
                          </Link>
                        </Button>
                      </>
                    )}
                  </div>
                </CardHeader>
              </Card>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="border-t border-border/80 bg-card/40">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <BrandLogo size="sm" showWordmark />
              <span>·</span>
              <span>AI Interview &amp; Career Preparation Platform</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <a href="#features" className="hover:text-foreground transition-colors">Features</a>
              <a href="#how-it-works" className="hover:text-foreground transition-colors">Workflow</a>
              <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
              <Link to="/login" className="hover:text-foreground transition-colors">Sign in</Link>
              <Link to="/register" className="hover:text-foreground transition-colors">Register</Link>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
