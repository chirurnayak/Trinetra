import 'dart:async';
import 'dart:io';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:permission_handler/permission_handler.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../widgets/voice_overlay_bar.dart';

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
        await widget.voice.speak('Opening camera. $_title started.');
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

  Future<void> _pickAndUpload() async {
    _stopLiveLoop();
    final picked = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1024,
      imageQuality: 84,
    );
    if (picked == null) return;
    await _analyzeFile(File(picked.path), isLive: false);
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
        await widget.voice.speak(spoken);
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
      appBar: AppBar(title: Text(_title)),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: Container(
              height: 260,
              color: TrinetraColors.deepNavy,
              child: _cameraReady && _cameraController != null
                  ? CameraPreview(_cameraController!)
                  : const Center(
                      child: Text(
                        'Camera preview inactive',
                        style: TextStyle(color: TrinetraColors.white),
                      ),
                    ),
            ),
          ),
          const SizedBox(height: 14),
          if (widget.mode == MobileVisionMode.obstacleDetection)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: TrinetraColors.softBlue,
                borderRadius: BorderRadius.circular(12),
              ),
              child: const Text(
                'Safety Notice: Camera obstacle detection does not measure exact meters and does not replace a white cane.',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ),
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: _liveScanning ? TrinetraColors.tealDark : TrinetraColors.deepNavy,
                  ),
                  onPressed: () {
                    if (_liveScanning) {
                      _stopLiveLoop();
                      widget.voice.speak('Scanning paused.');
                    } else if (_cameraReady) {
                      _startLiveLoop();
                      widget.voice.speak('Resuming live scanning.');
                    } else {
                      _initCamera(startLive: true);
                    }
                  },
                  icon: Icon(_liveScanning ? Icons.pause_rounded : Icons.play_arrow_rounded),
                  label: Text(_liveScanning ? 'Pause Live' : 'Start Live'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.tealDark),
                  onPressed: _captureOnce,
                  icon: const Icon(Icons.camera_rounded),
                  label: const Text('Take Photo'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: TrinetraColors.danger,
                foregroundColor: TrinetraColors.white,
              ),
              onPressed: () {
                _stopLiveLoop();
                widget.api.cancelVisionUploads();
                widget.voice.speak('Scanning stopped.');
                Navigator.of(context).popUntil((r) => r.isFirst);
              },
              icon: const Icon(Icons.stop_rounded),
              label: const Text('Stop Scanning'),
            ),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _pickAndUpload,
            style: OutlinedButton.styleFrom(minimumSize: const Size(double.infinity, 50)),
            icon: const Icon(Icons.upload_file_rounded),
            label: const Text('Upload Image from Gallery'),
          ),
          const SizedBox(height: 14),
          if (_errorMsg != null)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: TrinetraColors.dangerBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                _errorMsg!,
                style: const TextStyle(color: TrinetraColors.danger, fontWeight: FontWeight.w700),
              ),
            ),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Latest Analysis', style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  Text(_resultText, style: const TextStyle(fontSize: 16)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
