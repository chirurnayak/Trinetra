import 'package:flutter/material.dart';

class TrinetraColors {
  static const Color deepNavy = Color(0xFF0B1730);
  static const Color navySurface = Color(0xFF13264B);
  static const Color teal = Color(0xFF12B8A6);
  static const Color tealDark = Color(0xFF0D7D72);
  static const Color white = Color(0xFFFFFFFF);
  static const Color background = Color(0xFFF5F8FC);
  static const Color softBlue = Color(0xFFEAF3FA);
  static const Color border = Color(0xFFD4E4F4);
  static const Color danger = Color(0xFFC62828);
  static const Color dangerBg = Color(0xFFFFEBEE);
}

ThemeData buildTrinetraTheme() {
  return ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: TrinetraColors.background,
    colorScheme: ColorScheme.fromSeed(
      seedColor: TrinetraColors.teal,
      primary: TrinetraColors.deepNavy,
      secondary: TrinetraColors.teal,
      surface: TrinetraColors.white,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: TrinetraColors.deepNavy,
      foregroundColor: TrinetraColors.white,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w800,
        color: TrinetraColors.white,
      ),
    ),
    cardTheme: CardThemeData(
      color: TrinetraColors.white,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: TrinetraColors.border),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: TrinetraColors.deepNavy,
        foregroundColor: TrinetraColors.white,
        minimumSize: const Size(double.infinity, 56),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    textTheme: const TextTheme(
      headlineSmall: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w800,
        color: TrinetraColors.deepNavy,
      ),
      titleMedium: TextStyle(
        fontSize: 17,
        fontWeight: FontWeight.w700,
        color: TrinetraColors.deepNavy,
      ),
      bodyLarge: TextStyle(
        fontSize: 16,
        color: TrinetraColors.deepNavy,
      ),
      bodyMedium: TextStyle(
        fontSize: 14,
        color: Color(0xFF1E3A6E),
      ),
    ),
  );
}
