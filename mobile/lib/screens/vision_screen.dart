import 'dart:async';
import 'dart:io';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';

enum MobileVisionMode {
  objectDetection,
  obstacleDetection,
  surroundings,
  ocr,
}

class VisionScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final MobileVisionMode mode;
  final bool autoStartLive;

  const VisionScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.mode,
    this.autoStartLive = true,
  });

  @override
  State<VisionScreen> createState() => _VisionScreenState();
}

class _VisionScreenState extends State<VisionScreen> with WidgetsBindingObserver {
  CameraController? _cameraController;
  bool _cameraReady = false;
  bool _liveScanning = false;
  bool _inFlight = false;
  String? _errorMsg;
  String _resultText = 'Ready. Start live scanning or capture a photo.';
  String _lastSignature = '';
  Timer? _liveTimer;

  String get _title {
    switch (widget.mode) {
      case MobileVisionMode.objectDetection:
        return 'Object Detection';
      case MobileVisionMode.obstacleDetection:
        return 'Obstacle Detection';
      case MobileVisionMode.surroundings:
        return 'Surroundings';
      case MobileVisionMode.ocr:
        return 'OCR Text Reader';
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.voice.visionCommandNotifier.addListener(_onVisionVoiceCommand);
    _initCamera(startLive: widget.autoStartLive);
  }

  void _onVisionVoiceCommand() {
    final cmd = widget.voice.visionCommandNotifier.value;
    if (!mounted || cmd == null) return;
    switch (cmd.action) {
      case VisionVoiceAction.pause:
        _stopLiveLoop();
        widget.api.cancelVisionUploads();
        widget.voice.speak('Scanning paused.');
        break;
      case VisionVoiceAction.resume:
        if (_cameraReady) {
          _startLiveLoop();
          widget.voice.speak('Resuming live scanning.');
        } else {
          _initCamera(startLive: true);
        }
        break;
      case VisionVoiceAction.stop:
        _stopLiveLoop();
        widget.api.cancelVisionUploads();
        widget.voice.speak('Scanning stopped.');
        break;
      case VisionVoiceAction.takePhoto:
        _captureOnce();
        break;
    }
  }

  @override
  void didUpdateWidget(covariant VisionScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.mode != widget.mode) {
      _lastSignature = '';
      setState(() {
        _errorMsg = null;
        _resultText = 'Switched to $_title.';
      });
      if (widget.autoStartLive && _cameraReady) {
        _startLiveLoop();
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) {
      _stopLiveLoop();
      _cameraController?.dispose();
      _cameraController = null;
      if (mounted) setState(() => _cameraReady = false);
    } else if (state == AppLifecycleState.resumed && mounted) {
      _initCamera(startLive: _liveScanning);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.voice.visionCommandNotifier.removeListener(_onVisionVoiceCommand);
    _stopLiveLoop();
    widget.api.cancelVisionUploads();
    _cameraController?.dispose();
    super.dispose();
  }

  Future<void> _initCamera({bool startLive = false}) async {
    final perm = await Permission.camera.request();
    if (!perm.isGranted) {
      const msg = 'Camera permission required. Please allow camera access in Android settings.';
      if (mounted) {
        setState(() {
          _cameraReady = false;
          _errorMsg = msg;
        });
      }
      await widget.voice.speak(msg);
      return;
    }

    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) {
        throw Exception('No camera found on this device.');
      }
      final backCam = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => cameras.first,
      );
      final ctrl = CameraController(
        backCam,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.jpeg,
      );
      await ctrl.initialize();
      if (!mounted) {
        await ctrl.dispose();
        return;
      }
      setState(() {
        _cameraController = ctrl;
        _cameraReady = true;
        _errorMsg = null;
      });

      if (startLive) {
        final startAnnouncement = switch (widget.mode) {
          MobileVisionMode.objectDetection =>
            'Object detection activated. Starting camera. Please point your camera towards your surroundings.',
          MobileVisionMode.obstacleDetection =>
            'Obstacle detection activated. Starting camera. Please point your camera ahead.',
          MobileVisionMode.surroundings =>
            'Scene description activated. Starting camera. Please point your camera towards your surroundings.',
          MobileVisionMode.ocr =>
            'Text recognition activated. Starting camera. Please point your camera at the text.',
        };
        await widget.voice.speak(startAnnouncement);
        _startLiveLoop();
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _errorMsg = e.toString());
      await widget.voice.speak('Unable to start camera.');
    }
  }

  void _startLiveLoop() {
    _liveTimer?.cancel();
    setState(() => _liveScanning = true);
    _liveTimer = Timer(const Duration(milliseconds: 350), _runLiveTick);
  }

  void _stopLiveLoop() {
    _liveTimer?.cancel();
    _liveTimer = null;
    if (mounted) setState(() => _liveScanning = false);
  }

  Future<void> _runLiveTick() async {
    if (!mounted || !_liveScanning || !_cameraReady || _cameraController == null) return;
    if (!_inFlight) {
      try {
        final xfile = await _cameraController!.takePicture();
        await _analyzeFile(File(xfile.path), isLive: true);
      } catch (e) {
        if (mounted) setState(() => _errorMsg = e.toString());
      }
    }
    if (mounted && _liveScanning) {
      final secs = widget.voice.announcementIntervalSeconds;
      final delay = Duration(seconds: widget.mode == MobileVisionMode.ocr ? secs.clamp(3, 10) : secs);
      _liveTimer = Timer(delay, _runLiveTick);
    }
  }

  Future<void> _captureOnce() async {
    if (!_cameraReady || _cameraController == null) {
      await _initCamera(startLive: false);
      return;
    }
    _stopLiveLoop();
    final xfile = await _cameraController!.takePicture();
    await _analyzeFile(File(xfile.path), isLive: false);
  }

  Future<void> _analyzeFile(File file, {required bool isLive}) async {
    if (_inFlight) return;
    _inFlight = true;
    if (mounted) setState(() => _errorMsg = null);

    try {
      Map<String, dynamic> res;
      String spoken = '';
      String signature = '';

      switch (widget.mode) {
        case MobileVisionMode.objectDetection:
          res = await widget.api.detectObjects(file);
          spoken = res['spoken_summary']?.toString() ?? 'No objects detected.';
          signature = (res['detections'] as List?)?.map((d) => d['label']).join(',') ?? '';
          break;
        case MobileVisionMode.obstacleDetection:
          res = await widget.api.detectObstacles(file);
          spoken = res['spoken_warning']?.toString() ?? 'Path analyzed.';
          signature = (res['warnings'] as List?)?.map((w) => w['label']).join(',') ?? 'clear';
          break;
        case MobileVisionMode.surroundings:
          res = await widget.api.analyzeSurroundings(file);
          spoken = res['spoken_description']?.toString() ?? 'Surroundings analyzed.';
          signature = (res['detections'] as List?)?.map((d) => d['label']).join(',') ?? '';
          break;
        case MobileVisionMode.ocr:
          res = await widget.api.readOcr(
            file,
            featureType: isLive ? 'TEXT_DETECTION' : 'DOCUMENT_TEXT_DETECTION',
          );
          spoken = res['spoken_text']?.toString() ?? 'No text detected.';
          signature = res['extracted_text']?.toString().trim().toLowerCase() ?? '';
          break;
      }

      if (!mounted) return;
      setState(() => _resultText = spoken);
      widget.voice.setLatestVisionContext(
        spoken,
        (res['detections'] as List?) ?? const [],
        ocrText: widget.mode == MobileVisionMode.ocr ? res['extracted_text']?.toString() : null,
      );

      if (!isLive || (signature.isNotEmpty && signature != _lastSignature)) {
        _lastSignature = signature;
        if (widget.mode == MobileVisionMode.ocr && signature.isNotEmpty) {
          _stopLiveLoop();
          await widget.voice.speak(
            '$spoken Say Read again or Stop reading.',
            forceListenAfter: true,
          );
        } else {
          await widget.voice.speak(spoken);
        }
      }
    } catch (e) {
      final msg = e.toString();
      if (mounted) setState(() => _errorMsg = msg);
      if (!isLive || msg.toLowerCase().contains('not configured')) {
        _stopLiveLoop();
        await widget.voice.speak(msg);
      }
    } finally {
      _inFlight = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: TrinetraColors.highContrastBg,
      appBar: AppBar(
        title: Text(_title),
        automaticallyImplyLeading: false,
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                flex: 3,
                child: Semantics(
                  label: '$_title camera view',
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(18),
                    child: Container(
                      color: TrinetraColors.highContrastSurface,
                      child: _cameraReady && _cameraController != null
                          ? CameraPreview(_cameraController!)
                          : const Center(
                              child: Text(
                                'Starting camera...',
                                style: TextStyle(
                                  color: TrinetraColors.white,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              if (_errorMsg != null)
                Semantics(
                  liveRegion: true,
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    margin: const EdgeInsets.only(bottom: 12),
                    decoration: BoxDecoration(
                      color: TrinetraColors.dangerBg,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: TrinetraColors.danger),
                    ),
                    child: Text(
                      _errorMsg!,
                      style: const TextStyle(
                        color: TrinetraColors.white,
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              Semantics(
                liveRegion: true,
                child: Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: TrinetraColors.highContrastSurface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: TrinetraColors.border, width: 1.5),
                  ),
                  child: Text(
                    _resultText,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      color: TrinetraColors.white,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              ListenableBuilder(
                listenable: widget.voice,
                builder: (context, _) {
                  final isListening = widget.voice.status == VoiceStatus.listening;
                  return Semantics(
                    button: true,
                    label: isListening
                        ? 'Stop listening and process voice command'
                        : 'Speak a voice command',
                    child: SizedBox(
                      height: 64,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: TrinetraColors.highContrastAccent,
                          foregroundColor: const Color(0xFF000000),
                        ),
                        onPressed: () {
                          if (isListening) {
                            widget.voice.stopListeningAndProcess();
                          } else {
                            widget.voice.startListening();
                          }
                        },
                        icon: Icon(isListening ? Icons.stop_rounded : Icons.mic_rounded, size: 28),
                        label: Text(isListening ? 'LISTENING... TAP TO SEND' : 'SPEAK COMMAND'),
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 12),
              Semantics(
                button: true,
                label: 'Stop $_title and go back',
                child: SizedBox(
                  height: 68,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: TrinetraColors.danger,
                      foregroundColor: TrinetraColors.white,
                    ),
                    onPressed: () async {
                      _stopLiveLoop();
                      widget.api.cancelVisionUploads();
                      if (context.mounted) {
                        Navigator.of(context).popUntil((r) => r.isFirst);
                      }
                      await widget.voice.speak(
                        '$_title stopped. What would you like me to do next?',
                        forceListenAfter: true,
                      );
                    },
                    icon: const Icon(Icons.stop_rounded, size: 30),
                    label: Text('STOP ${_title.toUpperCase()}'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
