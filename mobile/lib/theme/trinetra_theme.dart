import 'package:flutter/material.dart';

class TrinetraColors {
  static const Color deepNavy = Color(0xFF0B1730);
  static const Color navySurface = Color(0xFF13264B);
  static const Color teal = Color(0xFF00E5FF);
  static const Color tealDark = Color(0xFF0D7D72);
  static const Color white = Color(0xFFFFFFFF);
  static const Color background = Color(0xFF000000);
  static const Color softBlue = Color(0xFF121A2B);
  static const Color border = Color(0xFF2D3B55);
  static const Color danger = Color(0xFFFF3B30);
  static const Color dangerBg = Color(0xFF3A0D0D);
  static const Color highContrastBg = Color(0xFF000000);
  static const Color highContrastSurface = Color(0xFF111827);
  static const Color highContrastAccent = Color(0xFF00E5FF);
  static const Color highContrastWarn = Color(0xFFFFD600);
}

ThemeData buildTrinetraTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: TrinetraColors.highContrastBg,
    colorScheme: const ColorScheme.dark(
      primary: TrinetraColors.highContrastAccent,
      secondary: TrinetraColors.highContrastAccent,
      surface: TrinetraColors.highContrastSurface,
      error: TrinetraColors.danger,
      onPrimary: Color(0xFF000000),
      onSurface: TrinetraColors.white,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: TrinetraColors.highContrastBg,
      foregroundColor: TrinetraColors.white,
      elevation: 0,
      centerTitle: true,
      titleTextStyle: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w800,
        color: TrinetraColors.white,
        letterSpacing: 0.5,
      ),
    ),
    cardTheme: CardThemeData(
      color: TrinetraColors.highContrastSurface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: TrinetraColors.border, width: 1.5),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: TrinetraColors.highContrastAccent,
        foregroundColor: const Color(0xFF000000),
        minimumSize: const Size(double.infinity, 64),
        textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),
    ),
    textTheme: const TextTheme(
      headlineSmall: TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w800,
        color: TrinetraColors.white,
      ),
      titleMedium: TextStyle(
        fontSize: 18,
        fontWeight: FontWeight.w700,
        color: TrinetraColors.white,
      ),
      bodyLarge: TextStyle(
        fontSize: 18,
        color: TrinetraColors.white,
      ),
      bodyMedium: TextStyle(
        fontSize: 16,
        color: Color(0xFFE2E8F0),
      ),
    ),
  );
}
