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
    if (RegExp(r'\b(repeat|read again|say that again|pardon)\b').hasMatch(text)) {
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
    if (RegExp(r'\b(stop scanning|stop listening|stop obstacle detection|stop object detection|stop navigation)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.stop);
    }
    if (RegExp(r'^(stop|cancel|never mind)$').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.cancel);
    }
    if (RegExp(r'\b(help|what can i say|commands)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(meta: GlobalMetaCommand.help);
    }

    // Global feature switching (works from any screen)
    if (RegExp(r'\b(surroundings|what is happening around me|describe my surroundings|show my surroundings)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.surroundings,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(object detection|detect objects?|identify objects?)\b').hasMatch(text)) {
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
    if (RegExp(r'\b(read (?:the )?text|read (?:the |that )?(?:board|signboard|document|notice|menu|book)|read what|ocr|signboard|read this)\b')
        .hasMatch(text)) {
      return const ParsedGlobalCommand(
        route: TrinetraRoute.ocr,
        autoStartLiveVision: true,
      );
    }
    if (RegExp(r'\b(healthcare|medicine|prescription|reminder|hospital|clinic)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.healthcare);
    }
    if (RegExp(r'\b(navigate|navigation|directions|bus station|railway station)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.navigation);
    }
    if (RegExp(r'\b(profile|my account|settings|volume button)\b').hasMatch(text)) {
      return const ParsedGlobalCommand(route: TrinetraRoute.profile);
    }

    return const ParsedGlobalCommand();
  }
}
