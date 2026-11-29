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
  executeSanitizedJs({
    mode,
    language: 'javascript',
    jsCode: code,
    functionName,
    cases,
    comparator,
  });
};
