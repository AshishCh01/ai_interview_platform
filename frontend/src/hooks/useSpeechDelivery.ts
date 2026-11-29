import { useCallback, useEffect, useRef, useState } from 'react';

export const FILLERS: string[] = [
  'um',
  'umm',
  'uh',
  'uhh',
  'er',
  'ah',
  'like',
  'you know',
  'basically',
  'actually',
  'literally',
  'honestly',
  'right',
  'so',
  'well',
  'anyway',
  'i mean',
  'sort of',
  'kind of',
];

export const FILLER_RE = new RegExp(`\\b(${FILLERS.join('|')})\\b`, 'gi');
export const FILLER_SPLIT_RE = new RegExp(`\\b(${FILLERS.join('|')})\\b`, 'gi');

export const IDEAL_WPM_MIN = 120;
export const IDEAL_WPM_MAX = 160;
export const LONG_PAUSE_MS = 3000;

export interface TranscriptSegment {
  text: string;
  time: number;
}

export interface WpmPoint {
  label: string;
  wpm: number;
}

export interface SpeechScores {
  confidence: number;
  fluency: number;
  communication: number;
  consistency: number;
}

export interface SpeechDeliverySnapshot {
  wpm: number;
  filler_count: number;
  pause_count: number;
  avg_pause_secs: number;
  word_count: number;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((ev: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface UseSpeechDeliveryOptions {
  onFinalSegment?: (text: string) => void;
}

export function useSpeechDelivery(options?: UseSpeechDeliveryOptions) {
  const onFinalSegmentRef = useRef(options?.onFinalSegment);
  onFinalSegmentRef.current = options?.onFinalSegment;

  const [supported, setSupported] = useState(true);
  const [micPermission, setMicPermission] = useState<'prompt' | 'granted' | 'denied'>('prompt');
  const [errorMsg, setErrorMsg] = useState('');

  const [listening, setListening] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptSegment[]>([]);
  const [currentText, setCurrentText] = useState('');

  const [totalWords, setTotalWords] = useState(0);
  const [fillerCount, setFillerCount] = useState(0);
  const [fillerMap, setFillerMap] = useState<Record<string, number>>({});
  const [wpm, setWpm] = useState(0);
  const [wpmSeries, setWpmSeries] = useState<WpmPoint[]>([]);
  const [longPauses, setLongPauses] = useState(0);
  const [scores, setScores] = useState<SpeechScores>({
    confidence: 0,
    fluency: 0,
    communication: 0,
    consistency: 0,
  });

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const timerRef = useRef<number | null>(null);
  const samplerRef = useRef<number | null>(null);
  const pauseCheckRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const lastSpeechRef = useRef<number>(0);

  const wordCountRef = useRef(0);
  const fillerCountRef = useRef(0);
  const fillerMapRef = useRef<Record<string, number>>({});
  const longPauseRef = useRef(0);
  const wpmHistRef = useRef<number[]>([]);
  const transcriptRef = useRef<TranscriptSegment[]>([]);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
      setSupported(false);
    }

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
            setMicPermission(status.state);
          }
          status.onchange = () => {
            if (
              status.state === 'granted' ||
              status.state === 'denied' ||
              status.state === 'prompt'
            ) {
              setMicPermission(status.state);
            }
          };
        })
        .catch(() => {
          // Permissions query for microphone unsupported
        });
    }
  }, []);

  const calcScores = useCallback(() => {
    const words = wordCountRef.current;
    const fillers = fillerCountRef.current;
    const pauses = longPauseRef.current;
    const secs = Math.max((Date.now() - (startTimeRef.current || Date.now())) / 1000, 1);
    const currentWpm = words > 0 ? Math.round((words / secs) * 60) : 0;

    if (words === 0 && pauses === 0) {
      setWpm(0);
      return;
    }

    const fillerDensity = words > 0 ? fillers / words : 0;
    const fillerScore = Math.max(0, 100 - fillerDensity * 500);

    let wpmScore = 100;
    if (currentWpm > 0) {
      if (currentWpm < IDEAL_WPM_MIN) {
        wpmScore = Math.max(20, 100 - (IDEAL_WPM_MIN - currentWpm) * 1.5);
      } else if (currentWpm > IDEAL_WPM_MAX) {
        wpmScore = Math.max(20, 100 - (currentWpm - IDEAL_WPM_MAX) * 1.5);
      }
    }

    const pauseScore = Math.max(0, 100 - pauses * 15);

    const hist = wpmHistRef.current;
    let consistencyScore = 100;
    if (hist.length >= 3) {
      const avg = hist.reduce((a, b) => a + b, 0) / hist.length;
      const variance = hist.reduce((a, b) => a + (b - avg) ** 2, 0) / hist.length;
      consistencyScore = Math.max(20, 100 - Math.sqrt(variance) * 2);
    }

    const confidence = Math.round(
      fillerScore * 0.3 + wpmScore * 0.25 + pauseScore * 0.2 + consistencyScore * 0.25,
    );
    const fluency = Math.round(fillerScore * 0.4 + pauseScore * 0.3 + wpmScore * 0.3);
    const communication = Math.round(
      wpmScore * 0.35 + consistencyScore * 0.35 + fillerScore * 0.3,
    );

    setScores({
      confidence: Math.min(Math.max(confidence, 0), 100),
      fluency: Math.min(Math.max(fluency, 0), 100),
      communication: Math.min(Math.max(communication, 0), 100),
      consistency: Math.min(Math.max(Math.round(consistencyScore), 0), 100),
    });
    setWpm(currentWpm);
  }, []);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (samplerRef.current !== null) {
      window.clearInterval(samplerRef.current);
      samplerRef.current = null;
    }
    if (pauseCheckRef.current !== null) {
      window.clearInterval(pauseCheckRef.current);
      pauseCheckRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {
        // Ignore already-stopped instance
      }
    }
    clearTimers();
    setListening(false);
    setCurrentText('');
    calcScores();
  }, [clearTimers, calcScores]);

  useEffect(() => () => stopListening(), [stopListening]);

  const resetMetrics = useCallback(() => {
    startTimeRef.current = Date.now();
    lastSpeechRef.current = Date.now();
    wordCountRef.current = 0;
    fillerCountRef.current = 0;
    fillerMapRef.current = {};
    longPauseRef.current = 0;
    wpmHistRef.current = [];
    transcriptRef.current = [];
    setElapsed(0);
    setTranscript([]);
    setCurrentText('');
    setTotalWords(0);
    setFillerCount(0);
    setFillerMap({});
    setWpm(0);
    setWpmSeries([]);
    setLongPauses(0);
    setScores({ confidence: 0, fluency: 0, communication: 0, consistency: 0 });
  }, []);

  const startListening = useCallback(async () => {
    setErrorMsg('');
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setSupported(false);
      setErrorMsg('Web Speech Recognition requires a Chromium browser (Chrome or Edge).');
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setMicPermission('granted');
      } catch (err) {
        const domErr = err as DOMException | undefined;
        if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
          setMicPermission('denied');
          setErrorMsg(
            'Microphone access was denied. Enable microphone permission in browser site settings and retry.',
          );
        } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
          setErrorMsg('No microphone hardware was detected. Connect a microphone and retry.');
        } else {
          setErrorMsg(domErr?.message || 'Unable to access microphone.');
        }
        return;
      }
    }

    const recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (e) => {
      lastSpeechRef.current = Date.now();
      let interim = '';
      let finalText = '';

      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const chunk = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += `${chunk} `;
        else interim = chunk;
      }

      setCurrentText(interim);

      if (finalText.trim()) {
        const trimmed = finalText.trim();
        const words = trimmed.split(/\s+/);
        wordCountRef.current += words.length;
        setTotalWords(wordCountRef.current);

        const matches = trimmed.match(FILLER_RE) || [];
        if (matches.length > 0) {
          fillerCountRef.current += matches.length;
          setFillerCount(fillerCountRef.current);
          for (const m of matches) {
            const key = m.toLowerCase();
            fillerMapRef.current[key] = (fillerMapRef.current[key] || 0) + 1;
          }
          setFillerMap({ ...fillerMapRef.current });
        }

        const time = Math.round((Date.now() - startTimeRef.current) / 1000);
        transcriptRef.current = [...transcriptRef.current, { text: trimmed, time }];
        setTranscript([...transcriptRef.current]);
        calcScores();
        onFinalSegmentRef.current?.(trimmed);
      }
    };

    recognition.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setMicPermission('denied');
        setErrorMsg('Microphone permission was blocked during speech recognition.');
      } else if (e.error === 'audio-capture') {
        setErrorMsg('Could not capture audio from the selected microphone.');
      } else {
        setErrorMsg(`Speech recognition stopped (${e.error}).`);
      }
      stopListening();
    };

    recognition.onend = () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    try {
      recognitionRef.current = recognition;
      resetMetrics();
      setListening(true);
      recognition.start();

      timerRef.current = window.setInterval(() => {
        setElapsed((s) => s + 1);
      }, 1000);

      samplerRef.current = window.setInterval(() => {
        if (!startTimeRef.current) return;
        const secs = Math.max((Date.now() - startTimeRef.current) / 1000, 1);
        const curWpm = Math.round((wordCountRef.current / secs) * 60);
        wpmHistRef.current = [...wpmHistRef.current.slice(-19), curWpm];
        setWpmSeries(
          wpmHistRef.current.map((val, idx) => ({
            label: `${(idx + 1) * 5}s`,
            wpm: val,
          })),
        );
        calcScores();
      }, 5000);

      pauseCheckRef.current = window.setInterval(() => {
        if (!lastSpeechRef.current) return;
        const gap = Date.now() - lastSpeechRef.current;
        if (gap >= LONG_PAUSE_MS) {
          const newPauses = Math.floor(gap / LONG_PAUSE_MS);
          if (newPauses > longPauseRef.current) {
            longPauseRef.current = newPauses;
            setLongPauses(newPauses);
            calcScores();
          }
        }
      }, 1000);
    } catch (err) {
      stopListening();
      setErrorMsg(err instanceof Error ? err.message : 'Could not start speech session.');
    }
  }, [calcScores, resetMetrics, stopListening]);

  const getTurnSnapshot = useCallback((): SpeechDeliverySnapshot => {
    const secs = Math.max((Date.now() - (startTimeRef.current || Date.now())) / 1000, 1);
    const words = wordCountRef.current;
    const computedWpm = words > 0 ? Math.round((words / secs) * 60) : 0;
    const pauses = longPauseRef.current;
    const avgPauseSecs = pauses > 0 ? Number(((pauses * (LONG_PAUSE_MS / 1000)) / Math.max(pauses, 1)).toFixed(1)) : 0;
    return {
      wpm: computedWpm,
      filler_count: fillerCountRef.current,
      pause_count: pauses,
      avg_pause_secs: avgPauseSecs,
      word_count: words,
    };
  }, []);

  return {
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
    resetMetrics,
    getTurnSnapshot,
  };
}
