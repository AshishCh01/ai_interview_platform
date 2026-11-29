import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  RotateCcw,
  Code2,
  Loader2,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ArrowUpRight,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, extractApiError } from '@/services/api';
import { StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { getWeakTopicPracticeTarget } from '@/lib/interviewCoaching';

interface RewriteResult {
  model_answer: string;
  key_takeaways: string[];
  structure_tip: string;
  source?: string;
}

interface RetryResult {
  previous_score: number;
  retry_score: number;
  score_delta: number;
  feedback: string;
  strengths: string[];
  improvements: string[];
  eval_source?: string;
}

interface AnswerCoachingActionsProps {
  sessionId: string;
  roundType?: string | null;
  question: string;
  userAnswer?: string | null;
  score: number;
  feedback?: string | null;
  topic?: string | null;
  difficulty?: string | null;
}

export function AnswerCoachingActions({
  sessionId,
  roundType,
  question,
  userAnswer,
  score,
  feedback,
  topic,
  difficulty,
}: AnswerCoachingActionsProps) {
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [rewriteData, setRewriteData] = useState<RewriteResult | null>(null);

  const [retryOpen, setRetryOpen] = useState(false);
  const [retryInput, setRetryInput] = useState('');
  const [retryLoading, setRetryLoading] = useState(false);
  const [retryResult, setRetryResult] = useState<RetryResult | null>(null);

  const practiceTarget = getWeakTopicPracticeTarget(topic, roundType);
  const isWeak = score < 75;

  const handleToggleRewrite = async () => {
    if (rewriteOpen) {
      setRewriteOpen(false);
      return;
    }
    setRewriteOpen(true);
    if (rewriteData || rewriteLoading) return;
    setRewriteLoading(true);
    try {
      const res = await authFetch(`/ai-interview/sessions/${encodeURIComponent(sessionId)}/rewrite-answer`, {
        method: 'POST',
        body: JSON.stringify({
          question,
          user_answer: userAnswer || '',
          topic: topic || undefined,
          difficulty: difficulty || undefined,
          feedback: feedback || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractApiError(data, 'Could not generate model answer.'));
      }
      setRewriteData(data as RewriteResult);
    } catch (err: any) {
      toast.error(err?.message || 'Could not generate model answer.');
      setRewriteOpen(false);
    } finally {
      setRewriteLoading(false);
    }
  };

  const handleSubmitRetry = async () => {
    const trimmed = retryInput.trim();
    if (trimmed.length < 3 || retryLoading) return;
    setRetryLoading(true);
    try {
      const res = await authFetch(`/ai-interview/sessions/${encodeURIComponent(sessionId)}/retry-question`, {
        method: 'POST',
        body: JSON.stringify({
          question,
          new_answer: trimmed,
          topic: topic || undefined,
          difficulty: difficulty || undefined,
          previous_score: score,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractApiError(data, 'Retry evaluation failed.'));
      }
      setRetryResult(data as RetryResult);
    } catch (err: any) {
      toast.error(err?.message || 'Could not evaluate retry attempt.');
    } finally {
      setRetryLoading(false);
    }
  };

  return (
    <div className="space-y-3 pt-2 border-t border-border/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={isWeak ? 'secondary' : 'outline'}
            size="xs"
            onClick={handleToggleRewrite}
            aria-expanded={rewriteOpen}
          >
            <Sparkles className="size-3.5 text-primary" />
            Model 95/100 Answer
            {rewriteOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setRetryOpen((v) => !v)}
            aria-expanded={retryOpen}
          >
            <RotateCcw className="size-3.5" />
            Retry This Question
          </Button>

          <Button asChild type="button" variant="outline" size="xs">
            <Link to={practiceTarget.to}>
              <Code2 className="size-3.5" />
              {practiceTarget.label}
            </Link>
          </Button>
        </div>

        {isWeak && (
          <StatusBadge tone="warning">Coaching Focus (&lt;75)</StatusBadge>
        )}
      </div>

      {/* Expandable Model 95/100 Answer */}
      {rewriteOpen && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 p-3.5 space-y-2.5 text-xs">
          {rewriteLoading ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin text-primary" />
              <span>Crafting grounded 95/100 model answer…</span>
            </div>
          ) : rewriteData ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" />
                  Model 95/100 Answer
                </span>
                <StatusBadge tone="neutral">
                  {rewriteData.source === 'gemini' ? 'Gemini AI' : 'Structured Guide'}
                </StatusBadge>
              </div>
              <p className="text-foreground/90 whitespace-pre-line leading-relaxed">
                {rewriteData.model_answer}
              </p>
              {rewriteData.structure_tip && (
                <div className="rounded border border-border bg-background/80 px-2.5 py-2 text-muted-foreground">
                  <span className="font-medium text-foreground">Structure tip: </span>
                  {rewriteData.structure_tip}
                </div>
              )}
              {rewriteData.key_takeaways?.length > 0 && (
                <ul className="space-y-1 text-muted-foreground list-disc list-inside">
                  {rewriteData.key_takeaways.map((kt, idx) => (
                    <li key={idx}>{kt}</li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Inline Retry Question Drill */}
      {retryOpen && (
        <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-2.5 text-xs">
          <p className="font-medium text-foreground">
            Retry Answer Drill <span className="text-muted-foreground font-normal">(does not overwrite original session score)</span>
          </p>
          <Textarea
            rows={3}
            value={retryInput}
            onChange={(e) => setRetryInput(e.target.value)}
            placeholder="Write an improved answer incorporating the feedback and model structure…"
            className="text-xs bg-background"
          />
          <div className="flex justify-end">
            <Button
              type="button"
              size="xs"
              disabled={retryLoading || retryInput.trim().length < 3}
              onClick={handleSubmitRetry}
            >
              {retryLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              {retryLoading ? 'Scoring retry…' : 'Evaluate Retry'}
            </Button>
          </div>

          {retryResult && (
            <div className="rounded-md border border-border bg-background p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="text-muted-foreground">Previous: {retryResult.previous_score}/100</span>
                  <span>→</span>
                  <span className="font-semibold text-foreground">Retry: {retryResult.retry_score}/100</span>
                </div>
                <StatusBadge
                  tone={
                    retryResult.score_delta > 0
                      ? 'success'
                      : retryResult.score_delta < 0
                        ? 'danger'
                        : 'neutral'
                  }
                  className="font-mono tabular-nums"
                >
                  {retryResult.score_delta > 0 ? `+${retryResult.score_delta}` : retryResult.score_delta} pts
                </StatusBadge>
              </div>
              <p className="text-muted-foreground leading-relaxed">{retryResult.feedback}</p>
              {(retryResult.strengths?.length > 0 || retryResult.improvements?.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {retryResult.strengths?.map((s, idx) => (
                    <StatusBadge key={`rs-${idx}`} tone="success">
                      <CheckCircle2 className="size-3" />
                      {s}
                    </StatusBadge>
                  ))}
                  {retryResult.improvements?.map((imp, idx) => (
                    <StatusBadge key={`ri-${idx}`} tone="warning">
                      <ArrowUpRight className="size-3" />
                      {imp}
                    </StatusBadge>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
