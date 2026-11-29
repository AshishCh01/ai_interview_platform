import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Brain,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Eye,
  HeartHandshake,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Smile,
  Square,
  Video,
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
import { cn } from '@/lib/utils';

const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';

const EMOTIONS = [
  'neutral',
  'happy',
  'surprised',
  'sad',
  'fearful',
  'angry',
  'disgusted',
] as const;

type EmotionKey = (typeof EMOTIONS)[number];

interface TimelineSample {
  time: number;
  emotion: EmotionKey;
  confidence: number;
}

const PRESENCE_TIPS = [
  {
    icon: Eye,
    title: 'Steady Eye Contact',
    text: 'Keep your gaze near the webcam lens when answering behavioral or technical questions.',
  },
  {
    icon: Smile,
    title: 'Warm Openings',
    text: 'Brief natural smiles at the start and end of answers project confidence without feeling forced.',
  },
  {
    icon: Brain,
    title: 'Composed Neutral',
    text: 'Pause to breathe while thinking instead of frowning or tensing your brow on hard questions.',
  },
  {
    icon: HeartHandshake,
    title: 'Balanced Framing',
    text: 'Center your face at eye level in even lighting so facial landmarks track accurately.',
  },
];

const COACHING_VERDICT: Record<EmotionKey, string> = {
  happy: 'Warm and approachable presence — great balance of enthusiasm and composure.',
  neutral: 'Calm and composed baseline. Add occasional smiles on introductions and closing points.',
  surprised: 'Expressive demeanor; keep reactions measured during unexpected follow-up questions.',
  sad: 'Expression leaned serious or low-energy. Check lighting, posture, and upward eye level.',
  fearful: 'Signals of tension detected. Slow your breathing and pause before speaking.',
  angry: 'Brow tension detected — try relaxing your forehead and shoulders between questions.',
  disgusted: 'Minor facial strain detected; reset to a neutral expression between thoughts.',
};

function fmtTime(sec: number): string {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function EmotionDetection() {
  const [permissionState, setPermissionState] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');
  const [modelsState, setModelsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const [streaming, setStreaming] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [faceDetected, setFaceDetected] = useState(false);
  const [bars, setBars] = useState<Partial<Record<EmotionKey, number>>>({});
  const [dominant, setDominant] = useState<{ name: EmotionKey; conf: number }>({
    name: 'neutral',
    conf: 0,
  });
  const [timeline, setTimeline] = useState<TimelineSample[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const faceapiRef = useRef<typeof import('face-api.js') | null>(null);
  const startTimeRef = useRef<number>(0);
  const lastLogRef = useRef<number>(0);

  useEffect(() => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionState('unsupported');
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
            setPermissionState(status.state);
          }
          status.onchange = () => {
            if (
              status.state === 'granted' ||
              status.state === 'denied' ||
              status.state === 'prompt'
            ) {
              setPermissionState(status.state);
            }
          };
        })
        .catch(() => {
          // Permissions API for camera unsupported in some browsers
        });
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (detectTimerRef.current !== null) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current) {
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setStreaming(false);
    setFaceDetected(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const ensureModelsLoaded = async () => {
    if (faceapiRef.current && modelsState === 'ready') {
      return faceapiRef.current;
    }
    setModelsState('loading');
    setErrorMsg('');
    try {
      const fa = faceapiRef.current ?? (await import('face-api.js'));
      faceapiRef.current = fa;
      await Promise.all([
        fa.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        fa.nets.faceExpressionNet.loadFromUri(MODEL_URL),
      ]);
      setModelsState('ready');
      return fa;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to load browser face detection models. Check network access.';
      setModelsState('error');
      setErrorMsg(msg);
      return null;
    }
  };

  const beginDetectionLoop = (fa: typeof import('face-api.js')) => {
    const opts = new fa.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
    detectTimerRef.current = window.setInterval(async () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.videoWidth === 0) return;

      try {
        const detections = await fa
          .detectAllFaces(video, opts)
          .withFaceExpressions();

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (!detections.length) {
          setFaceDetected(false);
          setBars({});
          return;
        }

        setFaceDetected(true);
        const first = detections[0];
        const box = first.detection.box;
        ctx.strokeStyle = '#5AA0E0';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(box.x, box.y, box.width, box.height);

        const ex = first.expressions as unknown as Record<EmotionKey, number>;
        let best: EmotionKey = 'neutral';
        let bestConf = 0;
        for (const k of EMOTIONS) {
          const val = ex[k] ?? 0;
          if (val > bestConf) {
            bestConf = val;
            best = k;
          }
        }
        setDominant({ name: best, conf: bestConf });
        setBars({ ...ex });

        const elapsed = Math.round((Date.now() - startTimeRef.current) / 1000);
        if (elapsed - lastLogRef.current >= 2) {
          lastLogRef.current = elapsed;
          setTimeline((prev) => [
            ...prev.slice(-29),
            { time: elapsed, emotion: best, confidence: bestConf },
          ]);
        }
      } catch {
        // Ignore single transient frame decode failures
      }
    }, 500);
  };

  const handleStartCamera = async () => {
    setErrorMsg('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionState('unsupported');
      setErrorMsg('Camera access requires HTTPS or localhost in a modern browser.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' },
      });
      setPermissionState('granted');
    } catch (err) {
      stopCamera();
      const domErr = err as DOMException | undefined;
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setPermissionState('denied');
        setErrorMsg(
          'Camera permission was denied. Allow camera access in your browser address bar, then click Retry Camera.',
        );
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        setErrorMsg('No camera device was detected. Connect a webcam and try again.');
      } else if (domErr?.name === 'NotReadableError') {
        setErrorMsg('Camera is currently in use by another application. Close the other app and retry.');
      } else {
        setErrorMsg(domErr?.message || 'Unable to start camera stream.');
      }
      return;
    }

    const fa = await ensureModelsLoaded();
    if (!fa) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.onplaying = () => beginDetectionLoop(fa);
    }
    setStreaming(true);
    startTimeRef.current = Date.now();
    lastLogRef.current = 0;
    setElapsedSec(0);
    setTimeline([]);
    setBars({});
    clockTimerRef.current = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
  };

  const summary = useMemo(() => {
    if (timeline.length === 0) return null;
    const counts: Partial<Record<EmotionKey, number>> = {};
    let confTotal = 0;
    for (const s of timeline) {
      counts[s.emotion] = (counts[s.emotion] || 0) + 1;
      confTotal += s.confidence;
    }
    const sorted = Object.entries(counts).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
    const topEmotion = (sorted[0]?.[0] as EmotionKey) || 'neutral';
    const topPct = Math.round(((sorted[0]?.[1] ?? 0) / timeline.length) * 100);
    const composureCount = (counts.neutral || 0) + (counts.happy || 0);
    const composurePct = Math.round((composureCount / timeline.length) * 100);
    const avgConfidence = Math.round((confTotal / timeline.length) * 100);
    return {
      topEmotion,
      topPct,
      composurePct,
      avgConfidence,
      samples: timeline.length,
    };
  }, [timeline]);

  return (
    <AppShell pageTitle="Emotion Lab">
      <div className="space-y-6">
        <PageHeader
          title="Interview Expression & Composure Lab"
          description="Client-side facial expression feedback during mock answers. Models and video stay strictly inside your browser."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Emotion Lab' },
          ]}
          actions={
            <div className="flex items-center gap-2">
              <StatusBadge
                tone={
                  permissionState === 'granted'
                    ? 'success'
                    : permissionState === 'denied' || permissionState === 'unsupported'
                      ? 'danger'
                      : 'neutral'
                }
              >
                <ShieldCheck className="size-3" />
                {permissionState === 'granted'
                  ? 'Camera Granted'
                  : permissionState === 'denied'
                    ? 'Camera Blocked'
                    : permissionState === 'unsupported'
                      ? 'Unsupported'
                      : 'Permission Prompt'}
              </StatusBadge>
              <StatusBadge tone={modelsState === 'ready' ? 'accent' : 'neutral'}>
                {modelsState === 'ready'
                  ? 'Models Loaded'
                  : modelsState === 'loading'
                    ? 'Loading Models…'
                    : 'Models Lazy (On Demand)'}
              </StatusBadge>
            </div>
          }
        />

        {/* Permission & Error Callout */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-subtle px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">Camera / Model Unavailable</p>
                <p className="text-xs text-muted-foreground">{errorMsg}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={handleStartCamera}
              disabled={modelsState === 'loading' || permissionState === 'unsupported'}
            >
              <RotateCcw className="size-3.5" />
              Retry Camera
            </Button>
          </div>
        )}

        {/* Control Bar */}
        <Card className="shadow-none">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="size-9 rounded-md border border-border bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Video className="size-4" />
              </span>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">
                  {streaming
                    ? 'Live expression tracking active'
                    : 'Ready to start local camera session'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {modelsState === 'idle'
                    ? 'Clicking Start Camera lazy-loads face-api.js and expression weights before requesting webcam access.'
                    : modelsState === 'loading'
                      ? 'Downloading tiny face detector and expression weights…'
                      : 'No video frames leave your device.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {streaming && (
                <div className="flex items-center gap-2 text-xs font-mono text-foreground px-3 py-1.5 rounded-md border border-border bg-muted/40">
                  <span className="size-2 rounded-full bg-destructive animate-pulse" />
                  <span>{fmtTime(elapsedSec)}</span>
                  <span className="text-muted-foreground">· {timeline.length} samples</span>
                </div>
              )}

              {!streaming ? (
                <Button
                  onClick={handleStartCamera}
                  disabled={modelsState === 'loading' || permissionState === 'unsupported'}
                >
                  {modelsState === 'loading' ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Loading Models…
                    </>
                  ) : (
                    <>
                      <Camera className="size-4" />
                      Start Camera
                    </>
                  )}
                </Button>
              ) : (
                <Button variant="destructive" onClick={stopCamera}>
                  <Square className="size-4" />
                  Stop & View Summary
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Live Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricCard
            label="Dominant Expression"
            value={streaming || timeline.length > 0 ? dominant.name : '—'}
            hint={streaming ? (faceDetected ? 'Face tracked in frame' : 'Center face in frame') : 'Waiting for session'}
            icon={Smile}
            tone="accent"
            className="capitalize"
          />
          <MetricCard
            label="Detection Confidence"
            value={streaming ? `${Math.round(dominant.conf * 100)}%` : summary ? `${summary.avgConfidence}%` : '—'}
            hint={streaming ? 'Current frame score' : 'Session average'}
            icon={Activity}
            tone="success"
          />
          <MetricCard
            label="Session Composure"
            value={summary ? `${summary.composurePct}%` : '—'}
            hint={summary ? `${summary.samples} logged intervals` : 'Share of calm/positive frames'}
            icon={Clock}
            tone="default"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Webcam Frame + Tips */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="shadow-none overflow-hidden">
              <CardContent className="p-0">
                <div className="relative w-full bg-muted/40 aspect-[4/3]">
                  {!streaming && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 gap-3">
                      <div className="size-12 rounded-lg border border-border bg-card flex items-center justify-center text-muted-foreground">
                        {permissionState === 'denied' ? (
                          <CameraOff className="size-5 text-destructive" />
                        ) : (
                          <Camera className="size-5" />
                        )}
                      </div>
                      <div className="space-y-1 max-w-sm">
                        <p className="text-sm font-medium text-foreground">
                          {permissionState === 'denied'
                            ? 'Camera access blocked'
                            : 'Camera preview is paused'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {permissionState === 'denied'
                            ? 'Enable camera permissions in your browser site settings and click Retry Camera.'
                            : 'Click Start Camera to load face detection models and start analyzing live expressions.'}
                        </p>
                      </div>
                    </div>
                  )}

                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ display: streaming ? 'block' : 'none', transform: 'scaleX(-1)' }}
                  />
                  <canvas
                    ref={canvasRef}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    style={{ transform: 'scaleX(-1)' }}
                  />

                  {streaming && (
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
                      <StatusBadge tone="danger" className="bg-background/85 backdrop-blur-sm">
                        <span className="size-1.5 rounded-full bg-destructive animate-pulse" />
                        LIVE
                      </StatusBadge>
                      <StatusBadge tone="neutral" className="bg-background/85 backdrop-blur-sm tabular-nums">
                        {fmtTime(elapsedSec)}
                      </StatusBadge>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PRESENCE_TIPS.map((tip) => {
                const Icon = tip.icon;
                return (
                  <Card key={tip.title} className="shadow-none">
                    <CardContent className="p-3.5 flex items-start gap-2.5">
                      <span className="size-7 rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                        <Icon className="size-3.5" />
                      </span>
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-foreground">{tip.title}</p>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">{tip.text}</p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Right: Expression Levels, Summary, Timeline */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle className="text-base">Expression Breakdown</CardTitle>
                <CardDescription>Live confidence per detected expression</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {EMOTIONS.map((e) => {
                  const val = Math.round((bars[e] ?? 0) * 100);
                  const isTop = streaming && dominant.name === e;
                  return (
                    <div key={e} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span
                          className={cn(
                            'capitalize',
                            isTop ? 'font-semibold text-primary' : 'text-muted-foreground',
                          )}
                        >
                          {e}
                        </span>
                        <span className="font-mono tabular-nums text-foreground">{val}%</span>
                      </div>
                      <Progress value={val} className="h-1.5" />
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {summary && (
              <Card className="shadow-none">
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <CheckCircle2 className="size-4 text-success" />
                    Readable Session Summary
                  </CardTitle>
                  <CardDescription>
                    Aggregated across {summary.samples} logged checks ({fmtTime(elapsedSec)} total)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-md border border-border bg-muted/25 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Most Frequent</p>
                      <p className="text-sm font-semibold capitalize text-foreground mt-0.5">
                        {summary.topEmotion} ({summary.topPct}%)
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-muted/25 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Calm & Positive</p>
                      <p className="text-sm font-semibold tabular-nums text-foreground mt-0.5">
                        {summary.composurePct}% of frames
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {COACHING_VERDICT[summary.topEmotion]}
                  </p>
                </CardContent>
              </Card>
            )}

            <Card className="shadow-none">
              <CardHeader>
                <CardTitle className="text-base">Recent Timeline</CardTitle>
                <CardDescription>Dominant expression sampled every 2 seconds</CardDescription>
              </CardHeader>
              <CardContent>
                {timeline.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    Start camera tracking to record expression snapshots.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-border/60">
                    {[...timeline].reverse().map((sample, idx) => (
                      <div
                        key={`${sample.time}-${idx}`}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-muted-foreground w-11">
                            {fmtTime(sample.time)}
                          </span>
                          <span className="capitalize font-medium text-foreground">
                            {sample.emotion}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {Math.round(sample.confidence * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
