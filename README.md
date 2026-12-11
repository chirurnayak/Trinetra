# Trinetra — AI-Powered Healthcare & Assistive Technology Platform

Trinetra is a voice-first, high-contrast, screen-reader-accessible platform for blind and visually impaired individuals.

## Implemented Capabilities (Final Prototype)

- **Centralized Voice Engine**: `SPEAK → LISTEN → UNDERSTAND → CONFIRM → EXECUTE → SPEAK RESULT → LISTEN AGAIN` state machine (`IDLE`, `SPEAKING`, `LISTENING`, `PROCESSING`, `CONFIRMING`, `ERROR`), ElevenLabs neural TTS proxy with browser synthesis fallback, mic/TTS conflict prevention, silence detection, retries, and Spacebar shortcut (never bypasses security confirmations).
- **Voice Registration & Firebase Phone OTP Login**: Spoken name & E.164 mobile capture with digit-by-digit confirmation, Firebase SMS OTP verification, and Firestore user profile persistence.
- **Voice-Controlled Main Dashboard**: Multi-turn context memory, Gemini + rule-based intent classification, verified profile readback, emergency contacts, and speech speed preferences.
- **Smart Vision**: Device camera & image upload YOLO object detection (with left/front/right direction), cautious obstacle warnings, and Google Cloud Vision OCR.
- **Healthcare & Medicine Reminders**: Packaging identification against saved prescriptions, prescription reader with verification warnings, Firestore-persisted medicine reminders with foreground spoken + browser notifications, OpenStreetMap clinic search, and provider-pending appointment requests.
- **Emergency SOS & Live GPS**: Voice-confirmed SOS, 5-second accidental-trigger cancellation countdown, live GPS tracking (`watchPosition`), Twilio SMS dispatch with honest delivery reporting, and `tel:112` / `sms:` actions.
- **Passenger & Driver Bus Booking**: Voice route confirmation, live Firestore seat-checked bookings & cancellations, Driver Portal (registration, routes, seat availability, passenger bookings), and clearly-labelled demonstration routes.

## Project Structure

- `frontend/`: React + TypeScript + Vite + Tailwind CSS application.
- `backend/`: Python + FastAPI + Firebase Admin + Ultralytics YOLO REST API.
- `documentation/`: Architecture, testing plan, and final prototype report.

## Running Locally

### 1. Backend (FastAPI)

```powershell
cd backend
copy .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Vite + React)

```powershell
cd frontend
copy .env.example .env
npm run dev
```

Open `http://localhost:5173` in Chrome or Edge for full Web Speech API support.
abcd
