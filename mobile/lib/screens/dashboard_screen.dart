import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/global_command_router.dart';
import '../voice/voice_assistant.dart';
import '../widgets/voice_overlay_bar.dart';

class DashboardScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final void Function(TrinetraRoute route, {bool autoStartLive}) onNavigate;

  const DashboardScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.onNavigate,
  });

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _backendConnected = false;
  int _reminderCount = 0;

  @override
  void initState() {
    super.initState();
    _refreshStatus();
  }

  Future<void> _refreshStatus() async {
    try {
      await widget.api.getHealth();
      final reminders = await widget.api.listReminders().catchError((_) => <dynamic>[]);
      if (!mounted) return;
      setState(() {
        _backendConnected = true;
        _reminderCount = reminders.length;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _backendConnected = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = widget.api.cachedProfile?['full_name']?.toString() ?? 'User';

    final modules = [
      (
        title: 'Object Detection',
        subtitle: 'Live YOLO camera scanning',
        icon: Icons.camera_alt_rounded,
        route: TrinetraRoute.objectDetection,
        autoLive: true,
        isEmergency: false,
      ),
      (
        title: 'Obstacle Detection',
        subtitle: 'Path hazard audio warnings',
        icon: Icons.shield_outlined,
        route: TrinetraRoute.obstacleDetection,
        autoLive: true,
        isEmergency: false,
      ),
      (
        title: 'Surroundings',
        subtitle: 'Describe visible environment',
        icon: Icons.visibility_rounded,
        route: TrinetraRoute.surroundings,
        autoLive: true,
        isEmergency: false,
      ),
      (
        title: 'OCR Text Reader',
        subtitle: 'Read signs, labels & docs',
        icon: Icons.document_scanner_rounded,
        route: TrinetraRoute.ocr,
        autoLive: true,
        isEmergency: false,
      ),
      (
        title: 'Healthcare & Meds',
        subtitle: '$_reminderCount active reminder(s)',
        icon: Icons.medical_services_rounded,
        route: TrinetraRoute.healthcare,
        autoLive: false,
        isEmergency: false,
      ),
      (
        title: 'GPS Navigation',
        subtitle: 'Hospitals & directions',
        icon: Icons.navigation_rounded,
        route: TrinetraRoute.navigation,
        autoLive: false,
        isEmergency: false,
      ),
      (
        title: 'Profile & Settings',
        subtitle: 'Contacts & server URL',
        icon: Icons.person_rounded,
        route: TrinetraRoute.profile,
        autoLive: false,
        isEmergency: false,
      ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('TRINETRA'),
        actions: [
          IconButton(
            tooltip: 'Profile & Settings',
            onPressed: () => widget.onNavigate(TrinetraRoute.profile),
            icon: const Icon(Icons.person_rounded),
          ),
          IconButton(
            tooltip: 'Refresh backend connection',
            onPressed: _refreshStatus,
            icon: const Icon(Icons.refresh_rounded),
          ),
        ],
      ),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: RefreshIndicator(
        onRefresh: _refreshStatus,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            AnimatedBuilder(
              animation: widget.voice,
              builder: (context, _) {
                final isListening = widget.voice.status == VoiceStatus.listening;
                final isProcessing = widget.voice.status == VoiceStatus.processing;
                return Card(
                  color: TrinetraColors.deepNavy,
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                'Welcome, $name',
                                style: const TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.w800,
                                  color: TrinetraColors.white,
                                ),
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                              decoration: BoxDecoration(
                                color: _backendConnected
                                    ? TrinetraColors.teal.withValues(alpha: 0.2)
                                    : Colors.red.withValues(alpha: 0.25),
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Text(
                                _backendConnected ? 'Online' : 'Offline',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: _backendConnected ? TrinetraColors.teal : Colors.redAccent.shade100,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        const Text(
                          'What would you like to do?',
                          style: TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w700,
                            color: TrinetraColors.teal,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          isListening
                              ? 'Listening... speak naturally.'
                              : isProcessing
                                  ? 'Understanding your request...'
                                  : 'Tap below or press Volume Up to speak any command.',
                          style: const TextStyle(fontSize: 14, color: TrinetraColors.softBlue),
                        ),
                        const SizedBox(height: 16),
                        SizedBox(
                          width: double.infinity,
                          height: 60,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: isListening ? Colors.redAccent : TrinetraColors.teal,
                              foregroundColor: TrinetraColors.deepNavy,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            onPressed: isListening
                                ? () => widget.voice.stopListeningAndProcess()
                                : () => widget.voice.startListening(),
                            icon: Icon(isListening ? Icons.stop_rounded : Icons.mic_rounded, size: 28),
                            label: Text(
                              isListening ? 'Stop Listening' : 'Tap to Speak',
                              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              height: 58,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: TrinetraColors.danger,
                  foregroundColor: TrinetraColors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                onPressed: () => widget.onNavigate(TrinetraRoute.emergency),
                icon: const Icon(Icons.warning_amber_rounded, size: 26),
                label: const Text(
                  'Emergency SOS',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
              ),
            ),
            const SizedBox(height: 18),
            const Text(
              'Quick Accessible Shortcuts',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w800,
                color: TrinetraColors.deepNavy,
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: modules.map((m) {
                return Semantics(
                  button: true,
                  label: '${m.title}. ${m.subtitle}',
                  child: ActionChip(
                    avatar: Icon(m.icon, size: 20, color: TrinetraColors.deepNavy),
                    label: Text(
                      m.title,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: TrinetraColors.deepNavy,
                      ),
                    ),
                    backgroundColor: TrinetraColors.white,
                    side: const BorderSide(color: TrinetraColors.border),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    onPressed: () => widget.onNavigate(m.route, autoStartLive: m.autoLive),
                  ),
                );
              }).toList(),
            ),
          ],
        ),
      ),
    );
  }
}
