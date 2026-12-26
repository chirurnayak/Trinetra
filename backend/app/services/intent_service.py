"""Intent understanding service using rule-based NLU and official Google GenAI SDK."""

import asyncio
import json
import logging
import re
from typing import Dict, List, Optional, Tuple
from google import genai
from google.genai import types

from app.config import Settings
from app.models.voice import ConversationTurn, IntentParseResponse

logger = logging.getLogger(__name__)

SUPPORTED_INTENTS: List[str] = [
    "new_user",
    "existing_user",
    "confirm_yes",
    "confirm_no",
    "repeat",
    "help",
    "cancel",
    "go_back",
    "dashboard",
    "surroundings",
    "object_detection",
    "obstacle_detection",
    "read_text",
    "medicine_assistance",
    "prescription_reader",
    "medicine_reminders",
    "healthcare_assistance",
    "emergency",
    "navigation",
    "my_profile",
    "follow_up",
    "exit",
    "unknown",
]

INTENT_MODULE_METADATA: Dict[str, Dict[str, object]] = {
    "surroundings": {
        "target_module": "surroundings",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to describe your surroundings. Shall I start the live camera scan?",
    },
    "object_detection": {
        "target_module": "object_detection",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to identify objects in front of you. Shall I start the live camera scan?",
    },
    "obstacle_detection": {
        "target_module": "obstacle_detection",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to check for obstacles ahead. Shall I start the live camera scan?",
    },
    "read_text": {
        "target_module": "read_text",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to read text using the camera. Shall I start live text scanning?",
    },
    "medicine_assistance": {
        "target_module": "medicine_assistance",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to scan medicine packaging. Shall I open the camera?",
    },
    "prescription_reader": {
        "target_module": "prescription_reader",
        "required_permissions": ["camera"],
        "requires_camera": True,
        "needs_confirmation": True,
        "confirmation_prompt": "You want me to read your prescription. Shall I open the camera?",
    },
    "navigation": {
        "target_module": "navigation",
        "required_permissions": ["location"],
        "requires_camera": False,
        "needs_confirmation": False,
        "confirmation_prompt": None,
    },
    "emergency": {
        "target_module": "emergency",
        "required_permissions": ["location"],
        "requires_camera": False,
        "needs_confirmation": True,
        "confirmation_prompt": "Do you need emergency assistance?",
    },
}


def _enrich_response(resp: IntentParseResponse) -> IntentParseResponse:
    meta = INTENT_MODULE_METADATA.get(resp.intent, {})
    target_module = str(meta.get("target_module", resp.intent if resp.intent != "unknown" else "home"))
    req_perms = list(meta.get("required_permissions", []))  # type: ignore[arg-type]
    req_cam = bool(meta.get("requires_camera", False))
    conf_prompt = meta.get("confirmation_prompt")
    needs_conf = resp.needs_confirmation or bool(meta.get("needs_confirmation", False))
    clarification = (
        "I am not completely sure which feature you meant. Would you like object detection, text reading, surroundings description, or navigation?"
        if resp.intent == "unknown" or resp.confidence < 0.5
        else None
    )
    return resp.model_copy(
        update={
            "target_module": target_module,
            "required_permissions": req_perms,
            "requires_camera": req_cam,
            "needs_confirmation": needs_conf,
            "confirmation_prompt": str(conf_prompt) if conf_prompt else resp.confirmation_prompt,
            "clarification_question": clarification,
        }
    )

# Ordered keyword patterns: (intent, patterns, confidence, needs_confirmation)
INTENT_RULES: List[Tuple[str, List[str], float, bool]] = [
    ("emergency", [r"\bemergency\b(?!\s+contact)", r"\bsos\b", r"\bhelp me\b", r"\burgent\b", r"\bdanger\b"], 0.96, True),
    ("confirm_yes", [r"^(yes|yeah|yep|yup|correct|confirm|affirmative|sure|ok|okay|right)\b", r"\bthat is correct\b", r"\byes please\b"], 0.95, False),
    ("confirm_no", [r"^(no|nope|nah|wrong|incorrect|negative|not right)\b", r"\btry again\b"], 0.95, False),
    ("new_user", [r"\bnew user\b", r"\bregister\b", r"\bsign up\b", r"\bcreate account\b", r"\bi am new\b", r"^new$"], 0.94, False),
    ("existing_user", [r"\bexisting user\b", r"\blog\s?in\b", r"\bsign in\b", r"\balready registered\b", r"\breturning\b", r"^existing$"], 0.94, False),
    ("repeat", [r"\brepeat\b", r"\bsay that again\b", r"\bpardon\b", r"\bwhat did you say\b"], 0.92, False),
    ("help", [r"\bhelp\b", r"\bwhat can i say\b", r"\boptions\b", r"\bcommands\b", r"\bmenu\b"], 0.90, False),
    ("go_back", [r"\bgo back\b", r"\bprevious (?:feature|page|screen)\b", r"\bback\b"], 0.91, False),
    ("dashboard", [r"\breturn to dashboard\b", r"\bgo to dashboard\b", r"\bopen dashboard\b", r"\bmain dashboard\b", r"\bhome screen\b"], 0.92, False),
    ("cancel", [r"\bcancel\b", r"\bstop\b", r"\bnever mind\b"], 0.90, False),
    ("surroundings", [r"\bsurroundings\b", r"\bscene description\b", r"\bwhat is happening around me\b", r"\bdescribe my surroundings\b", r"\bsee my surroundings\b", r"\bwhat is around me\b", r"\btell me what is around me\b"], 0.94, False),
    ("object_detection", [r"\bobject detection\b", r"\bdetect(?:ing)? objects?\b", r"\bidentify (?:objects?|things)\b", r"\bwhat(?: objects?)? (?:is|are) in front\b", r"\bsee around\b", r"\btell me what you (?:can )?see\b"], 0.92, False),
    ("obstacle_detection", [r"\bobstacles?\b", r"\bpath clear\b", r"\banything blocking\b", r"\bwalk safely\b"], 0.92, False),
    ("read_text", [r"\bread (?:the )?(?:text|document|sign|board|signboard|this)\b", r"\bwhat is written here\b", r"\bidentify (?:the )?text\b", r"\btext recognition\b", r"\bocr\b", r"\bsignboard\b"], 0.92, False),
    ("prescription_reader", [r"\bprescription\b", r"\bread prescription\b"], 0.93, False),
    ("medicine_reminders", [r"\breminder\b", r"\bremind me\b", r"\bmedicine schedule\b", r"\bshow reminders\b", r"\bdelete a reminder\b"], 0.92, False),
    ("medicine_assistance", [r"\bmedicine\b", r"\btablet\b", r"\bpill\b", r"\bdrug\b", r"\bpackaging\b"], 0.89, False),
    ("navigation", [r"\bnavigate\b", r"\bnavigation\b", r"\bdirections\b", r"\btake me (?:to|there)\b", r"\broute to\b", r"\bgo (?:to|there)\b", r"\bi need to visit\b", r"\bfind (?:a |an |the |another )?(?:hospital|medical shop|pharmacy|bus stop|bus station|railway station|atm|restaurant|petrol station|shopping mall)\b", r"\bnearest (?:hospital|medical shop|pharmacy|bus stop|bus station|railway station|atm|restaurant|petrol station|shopping mall)\b", r"\b(?:first|second|third|1st|2nd|3rd) (?:one|hospital|place|option|pharmacy|station)\b", r"\btell me (?:more )?about the (?:first|second|third)\b", r"\bhow far is it\b", r"\bwhich one is nearest\b"], 0.92, False),
    ("healthcare_assistance", [r"\bhealthcare\b", r"\bclinic\b"], 0.90, False),
    ("my_profile", [r"\bprofile\b", r"\bmy account\b", r"\bemergency contact\b", r"\bsettings\b", r"\bpreferences\b"], 0.91, False),
    ("exit", [r"\bexit\b", r"\bquit\b", r"\blog\s?out\b", r"\bsign\s?out\b", r"\bgoodbye\b", r"\bclose\b"], 0.90, True),
]


def _normalize_transcript(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip())


def _extract_entities(
    intent: str,
    normalized: str,
    memory: Optional[Dict[str, str]] = None,
) -> Dict[str, str]:
    entities: Dict[str, str] = {}
    lowered = normalized.lower()

    if intent == "navigation":
        # Category detection
        category_patterns = [
            ("hospital", r"\bhospital\b"),
            ("pharmacy", r"\b(?:pharmacy|medical shop|chemist)\b"),
            ("bus_station", r"\b(?:bus stop|bus station|bus stand)\b"),
            ("railway_station", r"\b(?:railway station|train station)\b"),
            ("atm", r"\batm\b"),
            ("restaurant", r"\brestaurant\b"),
            ("petrol_station", r"\b(?:petrol station|petrol pump|gas station|fuel)\b"),
            ("shopping_mall", r"\b(?:shopping mall|mall)\b"),
        ]
        for cat_name, cat_re in category_patterns:
            if re.search(cat_re, lowered):
                entities["category"] = cat_name
                break

        if re.search(r"\b(?:nearest|nearby|closest|near me)\b", lowered):
            entities["search_preference"] = "nearest"

        if re.search(r"\bwhich one is nearest\b", lowered):
            entities["navigation_action"] = "compare_nearest"
        elif re.search(r"\bhow far is it\b", lowered):
            entities["navigation_action"] = "distance"
        elif re.search(r"\btell me (?:more )?about\b", lowered):
            entities["navigation_action"] = "details"
        elif re.search(r"\bfind another\b", lowered):
            entities["navigation_action"] = "search_again"

        ordinal_map = {"first": "1", "1st": "1", "one": "1", "second": "2", "2nd": "2", "two": "2", "third": "3", "3rd": "3", "three": "3"}
        ord_match = re.search(r"\b(first|1st|second|2nd|third|3rd|option\s*[123])\b", lowered)
        if ord_match:
            token = ord_match.group(1).replace("option", "").strip()
            entities["selection_index"] = ordinal_map.get(token, token)

        area_match = re.search(r"\bnear\s+([a-z0-9\s]+)$", lowered)
        if area_match and "near me" not in lowered:
            entities["area"] = area_match.group(1).strip(" .?!")

        match = re.search(r"(?:navigate to|take me to|directions to|route to|go to|visit)\s+(.+)", lowered)
        if match:
            dest = match.group(1).strip(" .?!")
            if dest in ("there", "that place") and memory and memory.get("last_facility"):
                entities["destination"] = memory["last_facility"]
            elif "selection_index" not in entities:
                entities["destination"] = dest
                if entities.get("search_preference") != "nearest" and dest not in ("a hospital", "hospital", "a pharmacy", "pharmacy"):
                    entities.setdefault("search_preference", "specific")
        elif re.search(r"\b(?:take me|go|navigate)\s+(?:there|that place)\b", lowered) and memory and memory.get("last_facility"):
            entities["destination"] = memory["last_facility"]
        elif memory and memory.get("destination") and "category" not in entities and "area" not in entities:
            entities["destination"] = memory["destination"]

    elif intent == "medicine_reminders":
        time_match = re.search(r"\bat\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)", lowered)
        if time_match:
            entities["reminder_time"] = time_match.group(1).strip().upper()
        med_match = re.search(r"\btake\s+(?:my\s+)?([a-z0-9\s]+?)(?:\s+at\b|$)", lowered)
        if med_match:
            med_name = med_match.group(1).strip()
            if med_name and med_name not in ("medicine", "my medicine"):
                entities["medicine_name"] = med_name

    elif intent == "my_profile":
        if re.search(r"\badd\b.*\bemergency contact\b|\bupdate\b.*\bemergency contact\b", lowered):
            entities["profile_action"] = "add_emergency_contact"
        elif re.search(r"\bread\b|\bshow\b|\bview\b", lowered):
            entities["profile_action"] = "read_profile"

    return entities


def parse_intent_rule_based(
    transcript: str,
    expected_type: str | None = None,
    memory: Optional[Dict[str, str]] = None,
) -> IntentParseResponse:
    """Classify user transcript using deterministic accessibility-first rules and context."""
    normalized = _normalize_transcript(transcript)
    lowered = normalized.lower()

    if expected_type == "yes_no":
        for intent_name in ("confirm_yes", "confirm_no", "repeat", "cancel"):
            for intent, patterns, conf, needs_conf in INTENT_RULES:
                if intent == intent_name and any(re.search(p, lowered) for p in patterns):
                    return IntentParseResponse(
                        intent=intent,
                        confidence=conf,
                        entities={},
                        source="rule_based",
                        needs_confirmation=needs_conf,
                        normalized_text=normalized,
                    )

    for intent, patterns, confidence, needs_confirmation in INTENT_RULES:
        if any(re.search(pattern, lowered) for pattern in patterns):
            entities = _extract_entities(intent, normalized, memory)
            return IntentParseResponse(
                intent=intent,
                confidence=confidence,
                entities=entities,
                source="rule_based",
                needs_confirmation=needs_confirmation,
                normalized_text=normalized,
            )

    return IntentParseResponse(
        intent="unknown",
        confidence=0.25,
        entities={},
        source="rule_based",
        needs_confirmation=False,
        normalized_text=normalized,
    )


async def parse_intent_with_gemini(
    transcript: str,
    context: str | None,
    expected_type: str | None,
    settings: Settings,
    history: Optional[List[ConversationTurn]] = None,
    memory: Optional[Dict[str, str]] = None,
) -> IntentParseResponse:
    """Use Gemini API for semantic intent understanding, with deterministic rule fallback."""
    rule_result = _enrich_response(
        parse_intent_rule_based(transcript, expected_type, memory=memory)
    )

    if expected_type == "yes_no" and rule_result.intent in ("confirm_yes", "confirm_no", "cancel"):
        return rule_result

    if rule_result.intent in ("confirm_yes", "confirm_no", "repeat", "help", "cancel", "go_back", "dashboard") and rule_result.confidence >= 0.92:
        return rule_result

    if not settings.gemini_configured:
        return rule_result

    history_text = ""
    if history:
        recent = history[-6:]
        history_text = "\n".join(f"- {turn.role}: {turn.text}" for turn in recent)

    prompt = (
        "You are the semantic intent resolver for Trinetra, a voice-first assistive system for blind and visually impaired users.\n"
        f"Allowed intents (strict allowlist): {', '.join(SUPPORTED_INTENTS)}.\n"
        "Intent mapping guidance:\n"
        "- 'Open object detection', 'Start detecting objects', 'Tell me what is around me', 'What objects are in front of me?', 'Help me identify things', 'Identify objects nearby' -> object_detection\n"
        "- 'Describe my surroundings', 'What is in my surroundings?', 'Can you tell me what is around me?' -> surroundings\n"
        "- 'Is anything blocking my way?', 'Can I walk forward?', 'Check obstacles' -> obstacle_detection\n"
        "- 'Read this', 'What is written here?', 'Read the board', 'Identify the text in front of me', 'Can you read this document?' -> read_text\n"
        "- 'What medicine is this?', 'Read this medicine label' -> medicine_assistance\n"
        "- 'Read my prescription' -> prescription_reader\n"
        "- 'I want to navigate', 'I need to visit a hospital', 'Find a hospital', 'Nearest medical shop', 'Near Manipal', 'Take me to the first hospital', 'Tell me about the second one', 'How far is it?', 'Which one is nearest?', 'Take me there', 'Navigate to ...' -> navigation\n"
        "  For navigation, extract entities when present: destination, category (hospital/pharmacy/bus_station/railway_station/atm/restaurant/petrol_station/shopping_mall/general), search_preference (nearest/specific), area, selection_index (1/2/3), navigation_action (details/distance/compare_nearest/search_again).\n"
        "- 'Tell me more about the chair', 'Read the second paragraph again', 'Summarize this' -> follow_up\n"
        f"Current workflow context: {context or 'general'}.\n"
        f"Expected answer type: {expected_type or 'any'}.\n"
        f"Remembered context memory: {json.dumps(memory or {})}.\n"
        f"Recent conversation turns:\n{history_text or 'None'}\n"
        f"User utterance: {json.dumps(transcript)}\n"
        'Respond strictly with JSON: {"intent": "<one allowed intent>", "confidence": 0.0-1.0, "entities": {}, "needs_confirmation": false}.'
    )

    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        try:
            response = await asyncio.to_thread(
                client.models.generate_content,
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.1,
                    response_mime_type="application/json",
                ),
            )
        except Exception as model_exc:
            if "404" in str(model_exc) or "NOT_FOUND" in str(model_exc):
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model="gemini-3.5-flash-lite",
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        temperature=0.1,
                        response_mime_type="application/json",
                    ),
                )
            else:
                raise
        raw_text = response.text or "{}"
        parsed = json.loads(raw_text)
        intent = parsed.get("intent", "unknown")
        if intent not in SUPPORTED_INTENTS:
            intent = "unknown"
        confidence = float(parsed.get("confidence", 0.7))
        confidence = max(0.0, min(1.0, confidence))
        entities = parsed.get("entities") if isinstance(parsed.get("entities"), dict) else {}
        entities_str = {str(k): str(v) for k, v in entities.items()}
        merged_entities = {**rule_result.entities, **entities_str}
        needs_conf = bool(parsed.get("needs_confirmation", intent in ("emergency", "exit")))

        return _enrich_response(
            IntentParseResponse(
                intent=intent,
                confidence=confidence,
                entities=merged_entities,
                source="gemini",
                needs_confirmation=needs_conf,
                normalized_text=_normalize_transcript(transcript),
            )
        )
    except Exception as exc:
        logger.warning("Gemini intent parsing failed (%s); using rule-based fallback.", exc)
        return rule_result


async def answer_follow_up_question(
    question: str,
    latest_vision_summary: Optional[str],
    latest_detections: List[Dict[str, object]],
    latest_ocr_text: Optional[str],
    settings: Settings,
) -> tuple[str, str]:
    """Answer contextual follow-up questions grounded strictly in recent vision/OCR output."""
    q_lower = question.lower()
    if latest_ocr_text:
        para_match = re.search(r"(?:paragraph|line)\s+(\d+|first|second|third)", q_lower)
        if para_match:
            word_map = {"first": 1, "second": 2, "third": 3}
            raw_idx = para_match.group(1)
            idx = word_map.get(raw_idx) or int(raw_idx)
            paragraphs = [p.strip() for p in re.split(r"\n+", latest_ocr_text) if p.strip()]
            if 1 <= idx <= len(paragraphs):
                return paragraphs[idx - 1], "context_ocr"
            return (
                f"There are only {len(paragraphs)} lines or paragraphs in the extracted text.",
                "context_ocr",
            )

    if not settings.gemini_configured:
        if latest_vision_summary:
            return latest_vision_summary, "context_fallback"
        if latest_ocr_text:
            return latest_ocr_text, "context_fallback"
        return "I do not have a recent camera scan or document text to reference yet.", "context_fallback"

    prompt = (
        "You are Trinetra, a concise spoken assistant for a visually impaired user.\n"
        "Answer the user's follow-up question strictly using ONLY the captured context below. Never invent unseen objects, distances, or medical advice.\n"
        f"Latest vision summary: {latest_vision_summary or 'None'}\n"
        f"Latest detected objects: {json.dumps(latest_detections[:8])}\n"
        f"Latest extracted OCR text: {latest_ocr_text or 'None'}\n"
        f"User question: {question}\n"
        "Respond in 1 to 3 clear spoken sentences."
    )
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        try:
            response = await asyncio.to_thread(
                client.models.generate_content,
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(temperature=0.2),
            )
        except Exception as model_exc:
            if "404" in str(model_exc) or "NOT_FOUND" in str(model_exc):
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model="gemini-3.5-flash-lite",
                    contents=prompt,
                    config=types.GenerateContentConfig(temperature=0.2),
                )
            else:
                raise
        text = (response.text or "").strip()
        if text:
            return text, "gemini"
    except Exception as exc:
        logger.warning("Gemini follow-up failed (%s); returning stored context.", exc)

    return (
        latest_vision_summary or latest_ocr_text or "No recent scan context is available.",
        "context_fallback",
    )
