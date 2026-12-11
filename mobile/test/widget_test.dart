import 'package:flutter_test/flutter_test.dart';
import 'package:trinetra_mobile/voice/global_command_router.dart';
import 'package:trinetra_mobile/voice/voice_registration_controller.dart';

void main() {
  test('GlobalCommandRouter routes voice commands across all Trinetra modules', () {
    final obj = GlobalCommandRouter.parse('Start object detection');
    expect(obj.route, TrinetraRoute.objectDetection);
    expect(obj.autoStartLiveVision, isTrue);

    final surr = GlobalCommandRouter.parse('What is happening around me?');
    expect(surr.route, TrinetraRoute.surroundings);
    expect(surr.autoStartLiveVision, isTrue);

    final ocr = GlobalCommandRouter.parse('Read the text');
    expect(ocr.route, TrinetraRoute.ocr);
    expect(ocr.autoStartLiveVision, isTrue);

    final emg = GlobalCommandRouter.parse('Emergency');
    expect(emg.route, TrinetraRoute.emergency);

    final back = GlobalCommandRouter.parse('Go back');
    expect(back.meta, GlobalMetaCommand.goBack);
  });

  test('VoiceRegistrationController extracts spoken name and converts spoken phone words', () {
    expect(
      VoiceRegistrationController.extractSpokenName('My name is Pavan Kulal'),
      'Pavan Kulal',
    );
    expect(
      VoiceRegistrationController.extractPhoneE164('nine eight seven six five four three two one zero'),
      '+919876543210',
    );
    expect(
      VoiceRegistrationController.formatDigitByDigit('+919876543210'),
      'plus 9 1 9 8 7 6 5 4 3 2 1 0',
    );
  });
}
