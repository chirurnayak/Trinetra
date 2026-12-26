import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiException implements Exception {
  final String message;
  final int? statusCode;

  ApiException(this.message, {this.statusCode});

  @override
  String toString() => message;
}

class ApiService {
  static const String _baseUrlPrefKey = 'trinetra_backend_url';
  static const String _profilePrefKey = 'trinetra_user_profile';
  static const String _tokenPrefKey = 'trinetra_session_token';

  // Default uses this laptop's LAN IPv4 address for physical Android testing; configurable in-app.
  String _baseUrl = 'http://192.168.137.153:8000';
  String? _sessionToken;
  Map<String, dynamic>? _cachedProfile;

  String get baseUrl => _baseUrl;
  String get apiRoot => '${_baseUrl.replaceAll(RegExp(r'/+$'), '')}/api/v1';
  String? get sessionToken => _sessionToken;
  Map<String, dynamic>? get cachedProfile => _cachedProfile;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final savedUrl = prefs.getString(_baseUrlPrefKey);
    if (savedUrl != null &&
        savedUrl.trim().isNotEmpty &&
        !savedUrl.contains('10.0.2.2')) {
      _baseUrl = savedUrl.trim().replaceAll(RegExp(r'/+$'), '');
    }
    _sessionToken = prefs.getString(_tokenPrefKey);
    final rawProfile = prefs.getString(_profilePrefKey);
    if (rawProfile != null && rawProfile.isNotEmpty) {
      try {
        _cachedProfile = jsonDecode(rawProfile) as Map<String, dynamic>;
      } catch (_) {
        _cachedProfile = null;
      }
    }
    _sessionToken ??= 'trinetra-profile:visionassist-user';
  }

  Future<void> saveVoiceUser(String name) async {
    final cleaned = name.trim().isEmpty ? 'User' : name.trim();
    final slug = cleaned
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    final uid = 'visionassist-${slug.isEmpty ? 'user' : slug}';
    final profile = <String, dynamic>{
      'user_id': uid,
      'full_name': cleaned,
      'phone_number': '+910000000000',
      'session_token': 'trinetra-profile:$uid',
      'emergency_contacts': _cachedProfile?['emergency_contacts'] ?? const [],
    };
    await saveSession(profile);
  }

  Future<void> setBaseUrl(String url) async {
    final cleaned = url.trim().replaceAll(RegExp(r'/+$'), '');
    if (cleaned.isEmpty) return;
    _baseUrl = cleaned;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_baseUrlPrefKey, _baseUrl);
  }

  Future<void> saveSession(Map<String, dynamic> profile) async {
    _cachedProfile = profile;
    final uid = profile['user_id']?.toString() ?? '';
    _sessionToken = profile['session_token']?.toString() ??
        (uid.isNotEmpty ? 'trinetra-profile:$uid' : null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_profilePrefKey, jsonEncode(profile));
    if (_sessionToken != null) {
      await prefs.setString(_tokenPrefKey, _sessionToken!);
    }
  }

  Future<void> clearSession() async {
    _cachedProfile = null;
    _sessionToken = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_profilePrefKey);
    await prefs.remove(_tokenPrefKey);
  }

  Map<String, String> _headers({bool auth = false, bool jsonBody = true}) {
    final h = <String, String>{};
    if (jsonBody) h['Content-Type'] = 'application/json';
    if (auth && _sessionToken != null) {
      h['Authorization'] = 'Bearer $_sessionToken';
    }
    return h;
  }

  dynamic _decodeResponse(http.Response resp) {
    dynamic body;
    try {
      body = resp.body.isNotEmpty ? jsonDecode(resp.body) : null;
    } catch (_) {
      body = null;
    }
    if (resp.statusCode >= 200 && resp.statusCode < 300) {
      return body;
    }
    final detail = body is Map && body['detail'] != null
        ? body['detail'].toString()
        : 'Server error (${resp.statusCode})';
    throw ApiException(detail, statusCode: resp.statusCode);
  }

  Future<Map<String, dynamic>> parseIntentWithBackend({
    required String transcript,
    String? context,
    String? expectedType,
    List<Map<String, String>>? history,
    Map<String, String>? memory,
  }) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/voice/intent'),
          headers: _headers(),
          body: jsonEncode({
            'transcript': transcript,
            'context': context,
            'expected_type': expectedType,
            if (history != null) 'history': history,
            if (memory != null) 'memory': memory,
          }),
        )
        .timeout(const Duration(seconds: 5));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> askFollowUp({
    required String question,
    String? latestVisionSummary,
    List<dynamic>? latestDetections,
    String? latestOcrText,
  }) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/voice/follow-up'),
          headers: _headers(),
          body: jsonEncode({
            'question': question,
            'latest_vision_summary': latestVisionSummary,
            'latest_detections': latestDetections ?? const [],
            'latest_ocr_text': latestOcrText,
          }),
        )
        .timeout(const Duration(seconds: 7));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getHealth() async {
    try {
      final resp = await http
          .get(Uri.parse('$apiRoot/health'))
          .timeout(const Duration(seconds: 6));
      final data = _decodeResponse(resp) as Map<String, dynamic>;
      if (data['status'] != 'ok') {
        throw ApiException('Unexpected backend health response.');
      }
      return data;
    } on TimeoutException {
      throw ApiException(
        'Backend connection timed out at $_baseUrl. Ensure phone & laptop are on the same Wi-Fi and port 8000 is open in Windows/McAfee Firewall.',
      );
    } on SocketException catch (e) {
      throw ApiException('Cannot reach backend at $_baseUrl (${e.message}).');
    }
  }

  Future<Map<String, dynamic>> registerUser({
    required String fullName,
    required String phoneNumber,
    required String password,
  }) async {
    try {
      final resp = await http
          .post(
            Uri.parse('$apiRoot/auth/register'),
            headers: _headers(),
            body: jsonEncode({
              'full_name': fullName,
              'phone_number': phoneNumber,
              'password': password,
            }),
          )
          .timeout(const Duration(seconds: 8));
      final data = _decodeResponse(resp) as Map<String, dynamic>;
      await saveSession(data);
      return data;
    } on TimeoutException {
      throw ApiException(
        'Registration timed out reaching $_baseUrl. Verify backend URL and firewall.',
      );
    } on SocketException catch (e) {
      throw ApiException('Unable to connect to backend at $_baseUrl (${e.message}).');
    }
  }

  Future<Map<String, dynamic>> loginWithPassword({
    required String phoneNumber,
    required String password,
  }) async {
    try {
      final resp = await http
          .post(
            Uri.parse('$apiRoot/auth/login'),
            headers: _headers(),
            body: jsonEncode({
              'phone_number': phoneNumber,
              'password': password,
            }),
          )
          .timeout(const Duration(seconds: 8));
      final data = _decodeResponse(resp) as Map<String, dynamic>;
      await saveSession(data);
      return data;
    } on TimeoutException {
      throw ApiException('Login timed out reaching $_baseUrl.');
    } on SocketException catch (e) {
      throw ApiException('Unable to connect to backend at $_baseUrl (${e.message}).');
    }
  }

  Future<Map<String, dynamic>> addEmergencyContact({
    required String name,
    required String phoneNumber,
    String relationship = 'Emergency Contact',
  }) async {
    final resp = await http
        .put(
          Uri.parse('$apiRoot/auth/emergency-contact'),
          headers: _headers(auth: true),
          body: jsonEncode({
            'name': name,
            'phone_number': phoneNumber,
            'relationship': relationship,
          }),
        )
        .timeout(const Duration(seconds: 10));
    final data = _decodeResponse(resp) as Map<String, dynamic>;
    await saveSession(data);
    return data;
  }

  http.Client? _activeVisionClient;

  void cancelVisionUploads() {
    _activeVisionClient?.close();
    _activeVisionClient = null;
  }

  Future<Map<String, dynamic>> uploadVisionImage(
    String endpoint,
    File imageFile, {
    bool auth = false,
    Map<String, String>? queryParams,
    bool retryOnce = true,
  }) async {
    final uri = Uri.parse('$apiRoot$endpoint').replace(queryParameters: queryParams);
    Future<Map<String, dynamic>> sendOnce() async {
      final client = http.Client();
      _activeVisionClient = client;
      try {
        final req = http.MultipartRequest('POST', uri);
        if (auth && _sessionToken != null) {
          req.headers['Authorization'] = 'Bearer $_sessionToken';
        }
        req.files.add(await http.MultipartFile.fromPath('image', imageFile.path));
        final streamed = await client.send(req).timeout(const Duration(seconds: 25));
        final resp = await http.Response.fromStream(streamed);
        return _decodeResponse(resp) as Map<String, dynamic>;
      } finally {
        if (_activeVisionClient == client) {
          _activeVisionClient = null;
        }
        client.close();
      }
    }

    try {
      return await sendOnce();
    } on TimeoutException {
      if (retryOnce) {
        try {
          return await sendOnce();
        } on TimeoutException {
          throw ApiException('Vision processing timed out. Please hold steady and try again.');
        }
      }
      throw ApiException('Vision processing timed out. Please hold steady and try again.');
    } on SocketException {
      throw ApiException('Network connection lost while uploading image.');
    } on http.ClientException catch (e) {
      throw ApiException('Upload cancelled or interrupted: ${e.message}');
    }
  }

  Future<Map<String, dynamic>> detectObjects(File imageFile) =>
      uploadVisionImage('/vision/detect-objects', imageFile);

  Future<Map<String, dynamic>> detectObstacles(File imageFile) =>
      uploadVisionImage('/vision/detect-obstacles', imageFile);

  Future<Map<String, dynamic>> analyzeSurroundings(File imageFile) =>
      uploadVisionImage('/vision/surroundings', imageFile);

  Future<Map<String, dynamic>> readOcr(
    File imageFile, {
    String featureType = 'TEXT_DETECTION',
  }) =>
      uploadVisionImage('/vision/ocr', imageFile, queryParams: {'feature_type': featureType});

  Future<Map<String, dynamic>> identifyMedicine(File imageFile) =>
      uploadVisionImage('/healthcare/medicine/identify', imageFile, auth: true);

  Future<Map<String, dynamic>> readPrescription(File imageFile) =>
      uploadVisionImage('/healthcare/prescriptions/read', imageFile, auth: true);

  Future<List<dynamic>> listReminders() async {
    final resp = await http
        .get(Uri.parse('$apiRoot/healthcare/reminders'), headers: _headers(auth: true))
        .timeout(const Duration(seconds: 10));
    return _decodeResponse(resp) as List<dynamic>;
  }

  Future<Map<String, dynamic>> createReminder({
    required String medicineName,
    required String reminderTime,
    String frequency = 'daily',
    required String startDate,
    String? endDate,
  }) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/healthcare/reminders'),
          headers: _headers(auth: true),
          body: jsonEncode({
            'medicine_name': medicineName,
            'reminder_time': reminderTime,
            'frequency': frequency,
            'start_date': startDate,
            'end_date': endDate,
          }),
        )
        .timeout(const Duration(seconds: 10));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<void> deleteReminder(String id) async {
    final resp = await http
        .delete(Uri.parse('$apiRoot/healthcare/reminders/$id'), headers: _headers(auth: true))
        .timeout(const Duration(seconds: 10));
    _decodeResponse(resp);
  }

  Future<Map<String, dynamic>> searchHospitals({
    required String query,
    double? lat,
    double? lng,
  }) async {
    final params = <String, String>{'query': query};
    if (lat != null) params['lat'] = lat.toString();
    if (lng != null) params['lng'] = lng.toString();
    final uri = Uri.parse('$apiRoot/healthcare/facilities').replace(queryParameters: params);
    final resp = await http
        .get(uri, headers: _headers(auth: true))
        .timeout(const Duration(seconds: 12));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<List<dynamic>> listAppointments() async {
    final resp = await http
        .get(Uri.parse('$apiRoot/healthcare/appointments'), headers: _headers(auth: true))
        .timeout(const Duration(seconds: 10));
    return _decodeResponse(resp) as List<dynamic>;
  }

  Future<Map<String, dynamic>> createAppointment({
    required String facilityName,
    required String preferredDate,
    required String preferredTime,
    String? reason,
  }) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/healthcare/appointments'),
          headers: _headers(auth: true),
          body: jsonEncode({
            'facility_name': facilityName,
            'preferred_date': preferredDate,
            'preferred_time': preferredTime,
            'reason': reason,
          }),
        )
        .timeout(const Duration(seconds: 10));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> searchNavigation({
    required String query,
    String category = 'general',
    double? lat,
    double? lng,
  }) async {
    final params = <String, String>{'query': query, 'category': category};
    if (lat != null) params['lat'] = lat.toString();
    if (lng != null) params['lng'] = lng.toString();
    final uri = Uri.parse('$apiRoot/navigation/search').replace(queryParameters: params);
    final resp = await http.get(uri).timeout(const Duration(seconds: 12));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> planRoute({
    required double originLat,
    required double originLng,
    required double destLat,
    required double destLng,
    required String destinationName,
  }) async {
    final uri = Uri.parse('$apiRoot/navigation/route').replace(queryParameters: {
      'origin_lat': originLat.toString(),
      'origin_lng': originLng.toString(),
      'dest_lat': destLat.toString(),
      'dest_lng': destLng.toString(),
      'destination_name': destinationName,
    });
    final resp = await http.get(uri).timeout(const Duration(seconds: 15));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> triggerSos({
    double? latitude,
    double? longitude,
    String triggerSource = 'voice',
  }) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/emergency/sos'),
          headers: _headers(auth: true),
          body: jsonEncode({
            'coordinates': latitude != null && longitude != null
                ? {'latitude': latitude, 'longitude': longitude}
                : null,
            'trigger_source': triggerSource,
          }),
        )
        .timeout(const Duration(seconds: 12));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> cancelSos(String alertId) async {
    final resp = await http
        .post(
          Uri.parse('$apiRoot/emergency/sos/$alertId/cancel'),
          headers: _headers(auth: true),
        )
        .timeout(const Duration(seconds: 10));
    return _decodeResponse(resp) as Map<String, dynamic>;
  }
}
