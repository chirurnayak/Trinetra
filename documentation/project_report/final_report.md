# Trinetra — Final Prototype Architecture & Delivery Report

## Executive Summary

**Trinetra** is a voice-first, high-contrast, screen-reader-accessible healthcare and assistive platform built with **React + TypeScript + Vite + Tailwind CSS** on the frontend and **Python + FastAPI + Firebase Admin + Ultralytics YOLO + Google Cloud Vision** on the backend.

Every voice interaction follows the deterministic loop:

`SPEAK → LISTEN → UNDERSTAND → CONFIRM → EXECUTE → SPEAK RESULT → LISTEN AGAIN`

## Implemented Modules

| Module | Key Capabilities | Status |
| --- | --- | --- |
| Centralized Voice Engine | 6-state machine (`IDLE`, `SPEAKING`, `LISTENING`, `PROCESSING`, `CONFIRMING`, `ERROR`), mic/TTS conflict prevention, silence detection, retries, noise filtering, deduplication, ElevenLabs TTS proxy + Browser Synthesis fallback, Spacebar shortcut (blocked on security confirmations). | Complete |
| Voice Auth & OTP | Step-by-step spoken name & E.164 phone capture with digit-by-digit confirmation, Firebase Phone OTP (3 attempts, 5m expiry, 30s resend), cryptographic ID token verification, Firestore profile storage. | Complete |
| Voice Main Dashboard | Multi-turn context memory (`destination`, `bus_source`, `bus_destination`, `reminder_time`, `medicine_name`), Gemini + rule-based NLU, profile reading, emergency contacts, speech speed preferences. | Complete |
| Smart Vision | Live camera & upload YOLO object detection with directional speech (`left`, `front`, `right`), qualitative obstacle alerts (no unverified meter claims), and Google Cloud Vision OCR. | Complete |
| Healthcare & Reminders | Medicine packaging identification vs saved prescriptions (never prescribes), prescription reader with uncertainty flags, Firestore medicine reminders with foreground spoken/notification scheduler, OpenStreetMap clinic search, and provider-pending appointment requests. | Complete |
| Emergency SOS & Live GPS | Strict voice confirmation, 5s accidental-trigger countdown, continuous `watchPosition` live GPS tracking (`/sos/{id}/location`), Twilio SMS dispatch with honest `delivery_confirmed` reporting, `tel:112`, and `sms:` fallbacks. | Complete |
| Bus Booking | Passenger voice route search, confirmation, seat-checked booking & cancellation; Driver registration, route publishing, seat/status updates, and passenger manifest; clearly labelled demo routes. | Complete |

## Notes & Scope Choices

- **Google Maps Navigation Omitted**: Per user directive, Google Maps API keys are not required; live device GPS is dedicated to **Emergency SOS** response, and hospital/clinic lookup uses OpenStreetMap Nominatim.
