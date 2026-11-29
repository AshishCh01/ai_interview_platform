"""Phase 4C tests: SM-2 scheduling, coding runner/submit/review-queue APIs, and 42-harness validation."""

import copy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.data.problem_test_cases import PROBLEM_TEST_HARNESSES
from backend.routers import coding_router


class _FieldExpr:
    def __init__(self, name: str):
        self.name = name

    def __eq__(self, other):
        return ("eq", self.name, other)


class _FakeQuery:
    def __init__(self, docs: list):
        self._docs = list(docs)

    async def first_or_none(self):
        return self._docs[0] if self._docs else None

    async def count(self):
        return len(self._docs)

    async def to_list(self):
        return list(self._docs)


def _match_filters(doc, filters) -> bool:
    for f in filters:
        if isinstance(f, tuple) and f[0] == "eq":
            if getattr(doc, f[1], None) != f[2]:
                return False
    return True


def _setup_coding_phase4c_fakes(monkeypatch):
    submissions: list = []
    schedules: list = []

    class FakeSubmission:
        user_id = _FieldExpr("user_id")
        problem_id = _FieldExpr("problem_id")
        status = _FieldExpr("status")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))

        async def insert(self):
            submissions.append(self)
            return self

        async def save(self):
            return self

        async def delete(self):
            if self in submissions:
                submissions.remove(self)

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in submissions if _match_filters(d, filters)])

        @classmethod
        async def find_one(cls, *filters):
            for d in submissions:
                if _match_filters(d, filters):
                    return d
            return None

    class FakeSchedule:
        user_id = _FieldExpr("user_id")
        problem_id = _FieldExpr("problem_id")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))

        async def insert(self):
            schedules.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in schedules if _match_filters(d, filters)])

        @classmethod
        async def find_one(cls, *filters):
            for d in schedules:
                if _match_filters(d, filters):
                    return d
            return None

    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="phase4c@test.ai",
        name="Phase4C Tester",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    monkeypatch.setattr(coding_router, "CodingSubmission", FakeSubmission)
    monkeypatch.setattr(coding_router, "CodingReviewSchedule", FakeSchedule)
    return user, submissions, schedules


def test_compute_sm2_progression_and_reset():
    now = datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc)

    # First good review -> 1 day, reps=1
    s1 = coding_router.compute_sm2(None, "good", now=now)
    assert s1["repetitions"] == 1
    assert s1["interval_days"] == 1
    assert s1["next_review_at"] == now + timedelta(days=1)

    # Second good review -> 6 days, reps=2
    s2 = coding_router.compute_sm2(s1, "good", now=now + timedelta(days=1))
    assert s2["repetitions"] == 2
    assert s2["interval_days"] == 6

    # Third easy review -> interval scales > 6 days and ease increases
    s3 = coding_router.compute_sm2(s2, "easy", now=now + timedelta(days=7))
    assert s3["repetitions"] == 3
    assert s3["interval_days"] > 6
    assert s3["ease_factor"] >= s2["ease_factor"]

    # Again resets repetitions to 0 and interval back to 1 day
    s_again = coding_router.compute_sm2(s3, "again", now=now + timedelta(days=20))
    assert s_again["repetitions"] == 0
    assert s_again["interval_days"] == 1
    assert s_again["ease_factor"] >= 1.3
    assert s_again["ease_factor"] < s3["ease_factor"]


def test_runner_submit_confidence_and_review_queue_endpoints(monkeypatch):
    user, submissions, schedules = _setup_coding_phase4c_fakes(monkeypatch)
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user

    try:
        # 1. Static /coding/review-queue must route cleanly before /problems/{id}
        q_empty = client.get("/coding/review-queue")
        assert q_empty.status_code == 200
        assert q_empty.json() == {"due_now": [], "upcoming": [], "due_count": 0}

        # 2. Runner endpoint returns curated harness for #1 and Playground fallback for #16
        r1 = client.get("/coding/problems/1/runner")
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["has_tests"] is True
        assert d1["function_name"] == "twoSum"
        assert len(d1["sample_cases"]) >= 2
        assert len(d1["test_cases"]) >= 4
        assert "def twoSum" in d1["starter_python"]
        assert "function twoSum" in d1["starter_js"]
        assert "number[]" in d1["starter_ts"]

        r16 = client.get("/coding/problems/16/runner")
        assert r16.status_code == 200
        assert r16.json()["has_tests"] is False
        assert r16.json()["function_name"] == "solve"

        # 3. Reject unsupported languages on /submit
        bad_lang = client.post(
            "/coding/problems/1/submit",
            json={"language": "cpp", "code": "int main(){}", "passed_cases": 1, "total_cases": 1},
        )
        assert bad_lang.status_code == 422

        # 4. Partial submission records wrong_answer without marking solved or scheduling review
        wrong = client.post(
            "/coding/problems/1/submit",
            json={
                "language": "javascript",
                "code": "function twoSum() { return []; }",
                "passed_cases": 1,
                "total_cases": 4,
                "runtime_ms": 4,
            },
        )
        assert wrong.status_code == 200
        w_data = wrong.json()
        assert w_data["accepted"] is False
        assert w_data["status"] == "wrong_answer"
        assert len(schedules) == 0

        # 5. Accepted submission marks solved & schedules SM-2 review
        ok = client.post(
            "/coding/problems/1/submit",
            json={
                "language": "typescript",
                "code": "function twoSum(nums: number[], target: number): number[] { return [0, 1]; }",
                "passed_cases": 4,
                "total_cases": 4,
                "runtime_ms": 7,
            },
        )
        assert ok.status_code == 200
        o_data = ok.json()
        assert o_data["accepted"] is True
        assert o_data["status"] == "accepted"
        assert o_data["review_schedule"]["interval_days"] == 1
        assert len(schedules) == 1

        # 6. Confidence update pushes next review to upcoming, then backdating puts it in due_now
        conf = client.post("/coding/problems/1/confidence", json={"rating": "easy"})
        assert conf.status_code == 200
        assert conf.json()["interval_days"] >= 1

        q_upcoming = client.get("/coding/review-queue").json()
        assert q_upcoming["due_count"] == 0
        assert len(q_upcoming["upcoming"]) == 1

        # Simulate time passing -> appears in due_now and analytics["due_reviews"]
        schedules[0].next_review_at = datetime.now(timezone.utc) - timedelta(hours=2)
        q_due = client.get("/coding/review-queue").json()
        assert q_due["due_count"] == 1
        assert q_due["due_now"][0]["problem_id"] == 1

        analytics = client.get("/coding/analytics").json()
        assert analytics["problems_solved"] == 1
        assert analytics["due_reviews"] == 1
    finally:
        app.dependency_overrides.clear()


def _normalize(val):
    if isinstance(val, list):
        return [_normalize(x) for x in val]
    return val


def _compare(actual, expected, comparator: str) -> bool:
    if comparator == "unordered":
        return sorted(actual) == sorted(expected)
    if comparator == "unordered_nested":
        return sorted(sorted(x) for x in actual) == sorted(sorted(x) for x in expected)
    return actual == expected


def test_all_curated_runner_harnesses_validate_against_canonical_solutions():
    assert len(PROBLEM_TEST_HARNESSES) >= 40

    canonical_solutions = {
        1: """
def twoSum(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], i]
        seen[x] = i
    return []
""",
        2: """
def isPalindrome(s):
    clean = [c.lower() for c in s if c.isalnum()]
    return clean == clean[::-1]
""",
        3: """
def maxProfit(prices):
    mn, best = float('inf'), 0
    for p in prices:
        mn = min(mn, p)
        best = max(best, p - mn)
    return best
""",
        4: """
def maxSubArray(nums):
    cur = best = nums[0]
    for x in nums[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    return best
""",
        5: """
def climbStairs(n):
    a, b = 1, 1
    for _ in range(n - 1):
        a, b = b, a + b
    return b
""",
        7: """
def isValidParentheses(s):
    st = []
    pairs = {')': '(', ']': '[', '}': '{'}
    for ch in s:
        if ch in pairs:
            if not st or st.pop() != pairs[ch]:
                return False
        else:
            st.append(ch)
    return not st
""",
        8: """
def search(nums, target):
    l, r = 0, len(nums) - 1
    while l <= r:
        m = (l + r) // 2
        if nums[m] == target:
            return m
        if nums[m] < target:
            l = m + 1
        else:
            r = m - 1
    return -1
""",
        9: """
def rob(nums):
    p2 = p1 = 0
    for x in nums:
        p2, p1 = p1, max(p1, p2 + x)
    return p1
""",
        10: """
def longestCommonPrefix(strs):
    pref = strs[0]
    for s in strs[1:]:
        while not s.startswith(pref):
            pref = pref[:-1]
            if not pref:
                return ""
    return pref
""",
        12: """
def maxArea(height):
    l, r, best = 0, len(height) - 1, 0
    while l < r:
        best = max(best, min(height[l], height[r]) * (r - l))
        if height[l] < height[r]:
            l += 1
        else:
            r -= 1
    return best
""",
        13: """
def threeSum(nums):
    nums.sort()
    res = []
    for i in range(len(nums)):
        if i > 0 and nums[i] == nums[i - 1]:
            continue
        l, r = i + 1, len(nums) - 1
        while l < r:
            s = nums[i] + nums[l] + nums[r]
            if s < 0:
                l += 1
            elif s > 0:
                r -= 1
            else:
                res.append([nums[i], nums[l], nums[r]])
                l += 1
                while l < r and nums[l] == nums[l - 1]:
                    l += 1
    return res
""",
        14: """
def lengthOfLongestSubstring(s):
    seen, l, best = {}, 0, 0
    for r, ch in enumerate(s):
        if ch in seen and seen[ch] >= l:
            l = seen[ch] + 1
        seen[ch] = r
        best = max(best, r - l + 1)
    return best
""",
        15: """
def mergeIntervals(intervals):
    intervals.sort()
    out = [intervals[0][:]]
    for s, e in intervals[1:]:
        if s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out
""",
        17: """
def numIslands(grid):
    m, n = len(grid), len(grid[0])
    cnt = 0
    def dfs(r, c):
        if r < 0 or r >= m or c < 0 or c >= n or grid[r][c] != "1":
            return
        grid[r][c] = "0"
        dfs(r+1, c); dfs(r-1, c); dfs(r, c+1); dfs(r, c-1)
    for r in range(m):
        for c in range(n):
            if grid[r][c] == "1":
                cnt += 1
                dfs(r, c)
    return cnt
""",
        18: """
def productExceptSelf(nums):
    n = len(nums)
    out = [1] * n
    pref = 1
    for i in range(n):
        out[i] = pref
        pref *= nums[i]
    suf = 1
    for i in range(n - 1, -1, -1):
        out[i] *= suf
        suf *= nums[i]
    return out
""",
        19: """
def coinChange(coins, amount):
    dp = [amount + 1] * (amount + 1)
    dp[0] = 0
    for a in range(1, amount + 1):
        for c in coins:
            if a >= c:
                dp[a] = min(dp[a], dp[a - c] + 1)
    return dp[amount] if dp[amount] <= amount else -1
""",
        20: """
def trap(height):
    l, r = 0, len(height) - 1
    lm = rm = ans = 0
    while l < r:
        if height[l] < height[r]:
            lm = max(lm, height[l])
            ans += lm - height[l]
            l += 1
        else:
            rm = max(rm, height[r])
            ans += rm - height[r]
            r -= 1
    return ans
""",
        21: """
def sortColors(nums):
    l, m, r = 0, 0, len(nums) - 1
    while m <= r:
        if nums[m] == 0:
            nums[l], nums[m] = nums[m], nums[l]
            l += 1; m += 1
        elif nums[m] == 1:
            m += 1
        else:
            nums[m], nums[r] = nums[r], nums[m]
            r -= 1
    return nums
""",
        23: """
def generatePascal(numRows):
    res = []
    for r in range(numRows):
        row = [1] * (r + 1)
        for j in range(1, r):
            row[j] = res[r - 1][j - 1] + res[r - 1][j]
        res.append(row)
    return res
""",
        26: """
def subarraySum(nums, k):
    counts = {0: 1}
    cur = ans = 0
    for x in nums:
        cur += x
        ans += counts.get(cur - k, 0)
        counts[cur] = counts.get(cur, 0) + 1
    return ans
""",
        27: """
def spiralOrder(matrix):
    res = []
    top, bot, left, right = 0, len(matrix) - 1, 0, len(matrix[0]) - 1
    while top <= bot and left <= right:
        for c in range(left, right + 1): res.append(matrix[top][c])
        top += 1
        for r in range(top, bot + 1): res.append(matrix[r][right])
        right -= 1
        if top <= bot:
            for c in range(right, left - 1, -1): res.append(matrix[bot][c])
            bot -= 1
        if left <= right:
            for r in range(bot, top - 1, -1): res.append(matrix[r][left])
            left += 1
    return res
""",
        28: """
def searchRotated(nums, target):
    l, r = 0, len(nums) - 1
    while l <= r:
        m = (l + r) // 2
        if nums[m] == target:
            return m
        if nums[l] <= nums[m]:
            if nums[l] <= target < nums[m]:
                r = m - 1
            else:
                l = m + 1
        else:
            if nums[m] < target <= nums[r]:
                l = m + 1
            else:
                r = m - 1
    return -1
""",
        29: """
def findMin(nums):
    l, r = 0, len(nums) - 1
    while l < r:
        m = (l + r) // 2
        if nums[m] > nums[r]:
            l = m + 1
        else:
            r = m
    return nums[l]
""",
        30: """
def searchMatrix(matrix, target):
    m, n = len(matrix), len(matrix[0])
    l, r = 0, m * n - 1
    while l <= r:
        mid = (l + r) // 2
        val = matrix[mid // n][mid % n]
        if val == target:
            return True
        if val < target:
            l = mid + 1
        else:
            r = mid - 1
    return False
""",
        31: """
import math
def minEatingSpeed(piles, h):
    l, r = 1, max(piles)
    while l < r:
        m = (l + r) // 2
        if sum((p + m - 1) // m for p in piles) <= h:
            r = m
        else:
            l = m + 1
    return l
""",
        34: """
from collections import Counter
def isAnagram(s, t):
    return Counter(s) == Counter(t)
""",
        35: """
from collections import defaultdict
def groupAnagrams(strs):
    g = defaultdict(list)
    for s in strs:
        g[''.join(sorted(s))].append(s)
    return list(g.values())
""",
        49: """
def nextGreaterElement(nums1, nums2):
    nxt = {}
    st = []
    for x in nums2:
        while st and st[-1] < x:
            nxt[st.pop()] = x
        st.append(x)
    return [nxt.get(x, -1) for x in nums1]
""",
        50: """
def dailyTemperatures(temperatures):
    ans = [0] * len(temperatures)
    st = []
    for i, t in enumerate(temperatures):
        while st and temperatures[st[-1]] < t:
            j = st.pop()
            ans[j] = i - j
        st.append(i)
    return ans
""",
        51: """
def evalRPN(tokens):
    st = []
    for tok in tokens:
        if tok in ('+', '-', '*', '/'):
            b, a = st.pop(), st.pop()
            if tok == '+': st.append(a + b)
            elif tok == '-': st.append(a - b)
            elif tok == '*': st.append(a * b)
            else: st.append(int(a / b))
        else:
            st.append(int(tok))
    return st[0]
""",
        55: """
def maxDepth(root):
    if not root or root[0] is None:
        return 0
    nodes = [root[0]]
    q = [(0, 1)]
    # build binary tree from LeetCode level-order array
    if not root:
        return 0
    from collections import deque
    class N:
        def __init__(self, v): self.v=v; self.l=None; self.r=None
    head = N(root[0])
    dq = deque([head])
    i = 1
    while dq and i < len(root):
        cur = dq.popleft()
        if i < len(root) and root[i] is not None:
            cur.l = N(root[i]); dq.append(cur.l)
        i += 1
        if i < len(root) and root[i] is not None:
            cur.r = N(root[i]); dq.append(cur.r)
        i += 1
    def d(node):
        return 0 if not node else 1 + max(d(node.l), d(node.r))
    return d(head)
""",
        59: """
def levelOrder(root):
    if not root or root[0] is None:
        return []
    from collections import deque
    class N:
        def __init__(self, v): self.v=v; self.l=None; self.r=None
    head = N(root[0])
    dq = deque([head])
    i = 1
    while dq and i < len(root):
        cur = dq.popleft()
        if i < len(root) and root[i] is not None:
            cur.l = N(root[i]); dq.append(cur.l)
        i += 1
        if i < len(root) and root[i] is not None:
            cur.r = N(root[i]); dq.append(cur.r)
        i += 1
    out = []
    q = deque([head])
    while q:
        lvl = []
        for _ in range(len(q)):
            n = q.popleft()
            lvl.append(n.v)
            if n.l: q.append(n.l)
            if n.r: q.append(n.r)
        out.append(lvl)
    return out
""",
        66: """
def floodFill(image, sr, sc, color):
    orig = image[sr][sc]
    if orig == color:
        return image
    m, n = len(image), len(image[0])
    def dfs(r, c):
        if r < 0 or r >= m or c < 0 or c >= n or image[r][c] != orig:
            return
        image[r][c] = color
        dfs(r+1,c); dfs(r-1,c); dfs(r,c+1); dfs(r,c-1)
    dfs(sr, sc)
    return image
""",
        68: """
from collections import deque
def canFinish(numCourses, prerequisites):
    adj = [[] for _ in range(numCourses)]
    indeg = [0] * numCourses
    for a, b in prerequisites:
        adj[b].append(a)
        indeg[a] += 1
    q = deque([i for i in range(numCourses) if indeg[i] == 0])
    seen = 0
    while q:
        u = q.popleft()
        seen += 1
        for v in adj[u]:
            indeg[v] -= 1
            if indeg[v] == 0:
                q.append(v)
    return seen == numCourses
""",
        71: """
def findCircleNum(isConnected):
    n = len(isConnected)
    vis = [False] * n
    def dfs(u):
        vis[u] = True
        for v in range(n):
            if isConnected[u][v] == 1 and not vis[v]:
                dfs(v)
    cnt = 0
    for i in range(n):
        if not vis[i]:
            cnt += 1
            dfs(i)
    return cnt
""",
        90: """
import bisect
def lengthOfLIS(nums):
    tails = []
    for x in nums:
        idx = bisect.bisect_left(tails, x)
        if idx == len(tails): tails.append(x)
        else: tails[idx] = x
    return len(tails)
""",
        91: """
def longestCommonSubsequence(text1, text2):
    m, n = len(text1), len(text2)
    dp = [0] * (n + 1)
    for i in range(1, m + 1):
        prev = 0
        for j in range(1, n + 1):
            tmp = dp[j]
            if text1[i - 1] == text2[j - 1]:
                dp[j] = prev + 1
            else:
                dp[j] = max(dp[j], dp[j - 1])
            prev = tmp
    return dp[n]
""",
        94: """
def wordBreak(s, wordDict):
    words = set(wordDict)
    dp = [False] * (len(s) + 1)
    dp[0] = True
    for i in range(1, len(s) + 1):
        for j in range(i):
            if dp[j] and s[j:i] in words:
                dp[i] = True
                break
    return dp[len(s)]
""",
        164: """
def findMaximumXOR(nums):
    ans = mask = 0
    for bit in range(30, -1, -1):
        mask |= (1 << bit)
        prefixes = {x & mask for x in nums}
        cand = ans | (1 << bit)
        if any((cand ^ p) in prefixes for p in prefixes):
            ans = cand
    return ans
""",
        196: """
def singleNumber(nums):
    x = 0
    for v in nums: x ^= v
    return x
""",
        197: """
def hammingWeight(n):
    return bin(n).count('1')
""",
        198: """
def countBits(n):
    dp = [0] * (n + 1)
    for i in range(1, n + 1):
        dp[i] = dp[i >> 1] + (i & 1)
    return dp
""",
        199: """
def isPowerOfTwo(n):
    return n > 0 and (n & (n - 1)) == 0
""",
    }

    assert set(canonical_solutions.keys()) == set(PROBLEM_TEST_HARNESSES.keys())

    for pid, harness in PROBLEM_TEST_HARNESSES.items():
        ns: dict = {}
        exec(compile(canonical_solutions[pid], f"<problem-{pid}>", "exec"), ns)
        fn = ns[harness["function_name"]]
        for tc in harness["test_cases"]:
            args = copy.deepcopy(tc["input"])
            actual = fn(*args)
            assert _compare(actual, tc["expected"], harness["comparator"]), (
                f"Problem #{pid} failed on {tc['input']}: got {actual!r}, expected {tc['expected']!r}"
            )
