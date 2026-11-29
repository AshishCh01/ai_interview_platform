import { authFetch } from '@/services/api';

export interface PracticeTarget {
  to: string;
  label: string;
  isCoding: boolean;
}

const TOPIC_TO_CODING: Array<{ keywords: string[]; category: string; search: string }> = [
  { keywords: ['graph', 'bfs', 'dfs', 'dijkstra', 'topological', 'union', 'cycle'], category: 'graphs', search: 'graph' },
  { keywords: ['dynamic programming', 'dp', 'knapsack', 'memoization', 'subsequence'], category: 'dynamic_programming', search: '' },
  { keywords: ['binary search', 'monotonic'], category: 'binary_search', search: 'search' },
  { keywords: ['trie', 'prefix tree', 'autocomplete'], category: 'tries', search: 'trie' },
  { keywords: ['tree', 'bst', 'avl', 'segment'], category: 'trees', search: 'tree' },
  { keywords: ['linked list', 'pointer'], category: 'linked_lists', search: 'list' },
  { keywords: ['stack', 'queue'], category: 'stacks_queues', search: '' },
  { keywords: ['heap', 'priority queue', 'median', 'top-k', 'top k'], category: 'heaps', search: '' },
  { keywords: ['backtrack', 'permutation', 'subset', 'n-queens'], category: 'backtracking', search: '' },
  { keywords: ['greedy', 'interval'], category: 'greedy', search: '' },
  { keywords: ['bit', 'xor'], category: 'bit_manipulation', search: '' },
  { keywords: ['string', 'palindrome', 'anagram', 'substring'], category: 'strings', search: '' },
  { keywords: ['lru', 'lfu', 'cache design', 'hash map', 'hashmap', 'hash'], category: 'design', search: 'cache' },
  { keywords: ['array', 'matrix', 'sliding window', 'two pointer', 'sorting', 'subarray'], category: 'arrays', search: '' },
];

export function getWeakTopicPracticeTarget(
  topic?: string | null,
  roundType?: string | null,
): PracticeTarget {
  const rawTopic = (topic || '').trim();
  const tLow = rawTopic.toLowerCase();
  const rLow = (roundType || '').toLowerCase();

  for (const rule of TOPIC_TO_CODING) {
    if (rule.keywords.some((kw) => tLow.includes(kw))) {
      // Avoid mapping pure system-design topics like "CDN cache strategy" into coding unless DSA/technical
      if (rLow === 'system_design' && rule.category === 'design' && !tLow.includes('lru') && !tLow.includes('lfu')) {
        break;
      }
      const params = new URLSearchParams({ category: rule.category });
      if (rule.search) {
        params.set('search', rule.search);
      }
      return {
        to: `/coding?${params.toString()}`,
        label: 'Practice Weak Topic in Coding',
        isCoding: true,
      };
    }
  }

  if (rLow === 'dsa') {
    return {
      to: '/coding',
      label: 'Practice Weak Topic in Coding',
      isCoding: true,
    };
  }

  return {
    to: '/practice-interview',
    label: 'Practice in Question Bank',
    isCoding: false,
  };
}

export async function downloadSessionExport(
  sessionId: string,
  format: 'pdf' | 'md',
): Promise<void> {
  const res = await authFetch(`/ai-interview/sessions/${encodeURIComponent(sessionId)}/export?format=${format}`);
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.detail || `Failed to export ${format.toUpperCase()} (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const shortId = sessionId.slice(-6);
  a.href = url;
  a.download = `probeai-interview-${shortId}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
