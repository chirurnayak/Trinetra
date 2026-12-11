# Phase 3 Architecture: Voice-Controlled Main Dashboard & Conversation Management

## Overview

Phase 3 implements the voice-controlled dashboard, multi-turn conversation memory, and 12-intent routing while keeping all controls screen-reader and keyboard accessible.

## Supported Dashboard Intents

1. `object_detection`
2. `obstacle_detection`
3. `read_text`
4. `medicine_assistance`
5. `prescription_reader`
6. `medicine_reminders`
7. `healthcare_assistance`
8. `emergency` (strict security voice confirmation)
9. `navigation` (extracts and remembers `destination`)
10. `bus_booking` (extracts and remembers `source` and `destination`)
11. `my_profile` (reads verified profile aloud and supports `add_emergency_contact` persisted to Firestore via `PUT /api/v1/auth/emergency-contact`)
12. `exit` (voice-confirmed sign-out)

## Multi-Turn Conversation Context

`DashboardConversationController` maintains:
- `activeModule`: current active module route (`/dashboard` or `/dashboard/:moduleSlug`).
- `memory`: remembered slot entities (`destination`, `bus_source`, `bus_destination`, `reminder_time`, `medicine_name`, `last_facility`).
- `history`: recent conversation turns forwarded to `/api/v1/voice/intent` for context-aware Gemini or rule-based intent resolution.
