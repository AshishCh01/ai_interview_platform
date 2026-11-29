import { compareOutputs, type ComparatorType, type SandboxCaseResult, type SandboxTestCase } from './comparator';

export interface CoreExecPayload {
  mode: 'tests' | 'playground';
  language: 'javascript' | 'typescript';
  jsCode: string;
  functionName: string;
  cases: SandboxTestCase[];
  comparator: ComparatorType;
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function cloneArgs(input: unknown[]): unknown[] {
  try {
    return JSON.parse(JSON.stringify(input)) as unknown[];
  } catch {
    return [...input];
  }
}

export function executeSanitizedJs(payload: CoreExecPayload): void {
  const { mode, language, jsCode, functionName, cases, comparator } = payload;

  try {
    self.postMessage({ type: 'ready' });

    const runLogs: string[] = [];
    const customConsole = {
      log: (...args: unknown[]) => runLogs.push(args.map(formatLogArg).join(' ')),
      info: (...args: unknown[]) => runLogs.push(args.map(formatLogArg).join(' ')),
      warn: (...args: unknown[]) => runLogs.push(args.map(formatLogArg).join(' ')),
      error: (...args: unknown[]) => runLogs.push(args.map(formatLogArg).join(' ')),
    };

    const sanitizedJs = jsCode.replace(
      /^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm,
      '',
    );

    if (mode === 'playground') {
      const t0 = performance.now();
      const factory = new Function(
        'console',
        `"use strict";\n${sanitizedJs}\nreturn typeof ${functionName} === "function" ? ${functionName}() : undefined;`,
      );
      const ret = factory(customConsole);
      const elapsed = Math.round((performance.now() - t0) * 100) / 100;
      if (ret !== undefined) {
        runLogs.push(`Return: ${formatLogArg(ret)}`);
      }
      self.postMessage({
        type: 'done',
        result: {
          mode: 'playground',
          language,
          passedCases: 0,
          totalCases: 0,
          allPassed: true,
          timedOut: false,
          runtimeMs: elapsed,
          stdout: runLogs.join('\n'),
          results: [],
        },
      });
      return;
    }

    const fnFactory = new Function(
      'console',
      `"use strict";\n${sanitizedJs}\nif (typeof ${functionName} !== "function") {\n  throw new Error("Function '${functionName}' is not defined.");\n}\nreturn ${functionName};`,
    );

    const results: SandboxCaseResult[] = [];
    const suiteStart = performance.now();
    let passedCases = 0;

    const targetFn = fnFactory(customConsole) as (...args: unknown[]) => unknown;

    for (let i = 0; i < cases.length; i += 1) {
      const tc = cases[i];
      const caseLogsStart = runLogs.length;
      const args = cloneArgs(tc.input);
      const t0 = performance.now();
      let actual: unknown = undefined;
      let passed = false;
      let errMsg: string | undefined;

      try {
        actual = targetFn(...args);
        passed = compareOutputs(actual, tc.expected, comparator);
        if (passed) passedCases += 1;
      } catch (err) {
        errMsg = err instanceof Error ? err.message : String(err);
      }

      const runtimeMs = Math.round((performance.now() - t0) * 100) / 100;
      const caseStdout = runLogs.slice(caseLogsStart).join('\n');
      results.push({
        index: i + 1,
        passed,
        input: tc.input,
        expected: tc.expected,
        actual,
        stdout: caseStdout,
        ...(errMsg ? { error: errMsg } : {}),
        runtimeMs,
      });
    }

    const totalMs = Math.round((performance.now() - suiteStart) * 100) / 100;
    self.postMessage({
      type: 'done',
      result: {
        mode: 'tests',
        language,
        passedCases,
        totalCases: cases.length,
        allPassed: cases.length > 0 && passedCases === cases.length,
        timedOut: false,
        runtimeMs: totalMs,
        stdout: runLogs.join('\n'),
        results,
      },
    });
  } catch (err) {
    self.postMessage({
      type: 'done',
      result: {
        mode,
        language,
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
}
