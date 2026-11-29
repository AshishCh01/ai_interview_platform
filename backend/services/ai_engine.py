"""
IntelliCode AI — Company-Specific Interview Engine (thin compatibility wrapper).
Delegates profiles, prompt building, and fallback logic to `backend.ai.prompts`.
"""

from backend.ai.prompts import (
    COMPANY_FALLBACKS,
    COMPANY_PROFILES,
    ROLE_PROFILES,
    TOPIC_POOLS,
    build_question_prompt,
    build_scoring_prompt,
    build_system_prompt,
    fallback_question,
    fallback_score,
    get_company_profile,
    get_role_context,
    pick_topic,
)
from backend.core.gemini_service import (
    HAS_GEMINI,
    generate_json_response,
    generate_text_response,
)

# Backwards-compatible helper aliases
_get_company_profile = get_company_profile
_get_role_context = get_role_context
_pick_topic = pick_topic
_build_system_prompt = build_system_prompt
_build_question_prompt = build_question_prompt
_fallback_score = fallback_score


async def generate_question(
    round_type: str,
    conversation_history: list,
    question_num: int,
    target_company: str = None,
    target_role: str = None,
    difficulty: str = None,
) -> dict:
    if HAS_GEMINI:
        try:
            system = build_system_prompt(target_company or "", target_role or "SDE", round_type, difficulty)
            prompt = build_question_prompt(
                round_type=round_type,
                conversation_history=conversation_history,
                question_num=question_num,
                company=target_company or "default",
                role=target_role or "SDE",
            )
            text = await generate_text_response(prompt, system_instruction=system)
            return {"question": text.strip(), "source": "gemini", "company": target_company, "round": round_type}
        except Exception as e:
            print(f"[AI Engine] Gemini error: {e}")

    return fallback_question(round_type, question_num, target_company)


async def score_answer(
    round_type: str,
    question: str,
    answer: str,
    conversation_history: list,
    target_company: str = None,
    target_role: str = None,
) -> dict:
    if HAS_GEMINI:
        try:
            prompt = build_scoring_prompt(
                round_type=round_type,
                question=question,
                answer=answer,
                target_company=target_company,
                target_role=target_role,
            )
            result = await generate_json_response(
                prompt,
                system_instruction="You are an expert interview evaluator. Always respond with valid JSON only.",
            )
            result["source"] = "gemini"
            return result
        except Exception as e:
            print(f"[Scoring] Gemini error: {e}")

    return fallback_score(answer, round_type)
