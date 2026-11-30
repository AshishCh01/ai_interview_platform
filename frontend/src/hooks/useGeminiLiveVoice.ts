import { useCallback, useEffect, useRef, useState } from 'react';
import { getAccessToken, getWsUrl } from '@/services/api';

export type LiveVoiceStatus =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'muted'
  | 'fallback';

interface GeminiLiveVoiceOptions {
  onCandidateTranscript?: (text: string, final: boolean) => void;
  onInterviewerTranscript?: (text: string, final: boolean) => void;
  onInterruption?: () => void;
  onFallback?: (message: string) => void;
  onStatus?: (status: LiveVoiceStatus) => void;
  onServerEvent?: (event: any) => void;
}

const PCM_WORKLET_SOURCE = `
class PCM16ResamplerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    const outputLength = Math.max(1, Math.floor(input.length / this.ratio));
    const bytes = new ArrayBuffer(outputLength * 2);
    const view = new DataView(bytes);
    for (let i = 0; i < outputLength; i += 1) {
      const sourceIndex = Math.min(input.length - 1, Math.floor(i * this.ratio));
      const sample = Math.max(-1, Math.min(1, input[sourceIndex]));
      view.setInt16(i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    this.port.postMessage(bytes, [bytes]);
    return true;
  }
}
registerProcessor('pcm16-resampler', PCM16ResamplerProcessor);
`;

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function computePcm16Rms(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  const count = Math.floor(buffer.byteLength / 2);
  if (count === 0) return 0;
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sum += sample * sample;
  }
  return Math.min(1, Math.sqrt(sum / count) * 4);
}

export function useGeminiLiveVoice(options: GeminiLiveVoiceOptions = {}) {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [status, setStatus] = useState<LiveVoiceStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const captureContextRef = useRef<AudioContext | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const playbackSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const playbackCursorRef = useRef(0);
  const mutedRef = useRef(false);
  const statusRef = useRef<LiveVoiceStatus>('idle');
  const lastLevelAtRef = useRef(0);

  const updateStatus = useCallback((next: LiveVoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
    optionsRef.current.onStatus?.(next);
  }, []);

  const flushPlayback = useCallback(() => {
    for (const source of playbackSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // Ignore already stopped sources.
      }
    }
    playbackSourcesRef.current = [];
    playbackCursorRef.current = 0;
  }, []);

  const stop = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current.port.onmessage = null;
      workletNodeRef.current = null;
    }
    if (scriptNodeRef.current) {
      scriptNodeRef.current.onaudioprocess = null;
      scriptNodeRef.current.disconnect();
      scriptNodeRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    void captureContextRef.current?.close();
    captureContextRef.current = null;
    flushPlayback();
    void playbackContextRef.current?.close();
    playbackContextRef.current = null;
    mutedRef.current = false;
    setMuted(false);
    setMicLevel(0);
    if (statusRef.current !== 'fallback') {
      updateStatus('idle');
    }
  }, [flushPlayback, updateStatus]);

  useEffect(() => () => stop(), [stop]);

  const sendBargeIn = useCallback(() => {
    flushPlayback();
    updateStatus('interrupted');
    optionsRef.current.onInterruption?.();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'barge_in' }));
    }
  }, [flushPlayback, updateStatus]);

  const playPcm24 = useCallback(async (base64: string) => {
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const sampleCount = Math.floor(bytes.length / 2);
      if (sampleCount === 0) return;

      if (!playbackContextRef.current || playbackContextRef.current.state === 'closed') {
        playbackContextRef.current = new AudioContext({ sampleRate: 24000 });
      }
      const context = playbackContextRef.current;
      if (context.state === 'suspended') await context.resume();

      const buffer = context.createBuffer(1, sampleCount, 24000);
      const channel = buffer.getChannelData(0);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < sampleCount; i += 1) {
        const sample = view.getInt16(i * 2, true);
        channel[i] = sample < 0 ? sample / 32768 : sample / 32767;
      }

      const now = context.currentTime;
      if (playbackCursorRef.current < now) playbackCursorRef.current = now;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.start(playbackCursorRef.current);
      playbackCursorRef.current += buffer.duration;
      playbackSourcesRef.current.push(source);
      source.onended = () => {
        playbackSourcesRef.current = playbackSourcesRef.current.filter((item) => item !== source);
        if (playbackSourcesRef.current.length === 0) {
          updateStatus(mutedRef.current ? 'muted' : 'listening');
        }
      };
      updateStatus('speaking');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to play Gemini audio.');
    }
  }, [updateStatus]);

  const start = useCallback(async (sessionId: string) => {
    setErrorMsg('');
    updateStatus('connecting');

    if (!navigator.mediaDevices?.getUserMedia) {
      const message = 'Microphone capture is not supported in this browser.';
      setErrorMsg(message);
      updateStatus('fallback');
      optionsRef.current.onFallback?.(message);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (err) {
      const message =
        err instanceof DOMException
          ? err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Falling back to standard voice or text.'
            : err.message
          : 'Unable to access the microphone.';
      setErrorMsg(message);
      updateStatus('fallback');
      optionsRef.current.onFallback?.(message);
      return;
    }

    micStreamRef.current = stream;

    try {
      captureContextRef.current = new AudioContext();
      const captureContext = captureContextRef.current;
      if (captureContext.state === 'suspended') await captureContext.resume();
      const source = captureContext.createMediaStreamSource(stream);
      sourceRef.current = source;

      const sendPcmChunk = (buffer: ArrayBuffer) => {
        const now = performance.now();
        if (now - lastLevelAtRef.current >= 60) {
          lastLevelAtRef.current = now;
          setMicLevel(mutedRef.current ? 0 : computePcm16Rms(buffer));
        }
        if (mutedRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
        wsRef.current.send(JSON.stringify({
          type: 'audio',
          data: toBase64(buffer),
        }));
      };

      if (captureContext.audioWorklet) {
        try {
          const blob = new Blob([PCM_WORKLET_SOURCE], { type: 'application/javascript' });
          const workletUrl = URL.createObjectURL(blob);
          await captureContext.audioWorklet.addModule(workletUrl);
          URL.revokeObjectURL(workletUrl);
          const node = new AudioWorkletNode(captureContext, 'pcm16-resampler');
          node.port.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) sendPcmChunk(event.data);
          };
          workletNodeRef.current = node;
          source.connect(node);
        } catch {
          workletNodeRef.current = null;
        }
      }

      if (!workletNodeRef.current) {
        const scriptNode = captureContext.createScriptProcessor(4096, 1, 1);
        scriptNode.onaudioprocess = (event) => {
          const input = event.inputBuffer.getChannelData(0);
          const ratio = captureContext.sampleRate / 16000;
          const outputLength = Math.max(1, Math.floor(input.length / ratio));
          const buffer = new ArrayBuffer(outputLength * 2);
          const view = new DataView(buffer);
          for (let i = 0; i < outputLength; i += 1) {
            const sourceIndex = Math.min(input.length - 1, Math.floor(i * ratio));
            const sample = Math.max(-1, Math.min(1, input[sourceIndex]));
            view.setInt16(i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
          }
          sendPcmChunk(buffer);
        };
        scriptNodeRef.current = scriptNode;
        source.connect(scriptNode);
        scriptNode.connect(captureContext.destination);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initialize PCM capture.';
      setErrorMsg(message);
      updateStatus('fallback');
      optionsRef.current.onFallback?.(message);
      stop();
      return;
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(getWsUrl(`/ws/ai-interview/${encodeURIComponent(sessionId)}/live`));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to open Gemini Live WebSocket.';
      setErrorMsg(message);
      updateStatus('fallback');
      optionsRef.current.onFallback?.(message);
      stop();
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: getAccessToken() }));
    };

    ws.onmessage = (event) => {
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      optionsRef.current.onServerEvent?.(message);

      if (message.type === 'status') {
        if (message.status === 'connecting') updateStatus('connecting');
        if (message.status === 'listening') updateStatus('listening');
        if (message.status === 'thinking') updateStatus('thinking');
        if (message.status === 'speaking') updateStatus('speaking');
        if (message.status === 'muted') updateStatus('muted');
        return;
      }
      if (message.type === 'candidate_transcript') {
        optionsRef.current.onCandidateTranscript?.(message.text || '', Boolean(message.final));
        return;
      }
      if (message.type === 'interviewer_transcript') {
        optionsRef.current.onInterviewerTranscript?.(message.text || '', Boolean(message.final));
        if (!message.final && playbackSourcesRef.current.length > 0) {
          updateStatus('speaking');
        }
        return;
      }
      if (message.type === 'audio' && typeof message.data === 'string') {
        void playPcm24(message.data);
        return;
      }
      if (message.type === 'interrupted') {
        flushPlayback();
        updateStatus('interrupted');
        optionsRef.current.onInterruption?.();
        return;
      }
      if (message.type === 'error') {
        if (message.code === 'in_progress' || message.code === 'turn_error') {
          setErrorMsg(message.message || 'Please try speaking again.');
          return;
        }
        const fallbackMessage =
          message.code === 'quota_exceeded'
            ? 'Gemini Live quota exceeded. Falling back to standard interview voice.'
            : message.message || 'Gemini Live disconnected. Falling back to standard mode.';
        setErrorMsg(fallbackMessage);
        updateStatus('fallback');
        optionsRef.current.onFallback?.(fallbackMessage);
      }
    };

    ws.onerror = () => {
      const message = 'Gemini Live connection failed. Falling back to standard mode.';
      setErrorMsg(message);
      updateStatus('fallback');
      optionsRef.current.onFallback?.(message);
    };

    ws.onclose = () => {
      if (statusRef.current !== 'fallback' && statusRef.current !== 'idle') {
        updateStatus('fallback');
        optionsRef.current.onFallback?.('Gemini Live disconnected. Falling back to standard mode.');
      }
    };
  }, [flushPlayback, playPcm24, stop, updateStatus]);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    if (nextMuted) {
      setMicLevel(0);
      flushPlayback();
      updateStatus('muted');
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'mute' }));
      }
    } else {
      updateStatus('listening');
    }
  }, [flushPlayback, updateStatus]);

  const interrupt = useCallback(() => {
    sendBargeIn();
  }, [sendBargeIn]);

  const sendTextAnswer = useCallback((text: string) => {
    const cleaned = text.trim();
    if (!cleaned || wsRef.current?.readyState !== WebSocket.OPEN) return false;
    wsRef.current.send(JSON.stringify({ type: 'text_answer', text: cleaned }));
    return true;
  }, []);

  const sendCommand = useCallback((command: 'hint' | 'skip_topic') => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return false;
    wsRef.current.send(JSON.stringify({ type: 'command', command }));
    return true;
  }, []);

  const endSession = useCallback(() => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return false;
    wsRef.current.send(JSON.stringify({ type: 'end' }));
    return true;
  }, []);

  return {
    status,
    muted,
    micLevel,
    errorMsg,
    start,
    stop,
    toggleMute,
    interrupt,
    sendTextAnswer,
    sendCommand,
    endSession,
  };
}
