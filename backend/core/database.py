from typing import Optional

import certifi
from beanie import init_beanie
from pymongo import AsyncMongoClient

from backend.core.config import get_settings
from backend.models import __beanie_models__  # We will define this list in models/documents.py


settings = get_settings()

_mongo_client: Optional[AsyncMongoClient] = None
_mongo_db_name: Optional[str] = None


def get_mongo_client() -> Optional[AsyncMongoClient]:
    """Return the active AsyncMongoClient initialized during startup, or None."""
    return _mongo_client


def get_mongo_db_name() -> Optional[str]:
    """Return the active MongoDB database name, or None if DB is not initialized."""
    return _mongo_db_name


async def init_db() -> None:
    """Initialize MongoDB connection and Beanie ODM."""
    global _mongo_client, _mongo_db_name

    uri = settings.MONGODB_URI
    client_kwargs = {}
    if uri.startswith("mongodb+srv://") or "tls=true" in uri.lower() or "ssl=true" in uri.lower():
        client_kwargs["tlsCAFile"] = certifi.where()

    if _mongo_client is not None:
        await close_db()

    client = AsyncMongoClient(uri, **client_kwargs)
    # PyMongo doesn't have a default db if not specified in URI, so extract it.
    db_name = uri.split("/")[-1].split("?")[0]
    if not db_name:
        db_name = "aicareercoach"

    await init_beanie(
        database=client[db_name],
        document_models=__beanie_models__,
    )
    _mongo_client = client
    _mongo_db_name = db_name


async def close_db() -> None:
    """Close the active MongoDB client cleanly on application shutdown."""
    global _mongo_client, _mongo_db_name
    if _mongo_client is not None:
        await _mongo_client.close()
        _mongo_client = None
        _mongo_db_name = None
