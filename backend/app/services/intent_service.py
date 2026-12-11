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
    "bus_booking",
    "my_profile",
    "exit",
    "unknown",
]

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
    ("surroundings", [r"\bsurroundings\b", r"\bwhat is happening around me\b", r"\bdescribe my surroundings\b", r"\bsee my surroundings\b", r"\bwhat is around me\b"], 0.94, False),
    ("object_detection", [r"\bobject detection\b", r"\bidentify objects?\b", r"\bwhat is in front\b", r"\bsee around\b"], 0.92, False),
    ("obstacle_detection", [r"\bobstacles?\b", r"\bpath clear\b", r"\banything blocking\b", r"\bwalk safely\b"], 0.92, False),
    ("read_text", [r"\bread text\b", r"\bread document\b", r"\bread sign\b", r"\bocr\b", r"\bread this\b", r"\bsignboard\b"], 0.92, False),
    ("prescription_reader", [r"\bprescription\b", r"\bread prescription\b"], 0.93, False),
    ("medicine_reminders", [r"\breminder\b", r"\bremind me\b", r"\bmedicine schedule\b", r"\bshow reminders\b", r"\bdelete a reminder\b"], 0.92, False),
    ("medicine_assistance", [r"\bmedicine\b", r"\btablet\b", r"\bpill\b", r"\bdrug\b", r"\bpackaging\b"], 0.89, False),
    ("navigation", [r"\bnavigate\b", r"\bnavigation\b", r"\bdirections\b", r"\btake me (?:to|there)\b", r"\broute to\b", r"\bgo (?:to|there)\b"], 0.92, False),
    ("healthcare_assistance", [r"\bhealthcare\b", r"\bhospital\b", r"\bclinic\b", r"\bdoctor\b", r"\bappointment\b"], 0.90, False),
    ("bus_booking", [r"\bbus\b", r"\bbook a bus\b", r"\bticket\b", r"\bbus booking\b"], 0.92, False),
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
        match = re.search(r"(?:navigate to|take me to|directions to|route to|go to)\s+(.+)", lowered)
        if match:
            dest = match.group(1).strip(" .?!")
            if dest in ("there", "that place") and memory and memory.get("last_facility"):
                entities["destination"] = memory["last_facility"]
            else:
                entities["destination"] = dest
        elif re.search(r"\b(?:take me|go|navigate)\s+(?:there|that place)\b", lowered) and memory and memory.get("last_facility"):
            entities["destination"] = memory["last_facility"]
        elif memory and memory.get("destination"):
            entities["destination"] = memory["destination"]

    elif intent == "bus_booking":
        route_match = re.search(r"\bfrom\s+([a-z0-9\s]+?)\s+to\s+([a-z0-9\s]+)", lowered)
        if route_match:
            entities["source"] = route_match.group(1).strip(" .?!")
            entities["destination"] = route_match.group(2).strip(" .?!")
        else:
            if memory and memory.get("bus_source"):
                entities["source"] = memory["bus_source"]
            if memory and memory.get("bus_destination"):
                entities["destination"] = memory["bus_destination"]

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
    """Use Gemini API when configured, falling back safely to deterministic rules."""
    rule_result = parse_intent_rule_based(transcript, expected_type, memory=memory)

    if rule_result.intent != "unknown" and rule_result.confidence >= 0.92:
        return rule_result

    if not settings.gemini_configured:
        return rule_result

    history_text = ""
    if history:
        recent = history[-6:]
        history_text = "\n".join(f"- {turn.role}: {turn.text}" for turn in recent)

    prompt = (
        "You are an intent classifier for Trinetra, a voice-first assistive app for visually impaired users.\n"
        f"Allowed intents: {', '.join(SUPPORTED_INTENTS)}.\n"
        f"Current workflow context: {context or 'general'}.\n"
        f"Expected answer type: {expected_type or 'any'}.\n"
        f"Remembered context memory: {json.dumps(memory or {})}.\n"
        f"Recent conversation turns:\n{history_text or 'None'}\n"
        f"User utterance: {json.dumps(transcript)}\n"
        'Respond strictly with JSON: {"intent": "<one allowed intent>", "confidence": 0.0-1.0, "entities": {}, "needs_confirmation": false}.'
    )

    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        response = await asyncio.to_thread(
            client.models.generate_content,
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.1,
                response_mime_type="application/json",
            ),
        )
        raw_text = response.text or "{}"
        parsed = json.loads(raw_text)
        intent = parsed.get("intent", "unknown")
        if intent not in SUPPORTED_INTENTS:
            intent = "unknown"
        confidence = float(parsed.get("confidence", 0.7))
        confidence = max(0.0, min(1.0, confidence))
        entities = parsed.get("entities") if isinstance(parsed.get("entities"), dict) else {}
        entities_str = {str(k): str(v) for k, v in entities.items()}
        needs_conf = bool(parsed.get("needs_confirmation", intent in ("emergency", "exit")))

        return IntentParseResponse(
            intent=intent,
            confidence=confidence,
            entities=entities_str,
            source="gemini",
            needs_confirmation=needs_conf,
            normalized_text=_normalize_transcript(transcript),
        )
    except Exception as exc:
        logger.warning("Gemini intent parsing failed (%s); using rule-based fallback.", exc)
        return rule_result
