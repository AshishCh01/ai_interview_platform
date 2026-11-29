"""Distributed per-session turn locks (Redis when configured, MongoDB TTL lease by default, asyncio fallback)."""

import asyncio
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from weakref import WeakValueDictionary

from pymongo import ASCENDING, ReturnDocument
from pymongo.errors import DuplicateKeyError

from backend.core.config import get_settings
from backend.core.database import get_mongo_client, get_mongo_db_name

logger = logging.getLogger(__name__)

SESSION_LOCKS_COLLECTION = "session_locks"
DEFAULT_LEASE_SECONDS = 60.0
DEFAULT_ACQUIRE_TIMEOUT = 30.0

_REDIS_RELEASE_LUA = """
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
"""


class SessionLockTimeoutError(TimeoutError):
    """Raised when a distributed session lock cannot be acquired within timeout."""


class DistributedSessionLock:
    """Async session lock backed by Redis, MongoDB TTL lease, or local asyncio.Lock."""

    _ttl_index_clients: set[int] = set()
    _ttl_index_lock: Optional[asyncio.Lock] = None
    _redis_client: Any = None
    _redis_url_cached: Optional[str] = None
    _redis_warned: bool = False

    def __init__(
        self,
        session_id: str,
        *,
        lease_seconds: float = DEFAULT_LEASE_SECONDS,
        acquire_timeout: float = DEFAULT_ACQUIRE_TIMEOUT,
    ) -> None:
        self.session_id = str(session_id)
        self.lease_seconds = float(lease_seconds)
        self.acquire_timeout = float(acquire_timeout)
        self._local_lock = asyncio.Lock()
        self._owner_token: Optional[str] = None
        self._backend: str = "memory"

    def locked(self) -> bool:
        """Return True if held locally by this process."""
        return self._local_lock.locked()

    @classmethod
    def _get_redis(cls) -> Any:
        settings = get_settings()
        redis_url = (getattr(settings, "REDIS_URL", "") or "").strip()
        if not redis_url:
            return None
        if cls._redis_client is not None and cls._redis_url_cached == redis_url:
            return cls._redis_client
        try:
            import redis.asyncio as aioredis  # type: ignore[import-not-found]

            cls._redis_client = aioredis.from_url(redis_url, decode_responses=True)
            cls._redis_url_cached = redis_url
            return cls._redis_client
        except Exception as exc:
            if not cls._redis_warned:
                logger.warning("REDIS_URL set but redis.asyncio unavailable (%s); falling back to MongoDB lease lock.", exc)
                cls._redis_warned = True
            return None

    @classmethod
    async def _ensure_mongo_ttl_index(cls, client: Any, db_name: str) -> None:
        cid = id(client)
        if cid in cls._ttl_index_clients:
            return
        if cls._ttl_index_lock is None:
            cls._ttl_index_lock = asyncio.Lock()
        async with cls._ttl_index_lock:
            if cid in cls._ttl_index_clients:
                return
            col = client[db_name][SESSION_LOCKS_COLLECTION]
            await col.create_index([("expires_at", ASCENDING)], expireAfterSeconds=0)
            cls._ttl_index_clients.add(cid)

    async def _try_acquire_distributed(self, token: str) -> str:
        """Attempt non-blocking distributed acquisition. Returns backend name or '' if contended."""
        redis_client = self._get_redis()
        if redis_client is not None:
            key = f"probeai:session_lock:{self.session_id}"
            ttl_ms = max(1000, int(self.lease_seconds * 1000))
            ok = await redis_client.set(key, token, nx=True, px=ttl_ms)
            return "redis" if ok else ""

        mongo_client = get_mongo_client()
        db_name = get_mongo_db_name()
        if mongo_client is not None and db_name:
            await self._ensure_mongo_ttl_index(mongo_client, db_name)
            col = mongo_client[db_name][SESSION_LOCKS_COLLECTION]
            now = datetime.now(timezone.utc)
            expires_at = now + timedelta(seconds=self.lease_seconds)
            try:
                await col.find_one_and_update(
                    {
                        "_id": self.session_id,
                        "$or": [
                            {"expires_at": {"$lte": now}},
                            {"owner_token": None},
                        ],
                    },
                    {
                        "$set": {
                            "session_id": self.session_id,
                            "owner_token": token,
                            "acquired_at": now,
                            "expires_at": expires_at,
                        }
                    },
                    upsert=True,
                    return_document=ReturnDocument.AFTER,
                )
                return "mongo"
            except DuplicateKeyError:
                return ""

        return "memory"

    async def _release_distributed(self, backend: str, token: str) -> None:
        try:
            if backend == "redis":
                redis_client = self._get_redis()
                if redis_client is not None:
                    key = f"probeai:session_lock:{self.session_id}"
                    await redis_client.eval(_REDIS_RELEASE_LUA, 1, key, token)
            elif backend == "mongo":
                mongo_client = get_mongo_client()
                db_name = get_mongo_db_name()
                if mongo_client is not None and db_name:
                    col = mongo_client[db_name][SESSION_LOCKS_COLLECTION]
                    await col.delete_one({"_id": self.session_id, "owner_token": token})
        except Exception as exc:
            logger.warning("Failed releasing %s session lock for %s: %s", backend, self.session_id, exc)

    async def try_acquire(self) -> bool:
        """Non-blocking lock attempt across local process and distributed store."""
        if self._local_lock.locked():
            return False
        try:
            await asyncio.wait_for(self._local_lock.acquire(), timeout=0.001)
        except TimeoutError:
            return False

        token = uuid.uuid4().hex
        try:
            backend = await self._try_acquire_distributed(token)
        except Exception:
            self._local_lock.release()
            raise

        if not backend:
            self._local_lock.release()
            return False

        self._owner_token = token
        self._backend = backend
        return True

    async def acquire(self, wait: bool = True, timeout: Optional[float] = None) -> bool:
        """Acquire the session lock (blocking up to `timeout` if `wait=True`)."""
        if not wait:
            return await self.try_acquire()

        eff_timeout = self.acquire_timeout if timeout is None else float(timeout)
        deadline = time.monotonic() + eff_timeout

        try:
            await asyncio.wait_for(self._local_lock.acquire(), timeout=eff_timeout)
        except TimeoutError as exc:
            raise SessionLockTimeoutError(f"Timed out waiting for session lock {self.session_id}") from exc

        token = uuid.uuid4().hex
        delay = 0.05
        try:
            while True:
                backend = await self._try_acquire_distributed(token)
                if backend:
                    self._owner_token = token
                    self._backend = backend
                    return True
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise SessionLockTimeoutError(f"Timed out waiting for distributed lock {self.session_id}")
                await asyncio.sleep(min(delay, remaining))
                delay = min(delay * 1.5, 0.25)
        except Exception:
            if self._local_lock.locked():
                self._local_lock.release()
            raise

    async def arelease(self) -> None:
        """Release both distributed lease (matching owner token) and local asyncio lock."""
        token = self._owner_token
        backend = self._backend
        self._owner_token = None
        self._backend = "memory"
        try:
            if token and backend in ("redis", "mongo"):
                await self._release_distributed(backend, token)
        finally:
            if self._local_lock.locked():
                self._local_lock.release()

    def release(self) -> None:
        """Sync release helper preserving compatibility with asyncio.Lock callers."""
        token = self._owner_token
        backend = self._backend
        self._owner_token = None
        self._backend = "memory"
        if self._local_lock.locked():
            self._local_lock.release()
        if token and backend in ("redis", "mongo"):
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(self._release_distributed(backend, token))
            except RuntimeError:
                pass

    async def __aenter__(self) -> "DistributedSessionLock":
        await self.acquire(wait=True)
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self.arelease()


_session_locks: WeakValueDictionary[str, DistributedSessionLock] = WeakValueDictionary()


def get_session_lock(
    session_id: str,
    *,
    lease_seconds: float = DEFAULT_LEASE_SECONDS,
    acquire_timeout: float = DEFAULT_ACQUIRE_TIMEOUT,
) -> DistributedSessionLock:
    """Return a distributed session turn lock for `session_id`."""
    sid = str(session_id)
    lock = _session_locks.get(sid)
    if lock is None:
        lock = DistributedSessionLock(
            sid,
            lease_seconds=lease_seconds,
            acquire_timeout=acquire_timeout,
        )
        _session_locks[sid] = lock
    return lock
