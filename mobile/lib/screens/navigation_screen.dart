import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../widgets/voice_overlay_bar.dart';

class NavigationScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;

  const NavigationScreen({super.key, required this.api, required this.voice});

  @override
  State<NavigationScreen> createState() => _NavigationScreenState();
}

class _NavigationScreenState extends State<NavigationScreen> {
  final _queryCtrl = TextEditingController();
  Position? _position;
  List<dynamic> _destinations = [];
  List<dynamic> _steps = [];
  int _activeStep = 0;
  String? _routeOverview;
  String? _errorMsg;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _detectGps();
  }

  @override
  void dispose() {
    _queryCtrl.dispose();
    super.dispose();
  }

  Future<Position?> _detectGps() async {
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        const msg = 'Location permission denied. Enable GPS to use navigation.';
        if (mounted) setState(() => _errorMsg = msg);
        await widget.voice.speak(msg);
        return null;
      }
      final pos = await Geolocator.getCurrentPosition();
      if (mounted) {
        setState(() {
          _position = pos;
          _errorMsg = null;
        });
      }
      return pos;
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
      return null;
    }
  }

  Future<void> _search(String query, String category) async {
    setState(() {
      _busy = true;
      _errorMsg = null;
      _steps = [];
      _routeOverview = null;
    });
    try {
      final pos = _position ?? await _detectGps();
      final res = await widget.api.searchNavigation(
        query: query,
        category: category,
        lat: pos?.latitude,
        lng: pos?.longitude,
      );
      final list = (res['destinations'] as List?) ?? [];
      if (mounted) setState(() => _destinations = list);
      await widget.voice.speak(res['spoken_summary']?.toString() ?? 'Search complete.');
    } catch (e) {
      if (mounted) setState(() => _errorMsg = e.toString());
      await widget.voice.speak(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _startRoute(Map<String, dynamic> dest) async {
    final pos = _position ?? await _detectGps();
    if (pos == null) return;
    setState(() {
      _busy = true;
      _errorMsg = null;
    });
    try {
      final plan = await widget.api.planRoute(
        originLat: pos.latitude,
        originLng: pos.longitude,
        destLat: (dest['latitude'] as num).toDouble(),
        destLng: (dest['longitude'] as num).toDouble(),
        destinationName: dest['name']?.toString() ?? 'Destination',
      );
      final steps = (plan['steps'] as List?) ?? [];
      final overview = plan['spoken_overview']?.toString() ?? 'Route ready.';
      if (mounted) {
        setState(() {
          _steps = steps;
          _activeStep = 0;
          _routeOverview = overview;
        });
      }
      await widget.voice.speak(overview);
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
      appBar: AppBar(title: const Text('GPS & Voice Navigation')),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: TrinetraColors.softBlue,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Text(
              _position != null
                  ? 'GPS Active: ${_position!.latitude.toStringAsFixed(4)}, ${_position!.longitude.toStringAsFixed(4)}\nNote: Ordinary GPS routing does not verify obstacle-free pedestrian paths.'
                  : 'Waiting for GPS location...',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              ActionChip(
                label: const Text('Nearby Hospitals'),
                onPressed: () => _search('hospital', 'hospital'),
              ),
              ActionChip(
                label: const Text('Railway Stations'),
                onPressed: () => _search('railway station', 'railway_station'),
              ),
              ActionChip(
                label: const Text('Bus Stations'),
                onPressed: () => _search('bus station', 'bus_station'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _queryCtrl,
            decoration: const InputDecoration(
              labelText: 'Search destination',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          ElevatedButton(
            onPressed: _busy ? null : () => _search(_queryCtrl.text.trim(), 'general'),
            child: const Text('Search Destinations'),
          ),
          if (_errorMsg != null) ...[
            const SizedBox(height: 10),
            Text(_errorMsg!, style: const TextStyle(color: TrinetraColors.danger)),
          ],
          if (_routeOverview != null) ...[
            const SizedBox(height: 12),
            Card(
              color: TrinetraColors.deepNavy,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_routeOverview!, style: const TextStyle(color: TrinetraColors.white)),
                    if (_steps.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      ElevatedButton(
                        style: ElevatedButton.styleFrom(backgroundColor: TrinetraColors.tealDark),
                        onPressed: () {
                          final idx = (_activeStep + 1).clamp(0, _steps.length - 1);
                          setState(() => _activeStep = idx);
                          widget.voice.speak(_steps[idx]['instruction'].toString());
                        },
                        child: Text(
                            'Next Step (${_activeStep + 1}/${_steps.length})'),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 12),
          for (final d in _destinations)
            Card(
              child: ListTile(
                title: Text(d['name']?.toString() ?? ''),
                subtitle: Text(d['address']?.toString() ?? ''),
                trailing: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size(84, 42),
                    backgroundColor: TrinetraColors.tealDark,
                  ),
                  onPressed: _busy ? null : () => _startRoute(d as Map<String, dynamic>),
                  child: const Text('Go'),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
