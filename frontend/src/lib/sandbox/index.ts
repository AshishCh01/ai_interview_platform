import type {
  ComparatorType,
  SandboxLanguage,
  SandboxRunResponse,
  SandboxTestCase,
} from './comparator';

export type {
  ComparatorType,
  SandboxCaseResult,
  SandboxLanguage,
  SandboxRunResponse,
  SandboxTestCase,
} from './comparator';

export interface RunSandboxOptions {
  language: SandboxLanguage;
  code: string;
  functionName: string;
  cases: SandboxTestCase[];
  comparator?: ComparatorType;
  mode?: 'tests' | 'playground';
  timeoutMs?: number;
  onStatus?: (message: string) => void;
}

let warmPythonWorker: Worker | null = null;

function createWorker(language: SandboxLanguage): Worker {
  if (language === 'python') {
    if (!warmPythonWorker) {
      warmPythonWorker = new Worker(new URL('./pyodideWorker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return warmPythonWorker;
  }
  if (language === 'typescript') {
    return new Worker(new URL('./tsWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return new Worker(new URL('./jsWorker.ts', import.meta.url), {
    type: 'module',
  });
}

function discardWorker(language: SandboxLanguage, worker: Worker): void {
  worker.terminate();
  if (language === 'python' && warmPythonWorker === worker) {
    warmPythonWorker = null;
  }
}

export function runInBrowserSandbox(options: RunSandboxOptions): Promise<SandboxRunResponse> {
  const {
    language,
    code,
    functionName,
    cases,
    comparator = 'exact',
    mode = cases.length > 0 ? 'tests' : 'playground',
    timeoutMs = 3000,
    onStatus,
  } = options;

  return new Promise((resolve) => {
    let settled = false;
    let execTimer: ReturnType<typeof setTimeout> | null = null;
    let loadTimer: ReturnType<typeof setTimeout> | null = null;

    let worker: Worker;
    try {
      worker = createWorker(language);
    } catch (err) {
      resolve({
        mode,
        language,
        passedCases: 0,
        totalCases: cases.length,
        allPassed: false,
        timedOut: false,
        runtimeMs: 0,
        stdout: '',
        error: err instanceof Error ? err.message : 'Unable to start Web Worker sandbox.',
        results: [],
      });
      return;
    }

    const cleanupTimers = () => {
      if (execTimer) clearTimeout(execTimer);
      if (loadTimer) clearTimeout(loadTimer);
    };

    const finish = (response: SandboxRunResponse, keepWarm: boolean) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      worker.onmessage = null;
      worker.onerror = null;
      if (!keepWarm || language !== 'python') {
        discardWorker(language, worker);
      }
      resolve(response);
    };

    const startExecutionTimeout = () => {
      if (loadTimer) {
        clearTimeout(loadTimer);
        loadTimer = null;
      }
      if (execTimer) clearTimeout(execTimer);
      execTimer = setTimeout(() => {
        discardWorker(language, worker);
        finish(
          {
            mode,
            language,
            passedCases: 0,
            totalCases: cases.length,
            allPassed: false,
            timedOut: true,
            runtimeMs: timeoutMs,
            stdout: '',
            error: `Time Limit Exceeded (${timeoutMs}ms) — execution worker terminated.`,
            results: [],
          },
          false,
        );
      }, timeoutMs);
    };

    // Guard against hung CDN/module loading before runtime becomes ready
    loadTimer = setTimeout(() => {
      discardWorker(language, worker);
      finish(
        {
          mode,
          language,
          passedCases: 0,
          totalCases: cases.length,
          allPassed: false,
          timedOut: true,
          runtimeMs: 0,
          stdout: '',
          error:
            language === 'python'
              ? 'Timed out while loading Python (Pyodide) runtime from CDN.'
              : 'Timed out initializing sandbox worker.',
          results: [],
        },
        false,
      );
    }, language === 'python' ? 45000 : 10000);

    worker.onmessage = (ev: MessageEvent<{ type: string; message?: string; result?: SandboxRunResponse }>) => {
      const msg = ev.data;
      if (msg.type === 'status' && msg.message) {
        onStatus?.(msg.message);
        return;
      }
      if (msg.type === 'ready') {
        onStatus?.(`Running ${language === 'python' ? 'Python' : language === 'typescript' ? 'TypeScript' : 'JavaScript'}…`);
        startExecutionTimeout();
        return;
      }
      if (msg.type === 'done' && msg.result) {
        finish(msg.result, true);
      }
    };

    worker.onerror = (err) => {
      discardWorker(language, worker);
      finish(
        {
          mode,
          language,
          passedCases: 0,
          totalCases: cases.length,
          allPassed: false,
          timedOut: false,
          runtimeMs: 0,
          stdout: '',
          error: err.message || 'Sandbox worker crashed during execution.',
          results: [],
        },
        false,
      );
    };

    worker.postMessage({
      mode,
      language,
      code,
      functionName,
      cases,
      comparator,
    });
  });
}
