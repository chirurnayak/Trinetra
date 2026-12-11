import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/trinetra_theme.dart';
import '../voice/voice_assistant.dart';
import '../voice/voice_registration_controller.dart';
import '../widgets/voice_overlay_bar.dart';

class RegistrationScreen extends StatefulWidget {
  final ApiService api;
  final VoiceAssistant voice;
  final VoidCallback onAuthenticated;

  const RegistrationScreen({
    super.key,
    required this.api,
    required this.voice,
    required this.onAuthenticated,
  });

  @override
  State<RegistrationScreen> createState() => _RegistrationScreenState();
}

class _RegistrationScreenState extends State<RegistrationScreen> {
  late final VoiceRegistrationController _regCtrl;

  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmPasswordCtrl = TextEditingController();
  final _urlCtrl = TextEditingController();

  bool _obscurePassword = true;
  bool _obscureConfirm = true;
  bool _testingConnection = false;
  String? _connectionStatus;
  String? _connectionError;

  @override
  void initState() {
    super.initState();
    _urlCtrl.text = widget.api.baseUrl;
    _regCtrl = VoiceRegistrationController(
      api: widget.api,
      voice: widget.voice,
      onAuthenticated: widget.onAuthenticated,
    );
    widget.voice.onGlobalTranscript = _regCtrl.handleTranscript;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _regCtrl.startNewUserFlow();
    });
  }

  @override
  void dispose() {
    widget.voice.setMaskNextTranscript(false);
    _regCtrl.dispose();
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmPasswordCtrl.dispose();
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitKeyboardForm() async {
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) {
      await widget.voice.speak('Please complete the highlighted fields.');
      return;
    }

    await widget.api.setBaseUrl(_urlCtrl.text);
    final phone = VoiceRegistrationController.extractPhoneE164(_phoneCtrl.text) ??
        _phoneCtrl.text.trim();

    if (_regCtrl.isRegisterMode) {
      await _regCtrl.submitRegistration(
        overrideName: _nameCtrl.text.trim(),
        overridePhone: phone,
        overridePassword: _passwordCtrl.text,
      );
    } else {
      await _regCtrl.submitLogin(
        overridePhone: phone,
        overridePassword: _passwordCtrl.text,
      );
    }
  }

  Future<void> _testBackendConnection() async {
    FocusScope.of(context).unfocus();
    await widget.api.setBaseUrl(_urlCtrl.text);
    setState(() {
      _testingConnection = true;
      _connectionStatus = 'Testing connection to ${widget.api.baseUrl}...';
      _connectionError = null;
    });
    try {
      final health = await widget.api.getHealth();
      final integrations = (health['integrations'] as Map?) ?? {};
      final yoloReady = integrations['yolo_vision'] == true ? 'YOLO Ready' : 'YOLO Offline';
      if (!mounted) return;
      setState(() {
        _connectionStatus = 'Backend Connected (${widget.api.baseUrl}) · $yoloReady';
        _connectionError = null;
      });
      await widget.voice.speak('Backend connection successful.');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _connectionError = e.toString();
        _connectionStatus = null;
      });
      await widget.voice.speak('Backend connection failed.');
    } finally {
      if (mounted) setState(() => _testingConnection = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('TRINETRA · Voice Onboarding')),
      bottomNavigationBar: VoiceOverlayBar(voice: widget.voice),
      body: ListenableBuilder(
        listenable: Listenable.merge([_regCtrl, widget.voice]),
        builder: (context, _) {
          final isSubmitting = _regCtrl.step == RegVoiceStep.submitting;
          final isListening = widget.voice.status == VoiceStatus.listening;
          final isSpeaking = widget.voice.status == VoiceStatus.speaking;

          return SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Mode Toggle: New User vs Returning User
                Row(
                  children: [
                    Expanded(
                      child: ChoiceChip(
                        label: const Center(
                          child: Text('New User (Voice)',
                              style: TextStyle(fontWeight: FontWeight.w700)),
                        ),
                        selected: _regCtrl.isRegisterMode,
                        onSelected: (_) => _regCtrl.startNewUserFlow(),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: ChoiceChip(
                        label: const Center(
                          child: Text('Returning User',
                              style: TextStyle(fontWeight: FontWeight.w700)),
                        ),
                        selected: !_regCtrl.isRegisterMode,
                        onSelected: (_) => _regCtrl.startReturningUserFlow(),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                // Current Voice Question Card
                Card(
                  color: TrinetraColors.deepNavy,
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                              decoration: BoxDecoration(
                                color: isListening
                                    ? TrinetraColors.teal
                                    : isSpeaking
                                        ? TrinetraColors.tealDark
                                        : TrinetraColors.navySurface,
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    isListening
                                        ? Icons.mic_rounded
                                        : isSpeaking
                                            ? Icons.volume_up_rounded
                                            : Icons.record_voice_over_rounded,
                                    size: 16,
                                    color: TrinetraColors.white,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    isListening
                                        ? 'LISTENING'
                                        : isSpeaking
                                            ? 'SPEAKING'
                                            : isSubmitting
                                                ? 'SAVING ACCOUNT'
                                                : 'READY',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                      color: TrinetraColors.white,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const Spacer(),
                            TextButton.icon(
                              onPressed: () => widget.voice.speakAndListen(_regCtrl.currentQuestion),
                              icon: const Icon(Icons.replay_rounded, color: TrinetraColors.teal),
                              label: const Text(
                                'Repeat',
                                style: TextStyle(color: TrinetraColors.teal),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Text(
                          _regCtrl.currentQuestion,
                          style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: TrinetraColors.white,
                            height: 1.3,
                          ),
                        ),
                        if (_regCtrl.recognizedDisplay.isNotEmpty) ...[
                          const SizedBox(height: 14),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: TrinetraColors.navySurface,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: TrinetraColors.teal),
                            ),
                            child: Text(
                              'Recognized: ${_regCtrl.recognizedDisplay}',
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w700,
                                color: TrinetraColors.teal,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),

                // Large Accessible YES / NO Buttons for Confirmation Steps
                if (_regCtrl.isConfirmationStep) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: SizedBox(
                          height: 64,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: TrinetraColors.tealDark,
                            ),
                            onPressed: isSubmitting
                                ? null
                                : () => _regCtrl.handleTranscript('Yes'),
                            icon: const Icon(Icons.check_circle_outline_rounded, size: 28),
                            label: const Text('YES, CONFIRM', style: TextStyle(fontSize: 17)),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: SizedBox(
                          height: 64,
                          child: ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: TrinetraColors.danger,
                            ),
                            onPressed: isSubmitting
                                ? null
                                : () => _regCtrl.handleTranscript('No'),
                            icon: const Icon(Icons.cancel_outlined, size: 28),
                            label: const Text('NO, REPEAT', style: TextStyle(fontSize: 17)),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],

                if (_regCtrl.errorMessage != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: TrinetraColors.dangerBg,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: TrinetraColors.danger),
                    ),
                    child: Text(
                      _regCtrl.errorMessage!,
                      style: const TextStyle(
                        color: TrinetraColors.danger,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],

                if (_regCtrl.statusMessage != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: TrinetraColors.softBlue,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: TrinetraColors.teal),
                    ),
                    child: Text(
                      _regCtrl.statusMessage!,
                      style: const TextStyle(
                        color: TrinetraColors.deepNavy,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],

                const SizedBox(height: 14),

                // Accessible Keyboard / Password Fallback Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            _regCtrl.isRegisterMode
                                ? 'Keyboard Alternative (Optional)'
                                : 'Returning User Keyboard Login',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                          ),
                          const SizedBox(height: 10),
                          if (_regCtrl.isRegisterMode) ...[
                            TextFormField(
                              controller: _nameCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Full Name',
                                border: OutlineInputBorder(),
                              ),
                              validator: (v) =>
                                  (v == null || v.trim().length < 2) ? 'Enter full name' : null,
                            ),
                            const SizedBox(height: 10),
                          ],
                          TextFormField(
                            controller: _phoneCtrl,
                            keyboardType: TextInputType.phone,
                            decoration: const InputDecoration(
                              labelText: 'Phone Number',
                              border: OutlineInputBorder(),
                            ),
                            validator: (v) {
                              final digits = (v ?? '').replaceAll(RegExp(r'\D'), '');
                              return digits.length < 10 ? 'Enter 10-digit phone number' : null;
                            },
                          ),
                          const SizedBox(height: 10),
                          TextFormField(
                            controller: _passwordCtrl,
                            obscureText: _obscurePassword,
                            decoration: InputDecoration(
                              labelText: 'Password (6+ chars)',
                              border: const OutlineInputBorder(),
                              suffixIcon: IconButton(
                                onPressed: () =>
                                    setState(() => _obscurePassword = !_obscurePassword),
                                icon: Icon(_obscurePassword
                                    ? Icons.visibility_rounded
                                    : Icons.visibility_off_rounded),
                              ),
                            ),
                            validator: (v) =>
                                (v == null || v.length < 6) ? 'Minimum 6 characters' : null,
                          ),
                          if (_regCtrl.isRegisterMode) ...[
                            const SizedBox(height: 10),
                            TextFormField(
                              controller: _confirmPasswordCtrl,
                              obscureText: _obscureConfirm,
                              decoration: InputDecoration(
                                labelText: 'Confirm Password',
                                border: const OutlineInputBorder(),
                                suffixIcon: IconButton(
                                  onPressed: () =>
                                      setState(() => _obscureConfirm = !_obscureConfirm),
                                  icon: Icon(_obscureConfirm
                                      ? Icons.visibility_rounded
                                      : Icons.visibility_off_rounded),
                                ),
                              ),
                              validator: (v) =>
                                  v != _passwordCtrl.text ? 'Passwords do not match' : null,
                            ),
                          ],
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed: isSubmitting ? null : _submitKeyboardForm,
                            child: Text(_regCtrl.isRegisterMode ? 'Create Account' : 'Sign In'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),

                const SizedBox(height: 14),

                // Backend Server URL & Connection Test Card
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text('Backend Server URL',
                            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _urlCtrl,
                          decoration: const InputDecoration(
                            labelText: 'FastAPI LAN URL',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        if (_connectionStatus != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              _connectionStatus!,
                              style: const TextStyle(
                                color: TrinetraColors.tealDark,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        if (_connectionError != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              _connectionError!,
                              style: const TextStyle(
                                color: TrinetraColors.danger,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        OutlinedButton.icon(
                          onPressed: _testingConnection ? null : _testBackendConnection,
                          style: OutlinedButton.styleFrom(
                              minimumSize: const Size(double.infinity, 48)),
                          icon: const Icon(Icons.wifi_tethering_rounded),
                          label: Text(_testingConnection ? 'Testing...' : 'Test Backend Connection'),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
