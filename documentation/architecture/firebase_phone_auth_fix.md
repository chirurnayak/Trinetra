# Phase 2 Fix & Firebase Phone Authentication Guide

## Root Cause of `auth/billing-not-enabled`

1. Firebase Authentication requires the **Blaze (Pay-as-you-go)** plan to dispatch real SMS OTPs (`identitytoolkit` rejects non-test numbers with `auth/billing-not-enabled` on Spark projects).
2. `firebasePhoneAuth.ts` previously did not explicitly map `auth/billing-not-enabled`, `auth/operation-not-allowed`, `auth/unauthorized-domain`, or `auth/captcha-check-failed`, and `authWorkflow.ts` prompted the user to retry OTP sending even when billing was disabled.
3. `RecaptchaVerifier` cleanup now clears both the verifier instance and the `#recaptcha-container` DOM contents before rendering, preventing duplicate reCAPTCHA widget errors on retries or resends.

## Required Firebase Console Settings

1. **Authentication → Sign-in method**: Enable **Phone**.
2. **Authentication → Settings → Authorized domains**: Ensure `localhost` and `127.0.0.1` are listed.
3. **Test Phone Numbers (Free Development without Billing)**:
   - Open **Authentication → Sign-in method → Phone → Phone numbers for testing**.
   - Add a test number in E.164 format (e.g., `+919876543210`) and a 6-digit test OTP (e.g., `123456`).
4. **Real SMS Delivery (Production)**:
   - Upgrade the Firebase project to the **Blaze** plan and configure SMS region permissions in Firebase Authentication settings.
5. **Firestore Security Rules**:
   - Deploy [firestore.rules](file:///c:/Users/rnchi/Desktop/GIT/Trinetra/firestore.rules) so only verified Firebase Phone Auth users can access their own profiles and no OTP fields can ever be written to Firestore.
