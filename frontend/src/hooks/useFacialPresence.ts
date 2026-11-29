import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';
export const EMOTIONS = [
  'neutral',
  'happy',
  'surprised',
  'sad',
  'fearful',
  'angry',
  'disgusted',
] as const;

export type EmotionKey = (typeof EMOTIONS)[number];

export interface TimelineSample {
  time: number;
  emotion: EmotionKey;
  confidence: number;
}

export function useFacialPresence() {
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

  const ensureModelsLoaded = useCallback(async () => {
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
  }, [modelsState]);

  const beginDetectionLoop = useCallback((fa: typeof import('face-api.js')) => {
    const opts = new fa.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 });
    detectTimerRef.current = window.setInterval(async () => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0) return;

      try {
        const detections = await fa
          .detectAllFaces(video, opts)
          .withFaceExpressions();

        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (detections.length) {
              const box = detections[0].detection.box;
              ctx.strokeStyle = '#5AA0E0';
              ctx.lineWidth = 2;
              ctx.setLineDash([6, 4]);
              ctx.strokeRect(box.x, box.y, box.width, box.height);
            }
          }
        }

        if (!detections.length) {
          setFaceDetected(false);
          setBars({});
          return;
        }

        setFaceDetected(true);
        const first = detections[0];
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
        // Ignore transient frame decode failures
      }
    }, 600);
  }, []);

  const startCamera = useCallback(async () => {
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
          'Camera permission was denied. Allow camera access in your browser settings and retry.',
        );
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        setErrorMsg('No camera device was detected.');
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
    setTimeline([]);
    setBars({});
    setElapsedSec(0);
    setStreaming(true);
    startTimeRef.current = Date.now();
    lastLogRef.current = 0;

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.onplaying = () => beginDetectionLoop(fa);
      await videoRef.current.play().catch(() => {});
    } else {
      beginDetectionLoop(fa);
    }

    clockTimerRef.current = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - startTimeRef.current) / 1000));
    }, 1000);
  }, [beginDetectionLoop, ensureModelsLoaded, stopCamera]);

  const composureScore = useMemo(() => {
    if (timeline.length > 0) {
      const calm = timeline.filter((t) => t.emotion === 'neutral' || t.emotion === 'happy').length;
      return Math.round((calm / timeline.length) * 100);
    }
    if (faceDetected) {
      const calmLive = (bars.neutral ?? 0) + (bars.happy ?? 0);
      return Math.round(Math.min(100, Math.max(0, calmLive * 100)));
    }
    return null;
  }, [timeline, faceDetected, bars]);

  const resetTimeline = useCallback(() => {
    startTimeRef.current = Date.now();
    lastLogRef.current = 0;
    setTimeline([]);
  }, []);

  return {
    videoRef,
    canvasRef,
    permissionState,
    modelsState,
    errorMsg,
    streaming,
    elapsedSec,
    faceDetected,
    bars,
    dominant,
    timeline,
    composureScore,
    startCamera,
    stopCamera,
    resetTimeline,
  };
}
