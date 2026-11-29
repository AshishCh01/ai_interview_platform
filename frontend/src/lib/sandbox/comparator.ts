export type SandboxLanguage = 'python' | 'javascript' | 'typescript';
export type ComparatorType = 'exact' | 'unordered' | 'unordered_nested';

export interface SandboxTestCase {
  input: unknown[];
  expected: unknown;
}

export interface SandboxCaseResult {
  index: number;
  passed: boolean;
  input: unknown[];
  expected: unknown;
  actual: unknown;
  stdout: string;
  error?: string;
  runtimeMs: number;
}

export interface SandboxRunResponse {
  mode: 'tests' | 'playground';
  language: SandboxLanguage;
  passedCases: number;
  totalCases: number;
  allPassed: boolean;
  timedOut: boolean;
  runtimeMs: number;
  stdout: string;
  error?: string;
  results: SandboxCaseResult[];
}

function normalizeValue(val: unknown): unknown {
  if (typeof val === 'number') {
    return Object.is(val, -0) ? 0 : val;
  }
  if (Array.isArray(val)) {
    return val.map(normalizeValue);
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = normalizeValue((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

function canonicalKey(val: unknown): string {
  return JSON.stringify(normalizeValue(val));
}

export function deepEqual(a: unknown, b: unknown): boolean {
  const na = normalizeValue(a);
  const nb = normalizeValue(b);
  if (typeof na === 'number' && typeof nb === 'number') {
    if (Number.isNaN(na) && Number.isNaN(nb)) return true;
    return Math.abs(na - nb) <= 1e-6;
  }
  if (Array.isArray(na) && Array.isArray(nb)) {
    if (na.length !== nb.length) return false;
    return na.every((item, idx) => deepEqual(item, nb[idx]));
  }
  if (na && nb && typeof na === 'object' && typeof nb === 'object') {
    const keysA = Object.keys(na as Record<string, unknown>);
    const keysB = Object.keys(nb as Record<string, unknown>);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) =>
      deepEqual(
        (na as Record<string, unknown>)[k],
        (nb as Record<string, unknown>)[k],
      ),
    );
  }
  return na === nb;
}

export function compareOutputs(
  actual: unknown,
  expected: unknown,
  comparator: ComparatorType = 'exact',
): boolean {
  if (comparator === 'unordered' && Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) return false;
    const sortedA = [...actual].map(canonicalKey).sort();
    const sortedB = [...expected].map(canonicalKey).sort();
    return sortedA.every((item, idx) => item === sortedB[idx]);
  }

  if (comparator === 'unordered_nested' && Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) return false;
    const normList = (arr: unknown[]) =>
      arr
        .map((inner) =>
          Array.isArray(inner) ? JSON.stringify([...inner].map(normalizeValue).sort((x, y) => canonicalKey(x).localeCompare(canonicalKey(y)))) : canonicalKey(inner),
        )
        .sort();
    const sortedA = normList(actual);
    const sortedB = normList(expected);
    return sortedA.every((item, idx) => item === sortedB[idx]);
  }

  return deepEqual(actual, expected);
}
