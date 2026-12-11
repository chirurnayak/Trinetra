# Phase 2 Architecture: Voice Registration, Firebase Phone OTP & Login

## Overview

Phase 2 implements voice-guided registration and OTP authentication while preserving accessible keyboard/form fallbacks and strict backend token verification.

## Voice Registration Flow

1. **Welcome**: `"Welcome to Trinetra, your personal healthcare and visual assistance companion. Are you a new user or an existing user?"`
2. **Step 1 (Full Name)**: Captures spoken name -> normalizes (`normalizeSpokenName`) -> repeats `"I heard [NAME]. Is that correct?"` -> retries if No.
3. **Step 2 (Mobile Number)**: Captures spoken digits/number words -> normalizes to E.164 (`normalizePhoneNumber`) -> repeats digit by digit -> confirms Yes/No.
4. **Step 3 (Firebase Phone OTP)**: Sends SMS OTP via Firebase `signInWithPhoneNumber` + invisible `RecaptchaVerifier`. Enforces 3 attempts, 5-minute expiration, and 30-second resend cooldown. Spacebar cannot bypass OTP.
5. **Step 4 (Profile Persistence)**: Optionally captures an emergency contact, then sends the cryptographic Firebase ID token (`Authorization: Bearer <idToken>`) to `POST /api/v1/auth/register`. Backend verifies the token via `firebase-admin` and stores the profile in Cloud Firestore (`users/{uid}`).

## Existing User Login Flow

1. Captures and confirms the registered mobile number digit by digit.
2. Verifies OTP via Firebase Phone Auth.
3. Calls `POST /api/v1/auth/login` with the verified Firebase ID token to retrieve the Firestore profile and speaks `"Welcome back, [NAME]. What would you like to do today?"`.
