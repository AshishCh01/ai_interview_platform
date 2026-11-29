import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Gauge,
  MessageSquare,
  Mic,
  MicOff,
  PauseCircle,
  RotateCcw,
  ShieldCheck,
  Square,
  Volume2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import {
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
import { Progress } from '@/components/ui/progress';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  FILLERS,
  FILLER_SPLIT_RE,
  IDEAL_WPM_MAX,
  IDEAL_WPM_MIN,
  useSpeechDelivery,
} from '@/hooks/useSpeechDelivery';

const wpmChartConfig: ChartConfig = {
  wpm: {
    label: 'Words / Min',
    color: 'var(--chart-1)',
  },
};

function fmtTime(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function scoreTone(val: number): 'success' | 'warning' | 'danger' {
  if (val >= 75) return 'success';
  if (val >= 50) return 'warning';
  return 'danger';
}

function renderHighlightedText(text: string) {
  const parts = text.split(FILLER_SPLIT_RE);
  return parts.map((part, idx) => {
    const isFiller = FILLERS.includes(part.toLowerCase());
    if (!isFiller) return <span key={idx}>{part}</span>;
    return (
      <mark
        key={idx}
        className="rounded px-1 py-0.5 bg-warning-subtle text-warning font-medium"
      >
        {part}
      </mark>
    );
  });
}

export default function ConfidenceAnalysis() {
  const {
    supported,
    micPermission,
    errorMsg,
    listening,
    elapsed,
    transcript,
    currentText,
    totalWords,
    fillerCount,
    fillerMap,
    wpm,
    wpmSeries,
    longPauses,
    scores,
    startListening,
    stopListening,
  } = useSpeechDelivery();

  const fillerPct = totalWords > 0 ? Number(((fillerCount / totalWords) * 100).toFixed(1)) : 0;
  const paceVerdict =
    wpm === 0
      ? 'Waiting for speech'
      : wpm < IDEAL_WPM_MIN
        ? 'Below ideal range (<120 WPM)'
        : wpm > IDEAL_WPM_MAX
          ? 'Above ideal range (>160 WPM)'
          : 'Ideal conversational pace (120–160 WPM)';

  const topFillers = useMemo(
    () => Object.entries(fillerMap).sort((a, b) => b[1] - a[1]).slice(0, 8),
    [fillerMap],
  );

  const summaryTakeaway = useMemo(() => {
    if (totalWords === 0) return null;
    const notes: string[] = [];
    if (wpm >= IDEAL_WPM_MIN && wpm <= IDEAL_WPM_MAX) {
      notes.push(`Your speaking pace (${wpm} WPM) landed squarely in the 120–160 WPM target band.`);
    } else if (wpm > 0 && wpm < IDEAL_WPM_MIN) {
      notes.push(`Average pace (${wpm} WPM) was slightly slow; tighten transitions between points.`);
    } else if (wpm > IDEAL_WPM_MAX) {
      notes.push(`Average pace (${wpm} WPM) ran fast; pause briefly after key takeaways.`);
    }
    if (fillerPct > 5) {
      notes.push(`Filler density was ${fillerPct}% (${fillerCount} fillers) — replace "um/like" with silent 1-second pauses.`);
    } else {
      notes.push(`Low filler usage (${fillerPct}%) kept answers crisp and articulate.`);
    }
    if (longPauses > 2) {
      notes.push(`Detected ${longPauses} extended pauses (3s+); outline key points using STAR before speaking.`);
    }
    return notes.join(' ');
  }, [totalWords, wpm, fillerPct, fillerCount, longPauses]);

  return (
    <AppShell pageTitle="Speech Confidence">
      <div className="space-y-6">
        <PageHeader
          title="Speech Confidence & Pacing"
          description="Practice spoken interview answers with real-time words-per-minute tracking, filler detection, pause monitoring, and a post-session delivery summary."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Speech Confidence' },
          ]}
          actions={
            <StatusBadge
              tone={
                !supported || micPermission === 'denied'
                  ? 'danger'
                  : micPermission === 'granted'
                    ? 'success'
                    : 'neutral'
              }
            >
              <ShieldCheck className="size-3" />
              {!supported
                ? 'Speech API Unsupported'
                : micPermission === 'granted'
                  ? 'Microphone Ready'
                  : micPermission === 'denied'
                    ? 'Microphone Blocked'
                    : 'Permission Prompt'}
            </StatusBadge>
          }
        />

        {(!supported || errorMsg) && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-subtle px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">
                  {!supported
                    ? 'Browser Speech Recognition Unsupported'
                    : 'Microphone Unavailable'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {errorMsg ||
                    'Speech Confidence relies on Web Speech Recognition, which is supported in Chrome and Edge.'}
                </p>
              </div>
            </div>
            {supported && (
              <Button variant="outline" size="sm" onClick={startListening} className="shrink-0">
                <RotateCcw className="size-3.5" />
                Retry Microphone
              </Button>
            )}
          </div>
        )}

        {/* Controls Bar */}
        <Card className="shadow-none">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="size-9 rounded-md border border-border bg-primary/10 text-primary flex items-center justify-center shrink-0">
                {micPermission === 'denied' ? (
                  <MicOff className="size-4 text-destructive" />
                ) : (
                  <Volume2 className="size-4" />
                )}
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">
                  {listening
                    ? 'Listening and analyzing delivery in real time'
                    : 'Microphone test & live answer recorder'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Clicking Start Recording requests browser microphone permission cleanly before starting speech recognition.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {listening && (
                <div className="flex items-center gap-2 text-xs font-mono text-foreground px-3 py-1.5 rounded-md border border-border bg-muted/40">
                  <span className="size-2 rounded-full bg-destructive animate-pulse" />
                  <span>{fmtTime(elapsed)}</span>
                  <span className="text-muted-foreground">· {totalWords}w · {wpm} WPM</span>
                </div>
              )}

              {!listening ? (
                <Button onClick={startListening} disabled={!supported}>
                  <Mic className="size-4" />
                  Start Recording
                </Button>
              ) : (
                <Button variant="destructive" onClick={stopListening}>
                  <Square className="size-4" />
                  Stop & Summarize
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Score Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard
            label="Confidence"
            value={totalWords > 0 ? `${scores.confidence}%` : '—'}
            hint="Combined delivery score"
            icon={Gauge}
            tone={totalWords > 0 ? scoreTone(scores.confidence) : 'default'}
          />
          <MetricCard
            label="Fluency"
            value={totalWords > 0 ? `${scores.fluency}%` : '—'}
            hint={`${fillerCount} fillers detected`}
            icon={MessageSquare}
            tone={totalWords > 0 ? scoreTone(scores.fluency) : 'default'}
          />
          <MetricCard
            label="Speaking Pace"
            value={wpm > 0 ? `${wpm} WPM` : '—'}
            hint={paceVerdict}
            icon={Activity}
            tone={wpm >= IDEAL_WPM_MIN && wpm <= IDEAL_WPM_MAX ? 'success' : 'warning'}
          />
          <MetricCard
            label="Long Pauses (3s+)"
            value={longPauses}
            hint={elapsed > 0 ? `${fmtTime(elapsed)} session time` : 'Start speaking'}
            icon={PauseCircle}
            tone={longPauses > 3 ? 'danger' : longPauses > 1 ? 'warning' : 'success'}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Live Transcript & WPM Pacing Chart */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="shadow-none">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Live Transcript</CardTitle>
                  <CardDescription>
                    Filler words are highlighted automatically as phrases finalize
                  </CardDescription>
                </div>
                <StatusBadge tone={listening ? 'accent' : 'neutral'}>
                  {transcript.length} segments
                </StatusBadge>
              </CardHeader>
              <CardContent>
                {transcript.length === 0 && !currentText ? (
                  <div className="rounded-lg border border-dashed border-border py-12 text-center space-y-2">
                    <Mic className="size-6 text-muted-foreground mx-auto" />
                    <p className="text-sm font-medium text-foreground">
                      No speech recorded yet
                    </p>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Start recording and answer a practice interview prompt aloud to see real-time WPM pacing and filler detection.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                    {transcript.map((seg, idx) => (
                      <div key={idx} className="flex items-start gap-2.5 text-sm">
                        <span className="text-[11px] font-mono text-muted-foreground shrink-0 mt-0.5 tabular-nums">
                          {fmtTime(seg.time)}
                        </span>
                        <p className="text-foreground leading-relaxed">
                          {renderHighlightedText(seg.text)}
                        </p>
                      </div>
                    ))}
                    {currentText && (
                      <div className="flex items-start gap-2.5 text-sm">
                        <span className="text-[11px] font-mono text-muted-foreground shrink-0 mt-0.5">
                          …
                        </span>
                        <p className="text-muted-foreground italic">{currentText}</p>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-none">
              <CardHeader>
                <CardTitle className="text-base">Speaking Pace Trend</CardTitle>
                <CardDescription>
                  Target zone: {IDEAL_WPM_MIN}–{IDEAL_WPM_MAX} words per minute
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Current Pace</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {wpm} WPM
                    </span>
                  </div>
                  <Progress value={Math.min(100, Math.round((wpm / 200) * 100))} className="h-1.5" />
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>0 WPM</span>
                    <span>Ideal 120–160</span>
                    <span>200+ WPM</span>
                  </div>
                </div>

                {wpmSeries.length >= 2 && (
                  <ChartContainer config={wpmChartConfig} className="h-44 w-full">
                    <AreaChart data={wpmSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} />
                      <YAxis domain={[0, 220]} tickLine={false} axisLine={false} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Area
                        type="monotone"
                        dataKey="wpm"
                        stroke="var(--color-wpm)"
                        fill="var(--color-wpm)"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right: Summary, Filler Breakdown, Sub-scores */}
          <div className="lg:col-span-5 space-y-4">
            {summaryTakeaway && (
              <Card className="shadow-none">
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <CheckCircle2 className="size-4 text-success" />
                    Delivery Summary
                  </CardTitle>
                  <CardDescription>
                    <Clock className="size-3 inline mr-1" />
                    {totalWords} words across {fmtTime(elapsed)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-2">
                    {[
                      ['Communication', scores.communication],
                      ['Pacing Consistency', scores.consistency],
                    ].map(([lbl, val]) => (
                      <div key={String(lbl)} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">{lbl}</span>
                          <span className="font-mono tabular-nums font-medium">{val}%</span>
                        </div>
                        <Progress value={Number(val)} className="h-1.5" />
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed pt-1 border-t border-border/60">
                    {summaryTakeaway}
                  </p>
                </CardContent>
              </Card>
            )}

            <Card className="shadow-none">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Filler Word Analysis</CardTitle>
                  <CardDescription>Most frequent hesitation markers</CardDescription>
                </div>
                <StatusBadge tone={fillerPct > 5 ? 'danger' : fillerPct > 2 ? 'warning' : 'success'}>
                  {fillerPct}% rate
                </StatusBadge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-md border border-border bg-muted/25 p-3 text-center">
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {fillerCount}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Total Fillers</p>
                  </div>
                  <div className="rounded-md border border-border bg-muted/25 p-3 text-center">
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {totalWords}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Total Words</p>
                  </div>
                </div>

                {topFillers.length > 0 ? (
                  <div className="space-y-2 pt-1">
                    {topFillers.map(([word, count]) => (
                      <div key={word} className="grid grid-cols-[90px_1fr_28px] items-center gap-2 text-xs">
                        <span className="font-mono text-foreground truncate">“{word}”</span>
                        <Progress
                          value={Math.round((count / Math.max(fillerCount, 1)) * 100)}
                          className="h-1.5"
                        />
                        <span className="text-right font-mono tabular-nums text-muted-foreground">
                          {count}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground text-center py-4">
                    No filler words detected yet.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
