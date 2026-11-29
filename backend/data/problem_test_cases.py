"""Curated in-browser test harnesses (Python / JS / TS) for core DSA Roadmap problems."""

from typing import Any, Optional


def _harness(
    function_name: str,
    py_sig: str,
    js_sig: str,
    ts_sig: str,
    ts_default_return: str,
    sample_cases: list[dict[str, Any]],
    extra_cases: list[dict[str, Any]],
    comparator: str = "exact",
    note: str = "",
) -> dict[str, Any]:
    py_note = f"    # {note}\n" if note else ""
    js_note = f"  // {note}\n" if note else ""
    return {
        "function_name": function_name,
        "comparator": comparator,
        "starter_python": f"def {function_name}({py_sig}):\n{py_note}    pass\n",
        "starter_js": f"function {function_name}({js_sig}) {{\n{js_note}}}\n",
        "starter_ts": f"function {function_name}({ts_sig}) {{\n{js_note}  return {ts_default_return};\n}}\n",
        "sample_cases": sample_cases,
        "test_cases": [*sample_cases, *extra_cases],
    }


PROBLEM_TEST_HARNESSES: dict[int, dict[str, Any]] = {
    # ── Arrays (13) ───────────────────────────────────────────────────────────
    1: _harness(
        "twoSum",
        "nums: list[int], target: int",
        "nums, target",
        "nums: number[], target: number): number[]",
        "[]",
        [
            {"input": [[2, 7, 11, 15], 9], "expected": [0, 1]},
            {"input": [[3, 2, 4], 6], "expected": [1, 2]},
        ],
        [
            {"input": [[3, 3], 6], "expected": [0, 1]},
            {"input": [[-1, -2, -3, -4, -5], -8], "expected": [2, 4]},
        ],
        comparator="unordered",
    ),
    3: _harness(
        "maxProfit",
        "prices: list[int]",
        "prices",
        "prices: number[]): number",
        "0",
        [
            {"input": [[7, 1, 5, 3, 6, 4]], "expected": 5},
            {"input": [[7, 6, 4, 3, 1]], "expected": 0},
        ],
        [
            {"input": [[2, 4, 1]], "expected": 2},
            {"input": [[1]], "expected": 0},
        ],
    ),
    4: _harness(
        "maxSubArray",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[-2, 1, -3, 4, -1, 2, 1, -5, 4]], "expected": 6},
            {"input": [[1]], "expected": 1},
        ],
        [
            {"input": [[5, 4, -1, 7, 8]], "expected": 23},
            {"input": [[-3, -2, -5]], "expected": -2},
        ],
    ),
    8: _harness(
        "search",
        "nums: list[int], target: int",
        "nums, target",
        "nums: number[], target: number): number",
        "-1",
        [
            {"input": [[-1, 0, 3, 5, 9, 12], 9], "expected": 4},
            {"input": [[-1, 0, 3, 5, 9, 12], 2], "expected": -1},
        ],
        [
            {"input": [[5], 5], "expected": 0},
            {"input": [[1, 2, 3, 4], 1], "expected": 0},
        ],
    ),
    12: _harness(
        "maxArea",
        "height: list[int]",
        "height",
        "height: number[]): number",
        "0",
        [
            {"input": [[1, 8, 6, 2, 5, 4, 8, 3, 7]], "expected": 49},
            {"input": [[1, 1]], "expected": 1},
        ],
        [
            {"input": [[4, 3, 2, 1, 4]], "expected": 16},
            {"input": [[1, 2, 1]], "expected": 2},
        ],
    ),
    13: _harness(
        "threeSum",
        "nums: list[int]",
        "nums",
        "nums: number[]): number[][]",
        "[]",
        [
            {"input": [[-1, 0, 1, 2, -1, -4]], "expected": [[-1, -1, 2], [-1, 0, 1]]},
            {"input": [[0, 1, 1]], "expected": []},
        ],
        [
            {"input": [[0, 0, 0]], "expected": [[0, 0, 0]]},
            {"input": [[-2, 0, 1, 1, 2]], "expected": [[-2, 0, 2], [-2, 1, 1]]},
        ],
        comparator="unordered_nested",
    ),
    15: _harness(
        "mergeIntervals",
        "intervals: list[list[int]]",
        "intervals",
        "intervals: number[][]): number[][]",
        "[]",
        [
            {"input": [[[1, 3], [2, 6], [8, 10], [15, 18]]], "expected": [[1, 6], [8, 10], [15, 18]]},
            {"input": [[[1, 4], [4, 5]]], "expected": [[1, 5]]},
        ],
        [
            {"input": [[[1, 4], [0, 4]]], "expected": [[0, 4]]},
            {"input": [[[1, 4], [2, 3]]], "expected": [[1, 4]]},
        ],
    ),
    18: _harness(
        "productExceptSelf",
        "nums: list[int]",
        "nums",
        "nums: number[]): number[]",
        "[]",
        [
            {"input": [[1, 2, 3, 4]], "expected": [24, 12, 8, 6]},
            {"input": [[-1, 1, 0, -3, 3]], "expected": [0, 0, 9, 0, 0]},
        ],
        [
            {"input": [[2, 3]], "expected": [3, 2]},
            {"input": [[0, 0]], "expected": [0, 0]},
        ],
    ),
    20: _harness(
        "trap",
        "height: list[int]",
        "height",
        "height: number[]): number",
        "0",
        [
            {"input": [[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], "expected": 6},
            {"input": [[4, 2, 0, 3, 2, 5]], "expected": 9},
        ],
        [
            {"input": [[1, 2, 3]], "expected": 0},
            {"input": [[3, 0, 2, 0, 4]], "expected": 7},
        ],
    ),
    21: _harness(
        "sortColors",
        "nums: list[int]",
        "nums",
        "nums: number[]): number[]",
        "[]",
        [
            {"input": [[2, 0, 2, 1, 1, 0]], "expected": [0, 0, 1, 1, 2, 2]},
            {"input": [[2, 0, 1]], "expected": [0, 1, 2]},
        ],
        [
            {"input": [[0]], "expected": [0]},
            {"input": [[1, 2, 0, 1, 2, 0]], "expected": [0, 0, 1, 1, 2, 2]},
        ],
        note="Return the sorted array.",
    ),
    23: _harness(
        "generatePascal",
        "numRows: int",
        "numRows",
        "numRows: number): number[][]",
        "[]",
        [
            {"input": [5], "expected": [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1]]},
            {"input": [1], "expected": [[1]]},
        ],
        [
            {"input": [3], "expected": [[1], [1, 1], [1, 2, 1]]},
        ],
    ),
    26: _harness(
        "subarraySum",
        "nums: list[int], k: int",
        "nums, k",
        "nums: number[], k: number): number",
        "0",
        [
            {"input": [[1, 1, 1], 2], "expected": 2},
            {"input": [[1, 2, 3], 3], "expected": 2},
        ],
        [
            {"input": [[1, -1, 0], 0], "expected": 3},
            {"input": [[3, 4, 7, 2, -3, 1, 4, 2], 7], "expected": 4},
        ],
    ),
    27: _harness(
        "spiralOrder",
        "matrix: list[list[int]]",
        "matrix",
        "matrix: number[][]): number[]",
        "[]",
        [
            {"input": [[[1, 2, 3], [4, 5, 6], [7, 8, 9]]], "expected": [1, 2, 3, 6, 9, 8, 7, 4, 5]},
            {"input": [[[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]], "expected": [1, 2, 3, 4, 8, 12, 11, 10, 9, 5, 6, 7]},
        ],
        [
            {"input": [[[1]]], "expected": [1]},
            {"input": [[[1], [2], [3]]], "expected": [1, 2, 3]},
        ],
    ),

    # ── Binary Search (4) ─────────────────────────────────────────────────────
    28: _harness(
        "searchRotated",
        "nums: list[int], target: int",
        "nums, target",
        "nums: number[], target: number): number",
        "-1",
        [
            {"input": [[4, 5, 6, 7, 0, 1, 2], 0], "expected": 4},
            {"input": [[4, 5, 6, 7, 0, 1, 2], 3], "expected": -1},
        ],
        [
            {"input": [[1], 0], "expected": -1},
            {"input": [[5, 1, 3], 5], "expected": 0},
        ],
    ),
    29: _harness(
        "findMin",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[3, 4, 5, 1, 2]], "expected": 1},
            {"input": [[4, 5, 6, 7, 0, 1, 2]], "expected": 0},
        ],
        [
            {"input": [[11, 13, 15, 17]], "expected": 11},
            {"input": [[2, 1]], "expected": 1},
        ],
    ),
    30: _harness(
        "searchMatrix",
        "matrix: list[list[int]], target: int",
        "matrix, target",
        "matrix: number[][], target: number): boolean",
        "false",
        [
            {"input": [[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 3], "expected": True},
            {"input": [[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 13], "expected": False},
        ],
        [
            {"input": [[[1]], 1], "expected": True},
            {"input": [[[1, 3]], 2], "expected": False},
        ],
    ),
    31: _harness(
        "minEatingSpeed",
        "piles: list[int], h: int",
        "piles, h",
        "piles: number[], h: number): number",
        "0",
        [
            {"input": [[3, 6, 7, 11], 8], "expected": 4},
            {"input": [[30, 11, 23, 4, 20], 5], "expected": 30},
        ],
        [
            {"input": [[30, 11, 23, 4, 20], 6], "expected": 23},
            {"input": [[1000000000], 2], "expected": 500000000},
        ],
    ),

    # ── Strings (6) ───────────────────────────────────────────────────────────
    2: _harness(
        "isPalindrome",
        "s: str",
        "s",
        "s: string): boolean",
        "false",
        [
            {"input": ["A man, a plan, a canal: Panama"], "expected": True},
            {"input": ["race a car"], "expected": False},
        ],
        [
            {"input": [" "], "expected": True},
            {"input": ["0P"], "expected": False},
        ],
    ),
    7: _harness(
        "isValidParentheses",
        "s: str",
        "s",
        "s: string): boolean",
        "false",
        [
            {"input": ["()"], "expected": True},
            {"input": ["()[]{}"], "expected": True},
        ],
        [
            {"input": ["(]"], "expected": False},
            {"input": ["([)]"], "expected": False},
            {"input": ["{[]}"], "expected": True},
        ],
    ),
    10: _harness(
        "longestCommonPrefix",
        "strs: list[str]",
        "strs",
        "strs: string[]): string",
        '""',
        [
            {"input": [["flower", "flow", "flight"]], "expected": "fl"},
            {"input": [["dog", "racecar", "car"]], "expected": ""},
        ],
        [
            {"input": [["interspecies", "interstellar", "interstate"]], "expected": "inters"},
            {"input": [["a"]], "expected": "a"},
        ],
    ),
    14: _harness(
        "lengthOfLongestSubstring",
        "s: str",
        "s",
        "s: string): number",
        "0",
        [
            {"input": ["abcabcbb"], "expected": 3},
            {"input": ["bbbbb"], "expected": 1},
        ],
        [
            {"input": ["pwwkew"], "expected": 3},
            {"input": [""], "expected": 0},
        ],
    ),
    34: _harness(
        "isAnagram",
        "s: str, t: str",
        "s, t",
        "s: string, t: string): boolean",
        "false",
        [
            {"input": ["anagram", "nagaram"], "expected": True},
            {"input": ["rat", "car"], "expected": False},
        ],
        [
            {"input": ["a", "ab"], "expected": False},
            {"input": ["listen", "silent"], "expected": True},
        ],
    ),
    35: _harness(
        "groupAnagrams",
        "strs: list[str]",
        "strs",
        "strs: string[]): string[][]",
        "[]",
        [
            {"input": [["eat", "tea", "tan", "ate", "nat", "bat"]], "expected": [["bat"], ["nat", "tan"], ["ate", "eat", "tea"]]},
            {"input": [[""]], "expected": [[""]]},
        ],
        [
            {"input": [["a"]], "expected": [["a"]]},
        ],
        comparator="unordered_nested",
    ),

    # ── Stacks & Queues (3) ───────────────────────────────────────────────────
    49: _harness(
        "nextGreaterElement",
        "nums1: list[int], nums2: list[int]",
        "nums1, nums2",
        "nums1: number[], nums2: number[]): number[]",
        "[]",
        [
            {"input": [[4, 1, 2], [1, 3, 4, 2]], "expected": [-1, 3, -1]},
            {"input": [[2, 4], [1, 2, 3, 4]], "expected": [3, -1]},
        ],
        [
            {"input": [[1], [1]], "expected": [-1]},
        ],
    ),
    50: _harness(
        "dailyTemperatures",
        "temperatures: list[int]",
        "temperatures",
        "temperatures: number[]): number[]",
        "[]",
        [
            {"input": [[73, 74, 75, 71, 69, 72, 76, 73]], "expected": [1, 1, 4, 2, 1, 1, 0, 0]},
            {"input": [[30, 40, 50, 60]], "expected": [1, 1, 1, 0]},
        ],
        [
            {"input": [[30, 60, 90]], "expected": [1, 1, 0]},
            {"input": [[90, 80, 70]], "expected": [0, 0, 0]},
        ],
    ),
    51: _harness(
        "evalRPN",
        "tokens: list[str]",
        "tokens",
        "tokens: string[]): number",
        "0",
        [
            {"input": [["2", "1", "+", "3", "*"]], "expected": 9},
            {"input": [["4", "13", "5", "/", "+"]], "expected": 6},
        ],
        [
            {"input": [["10", "6", "9", "3", "+", "-11", "*", "/", "*", "17", "+", "5", "+"]], "expected": 22},
        ],
    ),

    # ── Trees & Graphs (6, JSON-serializable encodings) ───────────────────────
    55: _harness(
        "maxDepth",
        "root: list[int | None]",
        "root",
        "root: (number | null)[]): number",
        "0",
        [
            {"input": [[3, 9, 20, None, None, 15, 7]], "expected": 3},
            {"input": [[1, None, 2]], "expected": 2},
        ],
        [
            {"input": [[]], "expected": 0},
            {"input": [[1]], "expected": 1},
        ],
        note="root is encoded as a level-order array (None/null for missing nodes).",
    ),
    59: _harness(
        "levelOrder",
        "root: list[int | None]",
        "root",
        "root: (number | null)[]): number[][]",
        "[]",
        [
            {"input": [[3, 9, 20, None, None, 15, 7]], "expected": [[3], [9, 20], [15, 7]]},
            {"input": [[1]], "expected": [[1]]},
        ],
        [
            {"input": [[]], "expected": []},
        ],
        note="root is encoded as a level-order array (None/null for missing nodes).",
    ),
    17: _harness(
        "numIslands",
        "grid: list[list[str]]",
        "grid",
        "grid: string[][]): number",
        "0",
        [
            {"input": [[["1", "1", "1", "1", "0"], ["1", "1", "0", "1", "0"], ["1", "1", "0", "0", "0"], ["0", "0", "0", "0", "0"]]], "expected": 1},
            {"input": [[["1", "1", "0", "0", "0"], ["1", "1", "0", "0", "0"], ["0", "0", "1", "0", "0"], ["0", "0", "0", "1", "1"]]], "expected": 3},
        ],
        [
            {"input": [[["0"]]], "expected": 0},
        ],
    ),
    66: _harness(
        "floodFill",
        "image: list[list[int]], sr: int, sc: int, color: int",
        "image, sr, sc, color",
        "image: number[][], sr: number, sc: number, color: number): number[][]",
        "[]",
        [
            {"input": [[[1, 1, 1], [1, 1, 0], [1, 0, 1]], 1, 1, 2], "expected": [[2, 2, 2], [2, 2, 0], [2, 0, 1]]},
            {"input": [[[0, 0, 0], [0, 0, 0]], 0, 0, 0], "expected": [[0, 0, 0], [0, 0, 0]]},
        ],
        [
            {"input": [[[1]], 0, 0, 3], "expected": [[3]]},
        ],
    ),
    68: _harness(
        "canFinish",
        "numCourses: int, prerequisites: list[list[int]]",
        "numCourses, prerequisites",
        "numCourses: number, prerequisites: number[][]): boolean",
        "false",
        [
            {"input": [2, [[1, 0]]], "expected": True},
            {"input": [2, [[1, 0], [0, 1]]], "expected": False},
        ],
        [
            {"input": [4, [[1, 0], [2, 1], [3, 2]]], "expected": True},
            {"input": [3, [[0, 1], [1, 2], [2, 0]]], "expected": False},
        ],
    ),
    71: _harness(
        "findCircleNum",
        "isConnected: list[list[int]]",
        "isConnected",
        "isConnected: number[][]): number",
        "0",
        [
            {"input": [[[1, 1, 0], [1, 1, 0], [0, 0, 1]]], "expected": 2},
            {"input": [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]], "expected": 3},
        ],
        [
            {"input": [[[1, 1, 1], [1, 1, 1], [1, 1, 1]]], "expected": 1},
        ],
    ),

    # ── Dynamic Programming (5) ───────────────────────────────────────────────
    5: _harness(
        "climbStairs",
        "n: int",
        "n",
        "n: number): number",
        "0",
        [
            {"input": [2], "expected": 2},
            {"input": [3], "expected": 3},
        ],
        [
            {"input": [1], "expected": 1},
            {"input": [5], "expected": 8},
            {"input": [10], "expected": 89},
        ],
    ),
    9: _harness(
        "rob",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[1, 2, 3, 1]], "expected": 4},
            {"input": [[2, 7, 9, 3, 1]], "expected": 12},
        ],
        [
            {"input": [[2, 1, 1, 2]], "expected": 4},
            {"input": [[5]], "expected": 5},
        ],
    ),
    19: _harness(
        "coinChange",
        "coins: list[int], amount: int",
        "coins, amount",
        "coins: number[], amount: number): number",
        "-1",
        [
            {"input": [[1, 2, 5], 11], "expected": 3},
            {"input": [[2], 3], "expected": -1},
        ],
        [
            {"input": [[1], 0], "expected": 0},
            {"input": [[1, 3, 4], 6], "expected": 2},
        ],
    ),
    90: _harness(
        "lengthOfLIS",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[10, 9, 2, 5, 3, 7, 101, 18]], "expected": 4},
            {"input": [[0, 1, 0, 3, 2, 3]], "expected": 4},
        ],
        [
            {"input": [[7, 7, 7, 7, 7]], "expected": 1},
        ],
    ),
    91: _harness(
        "longestCommonSubsequence",
        "text1: str, text2: str",
        "text1, text2",
        "text1: string, text2: string): number",
        "0",
        [
            {"input": ["abcde", "ace"], "expected": 3},
            {"input": ["abc", "abc"], "expected": 3},
        ],
        [
            {"input": ["abc", "def"], "expected": 0},
        ],
    ),

    # ── Tries / Word Break & Max XOR (2) ──────────────────────────────────────
    94: _harness(
        "wordBreak",
        "s: str, wordDict: list[str]",
        "s, wordDict",
        "s: string, wordDict: string[]): boolean",
        "false",
        [
            {"input": ["leetcode", ["leet", "code"]], "expected": True},
            {"input": ["applepenapple", ["apple", "pen"]], "expected": True},
        ],
        [
            {"input": ["catsandog", ["cats", "dog", "sand", "and", "cat"]], "expected": False},
        ],
    ),
    164: _harness(
        "findMaximumXOR",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[3, 10, 5, 25, 2, 8]], "expected": 28},
            {"input": [[14, 70, 53, 83, 49, 91, 36, 80, 92, 51, 66, 70]], "expected": 127},
        ],
        [
            {"input": [[0]], "expected": 0},
        ],
    ),

    # ── Bit Manipulation (4) ──────────────────────────────────────────────────
    196: _harness(
        "singleNumber",
        "nums: list[int]",
        "nums",
        "nums: number[]): number",
        "0",
        [
            {"input": [[2, 2, 1]], "expected": 1},
            {"input": [[4, 1, 2, 1, 2]], "expected": 4},
        ],
        [
            {"input": [[1]], "expected": 1},
        ],
    ),
    197: _harness(
        "hammingWeight",
        "n: int",
        "n",
        "n: number): number",
        "0",
        [
            {"input": [11], "expected": 3},
            {"input": [128], "expected": 1},
        ],
        [
            {"input": [2147483645], "expected": 30},
        ],
    ),
    198: _harness(
        "countBits",
        "n: int",
        "n",
        "n: number): number[]",
        "[]",
        [
            {"input": [2], "expected": [0, 1, 1]},
            {"input": [5], "expected": [0, 1, 1, 2, 1, 2]},
        ],
        [
            {"input": [0], "expected": [0]},
        ],
    ),
    199: _harness(
        "isPowerOfTwo",
        "n: int",
        "n",
        "n: number): boolean",
        "false",
        [
            {"input": [1], "expected": True},
            {"input": [16], "expected": True},
        ],
        [
            {"input": [3], "expected": False},
            {"input": [0], "expected": False},
            {"input": [-16], "expected": False},
        ],
    ),
}


def get_problem_runner(problem_id: int, problem: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Return structured runner metadata & test cases for browser execution (or Playground fallback)."""
    harness = PROBLEM_TEST_HARNESSES.get(problem_id)
    if harness:
        return {
            "problem_id": problem_id,
            "has_tests": True,
            **harness,
        }

    title = (problem or {}).get("title") or f"Problem #{problem_id}"
    return {
        "problem_id": problem_id,
        "has_tests": False,
        "function_name": "solve",
        "comparator": "exact",
        "starter_python": f"# {title}\n# Custom Playground mode — write code or define solve() and run.\n\ndef solve():\n    print('Running {title} in Python sandbox')\n",
        "starter_js": f"// {title}\n// Custom Playground mode — write code or define solve() and run.\n\nfunction solve() {{\n  console.log('Running {title} in JS sandbox');\n}}\n",
        "starter_ts": f"// {title}\n// Custom Playground mode — write code or define solve() and run.\n\nfunction solve(): void {{\n  console.log('Running {title} in TS sandbox');\n}}\n",
        "sample_cases": [],
        "test_cases": [],
    }
