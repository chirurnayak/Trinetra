import 'package:flutter/foundation.dart';
import '../services/api_service.dart';
import 'voice_assistant.dart';

enum RegVoiceStep {
  captureName,
  confirmName,
  capturePhone,
  confirmPhone,
  capturePassword,
  confirmPassword,
  confirmRegistration,
  loginPhone,
  loginConfirmPhone,
  loginPassword,
  submitting,
}

class VoiceRegistrationController extends ChangeNotifier {
  final ApiService api;
  final VoiceAssistant voice;
  final VoidCallback onAuthenticated;

  VoiceRegistrationController({
    required this.api,
    required this.voice,
    required this.onAuthenticated,
  });

  RegVoiceStep _step = RegVoiceStep.captureName;
  bool _isRegisterMode = true;
  String _fullName = '';
  String _phoneE164 = '';
  String _password = '';
  String _currentQuestion =
      "Welcome to Trinetra. Let's create your account. What is your name?";
  String _recognizedDisplay = '';
  String? _statusMessage;
  String? _errorMessage;
  bool _isDisposed = false;

  RegVoiceStep get step => _step;
  bool get isRegisterMode => _isRegisterMode;
  String get fullName => _fullName;
  String get phoneE164 => _phoneE164;
  String get currentQuestion => _currentQuestion;
  String get recognizedDisplay => _recognizedDisplay;
  String? get statusMessage => _statusMessage;
  String? get errorMessage => _errorMessage;

  bool get isConfirmationStep =>
      _step == RegVoiceStep.confirmName ||
      _step == RegVoiceStep.confirmPhone ||
      _step == RegVoiceStep.confirmRegistration ||
      _step == RegVoiceStep.loginConfirmPhone;

  bool get isPasswordStep =>
      _step == RegVoiceStep.capturePassword ||
      _step == RegVoiceStep.confirmPassword ||
      _step == RegVoiceStep.loginPassword;

  void _notify() {
    if (!_isDisposed) notifyListeners();
  }

  static String extractSpokenName(String raw) {
    var cleaned = raw.trim();
    cleaned = cleaned.replaceFirst(
      RegExp(r'^(my name is|i am|this is|call me|it is)\s+', caseSensitive: false),
      '',
    );
    cleaned = cleaned.replaceAll(RegExp(r'[^\p{L}\s.\-]', unicode: true), ' ');
    cleaned = cleaned.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (cleaned.isEmpty) return '';
    return cleaned
        .split(' ')
        .where((w) => w.isNotEmpty)
        .map((w) => w[0].toUpperCase() + w.substring(1))
        .join(' ');
  }

  static String? extractPhoneE164(String raw) {
    final wordDigits = <String, String>{
      'zero': '0',
      'oh': '0',
      'o': '0',
      'one': '1',
      'two': '2',
      'to': '2',
      'too': '2',
      'three': '3',
      'four': '4',
      'for': '4',
      'five': '5',
      'six': '6',
      'seven': '7',
      'eight': '8',
      'ate': '8',
      'nine': '9',
    };

    final tokens = raw.toLowerCase().replaceAll(RegExp(r'[,.\-]'), ' ').split(RegExp(r'\s+'));
    final buf = StringBuffer();
    var repeatNext = 1;

    for (final t in tokens) {
      if (t.isEmpty) continue;
      if (t == 'double') {
        repeatNext = 2;
        continue;
      }
      if (t == 'triple') {
        repeatNext = 3;
        continue;
      }
      if (wordDigits.containsKey(t)) {
        buf.write(wordDigits[t]! * repeatNext);
        repeatNext = 1;
        continue;
      }
      final digitsOnly = t.replaceAll(RegExp(r'\D'), '');
      if (digitsOnly.isNotEmpty) {
        buf.write(digitsOnly);
        repeatNext = 1;
      }
    }

    final allDigits = buf.toString();
    if (allDigits.length < 10) return null;
    if (allDigits.length == 10) return '+91$allDigits';
    if (allDigits.length == 12 && allDigits.startsWith('91')) return '+$allDigits';
    if (allDigits.length <= 15) return '+$allDigits';
    return null;
  }

  static String formatDigitByDigit(String e164) {
    final digits = e164.startsWith('+') ? e164.substring(1) : e164;
    final spaced = digits.split('').join(' ');
    return e164.startsWith('+') ? 'plus $spaced' : spaced;
  }

  static bool _isYes(String raw) =>
      RegExp(r'^(yes|yeah|yep|yup|correct|confirm|right|ok|okay|sure|create)\b',
              caseSensitive: false)
          .hasMatch(raw.trim());

  static bool _isNo(String raw) =>
      RegExp(r'^(no|nope|nah|wrong|incorrect|repeat|change|not right)\b',
              caseSensitive: false)
          .hasMatch(raw.trim());

  Future<void> startNewUserFlow() async {
    _isRegisterMode = true;
    _step = RegVoiceStep.captureName;
    _fullName = '';
    _phoneE164 = '';
    _password = '';
    _recognizedDisplay = '';
    _errorMessage = null;
    _statusMessage = null;
    voice.setMaskNextTranscript(false);
    _currentQuestion = "Welcome to Trinetra. Let's create your account. What is your name?";
    _notify();
    await voice.speakAndListen(_currentQuestion);
  }

  Future<void> startReturningUserFlow() async {
    _isRegisterMode = false;
    _step = RegVoiceStep.loginPhone;
    _phoneE164 = '';
    _password = '';
    _recognizedDisplay = '';
    _errorMessage = null;
    _statusMessage = null;
    voice.setMaskNextTranscript(false);
    _currentQuestion = 'Welcome back to Trinetra. Please tell me your mobile number.';
    _notify();
    await voice.speakAndListen(_currentQuestion);
  }

  Future<void> _askStep(RegVoiceStep nextStep, String prompt, {bool mask = false}) async {
    _step = nextStep;
    _currentQuestion = prompt;
    _errorMessage = null;
    voice.setMaskNextTranscript(mask);
    _notify();
    await voice.speakAndListen(prompt);
  }

  Future<void> handleTranscript(String rawTranscript) async {
    final raw = rawTranscript.trim();
    if (raw.isEmpty || _step == RegVoiceStep.submitting) return;

    if (RegExp(r'^(repeat|say that again|pardon)$', caseSensitive: false).hasMatch(raw)) {
      await voice.speakAndListen(_currentQuestion);
      return;
    }

    if (RegExp(r'^(start over|reset)$', caseSensitive: false).hasMatch(raw)) {
      if (_isRegisterMode) {
        await startNewUserFlow();
      } else {
        await startReturningUserFlow();
      }
      return;
    }

    switch (_step) {
      case RegVoiceStep.captureName:
        final name = extractSpokenName(raw);
        if (name.length < 2) {
          _errorMessage = 'Could not recognize your full name. Please try again.';
          _notify();
          await voice.speakAndListen('I did not catch your name clearly. What is your name?');
          return;
        }
        _fullName = name;
        _recognizedDisplay = name;
        await _askStep(
          RegVoiceStep.confirmName,
          'I heard $_fullName. Is that correct?',
        );
        break;

      case RegVoiceStep.confirmName:
        if (_isYes(raw)) {
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.capturePhone,
            'Please tell me your mobile phone number.',
          );
        } else if (_isNo(raw)) {
          _fullName = '';
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.captureName,
            'Okay, please tell me your name again.',
          );
        } else {
          await voice.speakAndListen('Please say Yes if your name is $_fullName, or No to repeat.');
        }
        break;

      case RegVoiceStep.capturePhone:
        final e164 = extractPhoneE164(raw);
        if (e164 == null) {
          _errorMessage = 'Please speak a valid 10-digit mobile number.';
          _notify();
          await voice.speakAndListen(
            'That mobile number did not sound complete. Please tell me your 10-digit mobile number.',
          );
          return;
        }
        _phoneE164 = e164;
        _recognizedDisplay = e164;
        final spokenDigits = formatDigitByDigit(e164);
        await _askStep(
          RegVoiceStep.confirmPhone,
          'I heard $spokenDigits. Is this your correct mobile number?',
        );
        break;

      case RegVoiceStep.confirmPhone:
        if (_isYes(raw)) {
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.capturePassword,
            'Please create your password. Speak your password clearly, or enter it using the password box below.',
            mask: true,
          );
        } else if (_isNo(raw)) {
          _phoneE164 = '';
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.capturePhone,
            'Okay, please tell me your mobile phone number again.',
          );
        } else {
          await voice.speakAndListen('Please say Yes if that mobile number is correct, or No.');
        }
        break;

      case RegVoiceStep.capturePassword:
        final pw = raw.replaceAll(RegExp(r'\s+'), '');
        if (pw.length < 6) {
          _errorMessage = 'Password must be at least 6 characters.';
          _notify();
          await voice.speakAndListen(
            'Your password must be at least 6 characters. Please speak or type your password again.',
          );
          return;
        }
        _password = pw;
        _recognizedDisplay = '••••••';
        await _askStep(
          RegVoiceStep.confirmPassword,
          'Please confirm your password by speaking it again.',
          mask: true,
        );
        break;

      case RegVoiceStep.confirmPassword:
        final confirmPw = raw.replaceAll(RegExp(r'\s+'), '');
        if (confirmPw != _password) {
          _password = '';
          _recognizedDisplay = '';
          _errorMessage = 'Passwords did not match. Please create your password again.';
          _notify();
          await _askStep(
            RegVoiceStep.capturePassword,
            'The passwords did not match. Please speak or enter your new password again.',
            mask: true,
          );
          return;
        }
        _recognizedDisplay = 'Password confirmed';
        await _askStep(
          RegVoiceStep.confirmRegistration,
          'Your name is $_fullName. Your mobile number is ${formatDigitByDigit(_phoneE164)}. Your password has been entered. Shall I create your account?',
        );
        break;

      case RegVoiceStep.confirmRegistration:
        if (_isYes(raw)) {
          await submitRegistration();
        } else if (_isNo(raw)) {
          await startNewUserFlow();
        } else {
          await voice.speakAndListen('Please say Yes to create your account, or No to start over.');
        }
        break;

      case RegVoiceStep.loginPhone:
        final e164 = extractPhoneE164(raw);
        if (e164 == null) {
          _errorMessage = 'Please speak a valid 10-digit mobile number.';
          _notify();
          await voice.speakAndListen('Please tell me your registered 10-digit mobile number.');
          return;
        }
        _phoneE164 = e164;
        _recognizedDisplay = e164;
        await _askStep(
          RegVoiceStep.loginConfirmPhone,
          'I heard ${formatDigitByDigit(e164)}. Is this your mobile number?',
        );
        break;

      case RegVoiceStep.loginConfirmPhone:
        if (_isYes(raw)) {
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.loginPassword,
            'Please speak or enter your password.',
            mask: true,
          );
        } else if (_isNo(raw)) {
          _phoneE164 = '';
          _recognizedDisplay = '';
          await _askStep(
            RegVoiceStep.loginPhone,
            'Okay, please tell me your mobile number again.',
          );
        } else {
          await voice.speakAndListen('Please say Yes if that mobile number is correct, or No.');
        }
        break;

      case RegVoiceStep.loginPassword:
        final pw = raw.replaceAll(RegExp(r'\s+'), '');
        _password = pw;
        _recognizedDisplay = '••••••';
        await submitLogin();
        break;

      case RegVoiceStep.submitting:
        break;
    }
  }

  Future<void> submitRegistration({
    String? overrideName,
    String? overridePhone,
    String? overridePassword,
  }) async {
    final name = (overrideName ?? _fullName).trim();
    final phone = overridePhone ?? _phoneE164;
    final pw = overridePassword ?? _password;

    if (name.length < 2 || phone.length < 10 || pw.length < 6) {
      _errorMessage = 'Please complete your name, phone number, and password (6+ characters).';
      _notify();
      await voice.speak(_errorMessage!);
      return;
    }

    _step = RegVoiceStep.submitting;
    _errorMessage = null;
    _statusMessage = 'Creating your Trinetra account...';
    voice.setMaskNextTranscript(false);
    voice.setExecuting();
    _notify();

    try {
      await api.registerUser(fullName: name, phoneNumber: phone, password: pw);
      _password = '';
      _statusMessage = 'Your Trinetra account has been created successfully.';
      _notify();
      await voice.speak('Your Trinetra account has been created successfully. Welcome!');
      onAuthenticated();
    } catch (e) {
      _step = RegVoiceStep.confirmRegistration;
      _errorMessage = e.toString();
      _statusMessage = null;
      _notify();
      await voice.speak('Registration failed. $_errorMessage');
    } finally {
      voice.setIdle();
    }
  }

  Future<void> submitLogin({
    String? overridePhone,
    String? overridePassword,
  }) async {
    final phone = overridePhone ?? _phoneE164;
    final pw = overridePassword ?? _password;

    if (phone.length < 10 || pw.isEmpty) {
      _errorMessage = 'Please provide both your mobile number and password.';
      _notify();
      await voice.speak(_errorMessage!);
      return;
    }

    _step = RegVoiceStep.submitting;
    _errorMessage = null;
    _statusMessage = 'Signing in to Trinetra...';
    voice.setMaskNextTranscript(false);
    voice.setExecuting();
    _notify();

    try {
      final profile = await api.loginWithPassword(phoneNumber: phone, password: pw);
      _password = '';
      _statusMessage = 'Welcome back, ${profile['full_name']}.';
      _notify();
      await voice.speak('Welcome back to Trinetra, ${profile['full_name']}.');
      onAuthenticated();
    } catch (e) {
      _step = RegVoiceStep.loginPassword;
      _errorMessage = e.toString();
      _statusMessage = null;
      _notify();
      await voice.speakAndListen('Login failed. $_errorMessage Please speak or enter your password.');
    } finally {
      voice.setIdle();
    }
  }

  @override
  void dispose() {
    _isDisposed = true;
    _password = '';
    super.dispose();
  }
}
