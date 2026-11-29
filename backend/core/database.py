import certifi
from pymongo import AsyncMongoClient
from beanie import init_beanie
from backend.core.config import get_settings
from backend.models import __beanie_models__  # We will define this list in models/documents.py


settings = get_settings()


async def init_db():
    """Initialize MongoDB connection and Beanie ODM."""
    uri = settings.MONGODB_URI
    client_kwargs = {}
    if uri.startswith("mongodb+srv://") or "tls=true" in uri.lower() or "ssl=true" in uri.lower():
        client_kwargs["tlsCAFile"] = certifi.where()

    client = AsyncMongoClient(uri, **client_kwargs)
    # PyMongo doesn't have a default db if not specified in URI, so extract it.
    db_name = uri.split("/")[-1].split("?")[0]
    if not db_name:
        db_name = "aicareercoach"

    await init_beanie(
        database=client[db_name],
        document_models=__beanie_models__,
    )
