import 'package:flutter/material.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';

class VoiceOverlayBar extends StatelessWidget {
  final VoiceAssistant voice;

  const VoiceOverlayBar({super.key, required this.voice});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: voice,
      builder: (context, _) {
        final isListening = voice.status == VoiceStatus.listening;
        final isSpeaking = voice.status == VoiceStatus.speaking;
        final isError = voice.status == VoiceStatus.error;

        return Semantics(
          container: true,
          label: 'Voice assistant bar. Status: ${voice.statusLabel}',
          child: Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            decoration: const BoxDecoration(
              color: TrinetraColors.white,
              border: Border(top: BorderSide(color: TrinetraColors.border, width: 1.5)),
            ),
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: isError
                              ? TrinetraColors.dangerBg
                              : isListening
                                  ? TrinetraColors.teal.withValues(alpha: 0.16)
                                  : TrinetraColors.softBlue,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          voice.statusLabel,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: isError ? TrinetraColors.danger : TrinetraColors.deepNavy,
                          ),
                        ),
                      ),
                      const Spacer(),
                      if (voice.lastSpoken.isNotEmpty)
                        IconButton(
                          tooltip: 'Repeat last spoken message',
                          onPressed: () => voice.repeatLast(),
                          icon: const Icon(Icons.volume_up_rounded, color: TrinetraColors.deepNavy),
                        ),
                    ],
                  ),
                  if (voice.lastHeard.isNotEmpty && isListening)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        'Heard: "${voice.lastHeard}"',
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: TrinetraColors.tealDark,
                        ),
                      ),
                    ),
                  if (voice.errorMessage != null && isError)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        voice.errorMessage!,
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: TrinetraColors.danger,
                        ),
                      ),
                    ),
                  const SizedBox(height: 10),
                  SizedBox(
                    height: 60,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: isListening
                            ? TrinetraColors.danger
                            : isSpeaking
                                ? TrinetraColors.tealDark
                                : TrinetraColors.deepNavy,
                        foregroundColor: TrinetraColors.white,
                      ),
                      onPressed: () {
                        if (isListening) {
                          voice.stopListeningAndProcess();
                        } else if (isSpeaking) {
                          voice.stopAll().then((_) => voice.startListening());
                        } else {
                          voice.startListening();
                        }
                      },
                      icon: Icon(
                        isListening
                            ? Icons.mic_off_rounded
                            : isSpeaking
                                ? Icons.stop_rounded
                                : Icons.mic_rounded,
                        size: 28,
                      ),
                      label: Text(
                        isListening
                            ? 'Tap to Stop & Process (or Vol Down)'
                            : isSpeaking
                                ? 'Interrupt & Speak (or Vol Up)'
                                : 'Tap to Speak Command (or Vol Up)',
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
