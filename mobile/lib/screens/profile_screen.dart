import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../voice/volume_button_service.dart';
import '../widgets/voice_overlay_bar.dart';

class ProfileScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final VolumeButtonService volumeService;
  final VoidCallback onSignOut;

  const ProfileScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.volumeService,
    required this.onSignOut,
  });

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _urlCtrl = TextEditingController();
  final _ecNameCtrl = TextEditingController();
  final _ecPhoneCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _urlCtrl.text = widget.api.baseUrl;
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _ecNameCtrl.dispose();
    _ecPhoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveContact() async {
    final name = _ecNameCtrl.text.trim();
    var phone = _ecPhoneCtrl.text.replaceAll(RegExp(r'[^\d+]'), '');
    if (!phone.startsWith('+') && phone.length == 10) phone = '+91$phone';
    if (name.length < 2 || phone.length < 10) {
      await widget.voice.speak('Please enter a valid contact name and 10-digit phone number.');
      return;
    }
    try {
      await widget.api.addEmergencyContact(name: name, phoneNumber: phone);
      _ecNameCtrl.clear();
      _ecPhoneCtrl.clear();
      if (mounted) setState(() {});
      await widget.voice.speak('Emergency contact $name saved.');
    } catch (e) {
      await widget.voice.speak(e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = widget.api.cachedProfile ?? {};
    final contacts = (profile['emergency_contacts'] as List?) ?? [];

    return Scaffold(
      appBar: AppBar(title: const Text('Profile & Voice Settings')),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    profile['full_name']?.toString() ?? 'Guest',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text('Phone: ${profile['phone_number'] ?? '-'}'),
                  Text('User ID: ${profile['user_id'] ?? '-'}'),
                  const SizedBox(height: 10),
                  Text('Emergency Contacts (${contacts.length}):',
                      style: const TextStyle(fontWeight: FontWeight.w700)),
                  for (final c in contacts)
                    Text('• ${c['name']} (${c['phone_number']})'),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                SwitchListTile(
                  title: const Text('Physical Volume Button Controls',
                      style: TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: const Text(
                    'Vol Up: listen (long: repeat) · Vol Down: stop/process (long: cancel)',
                  ),
                  value: widget.volumeService.enabled,
                  onChanged: (v) async {
                    await widget.volumeService.setEnabled(v);
                    setState(() {});
                  },
                ),
                SwitchListTile(
                  title: const Text('Continuous Foreground Listening',
                      style: TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: const Text('Automatically resume listening after Trinetra finishes speaking'),
                  value: widget.voice.continuousMode,
                  onChanged: (v) {
                    widget.voice.setContinuousMode(v);
                    setState(() {});
                  },
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
                  child: Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Live Announcement Interval',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                      DropdownButton<int>(
                        value: widget.voice.announcementIntervalSeconds,
                        items: const [
                          DropdownMenuItem(value: 2, child: Text('2s')),
                          DropdownMenuItem(value: 3, child: Text('3s')),
                          DropdownMenuItem(value: 5, child: Text('5s')),
                          DropdownMenuItem(value: 8, child: Text('8s')),
                        ],
                        onChanged: (v) {
                          if (v != null) {
                            widget.voice.setAnnouncementIntervalSeconds(v);
                            setState(() {});
                          }
                        },
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Add Emergency Contact',
                      style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _ecNameCtrl,
                    decoration: const InputDecoration(
                        labelText: 'Contact Name', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _ecPhoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                        labelText: 'Contact Phone', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _saveContact,
                    child: const Text('Save Emergency Contact'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Backend Server URL', style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _urlCtrl,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.tealDark),
                    onPressed: () async {
                      await widget.api.setBaseUrl(_urlCtrl.text);
                      await widget.voice.speak('Backend URL updated.');
                    },
                    child: const Text('Save Backend URL'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: () async {
              await widget.api.clearSession();
              widget.onSignOut();
            },
            style: OutlinedButton.styleFrom(
              foregroundColor: TrinetraColors.danger,
              minimumSize: const Size(double.infinity, 52),
            ),
            child: const Text('Sign Out'),
          ),
        ],
      ),
    );
  }
}
