import { useState, useRef, useEffect, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
  authFetch,
  ensureFreshAccessToken,
  getAccessToken,
  getWsUrl,
} from '../services/api';
import Navbar from '../components/Navbar';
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
} from 'lucide-react';

const ROUND_META = {
  hr:            { icon: '🤝', title: 'HR Interview',         accent: '#a855f7' },
  technical:     { icon: '⚙️', title: 'Technical Interview',  accent: '#3b82f6' },
  behavioral:    { icon: '🧠', title: 'Behavioral Interview', accent: '#ec4899' },
  dsa:           { icon: '📊', title: 'DSA Round',            accent: '#f59e0b' },
  system_design: { icon: '🏗️', title: 'System Design Round',  accent: '#06b6d4' },
};

const DIFF_COLORS = {
  easy:                    { bg: 'rgba(16,185,129,0.15)', color: '#10b981', label: 'Easy' },
  medium:                  { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b', label: 'Medium' },
  hard:                    { bg: 'rgba(239,68,68,0.15)',  color: '#ef4444', label: 'Hard' },
  Easy:                    { bg: 'rgba(16,185,129,0.15)', color: '#10b981', label: 'Easy' },
  Intermediate:            { bg: 'rgba(245,158,11,0.15)', color: '#f59e0b', label: 'Medium' },
  'Intermediate-Hard':     { bg: 'rgba(249,115,22,0.15)', color: '#f97316', label: 'Hard' },
  Hard:                    { bg: 'rgba(239,68,68,0.15)',  color: '#ef4444', label: 'Hard' },
  'Very Hard':             { bg: 'rgba(168,85,247,0.15)', color: '#a855f7', label: 'Hard' },
  'Beginner-Intermediate': { bg: 'rgba(34,197,94,0.15)',  color: '#22c55e', label: 'Easy' },
};

const COMPANY_CONTEXT = {
  Google:    '🔍 Algorithm depth + distributed systems',
  Amazon:    '📦 Leadership Principles + scalable backend',
  Microsoft: '🪟 System design + growth mindset',
  Netflix:   '🎬 Production reliability + autonomous decisions',
  Meta:      '👥 Product thinking + speed of execution',
  Apple:     '🍎 Quality craft + privacy engineering',
  TCS:       '💼 CS fundamentals + client communication',
  Infosys:   '🏢 Breadth of tech + collaborative problem-solving',
  Adobe:     '🎨 Creative engineering + performance',
  Flipkart:  '🛒 E-commerce scale + data-driven delivery',
};

const MAX_WS_RECONNECTS = 3;

export default function AIInterviewRoom() {
  const { roundType } = useParams();
  const [searchParams] = useSearchParams();
  const maxQ = Math.max(1, parseInt(searchParams.get('questions') || '5', 10) || 5);
  const company = searchParams.get('company');
  const role = searchParams.get('role');
  const initialDifficulty = searchParams.get('difficulty');
  const nav = useNavigate();

  const [sessionId, setSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [qNum, setQNum] = useState(0);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [timer, setTimer] = useState(0);
  const [finished, setFinished] = useState(false);
  const [results, setResults] = useState(null);
  const [ttsEnabled, setTtsEnabled] = useState(true);

  // Agent state displayed in UI
  const [currentTopic, setCurrentTopic] = useState('');
  const [currentDifficulty, setCurrentDifficulty] = useState(initialDifficulty || 'medium');
  const [agentNote, setAgentNote] = useState('');
  const [streak, setStreak] = useState({ good: 0, weak: 0 });
  const [hasResume, setHasResume] = useState(false);
  const [wsStatus, setWsStatus] = useState('connecting'); // connecting | connected | reconnecting | rest_fallback

  const chatRef = useRef(null);
  const recogRef = useRef(null);
  const timerRef = useRef(null);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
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
    timerRef.current = setInterval(() => setTimer(t => t + 1), 1000);
    return () => {
      unmountedRef.current = true;
      clearInterval(timerRef.current);
      clearTimeout(reconnectTimerRef.current);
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

  const speak = useCallback((text) => {
    if (!ttsEnabled || !window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = 0.95;
    utt.pitch = 1;
    utt.onstart = () => setSpeaking(true);
    utt.onend = () => setSpeaking(false);
    utt.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utt);
  }, [ttsEnabled]);

  const toggleMic = () => {
    if (listening) { recogRef.current?.stop(); setListening(false); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert('Speech recognition not supported. Try Google Chrome.'); return; }
    const recog = new SR();
    recog.continuous = true;
    recog.interimResults = true;
    recog.lang = 'en-US';
    let finalText = input;
    recog.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript + ' ';
        else interim += e.results[i][0].transcript;
      }
      setInput(finalText + interim);
    };
    recog.onend = () => setListening(false);
    recog.onerror = (e) => {
      setListening(false);
      if (e.error !== 'no-speech') alert(`Microphone error: ${e.error}`);
    };
    recogRef.current = recog;
    try { recog.start(); setListening(true); }
    catch { alert('Could not start microphone. Try refreshing the page.'); }
  };

  const applySummary = useCallback((summary) => {
    setResults(summary);
    setFinished(true);
    setLoading(false);
    setStatusText('');
    clearInterval(timerRef.current);
    clearTimeout(reconnectTimerRef.current);
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const connectWebSocket = useCallback((sid) => {
    if (!sid || unmountedRef.current || finishedRef.current) return;

    clearTimeout(reconnectTimerRef.current);
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
    }

    setWsStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

    let ws;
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
      let ev;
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
        if (ev.action_reason) setAgentNote(ev.action_reason);
        if (ev.streak) setStreak(ev.streak);
        if (ev.question_number) setQNum(ev.question_number);

        if (ev.status === 'completed' && ev.summary) {
          applySummary(ev.summary);
          return;
        }

        // Restore missed turns after a mid-interview disconnect
        if (Array.isArray(ev.messages) && ev.messages.length > 0) {
          let aiIdx = 0;
          const restored = ev.messages.map((m) => {
            if (m.role === 'ai') {
              aiIdx += 1;
              return { ...m, qNum: aiIdx };
            }
            return m;
          });
          setMessages(prev => (restored.length > prev.length ? restored : prev));
          setLoading(false);
          setStatusText('');
          streamingRef.current = false;
        }
        return;
      }

      if (ev.type === 'status') {
        setStatusText(ev.message || 'Thinking...');
        return;
      }

      if (ev.type === 'feedback') {
        setMessages(prev => [...prev, {
          role: 'feedback',
          score: ev.score,
          feedback: ev.feedback,
          strengths: ev.strengths || [],
          improvements: ev.improvements || [],
        }]);
        return;
      }

      if (ev.type === 'decision') {
        if (ev.topic) setCurrentTopic(ev.topic);
        if (ev.difficulty) setCurrentDifficulty(ev.difficulty);
        if (ev.action_reason) setAgentNote(ev.action_reason);
        if (ev.streak) setStreak(ev.streak);
        return;
      }

      if (ev.type === 'token') {
        const chunk = ev.token || '';
        if (!chunk) return;
        setStatusText('');
        setMessages(prev => {
          if (streamingRef.current && prev.length > 0 && prev[prev.length - 1].streaming) {
            const updated = [...prev];
            const last = updated[updated.length - 1];
            updated[updated.length - 1] = { ...last, content: last.content + chunk };
            return updated;
          }
          streamingRef.current = true;
          return [...prev, {
            role: 'ai',
            content: chunk,
            qNum: qNumRef.current + 1,
            streaming: true,
          }];
        });
        return;
      }

      if (ev.type === 'question_done') {
        setLoading(false);
        setStatusText('');
        streamingRef.current = false;

        if (ev.topic) setCurrentTopic(ev.topic);
        if (ev.difficulty) setCurrentDifficulty(ev.difficulty);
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

        const nextNum = ev.question_number || (qNumRef.current + 1);
        setQNum(nextNum);
        setMessages(prev => {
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
          return [...prev, {
            role: 'ai',
            content: ev.question,
            qNum: nextNum,
            topic: ev.topic,
            difficulty: ev.difficulty,
          }];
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
        const delayMs = attempt * 1500;
        reconnectTimerRef.current = setTimeout(() => {
          connectWebSocket(sid);
        }, delayMs);
      } else {
        setWsStatus('rest_fallback');
      }
    };
  }, [applySummary, speak]);

  const startSession = async () => {
    setLoading(true);
    setErrorMsg('');
    setStatusText('Preparing your interview...');
    try {
      const res = await authFetch('/ai-interview/start', {
        method: 'POST',
        body: JSON.stringify({
          round_type: roundType,
          target_company: company,
          target_role: role,
          difficulty: initialDifficulty,
          max_questions: maxQ,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Failed to start interview (${res.status})`);
      }
      const data = await res.json();
      setSessionId(data.session_id);
      setQNum(data.question_number || 1);
      setCurrentTopic(data.topic || '');
      setCurrentDifficulty(data.difficulty || initialDifficulty || 'medium');
      setAgentNote(data.action_reason || 'Opening question');
      setStreak(data.streak || { good: 0, weak: 0 });
      setHasResume(Boolean(data.has_resume));
      setMessages([{
        role: 'ai',
        content: data.question,
        qNum: 1,
        topic: data.topic,
        difficulty: data.difficulty,
      }]);
      setLoading(false);
      setStatusText('');
      speak(data.question);
      connectWebSocket(data.session_id);
    } catch (err) {
      setErrorMsg(err.message || 'Could not start interview.');
      setLoading(false);
      setStatusText('');
    }
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    startSession();
  }, []);

  const submitViaRest = async (answerText) => {
    setStatusText('Evaluating answer...');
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

      setMessages(prev => [...prev, {
        role: 'feedback',
        score: data.score,
        feedback: data.feedback,
        strengths: data.strengths || [],
        improvements: data.improvements || [],
      }]);

      if (data.topic) setCurrentTopic(data.topic);
      if (data.difficulty) setCurrentDifficulty(data.difficulty);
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
        const nextNum = data.question_number || (qNum + 1);
        setQNum(nextNum);
        setMessages(prev => [...prev, {
          role: 'ai',
          content: data.next_question,
          qNum: nextNum,
          topic: data.topic,
          difficulty: data.difficulty,
        }]);
        speak(data.next_question);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to send answer.');
    } finally {
      setLoading(false);
      setStatusText('');
    }
  };

  const submitAnswer = async () => {
    if (!input.trim() || loading || !sessionId) return;
    if (listening) { recogRef.current?.stop(); setListening(false); }
    window.speechSynthesis?.cancel();

    const answerText = input.trim();
    setErrorMsg('');
    setMessages(prev => [...prev, { role: 'user', content: answerText }]);
    setInput('');
    setLoading(true);
    streamingRef.current = false;

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        setStatusText('Evaluating answer...');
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
    setStatusText('Finalizing interview...');
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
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
      if (endRes.ok) applySummary(await endRes.json());
    } catch (err) {
      setErrorMsg(err.message || 'Could not end interview.');
      setLoading(false);
      setStatusText('');
    }
  };

  const meta = ROUND_META[roundType] || ROUND_META.hr;
  const diffStyle = DIFF_COLORS[currentDifficulty] || DIFF_COLORS.medium;
  const mm = String(Math.floor(timer / 60)).padStart(2, '0');
  const ss = String(timer % 60).padStart(2, '0');
  const timerUrgent = timer > 2700;

  // ── Results Screen ──
  if (finished && results) {
    const diffPath = results.difficulty_history || [];
    const topicsCovered = results.topics_covered || {};

    return (
      <>
        <Navbar />
        <div style={{ maxWidth: '680px', margin: '0 auto', padding: '40px 24px', position: 'relative', zIndex: 10 }}>
          <div className="bg-orbs"><div className="orb orb-1"/><div className="orb orb-2"/><div className="orb orb-3"/></div>

          <div className="animate-bounce-in" style={{ textAlign: 'center', marginBottom: '32px' }}>
            <div style={{ fontSize: '60px', marginBottom: '12px' }}>🎉</div>
            <h1 style={{ fontSize: '28px', fontWeight: 800, marginBottom: '6px' }}>Interview Complete!</h1>
            <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '14px' }}>
              {meta.title} · {results.total_questions} questions · {mm}:{ss}
            </p>
          </div>

          {/* Score ring */}
          <div className="glass-card animate-slide-up" style={{ padding: '28px', textAlign: 'center', marginBottom: '16px' }}>
            <div style={{
              width: '100px', height: '100px', borderRadius: '50%', margin: '0 auto 12px',
              background: `conic-gradient(${results.avg_score >= 70 ? '#10b981' : results.avg_score >= 45 ? '#f59e0b' : '#ef4444'} ${results.avg_score * 3.6}deg, rgba(255,255,255,0.05) 0deg)`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: `0 0 28px ${results.avg_score >= 70 ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.25)'}`,
            }}>
              <div style={{
                width: '74px', height: '74px', borderRadius: '50%',
                background: '#08080f', display: 'flex', flexDirection: 'column',
                alignItems: 'center', justifyContent: 'center',
              }}>
                <div style={{ fontSize: '24px', fontWeight: 800 }}>{results.avg_score}</div>
                <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.35)' }}>avg score</div>
              </div>
            </div>
          </div>

          {/* Difficulty & Topic Trajectory */}
          {(diffPath.length > 0 || Object.keys(topicsCovered).length > 0) && (
            <div className="glass-card animate-slide-up" style={{ padding: '18px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'rgba(255,255,255,0.7)', marginBottom: '10px' }}>
                📈 Adaptive Difficulty Path
              </div>
              {diffPath.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: Object.keys(topicsCovered).length > 0 ? '12px' : 0 }}>
                  {diffPath.map((d, idx) => {
                    const ds = DIFF_COLORS[d] || DIFF_COLORS.medium;
                    return (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{
                          fontSize: '11px',
                          padding: '3px 10px',
                          borderRadius: '20px',
                          background: ds.bg,
                          color: ds.color,
                          fontWeight: 700,
                        }}>
                          Q{idx + 1}: {ds.label}
                        </span>
                        {idx < diffPath.length - 1 && (
                          <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '12px' }}>→</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {Object.keys(topicsCovered).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {Object.entries(topicsCovered).map(([topicName, count]) => (
                    <span key={topicName} style={{
                      fontSize: '11px',
                      padding: '2px 10px',
                      borderRadius: '20px',
                      background: 'rgba(255,255,255,0.06)',
                      color: 'rgba(255,255,255,0.6)',
                    }}>
                      📌 {topicName} ({count})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Per-answer breakdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px' }}>
            {results.answers?.map((a, i) => (
              <div key={i} className="glass-card animate-slide-up" style={{ padding: '16px', animationDelay: `${i * 0.08}s` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px', gap: '8px' }}>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', display: 'block' }}>
                      Q{i + 1}: {a.question?.substring(0, 75)}{a.question?.length > 75 ? '…' : ''}
                    </span>
                    {(a.topic || a.difficulty) && (
                      <div style={{ display: 'flex', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                        {a.topic && (
                          <span style={{ fontSize: '10px', padding: '1px 7px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.45)' }}>
                            {a.topic}
                          </span>
                        )}
                        {a.difficulty && (
                          <span style={{
                            fontSize: '10px', padding: '1px 7px', borderRadius: '12px',
                            background: (DIFF_COLORS[a.difficulty] || DIFF_COLORS.medium).bg,
                            color: (DIFF_COLORS[a.difficulty] || DIFF_COLORS.medium).color,
                          }}>
                            {a.difficulty}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <span style={{
                    padding: '2px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, flexShrink: 0,
                    background: a.score >= 70 ? 'rgba(16,185,129,0.15)' : a.score >= 45 ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)',
                    color: a.score >= 70 ? '#6ee7b7' : a.score >= 45 ? '#fcd34d' : '#fca5a5',
                  }}>
                    {a.score}/100
                  </span>
                </div>
                <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.6)', marginBottom: '8px', lineHeight: 1.5 }}>{a.feedback}</p>
                {a.strengths?.length > 0 && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {a.strengths.map((s, j) => (
                      <span key={j} style={{
                        fontSize: '10px', padding: '2px 8px', borderRadius: '20px',
                        background: 'rgba(16,185,129,0.1)', color: '#6ee7b7',
                      }}>✓ {s}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => nav('/dashboard')}
              className="btn-gradient"
              style={{ flex: 1, padding: '13px', borderRadius: '10px', fontWeight: 700, fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              <BarChart2 size={14} /> Dashboard
            </button>
            <button
              onClick={() => nav('/ai-interview')}
              style={{
                flex: 1, padding: '13px', borderRadius: '10px', fontWeight: 700, fontSize: '14px', cursor: 'pointer',
                background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: '#f1f1f5',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
              }}
            >
              <RefreshCcw size={14} /> New Interview
            </button>
          </div>
        </div>
      </>
    );
  }

  // ── Live Interview Screen ──
  return (
    <>
      <Navbar />
      <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 60px)', position: 'relative', zIndex: 10 }}>

        {/* Session header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 20px', flexWrap: 'wrap', gap: '8px',
          background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(12px)',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '18px' }}>{meta.icon}</span>
            <span style={{ fontWeight: 700, color: meta.accent, fontSize: '14px' }}>
              {company ? `${company} · ` : ''}{meta.title}
            </span>
            <span style={{
              fontSize: '11px', padding: '2px 10px', borderRadius: '20px',
              background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.5)',
            }}>Q{qNum}/{maxQ}</span>
            {role && (
              <span style={{
                fontSize: '11px', padding: '2px 10px', borderRadius: '20px',
                border: `1px solid ${meta.accent}50`, color: meta.accent,
              }}>{role}</span>
            )}
            <span style={{
              fontSize: '11px', padding: '2px 10px', borderRadius: '20px',
              background: diffStyle.bg, color: diffStyle.color, fontWeight: 600,
            }}>⚡ {diffStyle.label}</span>
            {currentTopic && (
              <span style={{
                fontSize: '11px', padding: '2px 10px', borderRadius: '20px',
                background: 'rgba(59,130,246,0.12)', color: '#93c5fd', fontWeight: 500,
              }}>📌 {currentTopic}</span>
            )}
            {hasResume && (
              <span style={{
                fontSize: '10px', padding: '2px 8px', borderRadius: '20px',
                background: 'rgba(16,185,129,0.12)', color: '#6ee7b7',
              }}>📄 Resume-aware</span>
            )}
            {company && COMPANY_CONTEXT[company] && (
              <span style={{
                fontSize: '10px', padding: '2px 10px', borderRadius: '20px',
                background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.35)',
                display: window.innerWidth > 900 ? 'inline' : 'none',
              }}>{COMPANY_CONTEXT[company]}</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              title={wsStatus === 'connected' ? 'Streaming via WebSocket' : wsStatus === 'reconnecting' ? 'Reconnecting WebSocket...' : 'Using REST fallback'}
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '4px 10px', borderRadius: '8px', fontSize: '11px', fontWeight: 600,
                background: wsStatus === 'connected' ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)',
                color: wsStatus === 'connected' ? '#6ee7b7' : '#fcd34d',
                border: wsStatus === 'connected' ? '1px solid rgba(16,185,129,0.25)' : '1px solid rgba(245,158,11,0.25)',
              }}
            >
              {wsStatus === 'connected' ? <Wifi size={11} /> : <WifiOff size={11} />}
              {wsStatus === 'connected' ? 'Live WS' : wsStatus === 'reconnecting' ? 'Reconnecting…' : wsStatus === 'rest_fallback' ? 'REST Mode' : 'Connecting…'}
            </span>

            <button
              onClick={() => setTtsEnabled(e => !e)}
              style={{
                display: 'flex', alignItems: 'center', gap: '5px',
                padding: '5px 12px', borderRadius: '8px', cursor: 'pointer',
                background: ttsEnabled ? `${meta.accent}20` : 'rgba(255,255,255,0.05)',
                border: ttsEnabled ? `1px solid ${meta.accent}40` : '1px solid rgba(255,255,255,0.1)',
                color: ttsEnabled ? meta.accent : 'rgba(255,255,255,0.4)', fontSize: '11px',
              }}
            >
              {ttsEnabled ? <Volume2 size={11} /> : <VolumeX size={11} />}
              {ttsEnabled ? 'TTS On' : 'TTS Off'}
            </button>

            <div style={{
              display: 'flex', alignItems: 'center', gap: '5px',
              padding: '5px 12px', borderRadius: '8px',
              background: timerUrgent ? 'rgba(239,68,68,0.12)' : 'rgba(255,255,255,0.06)',
              border: timerUrgent ? '1px solid rgba(239,68,68,0.3)' : '1px solid rgba(255,255,255,0.1)',
              color: timerUrgent ? '#ef4444' : 'rgba(255,255,255,0.6)',
              fontSize: '12px', fontWeight: 700,
              animation: timerUrgent ? 'pulse-glow 1s infinite' : 'none',
            }}>
              <Clock size={11} /> {mm}:{ss}
            </div>

            {sessionId && (
              <button
                onClick={endEarly}
                disabled={loading}
                title="End Interview"
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  padding: '5px 10px', borderRadius: '8px', cursor: loading ? 'not-allowed' : 'pointer',
                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
                  color: '#fca5a5', fontSize: '11px', fontWeight: 600,
                }}
              >
                <Square size={10} /> End
              </button>
            )}
          </div>
        </div>

        {/* Agent Decision & Streak Bar */}
        {(agentNote || streak.good > 0 || streak.weak > 0) && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '6px 20px', fontSize: '11.5px',
            background: 'rgba(255,255,255,0.02)',
            borderBottom: '1px solid rgba(255,255,255,0.04)',
            color: 'rgba(255,255,255,0.6)',
          }}>
            <span>🤖 <strong style={{ color: 'rgba(255,255,255,0.8)' }}>Agent:</strong> {agentNote}</span>
            <div style={{ display: 'flex', gap: '10px', fontSize: '11px' }}>
              {streak.good > 0 && <span style={{ color: '#6ee7b7' }}>🔥 Strong streak: {streak.good}</span>}
              {streak.weak > 0 && <span style={{ color: '#fcd34d' }}>💡 Needs support: {streak.weak}</span>}
            </div>
          </div>
        )}

        {/* Error banner */}
        {errorMsg && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px',
            padding: '8px 20px', background: 'rgba(239,68,68,0.12)',
            borderBottom: '1px solid rgba(239,68,68,0.25)', color: '#fca5a5', fontSize: '12px',
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertCircle size={13} /> {errorMsg}
            </span>
            {!sessionId ? (
              <button
                onClick={startSession}
                style={{
                  padding: '3px 10px', borderRadius: '6px', cursor: 'pointer',
                  background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.4)',
                  color: '#fff', fontSize: '11px', fontWeight: 600,
                }}
              >
                Retry
              </button>
            ) : (
              <button
                onClick={() => setErrorMsg('')}
                style={{ background: 'transparent', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: '12px' }}
              >
                ✕
              </button>
            )}
          </div>
        )}

        {/* Progress bar */}
        <div style={{ height: '2px', background: 'rgba(255,255,255,0.04)' }}>
          <div style={{
            height: '100%', background: `linear-gradient(90deg, ${meta.accent}, #ec4899)`,
            width: `${(qNum / maxQ) * 100}%`, transition: 'width 0.6s ease',
          }} />
        </div>

        {/* Chat messages */}
        <div ref={chatRef} style={{
          flex: 1, overflowY: 'auto', padding: '20px',
          display: 'flex', flexDirection: 'column', gap: '16px',
          scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.06) transparent',
        }}>
          {messages.map((m, i) => {
            if (m.role === 'ai') return (
              <div key={i} className="animate-slide-up" style={{ display: 'flex', gap: '12px', animationDelay: '0.05s' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '50%', flexShrink: 0,
                  background: `linear-gradient(135deg, ${meta.accent}, #ec4899)`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '11px', fontWeight: 700, boxShadow: `0 0 12px ${meta.accent}40`,
                }}>AI</div>
                <div className="chat-bubble-ai" style={{ padding: '14px 16px', maxWidth: '75%' }}>
                  <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.35)', marginBottom: '6px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <span>Question {m.qNum}</span>
                    {m.topic && <span>· {m.topic}</span>}
                    {m.streaming && <span style={{ color: meta.accent }}>● streaming</span>}
                  </div>
                  <p style={{ fontSize: '14px', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{m.content}</p>
                  {speaking && !m.streaming && i === messages.length - 1 && (
                    <div className="voice-wave" style={{ marginTop: '8px' }}>
                      <span/><span/><span/><span/><span/>
                    </div>
                  )}
                </div>
              </div>
            );

            if (m.role === 'user') return (
              <div key={i} className="animate-slide-up" style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <div className="chat-bubble-user" style={{ padding: '14px 16px', maxWidth: '75%' }}>
                  <p style={{ fontSize: '14px', lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{m.content}</p>
                </div>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '50%', flexShrink: 0,
                  background: 'linear-gradient(135deg, #10b981, #059669)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '10px', fontWeight: 700,
                }}>You</div>
              </div>
            );

            if (m.role === 'feedback') return (
              <div key={i} className="glass-card animate-slide-up" style={{ margin: '0 48px', padding: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <span style={{
                    fontSize: '28px', fontWeight: 800, lineHeight: 1,
                    color: m.score >= 70 ? '#6ee7b7' : m.score >= 45 ? '#fcd34d' : '#fca5a5',
                  }}>{m.score}</span>
                  <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.3)' }}>/100</span>
                </div>
                <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.65)', lineHeight: 1.6, marginBottom: '8px' }}>{m.feedback}</p>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {m.strengths?.map((s, j) => (
                    <span key={j} style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '20px', background: 'rgba(16,185,129,0.12)', color: '#6ee7b7' }}>✓ {s}</span>
                  ))}
                  {m.improvements?.map((s, j) => (
                    <span key={j} style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '20px', background: 'rgba(245,158,11,0.12)', color: '#fcd34d' }}>↑ {s}</span>
                  ))}
                </div>
              </div>
            );
            return null;
          })}

          {loading && !streamingRef.current && (
            <div className="animate-fade-in" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <div style={{
                width: '36px', height: '36px', borderRadius: '50%', flexShrink: 0,
                background: `linear-gradient(135deg, ${meta.accent}, #ec4899)`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '11px', fontWeight: 700,
              }}>AI</div>
              <div className="chat-bubble-ai" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                  {[0, 150, 300].map(delay => (
                    <span key={delay} style={{
                      width: '7px', height: '7px', borderRadius: '50%',
                      background: 'rgba(255,255,255,0.3)',
                      animation: `bounce 1s ${delay}ms infinite`,
                    }} />
                  ))}
                </div>
                {statusText && (
                  <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)' }}>{statusText}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Input area */}
        <div style={{
          padding: '16px 20px', borderTop: '1px solid rgba(255,255,255,0.05)',
          background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(12px)',
        }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', maxWidth: '760px', margin: '0 auto' }}>
            <button
              onClick={toggleMic}
              style={{
                flexShrink: 0, width: '44px', height: '44px', borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', transition: 'all 0.2s',
                background: listening ? 'rgba(239,68,68,0.2)' : 'rgba(255,255,255,0.06)',
                border: listening ? '2px solid #ef4444' : '1px solid rgba(255,255,255,0.1)',
                color: listening ? '#ef4444' : 'rgba(255,255,255,0.5)',
                animation: listening ? 'pulse-glow 1s infinite' : 'none',
              }}
            >
              {listening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>

            <textarea
              id="interview-answer"
              name="interview-answer"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitAnswer(); } }}
              placeholder={listening ? '🔴 Listening… speak your answer' : 'Type your answer or click mic to speak…'}
              rows={2}
              style={{
                flex: 1, padding: '12px 14px', borderRadius: '10px', resize: 'none',
                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
                color: '#f1f1f5', fontSize: '14px', lineHeight: 1.5, outline: 'none',
                fontFamily: 'inherit', transition: 'border-color 0.2s',
              }}
              onFocus={e => e.target.style.borderColor = `${meta.accent}50`}
              onBlur={e => e.target.style.borderColor = 'rgba(255,255,255,0.08)'}
            />

            <button
              onClick={submitAnswer}
              disabled={!input.trim() || loading || !sessionId}
              className="btn-gradient"
              style={{
                flexShrink: 0, padding: '12px 20px', borderRadius: '10px',
                fontWeight: 700, fontSize: '13px',
                cursor: (!input.trim() || loading || !sessionId) ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: '6px',
              }}
            >
              <Send size={13} /> Send
            </button>
          </div>
          {listening && (
            <div style={{ textAlign: 'center', marginTop: '8px', fontSize: '11px', color: '#ef4444' }}>
              🔴 Recording… click mic again when done
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes bounce {
          0%, 100% { transform: translateY(0); opacity: 0.3; }
          50% { transform: translateY(-5px); opacity: 1; }
        }
      `}</style>
    </>
  );
}
