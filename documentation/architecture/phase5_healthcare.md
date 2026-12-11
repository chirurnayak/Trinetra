# Phase 5 Architecture: Healthcare Module

## Capabilities

1. **Medicine Identification (`POST /api/v1/healthcare/medicine/identify`)**:
   - Extracts packaging text via Google Cloud Vision OCR and compares detected medicine names against the user's saved prescriptions in Firestore.
   - Reports exact (`matched`), fuzzy (`uncertain_match`), unmatched (`not_in_saved_prescriptions`), or empty (`no_saved_prescriptions`) states, and never recommends dosage changes.

2. **Prescription Reader (`POST /api/v1/healthcare/prescriptions/read` & `POST /api/v1/healthcare/prescriptions`)**:
   - Extracts printed/handwritten text, flags uncertain lines (`uncertain: true`), encourages professional verification, and stores confirmed prescriptions in Firestore (`users/{uid}/prescriptions`).

3. **Medicine Reminders (`/api/v1/healthcare/reminders`)**:
   - Supports voice commands (`"Remind me to take my medicine at 9 AM"`, `"Show reminders"`, `"Delete a reminder"`) with confirmation gates.
   - Persists reminders in Firestore (`users/{uid}/reminders`) and runs a foreground `ReminderScheduler` triggering spoken alerts and browser notifications.

4. **Healthcare Facilities & Appointment Requests (`/api/v1/healthcare/facilities`, `/api/v1/healthcare/appointments`)**:
   - Searches hospitals and clinics via Google Places API (`GOOGLE_MAPS_API_KEY`).
   - Saves voice-confirmed appointment requests in Firestore (`users/{uid}/appointment_requests`) strictly marked `requested_pending_provider_confirmation` (`provider_confirmed: false`).
