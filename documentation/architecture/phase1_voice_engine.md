# Phase 1 Architecture: Centralized Voice Engine & Accessible Core

## Overview

Phase 1 establishes the foundational client/server architecture and the centralized voice interaction engine for **Trinetra**.

Every interaction adheres to the loop:

`SPEAK → LISTEN → UNDERSTAND → CONFIRM → EXECUTE → SPEAK RESULT → LISTEN AGAIN`

## Frontend Modules (`frontend/src/modules/voice/`)

| File | Responsibility |
| --- | --- |
| `speechRecognition.ts` | Browser Web Speech API wrapper, microphone permission check/request, silence detection, max listen timeout, low-confidence noise filtering, clean abort/stop lifecycle. |
| `textToSpeech.ts` | ElevenLabs neural TTS via backend proxy (`/api/v1/voice/tts`) with seamless fallback to browser `SpeechSynthesis` and speech interruption handling. |
| `intentRecognition.ts` | Deterministic rule-based intent parser with optional backend Gemini AI classification (`/api/v1/voice/intent`). |
| `voiceEngine.ts` | Centralized state machine (`IDLE`, `SPEAKING`, `LISTENING`, `PROCESSING`, `CONFIRMING`, `ERROR`), mic/TTS conflict prevention, duplicate command deduplication, retries, and Spacebar shortcut handling. |
| `conversationManager.ts` | Manages conversation context, automatic onboarding welcome, confirmation gates, and Phase 1 voice test loop. |

## Security & Browser Constraints

- **API Secrets**: ElevenLabs and Gemini API keys reside exclusively in backend `.env` variables and are never bundled into frontend code.
- **Spacebar Shortcut**: Activates listening when idle, interrupts speech when speaking, and can confirm non-security testing steps, but **never bypasses security confirmations** (such as Emergency SOS or Exit).
- **Background Listening**: Modern browsers require an active session and user gesture/permission; Trinetra does not falsely claim silent continuous background recording.
