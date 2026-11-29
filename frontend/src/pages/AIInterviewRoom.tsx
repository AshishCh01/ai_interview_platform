import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Volume2,
  VolumeX,
  Clock,
  Mic,
  MicOff,
  Send,
  BarChart2,
  RefreshCcw,
  Wifi,
  WifiOff,
  AlertCircle,
  Square,
  CheckCircle2,
  ArrowUpRight,
  Cpu,
  FileText,
  History,
  ArrowRight,
  Loader2,
  Briefcase,
  Download,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  authFetch,
  ensureFreshAccessToken,
  getAccessToken,
  getWsUrl,
} from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader, MetricCard, StatusBadge, ErrorState } from '@/components/shared';
import { AnswerCoachingActions } from '@/components/shared/AnswerCoachingActions';
import { downloadSessionExport } from '@/lib/interviewCoaching';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

const ROUND_TITLES: Record<string, string> = {
  hr: 'HR Interview',
  technical: 'Technical Interview',
  behavioral: 'Behavioral Interview',
  dsa: 'DSA Round',
  system_design: 'System Design Round',
  resume_grill: 'Resume & Project Deep-Dive',
};

const EXPERIENCE_LABELS: Record<string, string> = {
  student_intern: 'Student / Intern',
  fresher: 'Fresher / New Grad',
  mid: 'Mid-Level (1–3 Yrs)',
  senior: 'Senior',
};

const MAX_WS_RECONNECTS = 3;

interface TranscriptMessage {
  role: 'ai' | 'user' | 'feedback';
  content?: string;
  qNum?: number;
  topic?: string;
  difficulty?: string;
  streaming?: boolean;
  score?: number;
  feedback?: string;
  strengths?: string[];
  improvements?: string[];
}

interface SummaryAnswer {
  question: string;
  answer: string;
  score: number;
  feedback: string;
  strengths: string[];
  improvements: string[];
  topic?: string | null;
  difficulty?: string | null;
}

interface InterviewSummary {
  session_id: string;
  status: string;
  total_questions: number;
  avg_score: number;
  duration_secs: number;
  answers: SummaryAnswer[];
  difficulty_history: string[];
  action_history: string[];
  topics_covered: Record<string, number>;
  final_difficulty?: string;
}

function diffTone(d?: string | null): 'success' | 'warning' | 'danger' | 'neutral' {
  const val = (d || '').toLowerCase();
  if (val.includes('easy') || val.includes('beginner')) return 'success';
  if (val.includes('hard') || val.includes('advanced')) return 'danger';
  if (val.includes('medium') || val.includes('intermediate')) return 'warning';
  return 'neutral';
}

function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 70) return 'success';
  if (score >= 45) return 'warning';
  return 'danger';
}

function formatDuration(secs: number): string {
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function AIInterviewRoom() {
  const { roundType = 'technical' } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const initialMode = searchParams.get('mode') === 'timed' ? 'timed' : 'questions';
  const durationMins = Math.min(90, Math.max(5, parseInt(searchParams.get('duration') || '30', 10) || 30));
  const maxQ = Math.min(20, Math.max(1, parseInt(searchParams.get('questions') || '5', 10) || 5));
  const company = searchParams.get('company');
  const role = searchParams.get('role');
  const initialDifficulty = searchParams.get('difficulty');
  const initialExperienceLevel = searchParams.get('experience_level') || 'fresher';
  const useResumeParam = searchParams.get('use_resume') !== 'false';
  const resumeIdParam = searchParams.get('resume_id');
  const jobDescriptionParam =
    ((location.state as { jobDescription?: string } | null)?.jobDescription ||
      searchParams.get('job_description') ||
      '').trim();
  const customSkillsParam = (searchParams.get('custom_skills') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const customSkillsKey = customSkillsParam.join(',');
  const forceRest = searchParams.get('transport') === 'rest';
  const navigate = useNavigate();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionMode, setSessionMode] = useState<'questions' | 'timed'>(initialMode);
  const [sessionDurationMins, setSessionDurationMins] = useState<number>(durationMins);
  const [deadlineTs, setDeadlineTs] = useState<number | null>(null);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [qNum, setQNum] = useState(0);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [micError, setMicError] = useState('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [timer, setTimer] = useState(0);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [finished, setFinished] = useState(false);
  const [results, setResults] = useState<InterviewSummary | null>(null);
  const [exportingFmt, setExportingFmt] = useState<'pdf' | 'md' | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);

  // Agent state displayed in panel
  const [currentTopic, setCurrentTopic] = useState('');
  const [currentDifficulty, setCurrentDifficulty] = useState(initialDifficulty || 'medium');
  const [lastAction, setLastAction] = useState('start');
  const [agentNote, setAgentNote] = useState('Initializing session');
  const [streak, setStreak] = useState({ good: 0, weak: 0 });
  const [hasResume, setHasResume] = useState(false);
  const [hasJobDescription, setHasJobDescription] = useState(Boolean(jobDescriptionParam));
  const [resumeSource, setResumeSource] = useState<'resume' | 'custom_skills' | 'none'>('none');
  const [experienceLevel, setExperienceLevel] = useState(initialExperienceLevel);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'rest_fallback'>(
    forceRest ? 'rest_fallback' : 'connecting',
  );

  const chatRef = useRef<HTMLDivElement | null>(null);
  const recogRef = useRef<any>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const authRetriedRef = useRef(false);
  const startedRef = useRef(false);
  const finishedRef = useRef(false);
  const unmountedRef = useRef(false);
  const streamingRef = useRef(false);
  const qNumRef = useRef(0);

  useEffect(() => {
    finishedRef.current = finished;
  }, [finished]);

  useEffect(() => {
    qNumRef.current = qNum;
  }, [qNum]);

  useEffect(() => {
    unmountedRef.current = false;
    timerRef.current = setInterval(() => {
      setTimer((t) => t + 1);
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => {
      unmountedRef.current = true;
      if (timerRef.current) clearInterval(timerRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      recogRef.current?.stop();
      window.speechSynthesis?.cancel();
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, statusText, loading]);

  const speak = useCallback(
    (text: string) => {
      if (!ttsEnabled || !window.speechSynthesis || !text) return;
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 0.96;
      utt.pitch = 1;
      utt.onstart = () => setSpeaking(true);
      utt.onend = () => setSpeaking(false);
      utt.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utt);
    },
    [ttsEnabled],
  );

  const toggleMic = () => {
    setMicError('');
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setMicError('Voice dictation requires a browser with Web Speech API support (e.g. Chrome or Edge).');
      return;
    }
    const recog = new SR();
    recog.continuous = true;
    recog.interimResults = true;
    recog.lang = 'en-US';
    let finalText = input ? `${input.trimEnd()} ` : '';
    recog.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += `${e.results[i][0].transcript} `;
        else interim += e.results[i][0].transcript;
      }
      setInput(finalText + interim);
    };
    recog.onend = () => setListening(false);
    recog.onerror = (e: any) => {
      setListening(false);
      if (e.error !== 'no-speech') {
        setMicError(
          e.error === 'not-allowed'
            ? 'Microphone permission denied. Allow microphone access or type your answer below.'
            : `Microphone error: ${e.error}`,
        );
      }
    };
    recogRef.current = recog;
    try {
      recog.start();
      setListening(true);
    } catch {
      setMicError('Could not start microphone dictation.');
    }
  };

  const applySummary = useCallback((summary: InterviewSummary) => {
    setResults(summary);
    setFinished(true);
    setLoading(false);
    setStatusText('');
    if (timerRef.current) clearInterval(timerRef.current);
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const connectWebSocket = useCallback(
    (sid: string) => {
      if (forceRest || !sid || unmountedRef.current || finishedRef.current) return;

      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }

      setWsStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

      let ws: WebSocket;
      try {
        ws = new WebSocket(getWsUrl(`/ws/ai-interview/${sid}`));
      } catch {
        setWsStatus('rest_fallback');
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        const token = getAccessToken();
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = async (event) => {
        let ev: any;
        try {
          ev = JSON.parse(event.data);
        } catch {
          return;
        }

        if (ev.type === 'session_state') {
          reconnectAttemptsRef.current = 0;
          authRetriedRef.current = false;
          setWsStatus('connected');
          setErrorMsg('');

          if (ev.topic) setCurrentTopic(ev.topic);
          if (ev.difficulty) setCurrentDifficulty(ev.difficulty);
          if (ev.action) setLastAction(ev.action);
          if (ev.action_reason) setAgentNote(ev.action_reason);
          if (ev.streak) setStreak(ev.streak);
          if (ev.question_number) setQNum(ev.question_number);
          if (ev.mode === 'timed' || ev.mode === 'questions') setSessionMode(ev.mode);
          if (typeof ev.duration_mins === 'number') setSessionDurationMins(ev.duration_mins);
          if (typeof ev.deadline_ts === 'number') setDeadlineTs(ev.deadline_ts);
          if (ev.experience_level) setExperienceLevel(ev.experience_level);
          if (typeof ev.has_resume === 'boolean') setHasResume(ev.has_resume);
          if (typeof ev.has_job_description === 'boolean') setHasJobDescription(ev.has_job_description);
          if (ev.resume_source === 'resume' || ev.resume_source === 'custom_skills' || ev.resume_source === 'none') {
            setResumeSource(ev.resume_source);
          }

          if (ev.status === 'completed' && ev.summary) {
            applySummary(ev.summary);
            return;
          }

          if (Array.isArray(ev.messages) && ev.messages.length > 0) {
            let aiIdx = 0;
            const restored: TranscriptMessage[] = ev.messages.map((m: any) => {
              if (m.role === 'ai') {
                aiIdx += 1;
                return { ...m, qNum: aiIdx };
              }
              return m;
            });
            setMessages((prev) => (restored.length > prev.length ? restored : prev));
            setLoading(false);
            setStatusText('');
            streamingRef.current = false;
          }
          return;
        }

        if (ev.type === 'status') {
          setStatusText(ev.message || 'Thinking…');
          return;
        }

        if (ev.type === 'feedback') {
          setMessages((prev) => [
            ...prev,
            {
              role: 'feedback',
              score: ev.score,
              feedback: ev.feedback,
              strengths: ev.strengths || [],
              improvements: ev.improvements || [],
            },
          ]);
          return;
        }

        if (ev.type === 'decision') {
          if (ev.topic) setCurrentTopic(ev.topic);
          if (ev.difficulty) setCurrentDifficulty(ev.difficulty);
          if (ev.action) setLastAction(ev.action);
          if (ev.action_reason) setAgentNote(ev.action_reason);
          if (ev.streak) setStreak(ev.streak);
          return;
        }

        if (ev.type === 'token') {
          const chunk = ev.token || '';
          if (!chunk) return;
          setStatusText('');
          setMessages((prev) => {
            if (streamingRef.current && prev.length > 0 && prev[prev.length - 1].streaming) {
              const updated = [...prev];
              const last = updated[updated.length - 1];
              updated[updated.length - 1] = { ...last, content: (last.content || '') + chunk };
              return updated;
            }
            streamingRef.current = true;
            return [
              ...prev,
              {
                role: 'ai',
                content: chunk,
                qNum: qNumRef.current + 1,
                streaming: true,
              },
            ];
          });
          return;
        }

        if (ev.type === 'question_done') {
          setLoading(false);
          setStatusText('');
          streamingRef.current = false;

          if (ev.topic) setCurrentTopic(ev.topic);
          if (ev.difficulty) setCurrentDifficulty(ev.difficulty);
          if (ev.action) setLastAction(ev.action);
          if (ev.action_reason) setAgentNote(ev.action_reason);
          if (ev.streak) setStreak(ev.streak);

          if (ev.should_end) {
            if (ev.summary) {
              applySummary(ev.summary);
            } else {
              const endRes = await authFetch('/ai-interview/end', {
                method: 'POST',
                body: JSON.stringify({ session_id: sid }),
              });
              if (endRes.ok) applySummary(await endRes.json());
            }
            return;
          }

          const nextNum = ev.question_number || qNumRef.current + 1;
          setQNum(nextNum);
          setMessages((prev) => {
            if (prev.length > 0 && prev[prev.length - 1].streaming) {
              const updated = [...prev];
              updated[updated.length - 1] = {
                role: 'ai',
                content: ev.question,
                qNum: nextNum,
                topic: ev.topic,
                difficulty: ev.difficulty,
                streaming: false,
              };
              return updated;
            }
            return [
              ...prev,
              {
                role: 'ai',
                content: ev.question,
                qNum: nextNum,
                topic: ev.topic,
                difficulty: ev.difficulty,
              },
            ];
          });
          speak(ev.question);
          return;
        }

        if (ev.type === 'error') {
          if (ev.code === 'unauthorized' && !authRetriedRef.current) {
            authRetriedRef.current = true;
            const fresh = await ensureFreshAccessToken();
            if (fresh) {
              connectWebSocket(sid);
              return;
            }
          }
          setErrorMsg(ev.message || 'WebSocket error occurred.');
          setLoading(false);
          setStatusText('');
          streamingRef.current = false;
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect / fallback cleanly
      };

      ws.onclose = () => {
        if (unmountedRef.current || finishedRef.current) return;
        if (reconnectAttemptsRef.current < MAX_WS_RECONNECTS) {
          const attempt = reconnectAttemptsRef.current + 1;
          reconnectAttemptsRef.current = attempt;
          setWsStatus('reconnecting');
          reconnectTimerRef.current = setTimeout(() => {
            connectWebSocket(sid);
          }, attempt * 1500);
        } else {
          setWsStatus('rest_fallback');
        }
      };
    },
    [applySummary, forceRest, speak],
  );

  const startSession = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setStatusText('Starting adaptive interview…');
    try {
      const res = await authFetch('/ai-interview/start', {
        method: 'POST',
        body: JSON.stringify({
          round_type: roundType,
          target_company: company,
          target_role: role,
          difficulty: initialDifficulty,
          max_questions: initialMode === 'timed' ? 20 : maxQ,
          mode: initialMode,
          ...(initialMode === 'timed' ? { duration_mins: durationMins } : {}),
          use_resume: useResumeParam,
          ...(resumeIdParam ? { resume_id: resumeIdParam } : {}),
          experience_level: initialExperienceLevel,
          ...(customSkillsParam.length > 0 ? { custom_skills: customSkillsParam } : {}),
          ...(jobDescriptionParam ? { job_description: jobDescriptionParam } : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Failed to start interview (${res.status})`);
      }
      const data = await res.json();
      setSessionId(data.session_id);
      setQNum(data.question_number || 1);
      setSessionMode(data.mode === 'timed' ? 'timed' : 'questions');
      if (typeof data.duration_mins === 'number') setSessionDurationMins(data.duration_mins);
      if (typeof data.deadline_ts === 'number') {
        setDeadlineTs(data.deadline_ts);
      } else if (initialMode === 'timed') {
        setDeadlineTs(Math.floor(Date.now() / 1000) + durationMins * 60);
      }
      setCurrentTopic(data.topic || '');
      setCurrentDifficulty(data.difficulty || initialDifficulty || 'medium');
      setLastAction(data.action || 'start');
      setAgentNote(data.action_reason || 'Opening question');
      setStreak(data.streak || { good: 0, weak: 0 });
      setHasResume(Boolean(data.has_resume));
      if (typeof data.has_job_description === 'boolean') setHasJobDescription(data.has_job_description);
      setResumeSource(
        data.resume_source === 'resume' || data.resume_source === 'custom_skills'
          ? data.resume_source
          : data.has_resume
            ? 'resume'
            : 'none',
      );
      if (data.experience_level) setExperienceLevel(data.experience_level);
      setMessages([
        {
          role: 'ai',
          content: data.question,
          qNum: 1,
          topic: data.topic,
          difficulty: data.difficulty,
        },
      ]);
      setLoading(false);
      setStatusText('');
      speak(data.question);
      if (!forceRest) {
        connectWebSocket(data.session_id);
      } else {
        setWsStatus('rest_fallback');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not start interview.');
      setLoading(false);
      setStatusText('');
    }
  }, [
    roundType,
    company,
    role,
    initialDifficulty,
    maxQ,
    initialMode,
    durationMins,
    useResumeParam,
    resumeIdParam,
    initialExperienceLevel,
    customSkillsKey,
    jobDescriptionParam,
    speak,
    forceRest,
    connectWebSocket,
  ]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    startSession();
  }, [startSession]);

  const submitViaRest = async (answerText: string) => {
    setStatusText('Evaluating answer via REST…');
    try {
      const res = await authFetch('/ai-interview/respond', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, answer: answerText }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Failed to submit answer (${res.status})`);
      }
      const data = await res.json();

      setMessages((prev) => [
        ...prev,
        {
          role: 'feedback',
          score: data.score,
          feedback: data.feedback,
          strengths: data.strengths || [],
          improvements: data.improvements || [],
        },
      ]);

      if (data.topic) setCurrentTopic(data.topic);
      if (data.difficulty) setCurrentDifficulty(data.difficulty);
      if (data.action) setLastAction(data.action);
      if (data.action_reason) setAgentNote(data.action_reason);
      if (data.streak) setStreak(data.streak);

      if (data.should_end) {
        if (data.summary) {
          applySummary(data.summary);
        } else {
          const endRes = await authFetch('/ai-interview/end', {
            method: 'POST',
            body: JSON.stringify({ session_id: sessionId }),
          });
          if (endRes.ok) applySummary(await endRes.json());
        }
      } else {
        const nextNum = data.question_number || qNum + 1;
        setQNum(nextNum);
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            content: data.next_question,
            qNum: nextNum,
            topic: data.topic,
            difficulty: data.difficulty,
          },
        ]);
        speak(data.next_question);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit answer.');
    } finally {
      setLoading(false);
      setStatusText('');
    }
  };

  const submitAnswer = async () => {
    if (!input.trim() || loading || !sessionId) return;
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
    }
    window.speechSynthesis?.cancel();

    const answerText = input.trim();
    setErrorMsg('');
    setMessages((prev) => [...prev, { role: 'user', content: answerText }]);
    setInput('');
    setLoading(true);
    streamingRef.current = false;

    const ws = wsRef.current;
    if (!forceRest && ws && ws.readyState === WebSocket.OPEN) {
      try {
        setStatusText('Evaluating answer…');
        ws.send(JSON.stringify({ type: 'answer', answer: answerText }));
        return;
      } catch {
        setWsStatus('rest_fallback');
      }
    }

    await submitViaRest(answerText);
  };

  const endEarly = async () => {
    if (!sessionId || loading) return;
    window.speechSynthesis?.cancel();
    setLoading(true);
    setStatusText('Finalizing session summary…');
    const ws = wsRef.current;
    if (!forceRest && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'end' }));
        return;
      } catch {
        // fall through to REST
      }
    }
    try {
      const endRes = await authFetch('/ai-interview/end', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId }),
      });
      if (!endRes.ok) throw new Error(`Could not end interview (${endRes.status})`);
      applySummary(await endRes.json());
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not finalize interview.');
      setLoading(false);
      setStatusText('');
    }
  };

  const roundTitle = ROUND_TITLES[roundType] || 'AI Interview';
  const sessionHeading = company ? `${company} · ${roundTitle}` : roundTitle;

  // ── End-of-Interview Summary Report (Yoodli-inspired) ──
  if (finished && results) {
    const diffPath = results.difficulty_history || [];
    const topicsCovered = results.topics_covered || {};

    const handleExport = async (fmt: 'pdf' | 'md') => {
      if (exportingFmt) return;
      setExportingFmt(fmt);
      try {
        await downloadSessionExport(results.session_id, fmt);
        toast.success(`Exported interview packet (${fmt.toUpperCase()})`);
      } catch (err: any) {
        toast.error(err?.message || `Could not export ${fmt.toUpperCase()}.`);
      } finally {
        setExportingFmt(null);
      }
    };

    return (
      <AppShell pageTitle="Interview Summary">
        <div className="space-y-6">
          <PageHeader
            breadcrumbs={[
              { label: 'Workspace', to: '/dashboard' },
              { label: 'AI Interview', to: '/ai-interview' },
              { label: 'Summary' },
            ]}
            title="Interview Complete"
            description={`${sessionHeading}${role ? ` · ${role}` : ''} · ${results.total_questions} evaluated ${results.total_questions === 1 ? 'answer' : 'answers'} · ${formatDuration(results.duration_secs || timer)}`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFmt !== null}
                  onClick={() => handleExport('md')}
                >
                  {exportingFmt === 'md' ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  Download Markdown
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingFmt !== null}
                  onClick={() => handleExport('pdf')}
                >
                  {exportingFmt === 'pdf' ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <FileText className="size-3.5" />
                  )}
                  Export PDF
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to="/interview-history">
                    <History className="size-3.5" />
                    History
                  </Link>
                </Button>
                <Button size="sm" onClick={() => navigate('/ai-interview')}>
                  <RefreshCcw className="size-3.5" />
                  New Interview
                </Button>
              </div>
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <MetricCard
              label="Overall Score"
              value={`${results.avg_score}/100`}
              tone={scoreTone(results.avg_score)}
              hint="Average across evaluated turns"
            />
            <MetricCard
              label="Final Difficulty"
              value={
                results.final_difficulty
                  ? results.final_difficulty.charAt(0).toUpperCase() + results.final_difficulty.slice(1)
                  : currentDifficulty
              }
              hint="Adjusted dynamically by agent"
            />
            <MetricCard
              label="Duration"
              value={formatDuration(results.duration_secs || timer)}
              hint={`${results.total_questions} questions answered`}
            />
          </div>

          {(diffPath.length > 0 || Object.keys(topicsCovered).length > 0) && (
            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium">Adaptive Difficulty Path &amp; Topics</CardTitle>
                <CardDescription className="text-xs">
                  How the agent adjusted difficulty across your session
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {diffPath.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {diffPath.map((d, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <StatusBadge tone={diffTone(d)}>
                          Q{idx + 1}: {d}
                        </StatusBadge>
                        {idx < diffPath.length - 1 && (
                          <ArrowRight className="size-3.5 text-muted-foreground" />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {Object.keys(topicsCovered).length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-border/60">
                    {Object.entries(topicsCovered).map(([topicName, count]) => (
                      <StatusBadge key={topicName} tone="neutral">
                        {topicName} ({count})
                      </StatusBadge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Answer-by-Answer Feedback
            </h2>
            {results.answers.length === 0 ? (
              <Card className="shadow-none">
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  This session ended before any answers were submitted.
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {results.answers.map((a, idx) => (
                  <Card
                    key={idx}
                    className={cn(
                      'shadow-none',
                      a.score < 75 && 'border-warning/40',
                    )}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span className="font-mono">Q{idx + 1}</span>
                            {a.topic && <StatusBadge tone="neutral">{a.topic}</StatusBadge>}
                            {a.difficulty && <StatusBadge tone={diffTone(a.difficulty)}>{a.difficulty}</StatusBadge>}
                          </div>
                          <CardTitle className="text-sm font-medium leading-snug pt-1">
                            {a.question}
                          </CardTitle>
                        </div>
                        <StatusBadge tone={scoreTone(a.score)} className="font-mono tabular-nums shrink-0">
                          {a.score}/100
                        </StatusBadge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      {a.answer && (
                        <div className="rounded-md bg-muted/50 border border-border px-3 py-2 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">Your answer: </span>
                          {a.answer}
                        </div>
                      )}
                      <p className="text-muted-foreground leading-relaxed">{a.feedback}</p>
                      {(a.strengths?.length > 0 || a.improvements?.length > 0) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
                          {a.strengths?.length > 0 && (
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-success">Strengths</p>
                              <ul className="space-y-1 text-xs text-muted-foreground">
                                {a.strengths.map((s, j) => (
                                  <li key={j} className="flex items-start gap-1.5">
                                    <CheckCircle2 className="size-3.5 text-success shrink-0 mt-0.5" />
                                    <span>{s}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {a.improvements?.length > 0 && (
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-warning">Improvements</p>
                              <ul className="space-y-1 text-xs text-muted-foreground">
                                {a.improvements.map((s, j) => (
                                  <li key={j} className="flex items-start gap-1.5">
                                    <ArrowUpRight className="size-3.5 text-warning shrink-0 mt-0.5" />
                                    <span>{s}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                      <AnswerCoachingActions
                        sessionId={results.session_id}
                        roundType={roundType}
                        question={a.question}
                        userAnswer={a.answer}
                        score={a.score}
                        feedback={a.feedback}
                        topic={a.topic}
                        difficulty={a.difficulty}
                      />
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate('/dashboard')}>
              <BarChart2 className="size-4" />
              Back to Dashboard
            </Button>
            <Button variant="outline" onClick={() => navigate('/ai-interview')}>
              <RefreshCcw className="size-4" />
              Start Another Session
            </Button>
          </div>
        </div>
      </AppShell>
    );
  }

  // ── Live Interview Room (Yoodli-inspired) ──
  const totalTimedSecs = sessionDurationMins * 60;
  const remainingSecs =
    sessionMode === 'timed' && deadlineTs !== null
      ? Math.max(0, Math.round(deadlineTs - nowSec))
      : null;
  const progressPct =
    sessionMode === 'timed' && remainingSecs !== null && totalTimedSecs > 0
      ? Math.min(100, Math.round(((totalTimedSecs - remainingSecs) / totalTimedSecs) * 100))
      : Math.min(100, Math.round((qNum / maxQ) * 100));

  return (
    <AppShell pageTitle={sessionHeading}>
      <div className="flex flex-col gap-4 min-h-[calc(100vh-7.5rem)]">
        {/* Session Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate">
              {sessionHeading}
            </h1>
            {role && <StatusBadge tone="neutral">{role}</StatusBadge>}
            <StatusBadge tone="accent" className="font-mono tabular-nums">
              {sessionMode === 'timed' ? `Q${qNum} · ${sessionDurationMins}m Timed` : `Q${qNum}/${maxQ}`}
            </StatusBadge>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge
              tone={wsStatus === 'connected' ? 'success' : wsStatus === 'rest_fallback' ? 'warning' : 'neutral'}
            >
              {wsStatus === 'connected' ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
              {wsStatus === 'connected'
                ? 'Live WebSocket'
                : wsStatus === 'reconnecting'
                  ? 'Reconnecting…'
                  : wsStatus === 'rest_fallback'
                    ? 'REST Fallback'
                    : 'Connecting…'}
            </StatusBadge>

            <Button
              variant={ttsEnabled ? 'secondary' : 'outline'}
              size="xs"
              onClick={() => {
                if (ttsEnabled) window.speechSynthesis?.cancel();
                setTtsEnabled((v) => !v);
              }}
            >
              {ttsEnabled ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
              {ttsEnabled ? 'Voice On' : 'Voice Off'}
            </Button>

            <div
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-mono tabular-nums',
                sessionMode === 'timed' && remainingSecs !== null && remainingSecs <= 120
                  ? 'border-destructive/40 bg-destructive-subtle text-destructive'
                  : 'border-border bg-card text-foreground',
              )}
              title={sessionMode === 'timed' ? 'Time remaining' : 'Elapsed time'}
            >
              <Clock className="size-3.5 text-muted-foreground" />
              {sessionMode === 'timed' && remainingSecs !== null
                ? `${formatDuration(remainingSecs)} left`
                : formatDuration(timer)}
            </div>

            {sessionId && (
              <Button variant="destructive" size="xs" onClick={endEarly} disabled={loading}>
                <Square className="size-3" />
                End Session
              </Button>
            )}
          </div>
        </div>

        <Progress value={progressPct} aria-label="Interview question progress" className="h-1.5" />

        {errorMsg && (
          <ErrorState
            title="Session notice"
            message={errorMsg}
            onRetry={!sessionId ? startSession : undefined}
          />
        )}

        {/* Two-column Interview Workspace */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Transcript + Composer */}
          <div className="lg:col-span-8 flex flex-col rounded-xl border border-border bg-card overflow-hidden">
            <div
              ref={chatRef}
              className="flex-1 min-h-[380px] max-h-[58vh] overflow-y-auto p-4 sm:p-5 space-y-4"
            >
              {messages.map((m, i) => {
                if (m.role === 'ai') {
                  return (
                    <div key={i} className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">Interviewer</span>
                        <span>·</span>
                        <span className="font-mono">Q{m.qNum}</span>
                        {m.topic && (
                          <>
                            <span>·</span>
                            <span>{m.topic}</span>
                          </>
                        )}
                        {m.streaming && (
                          <StatusBadge tone="accent" className="py-0">
                            Streaming
                          </StatusBadge>
                        )}
                      </div>
                      <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-foreground whitespace-pre-wrap">
                        {m.content}
                        {speaking && !m.streaming && i === messages.length - 1 && (
                          <div className="voice-wave mt-2" aria-label="Reading question aloud">
                            <span />
                            <span />
                            <span />
                            <span />
                            <span />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                if (m.role === 'user') {
                  return (
                    <div key={i} className="space-y-1.5 flex flex-col items-end">
                      <span className="text-xs font-medium text-primary">Your Answer</span>
                      <div className="rounded-lg border border-primary/25 bg-primary/5 px-4 py-3 text-sm leading-relaxed text-foreground max-w-[90%] whitespace-pre-wrap">
                        {m.content}
                      </div>
                    </div>
                  );
                }

                if (m.role === 'feedback') {
                  const sc = m.score ?? 0;
                  return (
                    <div
                      key={i}
                      className="rounded-lg border border-border bg-background p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Turn Evaluation
                        </span>
                        <StatusBadge tone={scoreTone(sc)} className="font-mono tabular-nums">
                          {sc}/100
                        </StatusBadge>
                      </div>
                      <p className="text-sm text-foreground/90 leading-relaxed">{m.feedback}</p>
                      {(m.strengths?.length || m.improvements?.length) ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {m.strengths?.map((s, j) => (
                            <StatusBadge key={`s-${j}`} tone="success">
                              <CheckCircle2 className="size-3" />
                              {s}
                            </StatusBadge>
                          ))}
                          {m.improvements?.map((s, j) => (
                            <StatusBadge key={`i-${j}`} tone="warning">
                              <ArrowUpRight className="size-3" />
                              {s}
                            </StatusBadge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                }

                return null;
              })}

              {loading && !streamingRef.current && (
                <div className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  <span>{statusText || 'Thinking…'}</span>
                </div>
              )}
            </div>

            {/* Answer Composer */}
            <div className="border-t border-border bg-background/60 p-4 space-y-2.5">
              {micError && (
                <div className="flex items-center gap-2 text-xs text-destructive">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{micError}</span>
                </div>
              )}

              <div className="flex items-end gap-2">
                <Button
                  type="button"
                  variant={listening ? 'destructive' : 'outline'}
                  size="icon"
                  onClick={toggleMic}
                  aria-label={listening ? 'Stop voice recording' : 'Start voice dictation'}
                  title={listening ? 'Stop recording' : 'Voice input'}
                  className="shrink-0"
                >
                  {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                </Button>

                <Textarea
                  id="interview-answer"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      submitAnswer();
                    }
                  }}
                  placeholder={
                    listening
                      ? 'Listening… speak your answer or click mic to stop'
                      : 'Write your answer (Enter to send, Shift+Enter for new line)…'
                  }
                  rows={3}
                  className="min-h-[72px] resize-none"
                />

                <Button
                  type="button"
                  onClick={submitAnswer}
                  disabled={!input.trim() || loading || !sessionId}
                  className="shrink-0"
                >
                  <Send className="size-4" />
                  <span className="hidden sm:inline">Send</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Visible Agent State Panel */}
          <aside className="lg:col-span-4 space-y-4">
            <Card className="shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Cpu className="size-4 text-primary" />
                  Agent State
                </CardTitle>
                <CardDescription className="text-xs">
                  Live LangGraph interviewer telemetry
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Current Topic</span>
                  <span className="font-medium text-foreground text-right truncate max-w-[170px]">
                    {currentTopic || 'General'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Difficulty</span>
                  <StatusBadge tone={diffTone(currentDifficulty)}>{currentDifficulty}</StatusBadge>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Last Transition</span>
                  <span className="font-mono text-foreground">{lastAction}</span>
                </div>

                <Separator />

                <div className="space-y-1">
                  <span className="text-muted-foreground">Agent Decision Note</span>
                  <p className="text-foreground/90 leading-relaxed rounded-md bg-muted/50 border border-border px-2.5 py-2">
                    {agentNote || 'Awaiting candidate response.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-md border border-border px-2.5 py-2">
                    <p className="text-[11px] text-muted-foreground">Strong Streak</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-success">
                      {streak.good}
                    </p>
                  </div>
                  <div className="rounded-md border border-border px-2.5 py-2">
                    <p className="text-[11px] text-muted-foreground">Support Needed</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-warning">
                      {streak.weak}
                    </p>
                  </div>
                </div>

                <Separator />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Experience Level</span>
                  <StatusBadge tone="neutral">
                    {EXPERIENCE_LABELS[experienceLevel] || experienceLevel}
                  </StatusBadge>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground inline-flex items-center gap-1.5">
                    <FileText className="size-3.5" />
                    Resume Context
                  </span>
                  <StatusBadge
                    tone={
                      resumeSource === 'resume'
                        ? 'success'
                        : resumeSource === 'custom_skills'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {resumeSource === 'resume'
                      ? 'Attached'
                      : resumeSource === 'custom_skills'
                        ? 'Quick Profile'
                        : hasResume
                          ? 'Attached'
                          : 'Standard'}
                  </StatusBadge>
                </div>

                {hasJobDescription && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground inline-flex items-center gap-1.5">
                      <Briefcase className="size-3.5" />
                      Target JD
                    </span>
                    <StatusBadge tone="accent">Attached</StatusBadge>
                  </div>
                )}

                {wsStatus === 'rest_fallback' && sessionId && !forceRest && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="w-full"
                    onClick={() => {
                      reconnectAttemptsRef.current = 0;
                      connectWebSocket(sessionId);
                    }}
                  >
                    <RefreshCcw className="size-3" />
                    Reconnect WebSocket
                  </Button>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
