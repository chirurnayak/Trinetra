import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:url_launcher/url_launcher.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../widgets/voice_overlay_bar.dart';

class EmergencyScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;

  const EmergencyScreen({super.key, required this.api, required this.voice});

  @override
  State<EmergencyScreen> createState() => _EmergencyScreenState();
}

class _EmergencyScreenState extends State<EmergencyScreen> {
  Map<String, dynamic>? _activeAlert;
  String? _statusNote;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      widget.voice.speak(
        'Emergency screen opened. Tap Send Emergency SOS to dispatch an alert with your GPS location, or tap Call 112.',
      );
    });
  }

  Future<void> _sendSos() async {
    setState(() {
      _busy = true;
      _statusNote = 'Obtaining GPS and dispatching emergency SOS...';
    });
    double? lat;
    double? lng;
    try {
      final perm = await Geolocator.requestPermission();
      if (perm == LocationPermission.always || perm == LocationPermission.whileInUse) {
        final pos = await Geolocator.getCurrentPosition();
        lat = pos.latitude;
        lng = pos.longitude;
      }
    } catch (_) {}

    try {
      final res = await widget.api.triggerSos(latitude: lat, longitude: lng, triggerSource: 'button');
      final spoken = res['spoken_result']?.toString() ?? 'Emergency alert recorded.';
      if (mounted) {
        setState(() {
          _activeAlert = res;
          _statusNote = spoken;
        });
      }
      await widget.voice.speak(spoken);
    } catch (e) {
      if (mounted) setState(() => _statusNote = e.toString());
      await widget.voice.speak(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancelSos() async {
    if (_activeAlert == null) return;
    setState(() => _busy = true);
    try {
      await widget.api.cancelSos(_activeAlert!['id'].toString());
      if (mounted) {
        setState(() {
          _activeAlert = null;
          _statusNote = 'Emergency alert cancelled.';
        });
      }
      await widget.voice.speak('Emergency alert cancelled.');
    } catch (e) {
      if (mounted) setState(() => _statusNote = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final contacts = (widget.api.cachedProfile?['emergency_contacts'] as List?) ?? [];

    return Scaffold(
      appBar: AppBar(title: const Text('Emergency SOS')),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: TrinetraColors.dangerBg,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Emergency Assistance',
                    style: TextStyle(
                        fontSize: 20, fontWeight: FontWeight.w800, color: TrinetraColors.danger),
                  ),
                  const SizedBox(height: 8),
                  Text('Registered emergency contacts: ${contacts.length}'),
                  const SizedBox(height: 14),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.danger),
                    onPressed: _busy ? null : _sendSos,
                    child: const Text('Send Emergency SOS'),
                  ),
                  const SizedBox(height: 10),
                  if (_activeAlert != null)
                    OutlinedButton(
                      onPressed: _busy ? null : _cancelSos,
                      style: OutlinedButton.styleFrom(minimumSize: const Size(double.infinity, 50)),
                      child: const Text('Cancel Active SOS'),
                    ),
                  const SizedBox(height: 10),
                  ElevatedButton.icon(
                    onPressed: () => launchUrl(Uri.parse('tel:112')),
                    icon: const Icon(Icons.phone_in_talk_rounded),
                    label: const Text('Call Emergency Services (112)'),
                  ),
                ],
              ),
            ),
          ),
          if (_statusNote != null) ...[
            const SizedBox(height: 14),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(_statusNote!, style: const TextStyle(fontSize: 16)),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
