# Trinetra — AI-Powered Healthcare & Assistive Technology Platform

Trinetra is a voice-first, accessible web platform designed for blind and visually impaired individuals.

## Current Phase Status

- **Phase 1 (Completed)**: Project setup, FastAPI backend, React/Vite/Tailwind accessible UI, centralized voice engine (`SPEAK → LISTEN → UNDERSTAND → CONFIRM → EXECUTE → SPEAK RESULT → LISTEN AGAIN`), ElevenLabs proxy + browser TTS fallback, Spacebar shortcut, and automated test suite.
- **Phases 2–8 (Upcoming)**: Voice Registration & Firebase OTP Login, Main Voice Dashboard, Smart Vision (YOLO & OCR), Healthcare & Medicine Reminders, Emergency SOS, GPS Navigation, and Bus Booking.

## Project Structure

- `frontend/`: React + TypeScript + Vite + Tailwind CSS application.
- `backend/`: Python + FastAPI REST APIs.
- `documentation/`: Architecture and module documentation.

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
