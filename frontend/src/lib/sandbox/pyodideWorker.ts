import { compareOutputs, type ComparatorType, type SandboxCaseResult, type SandboxTestCase } from './comparator';

interface PyodideWorkerPayload {
  mode: 'tests' | 'playground';
  code: string;
  functionName: string;
  cases: SandboxTestCase[];
  comparator: ComparatorType;
}

interface PyodideInstance {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: {
    set: (key: string, value: unknown) => void;
    delete: (key: string) => void;
  };
}

const PYODIDE_CDN = 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/pyodide.mjs';
let pyodidePromise: Promise<PyodideInstance> | null = null;

async function ensurePyodide(): Promise<PyodideInstance> {
  if (!pyodidePromise) {
    self.postMessage({
      type: 'status',
      message: 'Initializing Python (Pyodide)...',
    });
    pyodidePromise = (async () => {
      const mod = (await import(/* @vite-ignore */ PYODIDE_CDN)) as {
        loadPyodide: (opts: { indexURL: string }) => Promise<PyodideInstance>;
      };
      return mod.loadPyodide({
        indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/',
      });
    })();
  }
  return pyodidePromise;
}

const PYTHON_HARNESS = `
import copy, io, json, time, traceback
from contextlib import redirect_stdout, redirect_stderr

def _probeai_exec(user_code, fn_name, cases_json, mode):
    ns = {}
    cases = json.loads(cases_json)
    if mode == "playground":
        buf = io.StringIO()
        t0 = time.perf_counter()
        err = None
        try:
            with redirect_stdout(buf), redirect_stderr(buf):
                exec(compile(user_code, "<solution>", "exec"), ns)
                fn = ns.get(fn_name)
                if callable(fn):
                    ret = fn()
                    if ret is not None:
                        print(f"Return: {ret}")
        except Exception:
            err = traceback.format_exc(limit=4)
        ms = round((time.perf_counter() - t0) * 1000, 2)
        return json.dumps({"stdout": buf.getvalue().rstrip(), "error": err, "runtimeMs": ms, "cases": []})

    compile_buf = io.StringIO()
    try:
        with redirect_stdout(compile_buf), redirect_stderr(compile_buf):
            exec(compile(user_code, "<solution>", "exec"), ns)
    except Exception:
        return json.dumps({"stdout": compile_buf.getvalue().rstrip(), "error": traceback.format_exc(limit=4), "runtimeMs": 0, "cases": []})

    fn = ns.get(fn_name)
    if not callable(fn):
        return json.dumps({"stdout": compile_buf.getvalue().rstrip(), "error": f"Function '{fn_name}' is not defined.", "runtimeMs": 0, "cases": []})

    out_cases = []
    suite_t0 = time.perf_counter()
    for idx, tc in enumerate(cases):
        args = copy.deepcopy(tc["input"])
        buf = io.StringIO()
        t0 = time.perf_counter()
        actual = None
        err = None
        try:
            with redirect_stdout(buf), redirect_stderr(buf):
                actual = fn(*args)
        except Exception:
            err = traceback.format_exc(limit=4)
        ms = round((time.perf_counter() - t0) * 1000, 2)
        out_cases.append({
            "index": idx + 1,
            "input": tc["input"],
            "expected": tc["expected"],
            "actual": actual,
            "stdout": buf.getvalue().rstrip(),
            "error": err,
            "runtimeMs": ms,
        })
    total_ms = round((time.perf_counter() - suite_t0) * 1000, 2)
    return json.dumps({"stdout": compile_buf.getvalue().rstrip(), "error": None, "runtimeMs": total_ms, "cases": out_cases})
`;

let harnessInstalled = false;

self.onmessage = async (event: MessageEvent<PyodideWorkerPayload>) => {
  const { mode, code, functionName, cases, comparator } = event.data;

  try {
    const pyodide = await ensurePyodide();
    if (!harnessInstalled) {
      await pyodide.runPythonAsync(PYTHON_HARNESS);
      harnessInstalled = true;
    }

    self.postMessage({ type: 'ready' });

    pyodide.globals.set('_probeai_user_code', code);
    pyodide.globals.set('_probeai_fn_name', functionName);
    pyodide.globals.set('_probeai_cases_json', JSON.stringify(cases));
    pyodide.globals.set('_probeai_mode', mode);

    const rawJson = (await pyodide.runPythonAsync(
      '_probeai_exec(_probeai_user_code, _probeai_fn_name, _probeai_cases_json, _probeai_mode)',
    )) as string;

    pyodide.globals.delete('_probeai_user_code');
    pyodide.globals.delete('_probeai_fn_name');
    pyodide.globals.delete('_probeai_cases_json');
    pyodide.globals.delete('_probeai_mode');

    const parsed = JSON.parse(rawJson) as {
      stdout: string;
      error: string | null;
      runtimeMs: number;
      cases: Array<{
        index: number;
        input: unknown[];
        expected: unknown;
        actual: unknown;
        stdout: string;
        error: string | null;
        runtimeMs: number;
      }>;
    };

    if (mode === 'playground') {
      self.postMessage({
        type: 'done',
        result: {
          mode: 'playground',
          language: 'python',
          passedCases: 0,
          totalCases: 0,
          allPassed: !parsed.error,
          timedOut: false,
          runtimeMs: parsed.runtimeMs,
          stdout: parsed.stdout,
          ...(parsed.error ? { error: parsed.error } : {}),
          results: [],
        },
      });
      return;
    }

    if (parsed.error) {
      self.postMessage({
        type: 'done',
        result: {
          mode: 'tests',
          language: 'python',
          passedCases: 0,
          totalCases: cases.length,
          allPassed: false,
          timedOut: false,
          runtimeMs: parsed.runtimeMs,
          stdout: parsed.stdout,
          error: parsed.error,
          results: [],
        },
      });
      return;
    }

    let passedCases = 0;
    const results: SandboxCaseResult[] = parsed.cases.map((c) => {
      const passed = !c.error && compareOutputs(c.actual, c.expected, comparator);
      if (passed) passedCases += 1;
      return {
        index: c.index,
        passed,
        input: c.input,
        expected: c.expected,
        actual: c.actual,
        stdout: c.stdout,
        ...(c.error ? { error: c.error } : {}),
        runtimeMs: c.runtimeMs,
      };
    });

    const combinedStdout = [
      parsed.stdout,
      ...results.map((r) => r.stdout).filter(Boolean),
    ]
      .filter(Boolean)
      .join('\n');

    self.postMessage({
      type: 'done',
      result: {
        mode: 'tests',
        language: 'python',
        passedCases,
        totalCases: cases.length,
        allPassed: cases.length > 0 && passedCases === cases.length,
        timedOut: false,
        runtimeMs: parsed.runtimeMs,
        stdout: combinedStdout,
        results,
      },
    });
  } catch (err) {
    self.postMessage({
      type: 'done',
      result: {
        mode,
        language: 'python',
        passedCases: 0,
        totalCases: cases.length,
        allPassed: false,
        timedOut: false,
        runtimeMs: 0,
        stdout: '',
        error: err instanceof Error ? err.message : String(err),
        results: [],
      },
    });
  }
};
