import 'dart:async';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:speech_to_text/speech_to_text.dart';

enum VoiceStatus {
  idle,
  listening,
  processing,
  speaking,
  executing,
  error,
}

enum VisionVoiceAction {
  pause,
  resume,
  stop,
  takePhoto,
}

class VisionVoiceCommand {
  final VisionVoiceAction action;
  final int seq;
  const VisionVoiceCommand(this.action, this.seq);
}

class PendingVoiceConfirmation {
  final String prompt;
  final Future<void> Function() onConfirm;
  final Future<void> Function()? onCancel;

  const PendingVoiceConfirmation({
    required this.prompt,
    required this.onConfirm,
    this.onCancel,
  });
}

class VoiceAssistant extends ChangeNotifier with WidgetsBindingObserver {
  final FlutterTts _tts = FlutterTts();
  final SpeechToText _stt = SpeechToText();

  final ValueNotifier<VisionVoiceCommand?> visionCommandNotifier =
      ValueNotifier<VisionVoiceCommand?>(null);

  VoiceStatus _status = VoiceStatus.idle;
  String _lastSpoken = '';
  String _lastHeard = '';
  String? _errorMessage;
  bool _continuousMode = true;
  bool _maskNextTranscript = false;
  bool _sttInitialized = false;
  bool _isDisposed = false;
  int _announcementIntervalSeconds = 3;
  int _visionCmdSeq = 0;
  String _latestVisionSummary = '';
  String _latestOcrText = '';
  List<dynamic> _latestDetections = const [];
  PendingVoiceConfirmation? _pendingConfirmation;
  Completer<void>? _speechCompleter;

  void Function(String transcript)? onGlobalTranscript;
  Future<bool> Function(String transcript)? onNavigationTranscript;

  VoiceStatus get status => _status;
  String get lastSpoken => _lastSpoken;
  String get lastHeard => _maskNextTranscript && _lastHeard.isNotEmpty ? '••••••' : _lastHeard;
  String? get errorMessage => _errorMessage;
  bool get continuousMode => _continuousMode;
  int get announcementIntervalSeconds => _announcementIntervalSeconds;
  String get latestVisionSummary => _latestVisionSummary;
  String get latestOcrText => _latestOcrText;
  List<dynamic> get latestDetections => _latestDetections;
  PendingVoiceConfirmation? get pendingConfirmation => _pendingConfirmation;

  void setLatestVisionContext(
    String summary,
    List<dynamic> detections, {
    String? ocrText,
  }) {
    _latestVisionSummary = summary;
    _latestDetections = detections;
    if (ocrText != null) {
      _latestOcrText = ocrText;
    }
  }

  void setMaskNextTranscript(bool mask) {
    _maskNextTranscript = mask;
    notifyListeners();
  }

  String get statusLabel {
    if (_pendingConfirmation != null && _status != VoiceStatus.speaking) {
      return 'CONFIRMATION · Say Yes or No';
    }
    switch (_status) {
      case VoiceStatus.idle:
        return 'IDLE · Waiting for command';
      case VoiceStatus.listening:
        return 'LISTENING · Speak now';
      case VoiceStatus.processing:
        return 'PROCESSING · Understanding';
      case VoiceStatus.speaking:
        return 'SPEAKING';
      case VoiceStatus.executing:
        return 'EXECUTING';
      case VoiceStatus.error:
        return 'ERROR';
    }
  }

  Future<void> init() async {
    WidgetsBinding.instance.addObserver(this);
    await _tts.setLanguage('en-IN');
    await _tts.setSpeechRate(0.5);
    await _tts.setVolume(1.0);
    await _tts.awaitSpeakCompletion(true);

    _tts.setCompletionHandler(() {
      if (_speechCompleter != null && !_speechCompleter!.isCompleted) {
        _speechCompleter!.complete();
      }
      if (_status == VoiceStatus.speaking) {
        _setStatus(VoiceStatus.idle);
      }
    });

    _tts.setCancelHandler(() {
      if (_speechCompleter != null && !_speechCompleter!.isCompleted) {
        _speechCompleter!.complete();
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) {
      stopAll();
    }
  }

  void setContinuousMode(bool enabled) {
    _continuousMode = enabled;
    notifyListeners();
  }

  void setAnnouncementIntervalSeconds(int seconds) {
    _announcementIntervalSeconds = seconds.clamp(2, 10);
    notifyListeners();
  }

  void dispatchVisionCommand(VisionVoiceAction action) {
    _visionCmdSeq += 1;
    visionCommandNotifier.value = VisionVoiceCommand(action, _visionCmdSeq);
  }

  void setPendingConfirmation(PendingVoiceConfirmation? confirmation) {
    _pendingConfirmation = confirmation;
    notifyListeners();
  }

  void _announceForScreenReader(String message) {
    if (_isDisposed || message.trim().isEmpty) return;
    try {
      SemanticsService.announce(message, TextDirection.ltr);
    } catch (_) {
      // Ignore in unit test environments without a semantics binding.
    }
  }

  void _setStatus(VoiceStatus next, {String? error}) {
    if (_isDisposed) return;
    _status = next;
    _errorMessage = error;
    notifyListeners();
  }

  Future<void> speak(
    String text, {
    bool resumeAfter = false,
    bool forceListenAfter = false,
  }) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;

    if (_stt.isListening) {
      await _stt.stop();
    }

    _lastSpoken = trimmed;
    _setStatus(VoiceStatus.speaking);
    _announceForScreenReader(trimmed);
    _speechCompleter = Completer<void>();

    try {
      await _tts.speak(trimmed);
      if (!_speechCompleter!.isCompleted) {
        await _speechCompleter!.future.timeout(
          const Duration(seconds: 25),
          onTimeout: () {},
        );
      }
    } catch (e) {
      _setStatus(VoiceStatus.error, error: e.toString());
      return;
    }

    if (_status == VoiceStatus.speaking) {
      _setStatus(VoiceStatus.idle);
    }

    if (forceListenAfter || (resumeAfter && _continuousMode)) {
      await Future.delayed(const Duration(milliseconds: 300));
      if (!_isDisposed && _status != VoiceStatus.speaking) {
        await startListening();
      }
    }
  }

  Future<void> speakAndListen(String text) => speak(text, forceListenAfter: true);

  Future<void> readLastOcrAgain() async {
    if (_latestOcrText.trim().isNotEmpty) {
      await speak(_latestOcrText, forceListenAfter: true);
    } else {
      await repeatLast();
    }
  }

  Future<void> repeatLast() async {
    if (_lastSpoken.isNotEmpty) {
      await speak(_lastSpoken, forceListenAfter: _continuousMode);
    } else {
      await speak('Nothing has been spoken yet.', forceListenAfter: _continuousMode);
    }
  }

  Future<void> stopAll() async {
    _pendingConfirmation = null;
    await _tts.stop();
    if (_stt.isListening) {
      await _stt.stop();
    }
    _setStatus(VoiceStatus.idle);
  }

  Future<void> startListening() async {
    if (_status == VoiceStatus.speaking) {
      await _tts.stop();
    }
    if (_stt.isListening) {
      return;
    }

    final micPerm = await Permission.microphone.request();
    if (!micPerm.isGranted) {
      _setStatus(VoiceStatus.error, error: 'Microphone permission is required for voice control.');
      await speak('Microphone permission is required. Please allow microphone access in settings.');
      return;
    }

    if (!_sttInitialized) {
      _sttInitialized = await _stt.initialize(
        onStatus: (s) {
          if ((s == 'done' || s == 'notListening') && _status == VoiceStatus.listening) {
            if (_lastHeard.trim().isEmpty) {
              _setStatus(VoiceStatus.idle);
            }
          }
        },
        onError: (err) {
          final msg = err.errorMsg.toLowerCase();
          if (msg.contains('no_match') ||
              msg.contains('speech_timeout') ||
              msg.contains('error_no_match') ||
              msg.contains('error_speech_timeout')) {
            _setStatus(VoiceStatus.idle);
            _announceForScreenReader('Did not hear speech. Tap microphone to speak.');
          } else {
            _setStatus(VoiceStatus.error, error: err.errorMsg);
            _announceForScreenReader('Speech recognition error: ${err.errorMsg}');
          }
        },
      );
    }

    if (!_sttInitialized) {
      _setStatus(VoiceStatus.error, error: 'Speech recognition is not available on this device.');
      await speak('Speech recognition is unavailable on this device.');
      return;
    }

    HapticFeedback.selectionClick();
    _lastHeard = '';
    _setStatus(VoiceStatus.listening);

    await _stt.listen(
      listenOptions: SpeechListenOptions(
        listenMode: ListenMode.confirmation,
        partialResults: true,
        cancelOnError: true,
      ),
      listenFor: const Duration(seconds: 10),
      pauseFor: const Duration(seconds: 2),
      localeId: 'en_IN',
      onResult: (result) {
        _lastHeard = result.recognizedWords.trim();
        notifyListeners();
        if (result.finalResult && _lastHeard.isNotEmpty) {
          _setStatus(VoiceStatus.processing);
          onGlobalTranscript?.call(_lastHeard);
        }
      },
    );
  }

  Future<void> stopListeningAndProcess() async {
    if (_stt.isListening) {
      await _stt.stop();
    }
    if (_lastHeard.trim().isNotEmpty && _status == VoiceStatus.listening) {
      _setStatus(VoiceStatus.processing);
      onGlobalTranscript?.call(_lastHeard);
    } else if (_status == VoiceStatus.listening) {
      _setStatus(VoiceStatus.idle);
    }
  }

  void setExecuting() => _setStatus(VoiceStatus.executing);
  void setIdle() => _setStatus(VoiceStatus.idle);
  void setError(String msg) => _setStatus(VoiceStatus.error, error: msg);

  @override
  void dispose() {
    _isDisposed = true;
    WidgetsBinding.instance.removeObserver(this);
    visionCommandNotifier.dispose();
    _tts.stop();
    _stt.cancel();
    super.dispose();
  }
}
