import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bus,
  Camera,
  CheckCircle2,
  Eye,
  FileText,
  HeartPulse,
  Keyboard,
  Menu,
  Mic,
  Navigation,
  Pill,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const FEATURE_CARDS = [
  {
    title: 'Smart Object & Obstacle Detection',
    description:
      'Captures camera frames on demand, runs YOLO object detection, announces relative direction, and warns of nearby hazards.',
    icon: Camera,
    badge: 'YOLO Vision',
  },
  {
    title: 'Document, Signboard & Label OCR',
    description:
      'Extracts printed text from labels, signboards, and documents using Google Cloud Vision and reads the full result aloud.',
    icon: FileText,
    badge: 'Cloud OCR',
  },
  {
    title: 'Medicine ID & Prescription Reader',
    description:
      'Reads packaging and prescription text aloud, checks matches against your saved prescriptions, and flags unclear instructions.',
    icon: Pill,
    badge: 'Medication Safety',
  },
  {
    title: 'Voice Medicine Reminders & Clinics',
    description:
      'Schedule spoken reminders like "Remind me to take my medicine at 9 AM", search nearby clinics, and request appointments.',
    icon: HeartPulse,
    badge: 'Care Continuity',
  },
  {
    title: 'Emergency SOS with Live GPS',
    description:
      'Confirmation-protected emergency trigger captures live device GPS coordinates and notifies verified emergency contacts.',
    icon: AlertTriangle,
    badge: 'SOS Response',
  },
  {
    title: 'GPS Navigation & Bus Booking',
    description:
      'Voice-guided destination search, route summaries, and full passenger/driver bus service search and seat booking.',
    icon: Navigation,
    badge: 'Mobility',
  },
];

const VOICE_CYCLE_STEPS = [
  { label: '01 · Speak', detail: 'Every screen automatically announces instructions aloud once audio is active.' },
  { label: '02 · Listen', detail: 'Browser speech recognition captures natural voice commands with silence detection.' },
  { label: '03 · Understand', detail: 'Gemini AI and structured intent rules map requests while preserving context.' },
  { label: '04 · Confirm & Execute', detail: 'Sensitive health, SOS, OTP, and booking steps require explicit confirmation.' },
];

export const LandingPage: React.FC = () => {
  const { authSnapshot } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isSignedIn = authSnapshot.mode === 'authenticated' && Boolean(authSnapshot.userProfile);
  const primaryDestination = isSignedIn ? '/dashboard' : '/auth';

  return (
    <div className="min-h-screen bg-surface text-navy-900">
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-teal-600 focus:px-4 focus:py-3 focus:text-white focus:font-bold"
      >
        Skip to main content
      </a>

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-softblue-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <a href="#home" className="flex items-center gap-3 focus:outline-none">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-teal-400 shadow-sm">
              <Eye className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <span className="block text-xl font-extrabold tracking-tight text-navy-900">
                TRINETRA
              </span>
              <span className="block text-xs font-semibold text-teal-700">
                Assistive Healthcare AI
              </span>
            </div>
          </a>

          <nav aria-label="Primary landing navigation" className="hidden items-center gap-7 md:flex">
            <a href="#home" className="text-sm font-semibold text-navy-900 hover:text-teal-700">
              Home
            </a>
            <a href="#features" className="text-sm font-semibold text-navy-800 hover:text-teal-700">
              Features
            </a>
            <a href="#healthcare" className="text-sm font-semibold text-navy-800 hover:text-teal-700">
              Healthcare
            </a>
            <a href="#about" className="text-sm font-semibold text-navy-800 hover:text-teal-700">
              About
            </a>
            <a href="#accessibility" className="text-sm font-semibold text-navy-800 hover:text-teal-700">
              Accessibility
            </a>
            <Link
              to={primaryDestination}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-navy-800"
            >
              {isSignedIn ? 'Dashboard' : 'Login'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </nav>

          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-softblue-200 bg-white text-navy-900 md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-softblue-200 bg-white px-5 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              <a
                href="#home"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 text-base font-semibold text-navy-900"
              >
                Home
              </a>
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 text-base font-semibold text-navy-900"
              >
                Features
              </a>
              <a
                href="#healthcare"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 text-base font-semibold text-navy-900"
              >
                Healthcare
              </a>
              <a
                href="#about"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 text-base font-semibold text-navy-900"
              >
                About
              </a>
              <a
                href="#accessibility"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 text-base font-semibold text-navy-900"
              >
                Accessibility
              </a>
              <Link
                to={primaryDestination}
                className="mt-1 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-base font-bold text-white"
              >
                {isSignedIn ? 'Open Dashboard' : 'Login / Voice Registration'}
              </Link>
            </div>
          </div>
        )}
      </header>

      <main id="landing-main">
        {/* Hero Section */}
        <section id="home" className="border-b border-softblue-200 bg-white">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 lg:grid-cols-12 lg:py-20">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-50 px-4 py-1.5 text-sm font-bold text-teal-800">
                <Sparkles className="h-4 w-4 text-teal-600" aria-hidden="true" />
                Voice-First Assistive Healthcare Platform
              </div>

              <h1 className="text-4xl font-extrabold tracking-tight text-navy-900 sm:text-5xl lg:leading-[1.12]">
                See Beyond Limitations. Live Independently.
              </h1>

              <p className="max-w-2xl text-lg leading-relaxed text-navy-700">
                An intelligent healthcare and assistive companion designed to empower visually
                impaired individuals through artificial intelligence and voice interaction.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  to={primaryDestination}
                  className="inline-flex min-h-[54px] items-center gap-2.5 rounded-xl bg-navy-900 px-7 py-3.5 text-base font-bold text-white shadow-sm transition-colors hover:bg-navy-800"
                >
                  <Mic className="h-5 w-5 text-teal-400" aria-hidden="true" />
                  {isSignedIn ? 'Open Voice Dashboard' : 'Start Your Journey'}
                </Link>

                <a
                  href="#features"
                  className="inline-flex min-h-[54px] items-center gap-2 rounded-xl border-2 border-navy-900/20 bg-surface px-6 py-3.5 text-base font-bold text-navy-900 transition-colors hover:border-teal-600 hover:bg-teal-50"
                >
                  Explore Features
                  <ArrowRight className="h-5 w-5 text-teal-700" aria-hidden="true" />
                </a>
              </div>

              <div className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
                <div className="rounded-xl border border-softblue-200 bg-surface p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Primary Control
                  </p>
                  <p className="mt-1 text-sm font-bold text-navy-900">100% Voice Guided</p>
                </div>
                <div className="rounded-xl border border-softblue-200 bg-surface p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Authentication
                  </p>
                  <p className="mt-1 text-sm font-bold text-navy-900">Firebase Phone OTP</p>
                </div>
                <div className="rounded-xl border border-softblue-200 bg-surface p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
                    Care &amp; Safety
                  </p>
                  <p className="mt-1 text-sm font-bold text-navy-900">SOS GPS &amp; Med Checks</p>
                </div>
              </div>
            </div>

            {/* Clean Healthcare SVG Telemetry Illustration Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-softblue-200 bg-navy-900 p-6 text-white shadow-lg">
                <div className="flex items-center justify-between border-b border-navy-700 pb-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/20 text-teal-400">
                      <Activity className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-white">Trinetra Voice Loop</p>
                      <p className="text-xs text-softblue-200">Centralized Accessible Engine</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-teal-500/20 px-3 py-1 text-xs font-bold text-teal-300">
                    READY
                  </span>
                </div>

                {/* Healthcare Assistive Vector Graphic */}
                <div className="my-5 rounded-xl border border-navy-700 bg-navy-950/70 p-4">
                  <svg
                    viewBox="0 0 360 130"
                    className="h-28 w-full"
                    role="img"
                    aria-label="Illustration of Trinetra AI healthcare pulse and assistive voice waveform"
                  >
                    <rect x="8" y="14" width="344" height="102" rx="12" fill="#0B1730" stroke="#1E3A6E" />
                    <path
                      d="M24 72 L78 72 L96 42 L114 96 L132 54 L148 72 L198 72"
                      fill="none"
                      stroke="#12B8A6"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="230" cy="65" r="24" fill="none" stroke="#2DD4BF" strokeWidth="2.5" strokeDasharray="5 4" />
                    <circle cx="230" cy="65" r="11" fill="#12B8A6" />
                    <rect x="272" y="42" width="58" height="10" rx="5" fill="#93C5FD" opacity="0.85" />
                    <rect x="272" y="61" width="44" height="8" rx="4" fill="#12B8A6" opacity="0.85" />
                    <rect x="272" y="78" width="52" height="8" rx="4" fill="#93C5FD" opacity="0.55" />
                  </svg>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between rounded-xl bg-navy-800 px-4 py-2.5">
                    <span className="text-softblue-100">“Identify my medicine”</span>
                    <span className="font-semibold text-teal-400">OCR + Rx Match</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-navy-800 px-4 py-2.5">
                    <span className="text-softblue-100">“Navigate to nearest hospital”</span>
                    <span className="font-semibold text-teal-400">GPS Guidance</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-navy-800 px-4 py-2.5">
                    <span className="text-softblue-100">“Emergency”</span>
                    <span className="font-semibold text-red-300">Confirmed SOS</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="mx-auto max-w-6xl px-5 py-16">
          <div className="max-w-3xl space-y-3">
            <p className="text-sm font-bold uppercase tracking-wider text-teal-700">
              AI Assistance &amp; Core Modules
            </p>
            <h2 className="text-3xl font-extrabold text-navy-900">
              Twelve Voice-Activated Workflows Built for Independence
            </h2>
            <p className="text-base text-navy-700">
              Every module shares one consistent spoken feedback loop so users never need to hunt
              through complex visual menus.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FEATURE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.title}
                  className="flex flex-col justify-between rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-teal-400">
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                        {card.badge}
                      </span>
                    </div>
                    <h3 className="mt-5 text-xl font-bold text-navy-900">{card.title}</h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-navy-700">
                      {card.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Healthcare Assistance Section */}
        <section id="healthcare" className="border-y border-softblue-200 bg-white py-16">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 lg:grid-cols-2">
            <div className="space-y-5">
              <p className="text-sm font-bold uppercase tracking-wider text-teal-700">
                Clinical Safety &amp; Healthcare Assistance
              </p>
              <h2 className="text-3xl font-extrabold text-navy-900">
                Transparent Medication Verification &amp; Care Support
              </h2>
              <p className="text-base leading-relaxed text-navy-700">
                Trinetra reads medicine strips and handwritten/printed prescriptions aloud, compares
                detected names against your saved profile prescriptions, and highlights uncertain matches
                for professional pharmacist or doctor verification.
              </p>
              <ul className="space-y-3">
                {[
                  'Never recommends unauthorized dosage changes or prescribes medications',
                  'Stores schedules & reminders securely in your verified account',
                  'Separates real pending provider requests from instant confirmations',
                  'Provides confirmation-gated SOS sharing with live device coordinates',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm font-medium text-navy-800">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-600" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-softblue-200 bg-surface p-7 space-y-5">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-lg font-bold text-navy-900">
                    Protected Health &amp; Mobility Architecture
                  </h3>
                  <p className="text-sm text-navy-700">
                    Firebase Phone OTP + Verified ID Tokens
                  </p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-softblue-200 bg-white p-4">
                  <p className="text-xs font-bold uppercase text-teal-700">Zero Plaintext OTPs</p>
                  <p className="mt-1 text-sm text-navy-800">
                    Authentication uses Firebase Phone Auth &amp; server token checks.
                  </p>
                </div>
                <div className="rounded-xl border border-softblue-200 bg-white p-4">
                  <p className="text-xs font-bold uppercase text-teal-700">Honest GPS Warnings</p>
                  <p className="mt-1 text-sm text-navy-800">
                    Explicitly distinguishes ordinary routing from accessible paths.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works / About Section */}
        <section id="about" className="mx-auto max-w-6xl px-5 py-16">
          <div className="max-w-3xl space-y-3">
            <p className="text-sm font-bold uppercase tracking-wider text-teal-700">
              How Trinetra Works
            </p>
            <h2 className="text-3xl font-extrabold text-navy-900">
              Speak → Listen → Understand → Confirm → Execute
            </h2>
            <p className="text-base text-navy-700">
              Designed around non-overlapping speech synthesis and microphone recognition so audio
              prompts never collide with voice capture.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {VOICE_CYCLE_STEPS.map((step) => (
              <div
                key={step.label}
                className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm"
              >
                <p className="text-sm font-extrabold uppercase tracking-wider text-teal-700">
                  {step.label}
                </p>
                <p className="mt-2.5 text-sm leading-relaxed text-navy-800">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Accessibility Commitment Section */}
        <section id="accessibility" className="border-t border-softblue-200 bg-navy-900 py-16 text-white">
          <div className="mx-auto max-w-6xl px-5">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
              <div className="space-y-4 lg:col-span-7">
                <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
                  Accessibility First
                </p>
                <h2 className="text-3xl font-extrabold text-white">
                  Built for Screen Readers, Keyboard Navigation &amp; Voice Testing
                </h2>
                <p className="text-base leading-relaxed text-softblue-100">
                  High-contrast Deep Navy and Teal surfaces, large readable targets, explicit ARIA
                  live regions, SPACEBAR voice activation during testing, and full keyboard text
                  alternatives ensure complete usability across desktop and mobile browsers.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
                <div className="flex items-center gap-3 rounded-xl border border-navy-700 bg-navy-800 p-4">
                  <Volume2 className="h-6 w-6 shrink-0 text-teal-400" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-white">ElevenLabs + Browser TTS</p>
                    <p className="text-xs text-softblue-200">Natural voice with offline fallback</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-navy-700 bg-navy-800 p-4">
                  <Keyboard className="h-6 w-6 shrink-0 text-teal-400" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-white">SPACEBAR Shortcut</p>
                    <p className="text-xs text-softblue-200">Never bypasses security confirmations</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-navy-700 bg-navy-800 p-4">
                  <Bus className="h-6 w-6 shrink-0 text-teal-400" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-white">Passenger &amp; Driver Portals</p>
                    <p className="text-xs text-softblue-200">Live inventory vs clearly labeled demos</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-teal-500/40 bg-navy-950/70 p-6">
              <div>
                <p className="text-lg font-bold text-white">
                  Ready to start your voice-guided onboarding?
                </p>
                <p className="text-sm text-softblue-200">
                  Supports Firebase real SMS &amp; configured test phone numbers.
                </p>
              </div>
              <Link
                to={primaryDestination}
                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-teal-500 px-6 py-3 text-base font-bold text-navy-950 hover:bg-teal-400"
              >
                {isSignedIn ? 'Go to Dashboard' : 'Start Your Journey'}
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-softblue-200 bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-base font-extrabold text-navy-900">TRINETRA</p>
            <p className="text-xs text-navy-700">
              AI-Powered Healthcare &amp; Assistive Technology Platform for Visually Impaired Individuals.
            </p>
          </div>
          <div className="flex flex-wrap gap-5 text-sm font-semibold text-navy-800">
            <a href="#features" className="hover:text-teal-700">
              Features
            </a>
            <a href="#healthcare" className="hover:text-teal-700">
              Healthcare
            </a>
            <a href="#accessibility" className="hover:text-teal-700">
              Accessibility
            </a>
            <Link to="/auth" className="text-teal-700 hover:underline">
              Voice Portal
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
