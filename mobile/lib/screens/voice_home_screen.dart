import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/global_command_router.dart';
import '../voice/voice_assistant.dart';

class VoiceHomeScreen extends StatelessWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final String? userName;
  final void Function(TrinetraRoute route, {bool autoStartLive}) onNavigate;

  const VoiceHomeScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.userName,
    required this.onNavigate,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: TrinetraColors.highContrastBg,
      body: SafeArea(
        child: ListenableBuilder(
          listenable: voice,
          builder: (context, _) {
            final status = voice.status;
            final isListening = status == VoiceStatus.listening;
            final isProcessing =
                status == VoiceStatus.processing || status == VoiceStatus.executing;
            final isSpeaking = status == VoiceStatus.speaking;
            final isError = status == VoiceStatus.error;

            final statusText = isListening
                ? 'LISTENING'
                : isProcessing
                    ? 'PROCESSING'
                    : isSpeaking
                        ? 'SPEAKING'
                        : isError
                            ? 'ERROR'
                            : 'READY';

            final statusIcon = isListening
                ? Icons.mic_rounded
                : isProcessing
                    ? Icons.hourglass_top_rounded
                    : isSpeaking
                        ? Icons.volume_up_rounded
                        : isError
                            ? Icons.error_outline_rounded
                            : Icons.mic_none_rounded;

            final statusColor = isListening
                ? TrinetraColors.highContrastAccent
                : isProcessing
                    ? TrinetraColors.highContrastWarn
                    : isSpeaking
                        ? const Color(0xFF4ADE80)
                        : isError
                            ? TrinetraColors.danger
                            : TrinetraColors.white;

            return Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Semantics(
                    header: true,
                    child: Column(
                      children: [
                        const Text(
                          'VisionAssist',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 30,
                            fontWeight: FontWeight.w900,
                            color: TrinetraColors.white,
                            letterSpacing: 0.6,
                          ),
                        ),
                        if (userName != null && userName!.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Text(
                            'Hello, $userName',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w700,
                              color: TrinetraColors.highContrastAccent,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  Semantics(
                    liveRegion: true,
                    label: 'Assistant status: $statusText',
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 18),
                      decoration: BoxDecoration(
                        color: TrinetraColors.highContrastSurface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: statusColor, width: 2),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(statusIcon, color: statusColor, size: 28),
                          const SizedBox(width: 12),
                          Text(
                            statusText,
                            style: TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w900,
                              color: statusColor,
                              letterSpacing: 1.2,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const Spacer(),
                  Center(
                    child: Semantics(
                      button: true,
                      label: isListening
                          ? 'Stop listening and process command'
                          : isSpeaking
                              ? 'Stop speaking and start listening'
                              : 'Activate microphone to speak a command',
                      child: GestureDetector(
                        onTap: () {
                          if (isListening) {
                            voice.stopListeningAndProcess();
                          } else {
                            voice.startListening();
                          }
                        },
                        child: Container(
                          width: 180,
                          height: 180,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: isListening
                                ? TrinetraColors.highContrastAccent
                                : TrinetraColors.highContrastSurface,
                            border: Border.all(
                              color: statusColor,
                              width: 5,
                            ),
                          ),
                          child: Icon(
                            isListening
                                ? Icons.mic_rounded
                                : isSpeaking
                                    ? Icons.volume_up_rounded
                                    : Icons.mic_none_rounded,
                            size: 84,
                            color: isListening
                                ? const Color(0xFF000000)
                                : statusColor,
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  Semantics(
                    liveRegion: true,
                    child: Container(
                      padding: const EdgeInsets.all(16),
                      constraints: const BoxConstraints(minHeight: 96),
                      decoration: BoxDecoration(
                        color: TrinetraColors.highContrastSurface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: TrinetraColors.border, width: 1.5),
                      ),
                      child: Center(
                        child: Text(
                          isListening && voice.lastHeard.isNotEmpty
                              ? 'Heard: "${voice.lastHeard}"'
                              : voice.errorMessage != null && isError
                                  ? voice.errorMessage!
                                  : voice.lastSpoken.isNotEmpty
                                      ? voice.lastSpoken
                                      : 'Tap the microphone or speak a command.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 18,
                            height: 1.35,
                            fontWeight: FontWeight.w600,
                            color: TrinetraColors.white,
                          ),
                        ),
                      ),
                    ),
                  ),
                  const Spacer(),
                  Row(
                    children: [
                      Expanded(
                        child: Semantics(
                          button: true,
                          label: 'Stop current action or speech',
                          child: SizedBox(
                            height: 68,
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: TrinetraColors.danger,
                                foregroundColor: TrinetraColors.white,
                              ),
                              onPressed: () async {
                                await voice.stopAll();
                                await voice.speak(
                                  'Stopped. What would you like me to do?',
                                  forceListenAfter: true,
                                );
                              },
                              icon: const Icon(Icons.stop_rounded, size: 28),
                              label: const Text('STOP'),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Semantics(
                          button: true,
                          label: 'Emergency SOS',
                          child: SizedBox(
                            height: 68,
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: TrinetraColors.highContrastSurface,
                                foregroundColor: TrinetraColors.danger,
                                side: const BorderSide(
                                  color: TrinetraColors.danger,
                                  width: 2.5,
                                ),
                              ),
                              onPressed: () => onNavigate(TrinetraRoute.emergency),
                              icon: const Icon(Icons.warning_amber_rounded, size: 28),
                              label: const Text('EMERGENCY'),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
