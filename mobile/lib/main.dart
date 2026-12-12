import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'screens/dashboard_screen.dart';
import 'screens/emergency_screen.dart';
import 'screens/healthcare_screen.dart';
import 'screens/navigation_screen.dart';
import 'screens/profile_screen.dart';
import 'screens/registration_screen.dart';
import 'screens/vision_screen.dart';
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
  late bool _authenticated;

  @override
  void initState() {
    super.initState();
    _authenticated = widget.api.cachedProfile != null && widget.api.sessionToken != null;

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
  }

  @override
  void dispose() {
    widget.volumeService.dispose();
    widget.voice.dispose();
    super.dispose();
  }

  void _navigateToRoute(
    TrinetraRoute route, {
    bool autoStartLive = false,
    String? healthcareAutoScanMode,
  }) {
    final nav = _navKey.currentState;
    if (nav == null) return;

    nav.popUntil((r) => r.isFirst);
    if (route == TrinetraRoute.dashboard) {
      widget.voice.speak('Returned to Trinetra dashboard.');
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
        page = NavigationScreen(api: widget.api, voice: widget.voice);
        break;
      case TrinetraRoute.emergency:
        page = EmergencyScreen(api: widget.api, voice: widget.voice);
        break;
      case TrinetraRoute.profile:
        page = ProfileScreen(
          api: widget.api,
          voice: widget.voice,
          volumeService: widget.volumeService,
          onSignOut: () => setState(() => _authenticated = false),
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
          await widget.voice.speak('Cancelled. What would you like to do instead?');
        }
        return;
      }
    }

    final parsed = GlobalCommandRouter.parse(transcript);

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
          await widget.voice.speak('Location permission is required to check your GPS coordinates.');
          return;
        }
        final pos = await Geolocator.getCurrentPosition();
        await widget.voice.speak(
          'Your current GPS location is latitude ${pos.latitude.toStringAsFixed(4)}, longitude ${pos.longitude.toStringAsFixed(4)}.',
        );
      } catch (_) {
        await widget.voice.speak('Unable to get your current location.');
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
        _navKey.currentState!.pop();
        await widget.voice.speak('Going back.');
      } else {
        await widget.voice.speak('You are already on the main dashboard.');
      }
      return;
    }
    if (parsed.meta == GlobalMetaCommand.stop || parsed.meta == GlobalMetaCommand.cancel) {
      widget.voice.dispatchVisionCommand(VisionVoiceAction.stop);
      await widget.voice.stopAll();
      _navKey.currentState?.popUntil((r) => r.isFirst);
      await widget.voice.speak('Scanning stopped. What would you like to do next?', forceListenAfter: true);
      return;
    }
    if (parsed.meta == GlobalMetaCommand.help) {
      await widget.voice.speak(
        'Say What is in front of me, Describe my surroundings, Read this text, Is anything blocking my way, Read my prescription, Where am I, or Emergency.',
      );
      return;
    }

    if (!_authenticated) {
      await widget.voice.speak('Please complete your registration or login first.');
      return;
    }

    // Use backend Gemini semantic intent resolution with local GlobalCommandRouter fallback
    String resolvedIntent = 'unknown';
    bool requiresCamera = parsed.autoStartLiveVision;
    String? confirmationPrompt;
    String? clarificationQuestion;

    try {
      final remote = await widget.api.parseIntentWithBackend(
        transcript: transcript,
        context: 'mobile_global',
        expectedType: 'command',
      );
      resolvedIntent = remote['intent']?.toString() ?? 'unknown';
      requiresCamera = remote['requires_camera'] == true;
      confirmationPrompt = remote['confirmation_prompt']?.toString();
      clarificationQuestion = remote['clarification_question']?.toString();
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
        await widget.voice.speak(reply['answer']?.toString() ?? 'No recent context available.');
      } catch (_) {
        await widget.voice.speak(
          widget.voice.latestVisionSummary.isNotEmpty
              ? widget.voice.latestVisionSummary
              : 'No recent camera or OCR result is available yet.',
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
            onCancel: () async => await widget.voice.speak('Emergency alert cancelled.'),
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

      if (requiresCamera && confirmationPrompt != null && confirmationPrompt.isNotEmpty) {
        widget.voice.setPendingConfirmation(
          PendingVoiceConfirmation(
            prompt: confirmationPrompt,
            onConfirm: () async {
              await widget.voice.speak('Starting live scanning.');
              _navigateToRoute(
                targetRoute,
                autoStartLive: true,
                healthcareAutoScanMode: healthcareScanMode,
              );
            },
            onCancel: () async =>
                await widget.voice.speak('Cancelled. What would you like to do instead?'),
          ),
        );
        await widget.voice.speak(confirmationPrompt, forceListenAfter: true);
        return;
      }

      _navigateToRoute(
        targetRoute,
        autoStartLive: requiresCamera || parsed.autoStartLiveVision,
        healthcareAutoScanMode: healthcareScanMode,
      );
      return;
    }

    await widget.voice.speak(
      clarificationQuestion ?? 'I heard $transcript. Please say what you would like to do, or say Help.',
      forceListenAfter: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Trinetra',
      debugShowCheckedModeBanner: false,
      theme: buildTrinetraTheme(),
      navigatorKey: _navKey,
      home: _authenticated
          ? DashboardScreen(
              api: widget.api,
              voice: widget.voice,
              onNavigate: _navigateToRoute,
            )
          : RegistrationScreen(
              api: widget.api,
              voice: widget.voice,
              onAuthenticated: () {
                widget.voice.onGlobalTranscript = _handleGlobalTranscript;
                setState(() => _authenticated = true);
              },
            ),
    );
  }
}
