"""Centralized Google Gemini API integration for IntelliCode AI."""

import json
import logging
from google import genai
from google.genai import types

from backend.core.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

HAS_GEMINI = False
client = None
if settings.gemini_api_key and settings.gemini_api_key != "your-gemini-key":
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        HAS_GEMINI = True
        logger.info("Google Gemini API configured successfully.")
    except Exception as e:
        logger.error(f"Failed to configure Google Gemini API: {e}")


def get_model_config(system_instruction=None, response_mime_type=None):
    """Build Gemini generation settings."""
    if not HAS_GEMINI:
        return None

    return types.GenerateContentConfig(
        temperature=0.7,
        top_p=0.95,
        top_k=64,
        max_output_tokens=8192,
        system_instruction=system_instruction,
        response_mime_type=response_mime_type,
    )


async def close_gemini_client():
    if client is not None:
        await client.aio.aclose()


async def generate_text_response(prompt: str, system_instruction: str = None) -> str:
    """Generate a standard text response using Gemini."""
    if not HAS_GEMINI:
        raise ValueError("Gemini API is not configured or available.")

    try:
        response = await client.aio.models.generate_content(
            model="gemini-3.8-flash",
            contents=prompt,
            config=get_model_config(system_instruction=system_instruction),
        )
        return response.text.strip()
    except Exception as e:
        logger.error(f"Error in Gemini text generation: {e}")
        raise


async def generate_json_response(prompt: str, system_instruction: str = None) -> dict | list:
    """Generate a structured JSON response using Gemini."""
    # Force the model to output JSON
    if not HAS_GEMINI:
        raise ValueError("Gemini API is not configured or available.")

    try:
        response = await client.aio.models.generate_content(
            model="gemini-3.8-flash",
            contents=prompt,
            config=get_model_config(
                system_instruction=system_instruction,
                response_mime_type="application/json",
            ),
        )
        text = response.text.strip()
        
        # Clean up Markdown formatting if Gemini accidentally includes it
        if text.startswith("```json"):
            text = text[7:]
        if text.startswith("```"):
            text = text[3:]
        if text.endswith("```"):
            text = text[:-3]
            
        return json.loads(text.strip())
    except json.JSONDecodeError as e:
        logger.error(f"Failed to parse Gemini JSON response: {e}. Raw text: {response.text}")
        raise
    except Exception as e:
        logger.error(f"Error in Gemini JSON generation: {e}")
        raise
