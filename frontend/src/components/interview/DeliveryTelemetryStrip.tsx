import { useState } from 'react';
import {
  Activity,
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  PauseCircle,
  Sparkles,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { cn } from '@/lib/utils';
import { IDEAL_WPM_MAX, IDEAL_WPM_MIN, LONG_PAUSE_MS } from '@/hooks/useSpeechDelivery';

interface DeliveryTelemetryStripProps {
  speechSupported: boolean;
  listening: boolean;
  wpm: number;
  fillerCount: number;
  longPauses: number;
  interimText: string;
  speechError: string;
  onToggleMic: () => void;
  camStreaming: boolean;
  camLoading: boolean;
  faceDetected: boolean;
  composureScore: number | null;
  dominantEmotion: string;
  camError: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onToggleCam: () => void;
}

export function DeliveryTelemetryStrip({
  speechSupported,
  listening,
  wpm,
  fillerCount,
  longPauses,
  interimText,
  speechError,
  onToggleMic,
  camStreaming,
  camLoading,
  faceDetected,
  composureScore,
  dominantEmotion,
  camError,
  videoRef,
  onToggleCam,
}: DeliveryTelemetryStripProps) {
  const [expanded, setExpanded] = useState(false);

  const avgPauseSecs = longPauses > 0 ? Number(((longPauses * (LONG_PAUSE_MS / 1000)) / Math.max(longPauses, 1)).toFixed(1)) : 0;
  const paceOk = wpm >= IDEAL_WPM_MIN && wpm <= IDEAL_WPM_MAX;
  const wpmTone = wpm === 0 ? 'neutral' : paceOk ? 'success' : 'warning';

  return (
    <div className="rounded-xl border border-border bg-card/85 px-3.5 py-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary transition-colors"
          >
            <Activity className="size-3.5 text-primary" />
            Live Delivery Telemetry
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <StatusBadge tone={wpmTone}>
              Pace: {wpm > 0 ? `${wpm} WPM` : listening ? 'Listening…' : 'Idle'}
            </StatusBadge>
            <StatusBadge tone={fillerCount > 3 ? 'warning' : 'neutral'}>
              Fillers: {fillerCount}
            </StatusBadge>
            <StatusBadge tone={longPauses > 2 ? 'warning' : 'neutral'}>
              Pauses: {longPauses}{avgPauseSecs > 0 ? ` (${avgPauseSecs}s)` : ''}
            </StatusBadge>
            <StatusBadge tone={composureScore !== null && composureScore >= 70 ? 'success' : 'neutral'}>
              {camStreaming
                ? composureScore !== null
                  ? `Composure: ${composureScore}% (${faceDetected ? dominantEmotion : 'scanning'})`
                  : faceDetected
                    ? `Presence: ${dominantEmotion}`
                    : 'Cam active'
                : 'Composure Cam: Off'}
            </StatusBadge>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {speechSupported && (
            <Button
              type="button"
              size="sm"
              variant={listening ? 'destructive' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={onToggleMic}
            >
              {listening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
              {listening ? 'Stop Mic' : 'Voice Telemetry'}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={camStreaming ? 'secondary' : 'outline'}
            className="h-7 px-2.5 text-xs"
            disabled={camLoading}
            onClick={onToggleCam}
          >
            {camStreaming ? <CameraOff className="size-3.5" /> : <Camera className="size-3.5" />}
            {camLoading ? 'Loading Cam…' : camStreaming ? 'Stop Cam' : 'Opt-in Cam'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-border/70 pt-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-muted-foreground">
          <div className="space-y-1 flex-1 min-w-0">
            <p className="flex items-center gap-1.5 text-foreground font-medium">
              <Sparkles className="size-3.5 text-primary" />
              Optional Delivery Coaching (never blocks text-only or audio-only turns)
            </p>
            <p>
              Target cadence: <span className="text-foreground font-medium">{IDEAL_WPM_MIN}–{IDEAL_WPM_MAX} WPM</span>. Voice capture transcribes into the answer box and logs WPM, filler words, and pauses when you submit.
            </p>
            {interimText && (
              <p className="italic text-primary truncate">
                Hearing: &ldquo;{interimText}&rdquo;
              </p>
            )}
            {(speechError || camError) && (
              <p className="text-warning flex items-center gap-1">
                <PauseCircle className="size-3.5 shrink-0" />
                <span>{speechError || camError}</span>
              </p>
            )}
          </div>

          <div
            className={cn(
              'shrink-0 rounded-lg border border-border overflow-hidden bg-muted/40 transition-all',
              camStreaming ? 'w-32 h-20 block' : 'hidden',
            )}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      )}

      {!expanded && (
        <video
          ref={camStreaming ? videoRef : undefined}
          muted
          playsInline
          autoPlay
          className="hidden"
        />
      )}
    </div>
  );
}
