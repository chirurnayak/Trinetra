# Phase 6 Architecture: Emergency SOS Assistance & Live GPS Response

## Safety & Honesty Guarantees

1. **Strict Voice Confirmation**: Saying `"Emergency"` asks *"Do you need emergency assistance? Please say Yes or No."* with `isSecurityConfirmation: true` (Spacebar cannot bypass).
2. **Accidental-Trigger 5s Countdown**: Confirming `"Yes"` starts a 5-second countdown that can be aborted verbally (`"Cancel"` / `"Stop"`) or via the large **Cancel SOS** button before dispatch.
3. **Live GPS Tracking & Contact Dispatch (`POST /api/v1/emergency/sos`, `POST /api/v1/emergency/sos/{id}/location`)**:
   - Captures initial device GPS coordinates via Geolocation API and continuously streams updated GPS fixes (`watchPosition`) while the SOS alert remains active (without requiring Google Maps).
   - Generates standard `geo:` links and OpenStreetMap coordinate pins alongside raw latitude/longitude.
   - Dispatches SMS alerts when Twilio credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) are configured.
   - **Never falsely claims delivery**: if no SMS gateway confirms delivery, `delivery_confirmed` is `false` (`active_unconfirmed_delivery`) and Trinetra explicitly directs the user to `tel:112` or direct `sms:` links.
