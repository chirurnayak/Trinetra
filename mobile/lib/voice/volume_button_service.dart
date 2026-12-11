import 'dart:async';
import 'package:flutter/services.dart';

enum VolumeButtonAction {
  volumeUpShort,
  volumeDownShort,
  volumeUpLong,
  volumeDownLong,
}

class VolumeButtonService {
  static const MethodChannel _method =
      MethodChannel('com.trinetra.trinetra_mobile/volume_control');
  static const EventChannel _events =
      EventChannel('com.trinetra.trinetra_mobile/volume_events');

  StreamSubscription<dynamic>? _sub;
  bool _enabled = true;

  bool get enabled => _enabled;

  Future<void> setEnabled(bool value) async {
    _enabled = value;
    try {
      await _method.invokeMethod('setEnabled', {'enabled': value});
    } catch (_) {
      // Ignore on unsupported platforms
    }
  }

  void listen(void Function(VolumeButtonAction action) onAction) {
    _sub?.cancel();
    _sub = _events.receiveBroadcastStream().listen((event) {
      switch (event) {
        case 'volume_up_short':
          onAction(VolumeButtonAction.volumeUpShort);
          break;
        case 'volume_down_short':
          onAction(VolumeButtonAction.volumeDownShort);
          break;
        case 'volume_up_long':
          onAction(VolumeButtonAction.volumeUpLong);
          break;
        case 'volume_down_long':
          onAction(VolumeButtonAction.volumeDownLong);
          break;
      }
    }, onError: (_) {});
  }

  void dispose() {
    _sub?.cancel();
    _sub = null;
  }
}
