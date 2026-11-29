import { useState } from 'react';
import {
  Sun,
  Moon,
  Mic,
  FileText,
  Target,
  Clock,
  Plus,
  Terminal,
  Sparkles,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { BrandLogo } from '@/components/BrandLogo';
import {
  PageHeader,
  MetricCard,
  EmptyState,
  ErrorState,
  CardGridSkeleton,
  TableSkeleton,
  StatusBadge,
} from '@/components/shared';
import { useTheme } from '@/context/ThemeContext';
import { BRAND } from '@/config/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const COLOR_TOKENS = [
  { name: 'Background', varName: '--background', swatchClass: 'bg-background border border-border' },
  { name: 'Card Surface', varName: '--card', swatchClass: 'bg-card border border-border' },
  { name: 'Elevated Surface', varName: '--surface-elevated', swatchClass: 'bg-surface-elevated border border-border' },
  { name: 'Muted Surface', varName: '--muted', swatchClass: 'bg-muted border border-border' },
  { name: 'Primary Accent', varName: '--primary', swatchClass: 'bg-primary' },
  { name: 'Success', varName: '--success', swatchClass: 'bg-success' },
  { name: 'Warning', varName: '--warning', swatchClass: 'bg-warning' },
  { name: 'Destructive', varName: '--destructive', swatchClass: 'bg-destructive' },
];

const SAMPLE_ROWS = [
  { session: 'Technical — System Design', company: 'Google', score: '84%', status: 'Completed', tone: 'success' as const, date: '2 days ago' },
  { session: 'Behavioral — Leadership', company: 'Amazon', score: '72%', status: 'Completed', tone: 'accent' as const, date: '5 days ago' },
  { session: 'HR — Culture & Goals', company: 'Stripe', score: '58%', status: 'Review needed', tone: 'warning' as const, date: '1 week ago' },
];

export default function StyleGuide() {
  const { theme, setTheme } = useTheme();
  const [sliderVal, setSliderVal] = useState([5]);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <AppShell pageTitle="Style Guide">
      <div className="space-y-8">
        <PageHeader
          breadcrumbs={[{ label: 'Workspace', to: '/dashboard' }, { label: 'Style Guide' }]}
          title={`${BRAND.name} Design System`}
          description="Tokens, typography, shadcn/ui primitives, and shared components in light and dark themes."
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant={theme === 'light' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setTheme('light')}
              >
                <Sun className="size-3.5" />
                Light
              </Button>
              <Button
                variant={theme === 'dark' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setTheme('dark')}
              >
                <Moon className="size-3.5" />
                Dark
              </Button>
            </div>
          }
        />

        {/* Brand & Logos */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Brand &amp; Logo Assets</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Adaptive Wordmark</CardTitle>
                <CardDescription>Auto-switches with theme</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-4">
                <BrandLogo size="lg" showWordmark showTagline />
                <Badge variant="outline">{BRAND.name}</Badge>
              </CardContent>
            </Card>

            <Card className="shadow-none bg-[#F8FAFC] text-[#0B1320] border-[#E2E8F0]">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#0B1320]">Light Mark</CardTitle>
                <CardDescription className="text-[#475569]">#1C3F60 + #0B1320 on #F8FAFC</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-3">
                <img src={BRAND.logo.light} alt="ProbeAI light logo" className="size-10 object-contain" />
                <span className="font-semibold text-base tracking-tight">{BRAND.name}</span>
              </CardContent>
            </Card>

            <Card className="shadow-none bg-[#090D16] text-[#F1F5F9] border-white/10">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm text-[#F1F5F9]">Dark Mark</CardTitle>
                <CardDescription className="text-[#94A3B8]">#5AA0E0 + #F1F5F9 on #090D16</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-3">
                <img src={BRAND.logo.dark} alt="ProbeAI dark logo" className="size-10 object-contain" />
                <span className="font-semibold text-base tracking-tight">{BRAND.name}</span>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Color Tokens */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Color Tokens</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {COLOR_TOKENS.map((t) => (
              <div
                key={t.name}
                className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
              >
                <div className={`size-9 rounded-md shrink-0 ${t.swatchClass}`} />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground truncate">{t.name}</p>
                  <p className="text-[11px] font-mono text-muted-foreground truncate">{t.varName}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Typography */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Typography Scale (Self-Hosted Geist)</h2>
          <Card className="shadow-none">
            <CardContent className="pt-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-border/60">
                <span className="text-3xl font-semibold tracking-tight">Hero Heading — 30px Semibold</span>
                <span className="text-xs font-mono text-muted-foreground">text-3xl font-semibold tracking-tight</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-border/60">
                <span className="text-2xl font-semibold tracking-tight">Page Title — 24px Semibold</span>
                <span className="text-xs font-mono text-muted-foreground">text-2xl font-semibold tracking-tight</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-border/60">
                <span className="text-base font-medium">Section Heading — 16px Medium</span>
                <span className="text-xs font-mono text-muted-foreground">text-base font-medium</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-3 border-b border-border/60">
                <span className="text-sm text-muted-foreground">Body copy and secondary descriptions sit comfortably at 14px with accessible contrast.</span>
                <span className="text-xs font-mono text-muted-foreground shrink-0">text-sm text-muted-foreground</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                <span className="text-sm font-mono tabular-nums">124 WPM · 84.5% · Ctrl+K</span>
                <span className="text-xs font-mono text-muted-foreground">font-mono tabular-nums</span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Metric Cards */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Shared Metric Cards</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Interview Sessions"
              value="12"
              delta="+3 this week"
              deltaTone="success"
              icon={Mic}
              tone="accent"
            />
            <MetricCard
              label="Average Score"
              value="78.4%"
              hint="Across technical & behavioral"
              icon={Target}
              tone="success"
            />
            <MetricCard
              label="Resume ATS Score"
              value="86"
              delta="Latest v3"
              icon={FileText}
              tone="default"
            />
            <MetricCard
              label="Avg Response Time"
              value="42s"
              delta="-6s"
              deltaTone="success"
              icon={Clock}
              tone="warning"
            />
          </div>
        </section>

        {/* Buttons & Badges */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Buttons, Badges &amp; Overlays</h2>
          <Card className="shadow-none">
            <CardContent className="pt-6 space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button>
                  <Plus className="size-4" />
                  Primary Action
                </Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Destructive</Button>
                <Button variant="link">Link Action</Button>
                <Button size="sm">Small</Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon-sm" aria-label="Command info">
                      <Terminal className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Tooltip verified</TooltipContent>
                </Tooltip>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="neutral">Neutral</StatusBadge>
                <StatusBadge tone="accent">In Progress</StatusBadge>
                <StatusBadge tone="success">
                  <Check className="size-3" />
                  Passed
                </StatusBadge>
                <StatusBadge tone="warning">Needs Review</StatusBadge>
                <StatusBadge tone="danger">Critical Gap</StatusBadge>
                <Badge variant="secondary">shadcn Secondary</Badge>
                <Badge variant="outline">shadcn Outline</Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border/60">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast.success('Preferences saved to workspace')}
                >
                  Trigger Success Toast
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toast.error('Unable to reach backend endpoint')}
                >
                  Trigger Error Toast
                </Button>
                <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="sm">Open Dialog</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Confirm Interview Configuration</DialogTitle>
                      <DialogDescription>
                        This session uses WebSocket streaming with automatic REST fallback.
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                      <Button onClick={() => { setDialogOpen(false); toast.info('Confirmed'); }}>
                        Continue
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Form Controls & Tabs + Table */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">Form Controls</CardTitle>
              <CardDescription>Inputs, selects, sliders, and toggles</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sg-role">Target Role</Label>
                <Input id="sg-role" placeholder="e.g. Backend Software Engineer" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sg-company">Target Company</Label>
                <Select defaultValue="google">
                  <SelectTrigger id="sg-company">
                    <SelectValue placeholder="Select a company" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="google">Google</SelectItem>
                    <SelectItem value="stripe">Stripe</SelectItem>
                    <SelectItem value="amazon">Amazon</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label>Questions per session</Label>
                  <span className="font-mono tabular-nums text-muted-foreground">{sliderVal[0]}</span>
                </div>
                <Slider value={sliderVal} onValueChange={setSliderVal} min={3} max={10} step={1} />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
                <div>
                  <p className="text-sm font-medium">Voice dictation</p>
                  <p className="text-xs text-muted-foreground">Speak answers via browser microphone</p>
                </div>
                <Switch checked={voiceEnabled} onCheckedChange={setVoiceEnabled} aria-label="Voice dictation" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sg-notes">Answer Draft</Label>
                <Textarea id="sg-notes" placeholder="Write your response…" rows={3} />
              </div>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader>
              <CardTitle className="text-base">Tabs, Table &amp; Progress</CardTitle>
              <CardDescription>Data density and semantic statuses</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Tabs defaultValue="sessions">
                <TabsList>
                  <TabsTrigger value="sessions">Sessions</TabsTrigger>
                  <TabsTrigger value="faq">Accordion</TabsTrigger>
                </TabsList>
                <TabsContent value="sessions" className="pt-3 space-y-4">
                  <div className="rounded-md border border-border overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Session</TableHead>
                          <TableHead>Score</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {SAMPLE_ROWS.map((row) => (
                          <TableRow key={row.session}>
                            <TableCell className="font-medium">
                              <div>{row.session}</div>
                              <div className="text-xs text-muted-foreground">{row.company} · {row.date}</div>
                            </TableCell>
                            <TableCell className="font-mono tabular-nums">{row.score}</TableCell>
                            <TableCell>
                              <StatusBadge tone={row.tone}>{row.status}</StatusBadge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Weekly roadmap progress</span>
                      <span className="font-mono tabular-nums">65%</span>
                    </div>
                    <Progress value={65} aria-label="Weekly roadmap progress" />
                  </div>
                </TabsContent>
                <TabsContent value="faq" className="pt-2">
                  <Accordion type="single" collapsible>
                    <AccordionItem value="item-1">
                      <AccordionTrigger>How does the adaptive interviewer work?</AccordionTrigger>
                      <AccordionContent className="text-muted-foreground">
                        The LangGraph agent adjusts question difficulty and follow-up depth based on your previous answers and resume context.
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="item-2">
                      <AccordionTrigger>What happens if the WebSocket drops?</AccordionTrigger>
                      <AccordionContent className="text-muted-foreground">
                        The room attempts automatic reconnection and falls back to REST endpoints so your session state is preserved.
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </section>

        {/* Empty, Error & Skeleton States */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Shared Feedback &amp; Loading States</h2>
          <ErrorState
            title="Could not load interview analytics"
            message="The API server returned HTTP 503. Check your connection and retry."
            onRetry={() => toast.info('Retry handler invoked')}
          />
          <EmptyState
            icon={Sparkles}
            title="No interview sessions yet"
            description="Start an adaptive AI mock interview or upload your resume to populate your readiness metrics."
            action={<Button size="sm">Start Interview</Button>}
          />
          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground">Skeleton Loaders</p>
            <CardGridSkeleton count={4} />
            <TableSkeleton rows={3} />
          </div>
        </section>
      </div>
    </AppShell>
  );
}
