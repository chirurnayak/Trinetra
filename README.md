# 🔱 Trinetra — See the World Through a Smarter Voice

<p align="center">
  <b>An AI-powered assistive application designed to make everyday life more accessible for people with visual impairments.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Web%20%7C%20Android-blue" />
  <img src="https://img.shields.io/badge/AI-Gemini-purple" />
  <img src="https://img.shields.io/badge/Focus-Accessibility-green" />
  <img src="https://img.shields.io/badge/Status-In%20Development-orange" />
</p>

---

## About Trinetra

Trinetra is an AI-powered, voice-first assistive application developed to help visually impaired individuals interact with their surroundings more independently.

By combining artificial intelligence, computer vision, speech recognition, and location-based services, Trinetra transforms everyday visual information into meaningful audio guidance.

Users can interact with the application through natural voice commands to identify objects, read printed text, access healthcare assistance, and navigate nearby places.

## Key Features

| Feature | Description |
|---|---|
| 🎙️ **Voice-First Assistant** | Interact with Trinetra using natural spoken commands. |
| 👁️ **Object Detection** | Identify objects and understand the surrounding environment. |
| 🚧 **Obstacle Awareness** | Detect potential obstacles and provide audio warnings. |
| 📖 **Text Recognition (OCR)** | Read signboards, documents, prescriptions, and printed text aloud. |
| 💊 **Healthcare Assistance** | Read medicine labels and prescriptions, with medicine reminders. |
| 🧭 **Smart Navigation** | Use GPS-based navigation and discover nearby hospitals and pharmacies. |
| 🆘 **Emergency SOS** | Share location and contact designated emergency contacts. |
| 🔊 **Audio Guidance** | Receive spoken feedback and instructions throughout the experience. |

## How It Works

1. **Speak:** The user gives a natural voice command.
2. **Understand:** The AI assistant interprets the user's intent.
3. **Process:** Trinetra activates the appropriate feature.
4. **Assist:** Relevant AI, vision, OCR, or location services process the request.
5. **Respond:** The system delivers information through voice output.

## Technology Stack

- **Frontend:** Web Technologies
- **Mobile Application:** Flutter & Dart
- **AI Intelligence:** Google Gemini API
- **Computer Vision:** Image Processing & Object Detection
- **Text Recognition:** OCR
- **Speech Interaction:** Speech-to-Text & Text-to-Speech
- **Backend:** API-based architecture
- **Database:** Application database
- **Location Services:** GPS & Maps Integration

## Project Structure

```text
Trinetra/
│
├── mobile/                 # Flutter Android application
│   ├── lib/
│   │   ├── screens/        # Application screens
│   │   ├── services/       # API, voice and feature services
│   │   ├── widgets/        # Reusable UI components
│   │   └── main.dart       # Application entry point
│   ├── android/            # Android configuration
│   └── pubspec.yaml        # Flutter dependencies
│
├── backend/                # Backend services and APIs
├── web/                    # Web application
├── README.md
└── .gitignore
```

## Getting Started

### Prerequisites

- Git
- Flutter SDK
- Android Studio
- Visual Studio Code (recommended)
- Required API credentials for configured AI and backend services

### Installation

**1. Clone the repository**

```bash
git clone <YOUR_REPOSITORY_URL>
cd Trinetra
```

**2. Navigate to the Flutter application**

```bash
cd mobile
```

**3. Install dependencies**

```bash
flutter pub get
```

**4. Connect an Android device or emulator**

```bash
flutter devices
```

**5. Run the application**

```bash
flutter run
```

### Environment Configuration

Configure the required API keys and backend credentials using environment variables.

**Important:** Never commit API keys, passwords, database credentials, or other sensitive information to GitHub.
