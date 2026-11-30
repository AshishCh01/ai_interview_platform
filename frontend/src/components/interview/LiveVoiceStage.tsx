import { useState } from 'react';
import { Mic, MicOff, PhoneOff, Send, Sparkles, Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { cn } from '@/lib/utils';
import type { LiveVoiceStatus } from '@/hooks/useGeminiLiveVoice';

interface LiveVoiceStageProps {
  status: LiveVoiceStatus;
  muted: boolean;
  micLevel: number;
  qNum: number;
  maxQ: number;
  sessionMode: 'questions' | 'timed';
  currentTopic: string;
  interviewerText: string;
  candidateText: string;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onSendText: (text: string) => void;
  onSwitchStandard: () => void;
  onEndSession: () => void;
}

const STATUS_META: Record<
  LiveVoiceStatus,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'; hint: string }
> = {
  idle: {
    label: 'Ready',
    tone: 'neutral',
    hint: 'Initializing Gemini Live voice session…',
  },
  connecting: {
    label: 'Connecting…',
    tone: 'accent',
    hint: 'Establishing bidirectional audio stream…',
  },
  listening: {
    label: 'Listening',
    tone: 'success',
    hint: 'Speak naturally — Gemini hears you in real time',
  },
  thinking: {
    label: 'Evaluating…',
    tone: 'accent',
    hint: 'Scoring your answer and preparing the next question…',
  },
  speaking: {
    label: 'Interviewer Speaking',
    tone: 'accent',
    hint: 'Speak anytime or click Interrupt to jump in',
  },
  interrupted: {
    label: 'Interrupted',
    tone: 'warning',
    hint: 'Listening for your response…',
  },
  muted: {
    label: 'Mic Muted',
    tone: 'neutral',
    hint: 'Unmute your microphone to continue speaking',
  },
  fallback: {
    label: 'Fallback',
    tone: 'warning',
    hint: 'Switching back to Standard Voice…',
  },
};

export function LiveVoiceStage({
  status,
  muted,
  micLevel,
  qNum,
  maxQ,
  sessionMode,
  currentTopic,
  interviewerText,
  candidateText,
  onToggleMute,
  onInterrupt,
  onSendText,
  onSwitchStandard,
  onEndSession,
}: LiveVoiceStageProps) {
  const [quickText, setQuickText] = useState('');
  const meta = STATUS_META[status] ?? STATUS_META.listening;

  const orbScale =
    status === 'speaking'
      ? 1.08
      : status === 'listening'
        ? 1 + Math.min(0.22, micLevel * 0.25)
        : status === 'thinking'
          ? 1.04
          : 1;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickText.trim();
    if (!cleaned) return;
    onSendText(cleaned);
    setQuickText('');
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100 px-5 py-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
          <span className="text-xs font-mono text-slate-300">
            {sessionMode === 'timed' ? `Q${qNum}` : `Q${qNum}/${maxQ}`}
          </span>
          {currentTopic && (
            <span className="text-xs text-slate-400 truncate max-w-[260px]">
              · {currentTopic}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <Sparkles className="size-3.5 text-sky-400" />
          <span>Real-Time Gemini Live</span>
        </div>
      </div>

      {/* Live Streaming Transcript / Subtitles */}
      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-3 min-h-[76px]">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/80">
            Interviewer
          </p>
          <p className="mt-1 text-sm leading-relaxed text-slate-100">
            {interviewerText || 'Connecting to interviewer…'}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80">
            You (Live)
          </p>
          <p className="mt-1 text-sm leading-relaxed text-slate-200">
            {candidateText || (muted ? 'Microphone is muted.' : meta.hint)}
          </p>
        </div>
      </div>

      {/* Center Voice Orb */}
      <div className="my-6 flex flex-col items-center justify-center">
        <div className="relative flex items-center justify-center h-32 w-32">
          {(status === 'speaking' || (status === 'listening' && micLevel > 0.06)) && (
            <span
              className={cn(
                'absolute inset-0 rounded-full animate-ping opacity-25',
                status === 'speaking' ? 'bg-sky-400' : 'bg-emerald-400',
              )}
            />
          )}
          <div
            style={{ transform: `scale(${orbScale.toFixed(3)})` }}
            className={cn(
              'relative h-24 w-24 rounded-full transition-transform duration-150 ease-out shadow-2xl',
              status === 'speaking' &&
                'bg-gradient-to-tr from-blue-600 via-sky-400 to-indigo-200 shadow-sky-500/40',
              status === 'listening' &&
                'bg-gradient-to-tr from-emerald-600 via-teal-400 to-sky-200 shadow-emerald-500/30',
              status === 'thinking' &&
                'bg-gradient-to-tr from-violet-600 via-indigo-400 to-sky-200 animate-pulse shadow-indigo-500/30',
              status === 'interrupted' &&
                'bg-gradient-to-tr from-amber-500 via-orange-400 to-yellow-200 shadow-amber-500/30',
              (status === 'muted' || status === 'connecting' || status === 'idle' || status === 'fallback') &&
                'bg-gradient-to-tr from-slate-700 via-slate-500 to-slate-300 opacity-75',
            )}
          />
        </div>
        <p className="mt-2 text-xs text-slate-400 text-center">{meta.hint}</p>
      </div>

      {/* Voice Control Dock */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5"
      >
        <input
          type="text"
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          placeholder="Or type a message in this live session…"
          className="flex-1 min-w-[160px] bg-transparent px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none"
        />

        {quickText.trim() && (
          <Button
            type="submit"
            size="icon"
            variant="secondary"
            className="h-8 w-8 rounded-full"
            title="Send text message"
          >
            <Send className="size-3.5" />
          </Button>
        )}

        <Button
          type="button"
          size="icon"
          variant={muted ? 'destructive' : 'secondary'}
          onClick={onToggleMute}
          className="h-9 w-9 rounded-full"
          title={muted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        </Button>

        {status === 'speaking' && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onInterrupt}
            className="h-9 rounded-full border-white/20 bg-white/10 text-slate-100 hover:bg-white/20"
            title="Interrupt interviewer"
          >
            <Square className="size-3.5 mr-1" />
            Interrupt
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onSwitchStandard}
          className="h-9 rounded-full text-xs text-slate-300 hover:text-white hover:bg-white/10"
        >
          Standard Mode
        </Button>

        <Button
          type="button"
          size="icon"
          variant="destructive"
          onClick={onEndSession}
          className="h-9 w-9 rounded-full"
          title="End interview session"
        >
          <PhoneOff className="size-4" />
        </Button>
      </form>
    </div>
  );
}
