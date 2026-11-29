import ts from 'typescript';
import type { ComparatorType, SandboxTestCase } from './comparator';
import { executeSanitizedJs } from './runnerCore';

interface WorkerPayload {
  mode: 'tests' | 'playground';
  language: 'javascript' | 'typescript';
  code: string;
  functionName: string;
  cases: SandboxTestCase[];
  comparator: ComparatorType;
}

self.onmessage = (event: MessageEvent<WorkerPayload>) => {
  const { mode, code, functionName, cases, comparator } = event.data;
  try {
    const transpiled = ts.transpileModule(code, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.None,
        removeComments: false,
      },
    });
    executeSanitizedJs({
      mode,
      language: 'typescript',
      jsCode: transpiled.outputText,
      functionName,
      cases,
      comparator,
    });
  } catch (err) {
    self.postMessage({
      type: 'done',
      result: {
        mode,
        language: 'typescript',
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
