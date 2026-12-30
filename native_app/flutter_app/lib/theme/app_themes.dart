import 'package:flutter/material.dart';
import '../models/notebook_models.dart';

class EulerThemePalette {
  final ThemeId id;
  final Color background;
  final Color surface;
  final Color surfaceElevated;
  final Color border;
  final Color textPrimary;
  final Color textMuted;
  final Color accent;
  final Color paperDefaultBg;
  final Color paperDefaultGrid;

  const EulerThemePalette({
    required this.id,
    required this.background,
    required this.surface,
    required this.surfaceElevated,
    required this.border,
    required this.textPrimary,
    required this.textMuted,
    required this.accent,
    required this.paperDefaultBg,
    required this.paperDefaultGrid,
  });

  ThemeData toMaterialTheme() {
    final brightness = id.isDark ? Brightness.dark : Brightness.light;
    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: background,
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: accent,
        onPrimary: Colors.white,
        secondary: accent,
        onSecondary: Colors.white,
        error: const Color(0xFFDC2626),
        onError: Colors.white,
        surface: surface,
        onSurface: textPrimary,
      ),
      cardTheme: CardThemeData(
        color: surfaceElevated,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: border),
        ),
      ),
      dividerColor: border,
    );
  }
}

const Map<ThemeId, EulerThemePalette> eulerPalettes = {
  ThemeId.dayPaper: EulerThemePalette(
    id: ThemeId.dayPaper,
    background: Color(0xFFF3F4F6),
    surface: Color(0xFFFFFFFF),
    surfaceElevated: Color(0xFFFAFAFC),
    border: Color(0xFFE2E8F0),
    textPrimary: Color(0xFF0F172A),
    textMuted: Color(0xFF64748B),
    accent: Color(0xFF4338CA),
    paperDefaultBg: Color(0xFFFFFFFF),
    paperDefaultGrid: Color(0xFFCBD5E1),
  ),
  ThemeId.daySepia: EulerThemePalette(
    id: ThemeId.daySepia,
    background: Color(0xFFF4EFE6),
    surface: Color(0xFFFBF7EE),
    surfaceElevated: Color(0xFFFFFFFF),
    border: Color(0xFFE2D7C5),
    textPrimary: Color(0xFF2C2318),
    textMuted: Color(0xFF786851),
    accent: Color(0xFFB45309),
    paperDefaultBg: Color(0xFFFCF8EE),
    paperDefaultGrid: Color(0xFFD9CBB3),
  ),
  ThemeId.daySage: EulerThemePalette(
    id: ThemeId.daySage,
    background: Color(0xFFEDF3F0),
    surface: Color(0xFFF7FAF8),
    surfaceElevated: Color(0xFFFFFFFF),
    border: Color(0xFFD0DDD6),
    textPrimary: Color(0xFF132A22),
    textMuted: Color(0xFF527065),
    accent: Color(0xFF0F766E),
    paperDefaultBg: Color(0xFFF9FCFA),
    paperDefaultGrid: Color(0xFFC0D3C9),
  ),
  ThemeId.nightMidnight: EulerThemePalette(
    id: ThemeId.nightMidnight,
    background: Color(0xFF0B1120),
    surface: Color(0xFF111827),
    surfaceElevated: Color(0xFF1E293B),
    border: Color(0xFF334155),
    textPrimary: Color(0xFFF1F5F9),
    textMuted: Color(0xFF94A3B8),
    accent: Color(0xFF6366F1),
    paperDefaultBg: Color(0xFF0F172A),
    paperDefaultGrid: Color(0xFF334155),
  ),
  ThemeId.nightNord: EulerThemePalette(
    id: ThemeId.nightNord,
    background: Color(0xFF242933),
    surface: Color(0xFF2E3440),
    surfaceElevated: Color(0xFF3B4252),
    border: Color(0xFF4C566A),
    textPrimary: Color(0xFFECEFF4),
    textMuted: Color(0xFFD8DEE9),
    accent: Color(0xFF88C0D0),
    paperDefaultBg: Color(0xFF2A303C),
    paperDefaultGrid: Color(0xFF4C566A),
  ),
  ThemeId.nightObsidian: EulerThemePalette(
    id: ThemeId.nightObsidian,
    background: Color(0xFF09090B),
    surface: Color(0xFF141417),
    surfaceElevated: Color(0xFF1E1E24),
    border: Color(0xFF2E2E38),
    textPrimary: Color(0xFFFAFAFA),
    textMuted: Color(0xFFA1A1AA),
    accent: Color(0xFF38BDF8),
    paperDefaultBg: Color(0xFF111114),
    paperDefaultGrid: Color(0xFF2D2D36),
  ),
};

EulerThemePalette resolvePalette(ThemeId themeId, Brightness systemBrightness) {
  if (themeId == ThemeId.system) {
    return systemBrightness == Brightness.dark
        ? eulerPalettes[ThemeId.nightMidnight]!
        : eulerPalettes[ThemeId.dayPaper]!;
  }
  return eulerPalettes[themeId] ?? eulerPalettes[ThemeId.dayPaper]!;
}

/// Computer Modern serif styling for the "EulerPad" brand wordmark.
TextStyle computerModernBrandStyle({
  required Color color,
  double fontSize = 24,
}) {
  return TextStyle(
    fontFamily: 'CMU Serif',
    fontFamilyFallback: const ['Latin Modern Roman', 'Georgia', 'Times New Roman', 'serif'],
    fontSize: fontSize,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.4,
    color: color,
  );
}

const List<String> kCanvasFontFamilies = [
  'CMU Serif',
  'Sans Serif',
  'Technical Mono',
  'Academic Times',
  'Handwriting Script',
];

TextStyle resolveCanvasTextStyle({
  required String fontFamily,
  required double fontSize,
  required Color color,
  double height = 1.35,
}) {
  final clampedSize = fontSize.clamp(8.0, 96.0);
  switch (fontFamily) {
    case 'Sans Serif':
      return TextStyle(
        fontFamily: 'Inter',
        fontFamilyFallback: const ['Segoe UI', 'Roboto', 'Noto Sans', 'sans-serif'],
        fontSize: clampedSize,
        color: color,
        height: height,
      );
    case 'Technical Mono':
      return TextStyle(
        fontFamily: 'JetBrains Mono',
        fontFamilyFallback: const ['Consolas', 'DejaVu Sans Mono', 'monospace'],
        fontSize: clampedSize,
        color: color,
        height: height,
      );
    case 'Academic Times':
      return TextStyle(
        fontFamily: 'Times New Roman',
        fontFamilyFallback: const ['Liberation Serif', 'DejaVu Serif', 'serif'],
        fontSize: clampedSize,
        color: color,
        height: height,
      );
    case 'Handwriting Script':
      return TextStyle(
        fontFamily: 'Segoe Script',
        fontFamilyFallback: const ['URW Chancery L', 'Z01', 'Georgia', 'cursive'],
        fontStyle: FontStyle.italic,
        fontSize: clampedSize,
        color: color,
        height: height,
      );
    case 'CMU Serif':
    default:
      return TextStyle(
        fontFamily: 'CMU Serif',
        fontFamilyFallback: const ['Latin Modern Roman', 'Georgia', 'Times New Roman', 'serif'],
        fontSize: clampedSize,
        color: color,
        height: height,
      );
  }
}
