# Trinetra Automated & Manual Test Plan

## Automated Test Suites

### Backend (`pytest`)
Run from `backend/`:
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```
Covers:
- `tests/test_health_and_voice.py`: Health, capabilities, ElevenLabs `503` fallback signal, validation, rule-based NLU, and multi-turn memory resolution.
- `tests/test_auth.py`: Firebase Bearer auth enforcement, registration, login, profile lookup, and emergency contact updates.
- `tests/test_vision.py`: Spatial direction/proximity helpers, YOLO object detection, qualitative obstacle warnings, and Cloud Vision OCR validation.
- `tests/test_healthcare.py`: Reminder time parsing, medicine-vs-prescription comparison, prescription uncertainty warnings, facility lookup, and pending-provider appointment invariants.
- `tests/test_emergency.py`: SOS dispatch, honest unconfirmed-delivery reporting, live GPS location updates, and incident cancellation.
- `tests/test_bus.py`: Driver registration, route creation, passenger booking with seat conflict checks, cancellation, and demo route seeding.

### Frontend (`vitest` & production build)
Run from `frontend/`:
```powershell
npm test
npm run build
```
Covers:
- `src/modules/voice/voiceEngine.test.ts`
- `src/modules/voice/dashboardConversation.test.ts`
- `src/modules/authentication/authWorkflow.test.ts`
- `src/modules/vision/SmartVisionPanel.test.tsx`
- `src/modules/reminders/reminderScheduler.test.ts`
- `src/modules/bus_booking/BusBookingPanel.test.tsx`
- `src/pages/HomePage.test.tsx` & `src/pages/DashboardPage.test.tsx`
