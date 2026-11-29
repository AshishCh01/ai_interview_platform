"""Async LangGraph checkpointer backed by PyMongo AsyncMongoClient with InMemorySaver fallback."""

import asyncio
from collections.abc import AsyncIterator, Sequence
from datetime import datetime, timezone
from typing import Any, Optional

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import (
    WRITES_IDX_MAP,
    BaseCheckpointSaver,
    ChannelVersions,
    Checkpoint,
    CheckpointMetadata,
    CheckpointTuple,
    get_checkpoint_id,
    get_checkpoint_metadata,
)
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.serde.base import SerializerProtocol
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from pymongo import ASCENDING, AsyncMongoClient, UpdateOne

from backend.core.database import get_mongo_client, get_mongo_db_name

CHECKPOINTS_COLLECTION = "ai_graph_checkpoints"
WRITES_COLLECTION = "ai_graph_writes"


def _validate_identifier(value: Any, name: str, *, optional: bool = False) -> Any:
    """Ensure MongoDB query identifiers are plain strings (blocking operator injection)."""
    if value is None and optional:
        return None
    if not isinstance(value, str):
        raise ValueError(f"Invalid {name}: expected str, got {type(value).__name__}.")
    return value


def _validate_filter(filter_dict: dict[str, Any]) -> None:
    for key, value in filter_dict.items():
        if not isinstance(key, str) or key.startswith("$"):
            raise ValueError(f"Invalid filter key '{key}': MongoDB operator keys are not allowed.")
        if isinstance(value, dict):
            _validate_filter(value)


def _dumps_metadata(serde: SerializerProtocol, metadata: Any) -> Any:
    if isinstance(metadata, dict):
        return {str(k): _dumps_metadata(serde, v) for k, v in metadata.items()}
    return serde.dumps_typed(metadata)


def _loads_metadata(serde: SerializerProtocol, metadata: Any) -> Any:
    if isinstance(metadata, dict):
        return {k: _loads_metadata(serde, v) for k, v in metadata.items()}
    if isinstance(metadata, (list, tuple)) and len(metadata) == 2:
        return serde.loads_typed((metadata[0], metadata[1]))
    return metadata


class AsyncMongoCheckpointSaver(BaseCheckpointSaver):
    """Native async LangGraph checkpointer using PyMongo's AsyncMongoClient."""

    def __init__(
        self,
        client: AsyncMongoClient,
        db_name: str,
        checkpoint_collection_name: str = CHECKPOINTS_COLLECTION,
        writes_collection_name: str = WRITES_COLLECTION,
        ttl_seconds: Optional[int] = None,
        serde: Optional[SerializerProtocol] = None,
    ) -> None:
        super().__init__(serde=serde or JsonPlusSerializer())
        self.client = client
        self.db_name = db_name
        self.db = client[db_name]
        self.checkpoint_collection = self.db[checkpoint_collection_name]
        self.writes_collection = self.db[writes_collection_name]
        self.ttl_seconds = ttl_seconds
        self._indexes_ready = False
        self._index_lock = asyncio.Lock()

    async def _ensure_indexes(self) -> None:
        if self._indexes_ready:
            return
        async with self._index_lock:
            if self._indexes_ready:
                return
            await self.checkpoint_collection.create_index(
                [("thread_id", 1), ("checkpoint_ns", 1), ("checkpoint_id", -1)],
                unique=True,
            )
            await self.writes_collection.create_index(
                [
                    ("thread_id", 1),
                    ("checkpoint_ns", 1),
                    ("checkpoint_id", -1),
                    ("task_id", 1),
                    ("task_path", 1),
                    ("idx", 1),
                ],
                unique=True,
            )
            if self.ttl_seconds is not None:
                await self.checkpoint_collection.create_index(
                    [("created_at", ASCENDING)],
                    expireAfterSeconds=self.ttl_seconds,
                )
                await self.writes_collection.create_index(
                    [("created_at", ASCENDING)],
                    expireAfterSeconds=self.ttl_seconds,
                )
            self._indexes_ready = True

    async def _load_pending_writes(
        self,
        thread_id: str,
        checkpoint_ns: str,
        checkpoint_id: str,
    ) -> list[tuple[str, str, Any]]:
        cursor = self.writes_collection.find(
            {
                "thread_id": thread_id,
                "checkpoint_ns": checkpoint_ns,
                "checkpoint_id": checkpoint_id,
            },
            sort=[("idx", ASCENDING)],
        )
        docs = await cursor.to_list(length=None)
        return [
            (
                w["task_id"],
                w["channel"],
                self.serde.loads_typed((w["type"], w["value"])),
            )
            for w in docs
        ]

    def _doc_to_tuple(
        self,
        doc: dict[str, Any],
        pending_writes: list[tuple[str, str, Any]],
    ) -> CheckpointTuple:
        thread_id = doc["thread_id"]
        checkpoint_ns = doc["checkpoint_ns"]
        checkpoint_id = doc["checkpoint_id"]
        parent_id = doc.get("parent_checkpoint_id")
        return CheckpointTuple(
            config={
                "configurable": {
                    "thread_id": thread_id,
                    "checkpoint_ns": checkpoint_ns,
                    "checkpoint_id": checkpoint_id,
                }
            },
            checkpoint=self.serde.loads_typed((doc["type"], doc["checkpoint"])),
            metadata=_loads_metadata(self.serde, doc["metadata"]),
            parent_config=(
                {
                    "configurable": {
                        "thread_id": thread_id,
                        "checkpoint_ns": checkpoint_ns,
                        "checkpoint_id": parent_id,
                    }
                }
                if parent_id
                else None
            ),
            pending_writes=pending_writes,
        )

    async def aget_tuple(self, config: RunnableConfig) -> Optional[CheckpointTuple]:
        await self._ensure_indexes()
        cfg = config.get("configurable") or {}
        thread_id = _validate_identifier(cfg.get("thread_id"), "thread_id")
        checkpoint_ns = _validate_identifier(cfg.get("checkpoint_ns", ""), "checkpoint_ns")
        checkpoint_id = _validate_identifier(get_checkpoint_id(config), "checkpoint_id", optional=True)

        query: dict[str, Any] = {
            "thread_id": thread_id,
            "checkpoint_ns": checkpoint_ns,
        }
        if checkpoint_id:
            query["checkpoint_id"] = checkpoint_id

        doc = await self.checkpoint_collection.find_one(query, sort=[("checkpoint_id", -1)])
        if not doc:
            return None

        pending_writes = await self._load_pending_writes(
            thread_id,
            checkpoint_ns,
            doc["checkpoint_id"],
        )
        return self._doc_to_tuple(doc, pending_writes)

    async def alist(
        self,
        config: Optional[RunnableConfig],
        *,
        filter: Optional[dict[str, Any]] = None,
        before: Optional[RunnableConfig] = None,
        limit: Optional[int] = None,
    ) -> AsyncIterator[CheckpointTuple]:
        await self._ensure_indexes()
        query: dict[str, Any] = {}
        if config is not None:
            cfg = config.get("configurable") or {}
            if "thread_id" in cfg:
                query["thread_id"] = _validate_identifier(cfg["thread_id"], "thread_id")
            if "checkpoint_ns" in cfg:
                query["checkpoint_ns"] = _validate_identifier(cfg["checkpoint_ns"], "checkpoint_ns")

        if filter:
            _validate_filter(filter)
            for key, value in filter.items():
                query[f"metadata.{key}"] = _dumps_metadata(self.serde, value)

        if before is not None:
            before_cfg = before.get("configurable") or {}
            before_id = _validate_identifier(before_cfg.get("checkpoint_id"), "before checkpoint_id")
            query["checkpoint_id"] = {"$lt": before_id}

        cursor = self.checkpoint_collection.find(
            query,
            limit=0 if limit is None else limit,
            sort=[("checkpoint_id", -1)],
        )
        async for doc in cursor:
            pending_writes = await self._load_pending_writes(
                doc["thread_id"],
                doc["checkpoint_ns"],
                doc["checkpoint_id"],
            )
            yield self._doc_to_tuple(doc, pending_writes)

    async def aput(
        self,
        config: RunnableConfig,
        checkpoint: Checkpoint,
        metadata: CheckpointMetadata,
        new_versions: ChannelVersions,
    ) -> RunnableConfig:
        await self._ensure_indexes()
        cfg = config.get("configurable") or {}
        thread_id = _validate_identifier(cfg.get("thread_id"), "thread_id")
        checkpoint_ns = _validate_identifier(cfg.get("checkpoint_ns", ""), "checkpoint_ns")
        checkpoint_id = _validate_identifier(checkpoint["id"], "checkpoint_id")
        parent_checkpoint_id = _validate_identifier(
            cfg.get("checkpoint_id"),
            "parent_checkpoint_id",
            optional=True,
        )

        type_, serialized_checkpoint = self.serde.dumps_typed(checkpoint)
        merged_metadata = get_checkpoint_metadata(config, metadata)
        doc: dict[str, Any] = {
            "parent_checkpoint_id": parent_checkpoint_id,
            "type": type_,
            "checkpoint": serialized_checkpoint,
            "metadata": _dumps_metadata(self.serde, merged_metadata),
            "created_at": datetime.now(timezone.utc),
        }

        await self.checkpoint_collection.update_one(
            {
                "thread_id": thread_id,
                "checkpoint_ns": checkpoint_ns,
                "checkpoint_id": checkpoint_id,
            },
            {"$set": doc},
            upsert=True,
        )
        return {
            "configurable": {
                "thread_id": thread_id,
                "checkpoint_ns": checkpoint_ns,
                "checkpoint_id": checkpoint_id,
            }
        }

    async def aput_writes(
        self,
        config: RunnableConfig,
        writes: Sequence[tuple[str, Any]],
        task_id: str,
        task_path: str = "",
    ) -> None:
        if not writes:
            return
        await self._ensure_indexes()
        cfg = config.get("configurable") or {}
        thread_id = _validate_identifier(cfg.get("thread_id"), "thread_id")
        checkpoint_ns = _validate_identifier(cfg.get("checkpoint_ns", ""), "checkpoint_ns")
        checkpoint_id = _validate_identifier(cfg.get("checkpoint_id"), "checkpoint_id")
        _validate_identifier(task_id, "task_id")
        _validate_identifier(task_path, "task_path")

        set_method = "$set" if all(w[0] in WRITES_IDX_MAP for w in writes) else "$setOnInsert"
        now = datetime.now(timezone.utc)
        operations: list[UpdateOne] = []
        for idx, (channel, value) in enumerate(writes):
            type_, serialized_value = self.serde.dumps_typed(value)
            operations.append(
                UpdateOne(
                    filter={
                        "thread_id": thread_id,
                        "checkpoint_ns": checkpoint_ns,
                        "checkpoint_id": checkpoint_id,
                        "task_id": task_id,
                        "task_path": task_path,
                        "idx": WRITES_IDX_MAP.get(channel, idx),
                    },
                    update={
                        set_method: {
                            "channel": channel,
                            "type": type_,
                            "value": serialized_value,
                            "created_at": now,
                        }
                    },
                    upsert=True,
                )
            )
        if operations:
            await self.writes_collection.bulk_write(operations)

    async def adelete_thread(self, thread_id: str) -> None:
        await self._ensure_indexes()
        _validate_identifier(thread_id, "thread_id")
        await self.checkpoint_collection.delete_many({"thread_id": thread_id})
        await self.writes_collection.delete_many({"thread_id": thread_id})


_in_memory_saver = InMemorySaver()
_mongo_saver_cache: tuple[int, str, AsyncMongoCheckpointSaver] | None = None


def get_checkpointer() -> BaseCheckpointSaver:
    """Return AsyncMongoCheckpointSaver when MongoDB is initialized, else InMemorySaver."""
    global _mongo_saver_cache
    client = get_mongo_client()
    db_name = get_mongo_db_name()
    if client is not None and db_name:
        if (
            _mongo_saver_cache is None
            or _mongo_saver_cache[0] != id(client)
            or _mongo_saver_cache[1] != db_name
        ):
            _mongo_saver_cache = (id(client), db_name, AsyncMongoCheckpointSaver(client, db_name))
        return _mongo_saver_cache[2]
    return _in_memory_saver


def reset_checkpointer_cache() -> None:
    """Clear cached checkpointer handles (for tests and DB reconnects)."""
    global _mongo_saver_cache
    _mongo_saver_cache = None
