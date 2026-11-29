"""Gemini Live voice bridge for bidirectional interview audio."""

import base64
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from google.genai import types

from backend.core import gemini_service

logger = logging.getLogger(__name__)


class LiveUnavailableError(RuntimeError):
    code = "live_unavailable"


class LiveQuotaError(RuntimeError):
    code = "quota_exceeded"


def classify_live_error(exc: Exception) -> LiveUnavailableError | LiveQuotaError:
    text = str(exc).lower()
    status = getattr(exc, "status_code", None)
    code = getattr(exc, "code", None)
    if status == 429 or code == 429 or "429" in text or "quota" in text or "resource exhausted" in text:
        return LiveQuotaError(str(exc))
    return LiveUnavailableError(str(exc))


def live_is_available() -> bool:
    return bool(
        gemini_service.HAS_GEMINI
        and gemini_service.client is not None
        and bool(gemini_service.settings.gemini_api_key)
    )


def encode_live_audio_chunk(data: object) -> Optional[str]:
    """Encode SDK PCM bytes or pass through an existing base64 string."""
    if isinstance(data, bytes):
        return base64.b64encode(data).decode("ascii")
    if isinstance(data, bytearray):
        return base64.b64encode(bytes(data)).decode("ascii")
    if isinstance(data, str):
        return data
    return None


@asynccontextmanager
async def connect_live_session(
    *,
    system_instruction: str,
    model: Optional[str] = None,
) -> AsyncIterator[object]:
    """Open a Gemini Live audio-transcription session using the shared SDK client."""
    if not live_is_available():
        raise LiveUnavailableError("Gemini Live voice is not configured")

    config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=types.Content(
            parts=[types.Part(text=system_instruction)]
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    try:
        async with gemini_service.client.aio.live.connect(
            model=model or gemini_service.DEFAULT_LIVE_MODEL,
            config=config,
        ) as session:
            yield session
    except LiveUnavailableError:
        raise
    except LiveQuotaError:
        raise
    except Exception as exc:
        raise classify_live_error(exc) from exc


async def send_live_audio(session: object, pcm16_base64: str) -> None:
    """Forward one 16 kHz PCM16 audio chunk to Gemini Live."""
    try:
        pcm = base64.b64decode(pcm16_base64, validate=False)
    except Exception as exc:
        raise ValueError("Invalid base64 PCM audio") from exc
    await session.send_realtime_input(
        audio=types.Blob(data=pcm, mime_type="audio/pcm;rate=16000")
    )


async def send_live_activity_start(session: object) -> None:
    """Notify Gemini that a candidate has started speaking."""
    await session.send_realtime_input(activity_start=types.ActivityStart())


async def send_live_audio_stream_end(session: object) -> None:
    await session.send_realtime_input(audio_stream_end=True)


async def send_live_text(session: object, text: str) -> None:
    await session.send_realtime_input(text=text)
