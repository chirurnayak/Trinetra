import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'screens/emergency_screen.dart';
import 'screens/healthcare_screen.dart';
import 'screens/navigation_screen.dart';
import 'screens/profile_screen.dart';
import 'screens/vision_screen.dart';
import 'screens/voice_home_screen.dart';
import 'services/api_service.dart';
import 'theme/trinetra_theme.dart';
import 'voice/global_command_router.dart';
import 'voice/voice_assistant.dart';
import 'voice/volume_button_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = ApiService();
  await api.init();
  final voice = VoiceAssistant();
  await voice.init();
  final volumeService = VolumeButtonService();

  runApp(TrinetraMobileApp(api: api, voice: voice, volumeService: volumeService));
}

class TrinetraMobileApp extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final VolumeButtonService volumeService;

  const TrinetraMobileApp({
    super.key,
    required this.api,
    required this.voice,
    required this.volumeService,
  });

  @override
  State<TrinetraMobileApp> createState() => _TrinetraMobileAppState();
}

class _TrinetraMobileAppState extends State<TrinetraMobileApp> {
  final _navKey = GlobalKey<NavigatorState>();
  bool _awaitingName = true;
  String? _userName;

  @override
  void initState() {
    super.initState();
    _userName = widget.api.cachedProfile?['full_name']?.toString();
    widget.voice.onGlobalTranscript = _handleGlobalTranscript;
    widget.volumeService.listen((action) {
      switch (action) {
        case VolumeButtonAction.volumeUpShort:
          widget.voice.startListening();
          break;
        case VolumeButtonAction.volumeDownShort:
          widget.voice.stopListeningAndProcess();
          break;
        case VolumeButtonAction.volumeUpLong:
          widget.voice.repeatLast();
          break;
        case VolumeButtonAction.volumeDownLong:
          widget.voice.stopAll();
          break;
      }
    });

    WidgetsBinding.instance.addPostFrameCallback((_) {
      _startVoiceOnboarding();
    });
  }

  Future<void> _startVoiceOnboarding() async {
    await widget.voice.speak(
      'Welcome to VisionAssist. I am your personal vision assistant. May I know your name?',
      forceListenAfter: true,
    );
  }

  static String _extractSpokenName(String raw) {
    var cleaned = raw.trim();
    cleaned = cleaned.replaceFirst(
      RegExp(
        r'^(hi|hello|hey|my name is|i am|this is|call me|it is|i\x27m)\s+',
        caseSensitive: false,
      ),
      '',
    );
    cleaned = cleaned.replaceAll(RegExp(r'[^\p{L}\s.\-]', unicode: true), ' ');
    cleaned = cleaned.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (cleaned.isEmpty) return '';
    return cleaned
        .split(' ')
        .where((w) => w.isNotEmpty)
        .map((w) => w[0].toUpperCase() + w.substring(1))
        .join(' ');
  }

  @override
  void dispose() {
    widget.volumeService.dispose();
    widget.voice.dispose();
    super.dispose();
  }

  void _navigateToRoute(
    TrinetraRoute route, {
    bool autoStartLive = true,
    String? healthcareAutoScanMode,
    String? navDestination,
    String? navCategory,
    String? navPreference,
    String? navArea,
  }) {
    final nav = _navKey.currentState;
    if (nav == null) return;

    nav.popUntil((r) => r.isFirst);
    if (route == TrinetraRoute.dashboard) {
      widget.voice.speak(
        'Returned to main screen. What would you like me to do?',
        forceListenAfter: true,
      );
      return;
    }

    Widget page;
    switch (route) {
      case TrinetraRoute.objectDetection:
        page = VisionScreen(
          api: widget.api,
          voice: widget.voice,
          mode: MobileVisionMode.objectDetection,
          autoStartLive: autoStartLive,
        );
        break;
      case TrinetraRoute.obstacleDetection:
        page = VisionScreen(
          api: widget.api,
          voice: widget.voice,
          mode: MobileVisionMode.obstacleDetection,
          autoStartLive: autoStartLive,
        );
        break;
      case TrinetraRoute.surroundings:
        page = VisionScreen(
          api: widget.api,
          voice: widget.voice,
          mode: MobileVisionMode.surroundings,
          autoStartLive: autoStartLive,
        );
        break;
      case TrinetraRoute.ocr:
        page = VisionScreen(
          api: widget.api,
          voice: widget.voice,
          mode: MobileVisionMode.ocr,
          autoStartLive: autoStartLive,
        );
        break;
      case TrinetraRoute.healthcare:
        page = HealthcareScreen(
          api: widget.api,
          voice: widget.voice,
          autoScanMode: healthcareAutoScanMode,
        );
        break;
      case TrinetraRoute.navigation:
        page = NavigationScreen(
          api: widget.api,
          voice: widget.voice,
          initialDestination: navDestination,
          initialCategory: navCategory,
          initialPreference: navPreference,
          initialArea: navArea,
        );
        break;
      case TrinetraRoute.emergency:
        page = EmergencyScreen(api: widget.api, voice: widget.voice);
        break;
      case TrinetraRoute.profile:
        page = ProfileScreen(
          api: widget.api,
          voice: widget.voice,
          volumeService: widget.volumeService,
          onSignOut: () {
            setState(() {
              _awaitingName = true;
              _userName = null;
            });
            _startVoiceOnboarding();
          },
        );
        break;
      case TrinetraRoute.dashboard:
        return;
    }

    nav.push(MaterialPageRoute(builder: (_) => page));
  }

  TrinetraRoute? _routeFromIntentName(String intent) {
    switch (intent) {
      case 'object_detection':
        return TrinetraRoute.objectDetection;
      case 'obstacle_detection':
        return TrinetraRoute.obstacleDetection;
      case 'surroundings':
        return TrinetraRoute.surroundings;
      case 'read_text':
        return TrinetraRoute.ocr;
      case 'healthcare_assistance':
      case 'medicine_assistance':
      case 'prescription_reader':
      case 'medicine_reminders':
        return TrinetraRoute.healthcare;
      case 'navigation':
        return TrinetraRoute.navigation;
      case 'emergency':
        return TrinetraRoute.emergency;
      case 'my_profile':
        return TrinetraRoute.profile;
      case 'dashboard':
        return TrinetraRoute.dashboard;
      default:
        return null;
    }
  }

  Future<void> _handleGlobalTranscript(String transcript) async {
    final pending = widget.voice.pendingConfirmation;
    if (pending != null) {
      final lower = transcript.trim().toLowerCase();
      if (RegExp(r'^(yes|yeah|yep|confirm|ok|okay|sure)\b').hasMatch(lower)) {
        widget.voice.setPendingConfirmation(null);
        await pending.onConfirm();
        return;
      }
      if (RegExp(r'^(no|nope|cancel|stop)\b').hasMatch(lower)) {
        widget.voice.setPendingConfirmation(null);
        if (pending.onCancel != null) {
          await pending.onCancel!();
        } else {
          await widget.voice.speak(
            'Cancelled. What would you like me to do?',
            forceListenAfter: true,
          );
        }
        return;
      }
    }

    if (widget.voice.onNavigationTranscript != null) {
      final handled = await widget.voice.onNavigationTranscript!(transcript);
      if (handled) return;
    }

    final parsed = GlobalCommandRouter.parse(transcript);

    // During voice onboarding, capture the user's name unless they spoke a direct command.
    if (_awaitingName && parsed.route == null && parsed.meta == GlobalMetaCommand.none) {
      final extracted = _extractSpokenName(transcript);
      if (extracted.isNotEmpty) {
        await widget.api.saveVoiceUser(extracted);
        if (mounted) {
          setState(() {
            _userName = extracted;
            _awaitingName = false;
          });
        }
        await widget.voice.speak(
          'Hello $extracted! How can I help you today? Tell me what task you would like me to perform.',
          forceListenAfter: true,
        );
        return;
      }
      await widget.voice.speak(
        'Sorry, I did not catch your name. Please tell me your name.',
        forceListenAfter: true,
      );
      return;
    }

    if (_awaitingName && (parsed.route != null || parsed.meta != GlobalMetaCommand.none)) {
      _awaitingName = false;
    }

    if (parsed.meta == GlobalMetaCommand.readAgain) {
      await widget.voice.readLastOcrAgain();
      return;
    }
    if (parsed.meta == GlobalMetaCommand.repeat) {
      await widget.voice.repeatLast();
      return;
    }
    if (parsed.meta == GlobalMetaCommand.whereAmI) {
      try {
        var perm = await Geolocator.checkPermission();
        if (perm == LocationPermission.denied) {
          perm = await Geolocator.requestPermission();
        }
        if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
          await widget.voice.speak(
            'Location permission is required to check your GPS coordinates.',
            forceListenAfter: true,
          );
          return;
        }
        final pos = await Geolocator.getCurrentPosition();
        await widget.voice.speak(
          'Your current GPS location is latitude ${pos.latitude.toStringAsFixed(4)}, longitude ${pos.longitude.toStringAsFixed(4)}.',
          forceListenAfter: true,
        );
      } catch (_) {
        await widget.voice.speak(
          'Unable to get your current location.',
          forceListenAfter: true,
        );
      }
      return;
    }
    if (parsed.meta == GlobalMetaCommand.checkLowerView) {
      final lower = widget.voice.latestDetections.where((d) {
        final bbox = d is Map ? d['bbox'] : null;
        final yMax = bbox is Map ? bbox['y_max'] : null;
        return yMax is num && yMax >= 0.65;
      }).toList();
      if (lower.isNotEmpty) {
        final labels = lower.map((d) => (d as Map)['label'].toString()).join(', ');
        await widget.voice.speak(
          'I can see $labels near the lower part of the camera view. Please proceed carefully.',
          forceListenAfter: true,
        );
      } else if (widget.voice.latestVisionSummary.isNotEmpty) {
        widget.voice.dispatchVisionCommand(VisionVoiceAction.takePhoto);
      } else {
        _navigateToRoute(TrinetraRoute.objectDetection, autoStartLive: true);
      }
      return;
    }
    if (parsed.meta == GlobalMetaCommand.pauseScanning) {
      widget.voice.dispatchVisionCommand(VisionVoiceAction.pause);
      return;
    }
    if (parsed.meta == GlobalMetaCommand.resumeScanning) {
      widget.voice.dispatchVisionCommand(VisionVoiceAction.resume);
      return;
    }
    if (parsed.meta == GlobalMetaCommand.takePhoto) {
      widget.voice.dispatchVisionCommand(VisionVoiceAction.takePhoto);
      return;
    }
    if (parsed.meta == GlobalMetaCommand.goBack) {
      if (_navKey.currentState?.canPop() == true) {
        widget.voice.dispatchVisionCommand(VisionVoiceAction.stop);
        _navKey.currentState!.pop();
        await widget.voice.speak(
          'Going back. What would you like me to do next?',
          forceListenAfter: true,
        );
      } else {
        await widget.voice.speak(
          'You are on the main screen. Tell me what task you would like me to perform.',
          forceListenAfter: true,
        );
      }
      return;
    }
    if (parsed.meta == GlobalMetaCommand.stop || parsed.meta == GlobalMetaCommand.cancel) {
      widget.voice.dispatchVisionCommand(VisionVoiceAction.stop);
      await widget.voice.stopAll();
      _navKey.currentState?.popUntil((r) => r.isFirst);
      await widget.voice.speak(
        'Stopped. What would you like me to do next?',
        forceListenAfter: true,
      );
      return;
    }
    if (parsed.meta == GlobalMetaCommand.help) {
      await widget.voice.speak(
        'You can say: Start object detection, Read text, Describe my surroundings, Start navigation, Check for obstacles, Repeat, Stop, or Emergency.',
        forceListenAfter: true,
      );
      return;
    }

    // Use backend Gemini semantic intent resolution with local GlobalCommandRouter fallback
    String resolvedIntent = 'unknown';
    bool requiresCamera = parsed.autoStartLiveVision;
    String? clarificationQuestion;
    Map<String, dynamic> entities = const {};

    try {
      final remote = await widget.api.parseIntentWithBackend(
        transcript: transcript,
        context: 'mobile_global',
        expectedType: 'command',
      );
      resolvedIntent = remote['intent']?.toString() ?? 'unknown';
      requiresCamera = remote['requires_camera'] == true;
      clarificationQuestion = remote['clarification_question']?.toString();
      if (remote['entities'] is Map) {
        entities = Map<String, dynamic>.from(remote['entities'] as Map);
      }
    } catch (_) {
      if (parsed.route != null) {
        resolvedIntent = parsed.route!.name;
      }
    }

    if (resolvedIntent == 'follow_up') {
      try {
        final reply = await widget.api.askFollowUp(
          question: transcript,
          latestVisionSummary: widget.voice.latestVisionSummary,
          latestDetections: widget.voice.latestDetections,
          latestOcrText: widget.voice.latestOcrText,
        );
        await widget.voice.speak(
          reply['answer']?.toString() ?? 'No recent context available.',
          forceListenAfter: true,
        );
      } catch (_) {
        await widget.voice.speak(
          widget.voice.latestVisionSummary.isNotEmpty
              ? widget.voice.latestVisionSummary
              : 'No recent camera or text result is available yet.',
          forceListenAfter: true,
        );
      }
      return;
    }

    final targetRoute = _routeFromIntentName(resolvedIntent) ?? parsed.route;
    if (targetRoute != null) {
      if (targetRoute == TrinetraRoute.emergency) {
        const prompt = 'Do you want me to send an emergency alert? Say Yes or No.';
        widget.voice.setPendingConfirmation(
          PendingVoiceConfirmation(
            prompt: prompt,
            onConfirm: () async => _navigateToRoute(TrinetraRoute.emergency),
            onCancel: () async => await widget.voice.speak(
              'Emergency alert cancelled. What would you like me to do?',
              forceListenAfter: true,
            ),
          ),
        );
        await widget.voice.speak(prompt, forceListenAfter: true);
        return;
      }

      final healthcareScanMode = resolvedIntent == 'prescription_reader'
          ? 'prescription'
          : resolvedIntent == 'medicine_assistance'
              ? 'medicine'
              : null;

      _navigateToRoute(
        targetRoute,
        autoStartLive: requiresCamera || parsed.autoStartLiveVision || true,
        healthcareAutoScanMode: healthcareScanMode,
        navDestination: entities['destination']?.toString(),
        navCategory: entities['category']?.toString(),
        navPreference: entities['search_preference']?.toString(),
        navArea: entities['area']?.toString(),
      );
      return;
    }

    await widget.voice.speak(
      clarificationQuestion ??
          'I heard $transcript. Please say what you would like me to do, or say What can you do.',
      forceListenAfter: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'VisionAssist',
      debugShowCheckedModeBanner: false,
      theme: buildTrinetraTheme(),
      navigatorKey: _navKey,
      home: VoiceHomeScreen(
        api: widget.api,
        voice: widget.voice,
        userName: _userName,
        onNavigate: _navigateToRoute,
      ),
    );
  }
}
