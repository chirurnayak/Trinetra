enum TrinetraRoute {
  dashboard,
  objectDetection,
  obstacleDetection,
  surroundings,
  ocr,
  healthcare,
  navigation,
  emergency,
  profile,
}

enum GlobalMetaCommand {
  none,
  stop,
  cancel,
  repeat,
  readAgain,
  help,
  goBack,
  returnHome,
  startListening,
  stopListening,
  takePhoto,
  pauseScanning,
  resumeScanning,
  describeLatestVision,
  checkLowerView,
  whereAmI,
}

class ParsedGlobalCommand {
  final TrinetraRoute? route;
  final GlobalMetaCommand meta;
  final bool autoStartLiveVision;

  const ParsedGlobalCommand({
    this.route,
    this.meta = GlobalMetaCommand.none,
    this.autoStartLiveVision = false,
  });
}

class GlobalCommandRouter {
  static ParsedGlobalCommand parse(String raw) {
    final text = raw.trim().toLowerCase();
    if (text.isEmpty) return const ParsedGlobalCommand();

    // Emergency always takes top priority
    if (RegExp(r'\b(emergency|sos|help me|danger|urgent)\b').hasMatch(text) &&
        !text.contains('emergency contact')) {
      return const ParsedGlobalCommand(route: TrinetraRoute.emergency);
    }

    // Meta / playback commands
    if (RegExp(r'\b(read again|read it again)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.readAgain);
    }
    if (RegExp(r'\b(repeat|say that again|pardon)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.repeat);
    }
    if (RegExp(r'\b(go back|previous screen|previous feature)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.goBack);
    }
    if (RegExp(r'\b(return home|go home|dashboard|main menu|home screen)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.dashboard,
        meta: GlobalMetaCommand.returnHome,
      );
    }
    if (RegExp(r'\b(pause scanning|pause)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.pauseScanning);
    }
    if (RegExp(r'\b(resume scanning|start live scanning|resume)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.resumeScanning);
    }
    if (RegExp(r'\b(take a photo|capture this|capture photo|upload this image)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.takePhoto);
    }
    if (RegExp(r'\b(where am i)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.whereAmI);
    }
    if (RegExp(r'\b(near my feet|lower part|on the floor)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.checkLowerView);
    }
    if (RegExp(r'\b(what do you see|what(?:\x27s| is) in front of me)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.describeLatestVision);
    }
    if (RegExp(r'\b(stop reading|stop scanning|stop listening|stop obstacle detection|stop object detection|stop navigation)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.stop);
    }
    if (RegExp(r'^(stop|cancel|never mind)$').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.cancel);
    }
    if (RegExp(r'\b(help|what can you do|what can i say|commands)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.help);
    }

    // Global feature switching (works from any screen)
    if (RegExp(r'\b(surroundings|scene description|describe scene|what is happening around me|describe my surroundings|show my surroundings|what is around me|tell me what is around me)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.surroundings,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(object detection|open object detection|start detecting objects|detect(?:ing)? objects?|identify (?:objects?|things)|help me identify things|what objects are in front|what is in front of me|tell me what you can see)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.objectDetection,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(obstacle detection|obstacles?|check for obstacles)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.obstacleDetection,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(text recognition|read (?:the )?(?:text|board|signboard|document|notice|menu|book|this)|what is written here|identify (?:the )?text|can you read this|ocr|signboard|scan text)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.ocr,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(healthcare|medicine|prescription|reminder|clinic)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.healthcare);
    }
    if (RegExp(r'\b(navigate|navigation|directions|i want to navigate|i need to visit|find (?:a |an |the )?(?:hospital|medical shop|pharmacy|bus stop|bus station|railway station|atm|restaurant|petrol station|shopping mall)|nearest (?:hospital|medical shop|pharmacy|bus stop|bus station|railway station|atm|restaurant|petrol station|shopping mall)|take me to|go to)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.navigation);
    }
    if (RegExp(r'\b(profile|my account|settings|volume button)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.profile);
    }

    return const ParsedGlobalCommand();
  }
}
