import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../widgets/voice_overlay_bar.dart';

class HealthcareScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final String? autoScanMode;

  const HealthcareScreen({
    super.key,
    required this.api,
    required this.voice,
    this.autoScanMode,
  });

  @override
  State<HealthcareScreen> createState() => _HealthcareScreenState();
}

class _HealthcareScreenState extends State<HealthcareScreen> {
  final _medCtrl = TextEditingController();
  final _timeCtrl = TextEditingController(text: '9 AM');
  final _clinicCtrl = TextEditingController(text: 'hospital');

  List<dynamic> _reminders = [];
  List<dynamic> _hospitals = [];
  String _visionOutput = '';
  String? _errorMsg;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadReminders();
    if (widget.autoScanMode != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _scanMedicineOrPrescription(
            isPrescription: widget.autoScanMode == 'prescription',
          );
        }
      });
    }
  }

  @override
  void dispose() {
    _medCtrl.dispose();
    _timeCtrl.dispose();
    _clinicCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadReminders() async {
    try {
      final list = await widget.api.listReminders();
      if (mounted) setState(() => _reminders = list);
    } catch (_) {}
  }

  Future<void> _scanMedicineOrPrescription({required bool isPrescription}) async {
    final picked = await ImagePicker().pickImage(
      source: ImageSource.camera,
      maxWidth: 1024,
      imageQuality: 85,
    );
    if (picked == null) return;
    setState(() {
      _busy = true;
      _errorMsg = null;
    });
    try {
      final res = isPrescription
          ? await widget.api.readPrescription(File(picked.path))
          : await widget.api.identifyMedicine(File(picked.path));
      final spoken = res['spoken_summary']?.toString() ??
          res['spoken_text']?.toString() ??
          'Scan complete.';
      if (mounted) setState(() => _visionOutput = spoken);
      await widget.voice.speak(spoken);
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
      await widget.voice.speak(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addReminder() async {
    final name = _medCtrl.text.trim();
    final time = _timeCtrl.text.trim();
    if (name.isEmpty || time.isEmpty) return;
    setState(() {
      _busy = true;
      _errorMsg = null;
    });
    try {
      final today = DateTime.now().toIso8601String().split('T').first;
      await widget.api.createReminder(
        medicineName: name,
        reminderTime: time,
        startDate: today,
      );
      _medCtrl.clear();
      await _loadReminders();
      await widget.voice.speak('Medicine reminder saved for $name at $time.');
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
      await widget.voice.speak(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _searchHospitals() async {
    setState(() {
      _busy = true;
      _errorMsg = null;
    });
    try {
      final res = await widget.api.searchHospitals(query: _clinicCtrl.text.trim());
      final list = (res['facilities'] as List?) ?? [];
      if (mounted) setState(() => _hospitals = list);
      final spoken = res['spoken_summary']?.toString() ??
          'Found ${list.length} healthcare facilities.';
      await widget.voice.speak(spoken);
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
      await widget.voice.speak(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Healthcare & Medications')),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_errorMsg != null)
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 12),
              decoration: BoxDecoration(
                color: TrinetraColors.dangerBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(_errorMsg!, style: const TextStyle(color: TrinetraColors.danger)),
            ),
          Row(
            children: [
              Expanded(
                child: ElevatedButton(
                  onPressed: _busy ? null : () => _scanMedicineOrPrescription(isPrescription: false),
                  child: const Text('Scan Medicine'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.tealDark),
                  onPressed: _busy ? null : () => _scanMedicineOrPrescription(isPrescription: true),
                  child: const Text('Read Prescription'),
                ),
              ),
            ],
          ),
          if (_visionOutput.isNotEmpty) ...[
            const SizedBox(height: 12),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Text(_visionOutput),
              ),
            ),
          ],
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Medicine Reminders', style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _medCtrl,
                    decoration: const InputDecoration(
                        labelText: 'Medicine Name', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _timeCtrl,
                    decoration: const InputDecoration(
                        labelText: 'Time (e.g. 9 AM)', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton(
                    onPressed: _busy ? null : _addReminder,
                    child: const Text('Add Reminder'),
                  ),
                  const SizedBox(height: 10),
                  for (final r in _reminders)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(r['medicine_name']?.toString() ?? ''),
                      subtitle: Text('${r['reminder_time']} · ${r['frequency']}'),
                      trailing: IconButton(
                        icon: const Icon(Icons.delete_outline, color: TrinetraColors.danger),
                        onPressed: () async {
                          await widget.api.deleteReminder(r['id'].toString());
                          await _loadReminders();
                        },
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Nearby Hospitals & Clinics',
                      style: TextStyle(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _clinicCtrl,
                    decoration: const InputDecoration(
                        labelText: 'Search query', border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.tealDark),
                    onPressed: _busy ? null : _searchHospitals,
                    child: const Text('Search Healthcare Facilities'),
                  ),
                  for (final h in _hospitals)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(h['name']?.toString() ?? ''),
                      subtitle: Text(h['address']?.toString() ?? ''),
                      trailing: OutlinedButton(
                        onPressed: _busy
                            ? null
                            : () async {
                                setState(() => _busy = true);
                                try {
                                  final today = DateTime.now().toIso8601String().split('T').first;
                                  final appt = await widget.api.createAppointment(
                                    facilityName: h['name']?.toString() ?? 'Hospital',
                                    preferredDate: today,
                                    preferredTime: '10:00 AM',
                                    reason: 'Accessible healthcare consultation',
                                  );
                                  await widget.voice.speak(
                                    'Appointment request submitted for ${appt['facility_name']}. Status is pending provider confirmation.',
                                  );
                                } catch (e) {
                                  await widget.voice.speak(e.toString());
                                } finally {
                                  if (mounted) setState(() => _busy = false);
                                }
                              },
                        child: const Text('Request'),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
