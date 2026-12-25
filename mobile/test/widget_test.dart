import 'package:flutter_test/flutter_test.dart';
import 'package:trinetra_mobile/voice/global_command_router.dart';

void main() {
  test('GlobalCommandRouter routes voice commands across all VisionAssist modules', () {
    final obj = GlobalCommandRouter.parse('Start object detection');
    expect(obj.route, TrinetraRoute.objectDetection);
    expect(obj.autoStartLiveVision, isTrue);

    final surr = GlobalCommandRouter.parse('Describe my surroundings');
    expect(surr.route, TrinetraRoute.surroundings);
    expect(surr.autoStartLiveVision, isTrue);

    final ocr = GlobalCommandRouter.parse('Read text');
    expect(ocr.route, TrinetraRoute.ocr);
    expect(ocr.autoStartLiveVision, isTrue);

    final readAgain = GlobalCommandRouter.parse('Read again');
    expect(readAgain.meta, GlobalMetaCommand.readAgain);

    final stopReading = GlobalCommandRouter.parse('Stop reading');
    expect(stopReading.meta, GlobalMetaCommand.stop);

    final nav = GlobalCommandRouter.parse('Start navigation');
    expect(nav.route, TrinetraRoute.navigation);

    final help = GlobalCommandRouter.parse('What can you do?');
    expect(help.meta, GlobalMetaCommand.help);

    final emg = GlobalCommandRouter.parse('Emergency');
    expect(emg.route, TrinetraRoute.emergency);

    final back = GlobalCommandRouter.parse('Go back');
    expect(back.meta, GlobalMetaCommand.goBack);
  });
}
