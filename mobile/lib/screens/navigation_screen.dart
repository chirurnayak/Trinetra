import 'dart:async';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';

enum _NavStage {
  awaitingDestination,
  awaitingNearestOrSpecific,
  awaitingAreaOrName,
  resultsReady,
  confirmStart,
  navigating,
}

class NavigationScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final String? initialDestination;
  final String? initialCategory;
  final String? initialPreference;
  final String? initialArea;

  const NavigationScreen({
    super.key,
    required this.api,
    required this.voice,
    this.initialDestination,
    this.initialCategory,
    this.initialPreference,
    this.initialArea,
  });

  @override
  State<NavigationScreen> createState() => _NavigationScreenState();
}

class _NavigationScreenState extends State<NavigationScreen> {
  Position? _position;
  StreamSubscription<Position>? _posSub;

  List<Map<String, dynamic>> _destinations = [];
  Map<String, dynamic>? _selectedDestination;
  List<Map<String, dynamic>> _steps = [];
  int _activeStep = 0;
  double? _lastStepDistanceMeters;
  String? _routeOverview;
  String? _errorMsg;
  bool _busy = false;

  _NavStage _stage = _NavStage.awaitingDestination;
  String _currentCategory = 'general';
  String _lastQuery = '';

  @override
  void initState() {
    super.initState();
    widget.voice.onNavigationTranscript = _handleVoiceCommand;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _initializeVoiceFlow();
    });
  }

  @override
  void dispose() {
    if (widget.voice.onNavigationTranscript == _handleVoiceCommand) {
      widget.voice.onNavigationTranscript = null;
    }
    _posSub?.cancel();
    super.dispose();
  }

  Future<void> _initializeVoiceFlow() async {
    final cat = widget.initialCategory ?? 'general';
    final dest = widget.initialDestination?.trim() ?? '';
    final pref = widget.initialPreference?.trim() ?? '';
    final area = widget.initialArea?.trim() ?? '';
    _currentCategory = cat;

    if (dest.isNotEmpty && pref == 'specific') {
      final q = area.isNotEmpty ? '$dest near $area' : dest;
      await widget.voice.speak('Searching for $q near your location.');
      await _search(q, cat);
      return;
    }

    if (cat != 'general' && pref == 'nearest') {
      final label = cat.replaceAll('_', ' ');
      final q = area.isNotEmpty ? '$label near $area' : label;
      await widget.voice.speak('Sure. Let me find ${label}s near your current location.');
      await _search(q, cat);
      return;
    }

    if (cat != 'general' && dest.isEmpty && pref.isEmpty) {
      final label = cat.replaceAll('_', ' ');
      setState(() => _stage = _NavStage.awaitingNearestOrSpecific);
      await widget.voice.speak(
        'Would you like the nearest $label or a particular $label?',
        forceListenAfter: true,
      );
      return;
    }

    if (dest.isNotEmpty) {
      final q = area.isNotEmpty ? '$dest near $area' : dest;
      await widget.voice.speak('Searching for $q.');
      await _search(q, cat);
      return;
    }

    setState(() => _stage = _NavStage.awaitingDestination);
    await _detectGps(silent: true);
    await widget.voice.speak(
      'Sure! Where would you like to go?',
      forceListenAfter: true,
    );
  }

  Future<Position?> _detectGps({bool silent = false}) async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        const msg = 'GPS location services are disabled. Please enable GPS in Android settings.';
        if (mounted) setState(() => _errorMsg = msg);
        if (!silent) await widget.voice.speak(msg, forceListenAfter: true);
        return null;
      }

      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        const msg = 'Location permission denied. Please allow location access to use navigation.';
        if (mounted) setState(() => _errorMsg = msg);
        if (!silent) await widget.voice.speak(msg, forceListenAfter: true);
        return null;
      }

      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 10),
        ),
      );
      if (mounted) {
        setState(() {
          _position = pos;
          _errorMsg = pos.accuracy > 100
              ? 'GPS accuracy is low (${pos.accuracy.round()} metres). Results may be approximate.'
              : null;
        });
      }
      return pos;
    } catch (e) {
      final msg = 'Unable to get your current GPS location. Please check GPS signal.';
      if (mounted) setState(() => _errorMsg = msg);
      if (!silent) await widget.voice.speak(msg, forceListenAfter: true);
      return null;
    }
  }

  Future<void> _search(String query, String category) async {
    setState(() {
      _busy = true;
      _errorMsg = null;
      _steps = [];
      _routeOverview = null;
      _lastQuery = query;
      _currentCategory = category;
    });
    _posSub?.cancel();

    try {
      final pos = await _detectGps();
      final res = await widget.api.searchNavigation(
        query: query,
        category: category,
        lat: pos?.latitude,
        lng: pos?.longitude,
      );
      final rawList = (res['destinations'] as List?) ?? [];
      final list = rawList.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();

      if (!mounted) return;
      setState(() {
        _destinations = list;
        _selectedDestination = list.isNotEmpty ? list.first : null;
        _stage = list.isNotEmpty ? _NavStage.resultsReady : _NavStage.awaitingDestination;
      });

      final summary = res['spoken_summary']?.toString() ?? 'Search complete.';
      await widget.voice.speak(summary, forceListenAfter: true);
    } catch (e) {
      final msg = 'Could not search destinations. Please check your internet connection.';
      if (mounted) setState(() => _errorMsg = msg);
      await widget.voice.speak(msg, forceListenAfter: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _formatDistance(dynamic meters) {
    if (meters is! num) return '';
    if (meters >= 1000) {
      return '${(meters / 1000.0).toStringAsFixed(1)} kilometres';
    }
    return '${meters.round()} metres';
  }

  String _buildDetailsSpeech(Map<String, dynamic> d) {
    final parts = <String>[d['name']?.toString() ?? 'Selected place'];
    final dist = _formatDistance(d['distance_meters']);
    if (dist.isNotEmpty) parts.add('is $dist away');
    final mins = d['estimated_minutes'];
    if (mins is num) parts.add('about ${mins.toStringAsFixed(0)} minutes walking');
    final addr = d['address']?.toString() ?? '';
    if (addr.isNotEmpty) parts.add('Address: $addr');
    final phone = d['phone_number']?.toString() ?? '';
    if (phone.isNotEmpty) parts.add('Phone: $phone');
    final hours = d['opening_hours']?.toString() ?? '';
    if (hours.isNotEmpty) parts.add('Hours: $hours');
    final rating = d['rating'];
    if (rating is num) parts.add('Rating: $rating out of 5');
    return '${parts.join('. ')}. Would you like me to start navigation there?';
  }

  Future<void> _startRoute(Map<String, dynamic> dest) async {
    final pos = _position ?? await _detectGps();
    if (pos == null) return;
    setState(() {
      _busy = true;
      _errorMsg = null;
      _selectedDestination = dest;
    });

    try {
      final plan = await widget.api.planRoute(
        originLat: pos.latitude,
        originLng: pos.longitude,
        destLat: (dest['latitude'] as num).toDouble(),
        destLng: (dest['longitude'] as num).toDouble(),
        destinationName: dest['name']?.toString() ?? 'Destination',
      );
      final rawSteps = (plan['steps'] as List?) ?? [];
      final steps = rawSteps.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
      final overview = plan['spoken_overview']?.toString() ?? 'Starting navigation. Follow the directions.';

      if (!mounted) return;
      setState(() {
        _steps = steps;
        _activeStep = 0;
        _lastStepDistanceMeters = null;
        _routeOverview = overview;
        _stage = _NavStage.navigating;
      });

      await widget.voice.speak(
        'Starting navigation to ${dest['name']}. $overview',
        forceListenAfter: false,
      );
      _startLiveTracking(dest);
    } catch (e) {
      const msg = 'Unable to calculate route. Please try again.';
      if (mounted) setState(() => _errorMsg = msg);
      await widget.voice.speak(msg, forceListenAfter: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _startLiveTracking(Map<String, dynamic> dest) {
    _posSub?.cancel();
    _posSub = Geolocator.getPositionStream(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.bestForNavigation,
        distanceFilter: 8,
      ),
    ).listen((pos) async {
      if (!mounted || _stage != _NavStage.navigating) return;
      setState(() => _position = pos);

      final destLat = (dest['latitude'] as num).toDouble();
      final destLng = (dest['longitude'] as num).toDouble();
      final distToDest = Geolocator.distanceBetween(pos.latitude, pos.longitude, destLat, destLng);

      if (distToDest <= 22) {
        _posSub?.cancel();
        setState(() => _stage = _NavStage.resultsReady);
        await widget.voice.speak(
          'You have arrived at ${dest['name']}.',
          forceListenAfter: true,
        );
        return;
      }

      if (_steps.isEmpty || _activeStep >= _steps.length) return;
      final step = _steps[_activeStep];
      final stepLat = (step['end_latitude'] as num?)?.toDouble();
      final stepLng = (step['end_longitude'] as num?)?.toDouble();
      if (stepLat == null || stepLng == null) return;

      final distToStep = Geolocator.distanceBetween(pos.latitude, pos.longitude, stepLat, stepLng);

      if (distToStep <= 25 && _activeStep + 1 < _steps.length) {
        final nextIdx = _activeStep + 1;
        setState(() {
          _activeStep = nextIdx;
          _lastStepDistanceMeters = null;
        });
        await widget.voice.speak(_steps[nextIdx]['instruction'].toString());
        return;
      }

      if (_lastStepDistanceMeters != null && distToStep - _lastStepDistanceMeters! > 90) {
        _lastStepDistanceMeters = null;
        await widget.voice.speak('You appear off route. Recalculating route.');
        await _startRoute(dest);
        return;
      }
      _lastStepDistanceMeters = distToStep;
    });
  }

  int? _extractOrdinalIndex(String lower) {
    if (RegExp(r'\b(first|1st|one|1)\b').hasMatch(lower)) return 0;
    if (RegExp(r'\b(second|2nd|two|2)\b').hasMatch(lower)) return 1;
    if (RegExp(r'\b(third|3rd|three|3)\b').hasMatch(lower)) return 2;
    return null;
  }

  Future<bool> _handleVoiceCommand(String transcript) async {
    final lower = transcript.trim().toLowerCase();
    if (lower.isEmpty) return false;

    if (RegExp(r'\b(cancel navigation|stop navigation)\b').hasMatch(lower)) {
      _posSub?.cancel();
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
      await widget.voice.speak(
        'Navigation cancelled. What would you like me to do next?',
        forceListenAfter: true,
      );
      return true;
    }

    if (_stage == _NavStage.confirmStart && _selectedDestination != null) {
      if (RegExp(r'^(yes|yeah|yep|confirm|ok|okay|sure|start)\b').hasMatch(lower)) {
        await _startRoute(_selectedDestination!);
        return true;
      }
      if (RegExp(r'^(no|nope|cancel)\b').hasMatch(lower)) {
        setState(() => _stage = _NavStage.resultsReady);
        await widget.voice.speak(
          'Okay. Which destination would you like instead?',
          forceListenAfter: true,
        );
        return true;
      }
    }

    if (_stage == _NavStage.awaitingNearestOrSpecific) {
      final label = _currentCategory == 'general' ? 'place' : _currentCategory.replaceAll('_', ' ');
      if (RegExp(r'\b(nearest|closest|nearby)\b').hasMatch(lower)) {
        await widget.voice.speak('Searching for the nearest $label.');
        await _search(label, _currentCategory);
        return true;
      }
      if (RegExp(r'\b(particular|specific)\b').hasMatch(lower)) {
        setState(() => _stage = _NavStage.awaitingAreaOrName);
        await widget.voice.speak('Please say the name or area of the $label.', forceListenAfter: true);
        return true;
      }
      await widget.voice.speak('Searching for $transcript.');
      await _search(transcript, _currentCategory);
      return true;
    }

    final areaMatch = RegExp(r'\bnear\s+([a-z0-9\s]+)$').firstMatch(lower);
    if (areaMatch != null && !lower.contains('near me')) {
      final area = areaMatch.group(1)!.trim();
      final base = _currentCategory != 'general'
          ? _currentCategory.replaceAll('_', ' ')
          : (_lastQuery.isNotEmpty ? _lastQuery : 'hospital');
      await widget.voice.speak('Searching for $base near $area.');
      await _search('$base near $area', _currentCategory);
      return true;
    }

    if (RegExp(r'\bwhich one is nearest\b').hasMatch(lower) && _destinations.isNotEmpty) {
      final nearest = _destinations.first;
      setState(() => _selectedDestination = nearest);
      final dist = _formatDistance(nearest['distance_meters']);
      await widget.voice.speak(
        'The nearest one is ${nearest['name']}${dist.isNotEmpty ? ', $dist away' : ''}. Would you like me to take you there?',
        forceListenAfter: true,
      );
      setState(() => _stage = _NavStage.confirmStart);
      return true;
    }

    if (RegExp(r'\bhow far is it\b').hasMatch(lower) && _selectedDestination != null) {
      final d = _selectedDestination!;
      final dist = _formatDistance(d['distance_meters']);
      final mins = d['estimated_minutes'];
      await widget.voice.speak(
        '${d['name']} is ${dist.isNotEmpty ? dist : 'nearby'}${mins is num ? ', about ${mins.toStringAsFixed(0)} minutes walking' : ''}.',
        forceListenAfter: true,
      );
      return true;
    }

    if (RegExp(r'\btell me (?:more )?about\b').hasMatch(lower) && _destinations.isNotEmpty) {
      final idx = _extractOrdinalIndex(lower) ?? 0;
      if (idx < _destinations.length) {
        final target = _destinations[idx];
        setState(() {
          _selectedDestination = target;
          _stage = _NavStage.confirmStart;
        });
        await widget.voice.speak(_buildDetailsSpeech(target), forceListenAfter: true);
        return true;
      }
    }

    if (RegExp(r'\b(take me there|go there|start navigation)\b').hasMatch(lower) &&
        _selectedDestination != null) {
      await _startRoute(_selectedDestination!);
      return true;
    }

    final ordIdx = _extractOrdinalIndex(lower);
    if (ordIdx != null && _destinations.isNotEmpty && ordIdx < _destinations.length) {
      final target = _destinations[ordIdx];
      setState(() {
        _selectedDestination = target;
        _stage = _NavStage.confirmStart;
      });
      await widget.voice.speak(
        'You selected ${target['name']}. Would you like me to start navigation?',
        forceListenAfter: true,
      );
      return true;
    }

    if (RegExp(r'\bfind another\b').hasMatch(lower)) {
      setState(() => _stage = _NavStage.awaitingAreaOrName);
      await widget.voice.speak(
        'Which area or name would you like to search?',
        forceListenAfter: true,
      );
      return true;
    }

    if (_stage == _NavStage.awaitingDestination || _stage == _NavStage.awaitingAreaOrName) {
      await _search(transcript, _currentCategory);
      return true;
    }

    return false;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: TrinetraColors.highContrastBg,
      appBar: AppBar(
        title: const Text('Voice Navigation'),
        automaticallyImplyLeading: false,
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                liveRegion: true,
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: TrinetraColors.highContrastSurface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: TrinetraColors.highContrastAccent),
                  ),
                  child: Text(
                    _position != null
                        ? 'GPS Active: ${_position!.latitude.toStringAsFixed(4)}, ${_position!.longitude.toStringAsFixed(4)}\nNote: Ordinary GPS routing does not guarantee obstacle-free pedestrian paths.'
                        : 'Acquiring GPS location...',
                    style: const TextStyle(color: TrinetraColors.white, fontSize: 15),
                  ),
                ),
              ),
              if (_errorMsg != null) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: TrinetraColors.dangerBg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: TrinetraColors.danger),
                  ),
                  child: Text(
                    _errorMsg!,
                    style: const TextStyle(color: TrinetraColors.white, fontWeight: FontWeight.w700),
                  ),
                ),
              ],
              if (_routeOverview != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: TrinetraColors.highContrastSurface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: const Color(0xFF4ADE80), width: 2),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _steps.isNotEmpty
                            ? 'Step ${_activeStep + 1} of ${_steps.length}: ${_steps[_activeStep]['instruction']}'
                            : _routeOverview!,
                        style: const TextStyle(
                          color: TrinetraColors.white,
                          fontSize: 18,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
              Expanded(
                child: _busy
                    ? const Center(
                        child: CircularProgressIndicator(color: TrinetraColors.highContrastAccent),
                      )
                    : ListView.separated(
                        itemCount: _destinations.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (context, idx) {
                          final d = _destinations[idx];
                          final dist = _formatDistance(d['distance_meters']);
                          final mins = d['estimated_minutes'];
                          final rating = d['rating'];
                          final phone = d['phone_number']?.toString();
                          final hours = d['opening_hours']?.toString();
                          final subtitleParts = <String>[
                            if (dist.isNotEmpty) dist,
                            if (mins is num) '${mins.toStringAsFixed(0)} min walk',
                            if (rating is num) '★ $rating',
                            if (d['address'] != null && d['address'].toString().isNotEmpty)
                              d['address'].toString(),
                            if (phone != null && phone.isNotEmpty) 'Tel: $phone',
                            if (hours != null && hours.isNotEmpty) hours,
                          ];
                          return Semantics(
                            button: true,
                            label: 'Option ${idx + 1}: ${d['name']}. ${subtitleParts.join(', ')}',
                            child: Card(
                              child: ListTile(
                                contentPadding: const EdgeInsets.all(14),
                                title: Text(
                                  '${idx + 1}. ${d['name'] ?? ''}',
                                  style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.w800,
                                    color: TrinetraColors.white,
                                  ),
                                ),
                                subtitle: Padding(
                                  padding: const EdgeInsets.only(top: 6),
                                  child: Text(
                                    subtitleParts.join(' · '),
                                    style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 14),
                                  ),
                                ),
                                onTap: () => _startRoute(d),
                              ),
                            ),
                          );
                        },
                      ),
              ),
              const SizedBox(height: 12),
              ListenableBuilder(
                listenable: widget.voice,
                builder: (context, _) {
                  final isListening = widget.voice.status == VoiceStatus.listening;
                  return SizedBox(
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
                  );
                },
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 64,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: TrinetraColors.danger,
                    foregroundColor: TrinetraColors.white,
                  ),
                  onPressed: () async {
                    _posSub?.cancel();
                    if (context.mounted) {
                      Navigator.of(context).popUntil((r) => r.isFirst);
                    }
                    await widget.voice.speak(
                      'Navigation stopped. What would you like me to do next?',
                      forceListenAfter: true,
                    );
                  },
                  icon: const Icon(Icons.stop_rounded, size: 28),
                  label: const Text('CANCEL NAVIGATION'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
