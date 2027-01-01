import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui';

enum ThemeId {
  dayPaper('day-paper', 'Crisp Daylight', false),
  daySepia('day-sepia', 'Warm Parchment', false),
  daySage('day-sage', 'Sage Botanical', false),
  nightMidnight('night-midnight', 'Midnight Slate', true),
  nightNord('night-nord', 'Arctic Nord', true),
  nightObsidian('night-obsidian', 'Obsidian Chalk', true),
  system('system', 'System Auto', false);

  const ThemeId(this.wire, this.label, this.isDark);
  final String wire;
  final String label;
  final bool isDark;

  static ThemeId fromWire(String? wire) {
    return ThemeId.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => ThemeId.dayPaper,
    );
  }
}

enum MeasurementUnit {
  px('px', 1.0),
  mm('mm', 96.0 / 25.4),
  cm('cm', 96.0 / 2.54),
  pt('pt', 96.0 / 72.0);

  const MeasurementUnit(this.wire, this.pxPerUnit);
  final String wire;
  final double pxPerUnit;

  static MeasurementUnit fromWire(String? wire) {
    return MeasurementUnit.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => MeasurementUnit.px,
    );
  }

  double fromPx(double px) => px / pxPerUnit;
  double toPx(double value) => value * pxPerUnit;

  String formatPx(double px, {int decimals = 1}) {
    final v = fromPx(px);
    if (this == MeasurementUnit.px) return '${v.round()} px';
    return '${v.toStringAsFixed(decimals)} $wire';
  }
}

enum DeviceInputMode {
  pc('pc'),
  tablet('tablet');

  const DeviceInputMode(this.wire);
  final String wire;

  static DeviceInputMode fromWire(String? wire) {
    return wire == 'tablet' ? DeviceInputMode.tablet : DeviceInputMode.pc;
  }
}

enum PressureCurvePreset {
  linear('linear', 'Linear'),
  soft('soft', 'Soft'),
  firm('firm', 'Firm'),
  sCurve('s-curve', 'S-Curve');

  const PressureCurvePreset(this.wire, this.label);
  final String wire;
  final String label;

  static PressureCurvePreset fromWire(String? wire) {
    return PressureCurvePreset.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => PressureCurvePreset.linear,
    );
  }
}

enum PenToolType {
  ballpoint('ballpoint', 'Ballpoint'),
  fountain('fountain', 'Fountain'),
  pencil('pencil', 'Pencil'),
  marker('marker', 'Marker'),
  highlighter('highlighter', 'Highlighter');

  const PenToolType(this.wire, this.label);
  final String wire;
  final String label;

  static PenToolType fromWire(String? wire) {
    return PenToolType.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => PenToolType.fountain,
    );
  }
}

enum LineStyle {
  solid('solid', 'Solid'),
  dashed('dashed', 'Dashed'),
  dotted('dotted', 'Dotted'),
  dashDot('dash-dot', 'Dash-Dot');

  const LineStyle(this.wire, this.label);
  final String wire;
  final String label;

  static LineStyle fromWire(String? wire) {
    return LineStyle.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => LineStyle.solid,
    );
  }
}

enum ShapeKind {
  rectangle('rectangle', 'Rectangle'),
  circle('circle', 'Circle'),
  ellipse('ellipse', 'Ellipse'),
  triangle('triangle', 'Triangle'),
  line('line', 'Line'),
  arrow('arrow', 'Vector Arrow'),
  axes('axes', 'Cartesian Axes');

  const ShapeKind(this.wire, this.label);
  final String wire;
  final String label;

  static ShapeKind fromWire(String? wire) {
    return ShapeKind.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => ShapeKind.rectangle,
    );
  }
}

enum ActiveTool {
  pen,
  eraser,
  lasso,
  text,
  latex,
  plot,
  shape,
  bspline,
  beamerBlock,
  ruler,
  pan,
}

class BeamerThemePreset {
  final String id;
  final String label;
  final Color primary;
  final Color secondary;
  final Color accent;
  final Color slideBg;

  const BeamerThemePreset({
    required this.id,
    required this.label,
    required this.primary,
    required this.secondary,
    required this.accent,
    required this.slideBg,
  });
}

const List<BeamerThemePreset> kBeamerThemes = [
  BeamerThemePreset(
    id: 'madrid',
    label: 'Madrid Navy',
    primary: Color(0xFF1E3A8A),
    secondary: Color(0xFF1D4ED8),
    accent: Color(0xFF2563EB),
    slideBg: Color(0xFFFFFFFF),
  ),
  BeamerThemePreset(
    id: 'berkeley',
    label: 'Berkeley Gold',
    primary: Color(0xFF0F294A),
    secondary: Color(0xFF1E3A5F),
    accent: Color(0xFFD97706),
    slideBg: Color(0xFFFCFDFD),
  ),
  BeamerThemePreset(
    id: 'metropolis',
    label: 'Metropolis Slate',
    primary: Color(0xFF23373B),
    secondary: Color(0xFF1A2B2E),
    accent: Color(0xFFEB811B),
    slideBg: Color(0xFFFAFAFA),
  ),
  BeamerThemePreset(
    id: 'cambridge',
    label: 'Cambridge Crimson',
    primary: Color(0xFF7F1D1D),
    secondary: Color(0xFF991B1B),
    accent: Color(0xFFB91C1C),
    slideBg: Color(0xFFFFFDFB),
  ),
  BeamerThemePreset(
    id: 'emerald',
    label: 'Academic Emerald',
    primary: Color(0xFF065F46),
    secondary: Color(0xFF047857),
    accent: Color(0xFF0D9488),
    slideBg: Color(0xFFF8FCFA),
  ),
];

BeamerThemePreset resolveBeamerTheme(String id) {
  return kBeamerThemes.firstWhere(
    (t) => t.id == id,
    orElse: () => kBeamerThemes.first,
  );
}

enum BeamerBlockKind {
  theorem('theorem', 'Theorem / Block', Color(0xFF1D4ED8)),
  alert('alert', 'Alert Highlight', Color(0xFFDC2626)),
  example('example', 'Example Block', Color(0xFF059669)),
  note('note', 'Key Remark', Color(0xFFD97706));

  const BeamerBlockKind(this.wire, this.label, this.defaultColor);
  final String wire;
  final String label;
  final Color defaultColor;

  static BeamerBlockKind fromWire(String? wire) {
    return BeamerBlockKind.values.firstWhere(
      (e) => e.wire == wire,
      orElse: () => BeamerBlockKind.theorem,
    );
  }
}

class PaperSizePreset {
  final String id;
  final String label;
  final double width;
  final double height;

  const PaperSizePreset(this.id, this.label, this.width, this.height);
}

const List<PaperSizePreset> kPaperSizePresets = [
  PaperSizePreset('a4', 'A4 (210×297 mm)', 794.0, 1123.0),
  PaperSizePreset('a3', 'A3 (297×420 mm)', 1123.0, 1587.0),
  PaperSizePreset('a5', 'A5 (148×210 mm)', 559.0, 794.0),
  PaperSizePreset('letter', 'US Letter (8.5×11 in)', 816.0, 1056.0),
  PaperSizePreset('legal', 'US Legal (8.5×14 in)', 816.0, 1344.0),
  PaperSizePreset('b5', 'JIS B5 (182×257 mm)', 688.0, 971.0),
  PaperSizePreset('beamer16x9', 'Beamer 16:9 Slide (1280×720)', 1280.0, 720.0),
  PaperSizePreset('beamer16x10', 'Beamer 16:10 Slide (1280×800)', 1280.0, 800.0),
  PaperSizePreset('beamer4x3', 'Beamer 4:3 Classic (1024×768)', 1024.0, 768.0),
  PaperSizePreset('slide16x9', '16:9 Presentation', 1280.0, 720.0),
  PaperSizePreset('board', 'Wide Canvas (2400×1800)', 2400.0, 1800.0),
  PaperSizePreset('custom', 'Custom Size', 900.0, 1200.0),
];

String colorToHex(Color c) {
  final r = (c.r * 255).round().toRadixString(16).padLeft(2, '0');
  final g = (c.g * 255).round().toRadixString(16).padLeft(2, '0');
  final b = (c.b * 255).round().toRadixString(16).padLeft(2, '0');
  return '#$r$g$b';
}

Color hexToColor(String hex, {Color fallback = const Color(0xFF111827)}) {
  final clean = hex.replaceFirst('#', '').trim();
  if (clean.length == 6) {
    final val = int.tryParse('FF$clean', radix: 16);
    if (val != null) return Color(val);
  } else if (clean.length == 8) {
    final val = int.tryParse(clean, radix: 16);
    if (val != null) return Color(val);
  }
  return fallback;
}

class InkPoint {
  final double x;
  final double y;
  final double pressure;
  final double tiltX;
  final double tiltY;
  final double twist;
  final int t;

  const InkPoint({
    required this.x,
    required this.y,
    required this.pressure,
    this.tiltX = 0.0,
    this.tiltY = 0.0,
    this.twist = 0.0,
    this.t = 0,
  });

  factory InkPoint.fromJson(Map<String, dynamic> j) => InkPoint(
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        pressure: (j['pressure'] as num?)?.toDouble() ?? 0.5,
        tiltX: (j['tiltX'] as num?)?.toDouble() ?? 0.0,
        tiltY: (j['tiltY'] as num?)?.toDouble() ?? 0.0,
        twist: (j['twist'] as num?)?.toDouble() ?? 0.0,
        t: (j['t'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'x': x,
        'y': y,
        'pressure': pressure,
        'tiltX': tiltX,
        'tiltY': tiltY,
        'twist': twist,
        't': t,
      };
}

class BoundingBox {
  final double x;
  final double y;
  final double width;
  final double height;

  const BoundingBox({
    required this.x,
    required this.y,
    required this.width,
    required this.height,
  });

  factory BoundingBox.fromJson(Map<String, dynamic> j) => BoundingBox(
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
      );

  Map<String, dynamic> toJson() => {
        'x': x,
        'y': y,
        'width': width,
        'height': height,
      };

  static BoundingBox fromPoints(List<InkPoint> pts, {double padding = 4.0}) {
    if (pts.isEmpty) {
      return const BoundingBox(x: 0, y: 0, width: 0, height: 0);
    }
    var minX = double.infinity;
    var minY = double.infinity;
    var maxX = double.negativeInfinity;
    var maxY = double.negativeInfinity;
    for (final p in pts) {
      minX = math.min(minX, p.x);
      minY = math.min(minY, p.y);
      maxX = math.max(maxX, p.x);
      maxY = math.max(maxY, p.y);
    }
    return BoundingBox(
      x: minX - padding,
      y: minY - padding,
      width: math.max(1.0, maxX - minX + padding * 2),
      height: math.max(1.0, maxY - minY + padding * 2),
    );
  }
}

class InkStroke {
  final String id;
  final PenToolType tool;
  final String color;
  final double baseWidth;
  final double opacity;
  final LineStyle lineStyle;
  final List<InkPoint> points;
  final BoundingBox bbox;
  final int createdAt;

  const InkStroke({
    required this.id,
    required this.tool,
    required this.color,
    required this.baseWidth,
    required this.opacity,
    required this.lineStyle,
    required this.points,
    required this.bbox,
    required this.createdAt,
  });

  factory InkStroke.fromJson(Map<String, dynamic> j) => InkStroke(
        id: j['id'] as String,
        tool: PenToolType.fromWire(j['tool'] as String?),
        color: j['color'] as String? ?? '#111827',
        baseWidth: (j['baseWidth'] as num?)?.toDouble() ?? 2.6,
        opacity: (j['opacity'] as num?)?.toDouble() ?? 1.0,
        lineStyle: LineStyle.fromWire(j['lineStyle'] as String?),
        points: (j['points'] as List<dynamic>? ?? [])
            .map((e) => InkPoint.fromJson(e as Map<String, dynamic>))
            .toList(),
        bbox: BoundingBox.fromJson(j['bbox'] as Map<String, dynamic>),
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'tool': tool.wire,
        'color': color,
        'baseWidth': baseWidth,
        'opacity': opacity,
        'lineStyle': lineStyle.wire,
        'points': points.map((e) => e.toJson()).toList(),
        'bbox': bbox.toJson(),
        'createdAt': createdAt,
      };
}

class StylusSettings {
  final PressureCurvePreset pressureCurve;
  final double stabilization;
  final bool palmRejection;
  final bool penOnlyMode;
  final bool touchNavigation;
  final bool holdToShape;
  final String toolbarPosition;
  final MeasurementUnit unit;
  final DeviceInputMode deviceMode;
  final String barrelAction; // 'menu', 'lasso', 'eraser'
  final String defaultFontFamily;
  final double defaultFontSize;

  const StylusSettings({
    this.pressureCurve = PressureCurvePreset.linear,
    this.stabilization = 0.35,
    this.palmRejection = true,
    this.penOnlyMode = false,
    this.touchNavigation = true,
    this.holdToShape = true,
    this.toolbarPosition = 'top',
    this.unit = MeasurementUnit.px,
    this.deviceMode = DeviceInputMode.pc,
    this.barrelAction = 'menu',
    this.defaultFontFamily = 'CMU Serif',
    this.defaultFontSize = 18.0,
  });

  StylusSettings copyWith({
    PressureCurvePreset? pressureCurve,
    double? stabilization,
    bool? palmRejection,
    bool? penOnlyMode,
    bool? touchNavigation,
    bool? holdToShape,
    String? toolbarPosition,
    MeasurementUnit? unit,
    DeviceInputMode? deviceMode,
    String? barrelAction,
    String? defaultFontFamily,
    double? defaultFontSize,
  }) {
    return StylusSettings(
      pressureCurve: pressureCurve ?? this.pressureCurve,
      stabilization: stabilization ?? this.stabilization,
      palmRejection: palmRejection ?? this.palmRejection,
      penOnlyMode: penOnlyMode ?? this.penOnlyMode,
      touchNavigation: touchNavigation ?? this.touchNavigation,
      holdToShape: holdToShape ?? this.holdToShape,
      toolbarPosition: toolbarPosition ?? this.toolbarPosition,
      unit: unit ?? this.unit,
      deviceMode: deviceMode ?? this.deviceMode,
      barrelAction: barrelAction ?? this.barrelAction,
      defaultFontFamily: defaultFontFamily ?? this.defaultFontFamily,
      defaultFontSize: defaultFontSize ?? this.defaultFontSize,
    );
  }

  factory StylusSettings.fromJson(Map<String, dynamic> j) => StylusSettings(
        pressureCurve: PressureCurvePreset.fromWire(j['pressureCurve'] as String?),
        stabilization: (j['stabilization'] as num?)?.toDouble() ?? 0.35,
        palmRejection: j['palmRejection'] as bool? ?? true,
        penOnlyMode: j['penOnlyMode'] as bool? ?? false,
        touchNavigation: j['touchNavigation'] as bool? ?? true,
        holdToShape: j['holdToShape'] as bool? ?? true,
        toolbarPosition: j['toolbarPosition'] as String? ?? 'top',
        unit: MeasurementUnit.fromWire(j['unit'] as String?),
        deviceMode: DeviceInputMode.fromWire(j['deviceMode'] as String?),
        barrelAction: j['barrelAction'] as String? ?? 'menu',
        defaultFontFamily: j['defaultFontFamily'] as String? ?? 'CMU Serif',
        defaultFontSize: (j['defaultFontSize'] as num?)?.toDouble() ?? 18.0,
      );

  Map<String, dynamic> toJson() => {
        'pressureCurve': pressureCurve.wire,
        'stabilization': stabilization,
        'palmRejection': palmRejection,
        'penOnlyMode': penOnlyMode,
        'touchNavigation': touchNavigation,
        'holdToShape': holdToShape,
        'toolbarPosition': toolbarPosition,
        'unit': unit.wire,
        'deviceMode': deviceMode.wire,
        'barrelAction': barrelAction,
        'defaultFontFamily': defaultFontFamily,
        'defaultFontSize': defaultFontSize,
      };
}

class PaperConfig {
  final String templateId;
  final String sizeId;
  final String orientation;
  final double width;
  final double height;
  final String backgroundColor;
  final String gridColor;
  final double gridSpacing;
  final double gridOpacity;
  final bool showMargins;
  final String pageMode; // 'paper' | 'canvas' | 'beamer'
  final double marginLeft;
  final String beamerTheme;
  final String beamerTitle;
  final String beamerSubtitle;
  final String beamerAuthor;
  final String beamerRunningTitle;
  final bool showBeamerChrome;

  const PaperConfig({
    this.templateId = 'grid',
    this.sizeId = 'a4',
    this.orientation = 'portrait',
    this.width = 794.0,
    this.height = 1123.0,
    this.backgroundColor = '#FFFFFF',
    this.gridColor = '#CBD5E1',
    this.gridSpacing = 24.0,
    this.gridOpacity = 0.55,
    this.showMargins = true,
    this.pageMode = 'paper',
    this.marginLeft = 68.0,
    this.beamerTheme = 'madrid',
    this.beamerTitle = '',
    this.beamerSubtitle = '',
    this.beamerAuthor = '',
    this.beamerRunningTitle = '',
    this.showBeamerChrome = true,
  });

  PaperConfig copyWith({
    String? templateId,
    String? sizeId,
    String? orientation,
    double? width,
    double? height,
    String? backgroundColor,
    String? gridColor,
    double? gridSpacing,
    double? gridOpacity,
    bool? showMargins,
    String? pageMode,
    double? marginLeft,
    String? beamerTheme,
    String? beamerTitle,
    String? beamerSubtitle,
    String? beamerAuthor,
    String? beamerRunningTitle,
    bool? showBeamerChrome,
  }) {
    return PaperConfig(
      templateId: templateId ?? this.templateId,
      sizeId: sizeId ?? this.sizeId,
      orientation: orientation ?? this.orientation,
      width: width ?? this.width,
      height: height ?? this.height,
      backgroundColor: backgroundColor ?? this.backgroundColor,
      gridColor: gridColor ?? this.gridColor,
      gridSpacing: gridSpacing ?? this.gridSpacing,
      gridOpacity: gridOpacity ?? this.gridOpacity,
      showMargins: showMargins ?? this.showMargins,
      pageMode: pageMode ?? this.pageMode,
      marginLeft: marginLeft ?? this.marginLeft,
      beamerTheme: beamerTheme ?? this.beamerTheme,
      beamerTitle: beamerTitle ?? this.beamerTitle,
      beamerSubtitle: beamerSubtitle ?? this.beamerSubtitle,
      beamerAuthor: beamerAuthor ?? this.beamerAuthor,
      beamerRunningTitle: beamerRunningTitle ?? this.beamerRunningTitle,
      showBeamerChrome: showBeamerChrome ?? this.showBeamerChrome,
    );
  }

  factory PaperConfig.fromJson(Map<String, dynamic> j) => PaperConfig(
        templateId: j['templateId'] as String? ?? 'grid',
        sizeId: j['sizeId'] as String? ?? 'a4',
        orientation: j['orientation'] as String? ?? 'portrait',
        width: (j['width'] as num?)?.toDouble() ?? 794.0,
        height: (j['height'] as num?)?.toDouble() ?? 1123.0,
        backgroundColor: j['backgroundColor'] as String? ?? '#FFFFFF',
        gridColor: j['gridColor'] as String? ?? '#CBD5E1',
        gridSpacing: (j['gridSpacing'] as num?)?.toDouble() ?? 24.0,
        gridOpacity: (j['gridOpacity'] as num?)?.toDouble() ?? 0.55,
        showMargins: j['showMargins'] as bool? ?? true,
        pageMode: j['pageMode'] as String? ?? 'paper',
        marginLeft: (j['marginLeft'] as num?)?.toDouble() ?? 68.0,
        beamerTheme: j['beamerTheme'] as String? ?? 'madrid',
        beamerTitle: j['beamerTitle'] as String? ?? '',
        beamerSubtitle: j['beamerSubtitle'] as String? ?? '',
        beamerAuthor: j['beamerAuthor'] as String? ?? '',
        beamerRunningTitle: j['beamerRunningTitle'] as String? ?? '',
        showBeamerChrome: j['showBeamerChrome'] as bool? ?? true,
      );

  Map<String, dynamic> toJson() => {
        'templateId': templateId,
        'sizeId': sizeId,
        'orientation': orientation,
        'width': width,
        'height': height,
        'backgroundColor': backgroundColor,
        'gridColor': gridColor,
        'gridSpacing': gridSpacing,
        'gridOpacity': gridOpacity,
        'showMargins': showMargins,
        'pageMode': pageMode,
        'marginLeft': marginLeft,
        'beamerTheme': beamerTheme,
        'beamerTitle': beamerTitle,
        'beamerSubtitle': beamerSubtitle,
        'beamerAuthor': beamerAuthor,
        'beamerRunningTitle': beamerRunningTitle,
        'showBeamerChrome': showBeamerChrome,
      };
}

class PathNode {
  final double x;
  final double y;

  const PathNode({required this.x, required this.y});

  factory PathNode.fromJson(Map<String, dynamic> j) => PathNode(
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
      );

  Map<String, dynamic> toJson() => {'x': x, 'y': y};
}

sealed class CanvasObject {
  String get id;
  double get x;
  double get y;
  double get width;
  double get height;

  Map<String, dynamic> toJson();

  static CanvasObject fromJson(Map<String, dynamic> j) {
    switch (j['type']) {
      case 'text':
        return TextCanvasObject.fromJson(j);
      case 'latex':
        return LatexCanvasObject.fromJson(j);
      case 'plot':
        return PlotCanvasObject.fromJson(j);
      case 'shape':
        return ShapeCanvasObject.fromJson(j);
      case 'path':
        return PathCanvasObject.fromJson(j);
      case 'beamerblock':
        return BeamerBlockCanvasObject.fromJson(j);
      default:
        return TextCanvasObject.fromJson(j);
    }
  }
}

class TextCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final String text;
  final double fontSize;
  final String fontFamily;
  final String color;

  TextCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.text,
    this.fontSize = 18.0,
    this.fontFamily = 'CMU Serif',
    this.color = '#111827',
  });

  TextCanvasObject copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    String? text,
    double? fontSize,
    String? fontFamily,
    String? color,
  }) {
    return TextCanvasObject(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      text: text ?? this.text,
      fontSize: fontSize ?? this.fontSize,
      fontFamily: fontFamily ?? this.fontFamily,
      color: color ?? this.color,
    );
  }

  factory TextCanvasObject.fromJson(Map<String, dynamic> j) => TextCanvasObject(
        id: j['id'] as String,
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
        text: j['text'] as String? ?? '',
        fontSize: (j['fontSize'] as num?)?.toDouble() ?? 18.0,
        fontFamily: j['fontFamily'] as String? ?? 'CMU Serif',
        color: j['color'] as String? ?? '#111827',
      );

  @override
  Map<String, dynamic> toJson() => {
        'type': 'text',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'text': text,
        'fontSize': fontSize,
        'fontFamily': fontFamily,
        'color': color,
      };
}

class LatexCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final String latex;
  final double fontSize;
  final String fontFamily;
  final String color;

  LatexCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.latex,
    this.fontSize = 20.0,
    this.fontFamily = 'CMU Serif',
    this.color = '#1E293B',
  });

  LatexCanvasObject copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    String? latex,
    double? fontSize,
    String? fontFamily,
    String? color,
  }) {
    return LatexCanvasObject(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      latex: latex ?? this.latex,
      fontSize: fontSize ?? this.fontSize,
      fontFamily: fontFamily ?? this.fontFamily,
      color: color ?? this.color,
    );
  }

  factory LatexCanvasObject.fromJson(Map<String, dynamic> j) => LatexCanvasObject(
        id: j['id'] as String,
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
        latex: j['latex'] as String? ?? r'e^{i\pi} + 1 = 0',
        fontSize: (j['fontSize'] as num?)?.toDouble() ?? 20.0,
        fontFamily: j['fontFamily'] as String? ?? 'CMU Serif',
        color: j['color'] as String? ?? '#1E293B',
      );

  @override
  Map<String, dynamic> toJson() => {
        'type': 'latex',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'latex': latex,
        'fontSize': fontSize,
        'fontFamily': fontFamily,
        'color': color,
      };
}

class PlotCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final String title;
  final String expression;
  final String plotMode;
  final double xMin;
  final double xMax;
  final double yMin;
  final double yMax;
  final String color;

  PlotCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.title,
    required this.expression,
    this.plotMode = 'cartesian',
    this.xMin = -6.28,
    this.xMax = 6.28,
    this.yMin = -2.5,
    this.yMax = 2.5,
    this.color = '#4338CA',
  });

  factory PlotCanvasObject.fromJson(Map<String, dynamic> j) => PlotCanvasObject(
        id: j['id'] as String,
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
        title: j['title'] as String? ?? 'Function Plot',
        expression: j['expression'] as String? ?? 'sin(x)',
        plotMode: j['plotMode'] as String? ?? 'cartesian',
        xMin: (j['xMin'] as num?)?.toDouble() ?? -6.28,
        xMax: (j['xMax'] as num?)?.toDouble() ?? 6.28,
        yMin: (j['yMin'] as num?)?.toDouble() ?? -2.5,
        yMax: (j['yMax'] as num?)?.toDouble() ?? 2.5,
        color: j['color'] as String? ?? '#4338CA',
      );

  @override
  Map<String, dynamic> toJson() => {
        'type': 'plot',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'title': title,
        'expression': expression,
        'plotMode': plotMode,
        'xMin': xMin,
        'xMax': xMax,
        'yMin': yMin,
        'yMax': yMax,
        'color': color,
      };
}

class ShapeCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final ShapeKind shapeKind;
  final String strokeColor;
  final double strokeWidth;
  final LineStyle lineStyle;
  final String? fillColor;
  final double startX;
  final double startY;
  final double endX;
  final double endY;

  ShapeCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.shapeKind,
    this.strokeColor = '#1E293B',
    this.strokeWidth = 2.0,
    this.lineStyle = LineStyle.solid,
    this.fillColor,
    this.startX = 0.0,
    this.startY = 0.0,
    this.endX = 1.0,
    this.endY = 1.0,
  });

  ShapeCanvasObject copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    ShapeKind? shapeKind,
    String? strokeColor,
    double? strokeWidth,
    LineStyle? lineStyle,
    String? fillColor,
    bool clearFillColor = false,
    double? startX,
    double? startY,
    double? endX,
    double? endY,
  }) {
    return ShapeCanvasObject(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      shapeKind: shapeKind ?? this.shapeKind,
      strokeColor: strokeColor ?? this.strokeColor,
      strokeWidth: strokeWidth ?? this.strokeWidth,
      lineStyle: lineStyle ?? this.lineStyle,
      fillColor: clearFillColor ? null : (fillColor ?? this.fillColor),
      startX: startX ?? this.startX,
      startY: startY ?? this.startY,
      endX: endX ?? this.endX,
      endY: endY ?? this.endY,
    );
  }

  factory ShapeCanvasObject.fromJson(Map<String, dynamic> j) => ShapeCanvasObject(
        id: j['id'] as String,
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
        shapeKind: ShapeKind.fromWire(j['shapeKind'] as String?),
        strokeColor: j['strokeColor'] as String? ?? '#1E293B',
        strokeWidth: (j['strokeWidth'] as num?)?.toDouble() ?? 2.0,
        lineStyle: LineStyle.fromWire(j['lineStyle'] as String?),
        fillColor: j['fillColor'] as String?,
        startX: (j['startX'] as num?)?.toDouble() ?? 0.0,
        startY: (j['startY'] as num?)?.toDouble() ?? 0.0,
        endX: (j['endX'] as num?)?.toDouble() ?? 1.0,
        endY: (j['endY'] as num?)?.toDouble() ?? 1.0,
      );

  @override
  Map<String, dynamic> toJson() => {
        'type': 'shape',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'shapeKind': shapeKind.wire,
        'strokeColor': strokeColor,
        'strokeWidth': strokeWidth,
        'lineStyle': lineStyle.wire,
        'fillColor': fillColor,
        'startX': startX,
        'startY': startY,
        'endX': endX,
        'endY': endY,
      };
}

class PathCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final List<PathNode> points;
  final bool closed;
  final bool arrowEnd;
  final LineStyle lineStyle;
  final String strokeColor;
  final double strokeWidth;
  final String? fillColor;

  PathCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.points,
    this.closed = false,
    this.arrowEnd = false,
    this.lineStyle = LineStyle.solid,
    this.strokeColor = '#1E293B',
    this.strokeWidth = 2.4,
    this.fillColor,
  });

  static PathCanvasObject fromAbsoluteNodes({
    required String id,
    required List<Offset> absNodes,
    bool closed = false,
    bool arrowEnd = false,
    LineStyle lineStyle = LineStyle.solid,
    String strokeColor = '#1E293B',
    double strokeWidth = 2.4,
    String? fillColor,
  }) {
    const pad = 16.0;
    var minX = double.infinity;
    var minY = double.infinity;
    var maxX = double.negativeInfinity;
    var maxY = double.negativeInfinity;
    for (final p in absNodes) {
      minX = math.min(minX, p.dx);
      minY = math.min(minY, p.dy);
      maxX = math.max(maxX, p.dx);
      maxY = math.max(maxY, p.dy);
    }
    final ox = minX - pad;
    final oy = minY - pad;
    final w = math.max(36.0, (maxX - minX) + pad * 2);
    final h = math.max(36.0, (maxY - minY) + pad * 2);
    return PathCanvasObject(
      id: id,
      x: ox,
      y: oy,
      width: w,
      height: h,
      points: absNodes.map((p) => PathNode(x: p.dx - ox, y: p.dy - oy)).toList(),
      closed: closed,
      arrowEnd: arrowEnd,
      lineStyle: lineStyle,
      strokeColor: strokeColor,
      strokeWidth: strokeWidth,
      fillColor: fillColor,
    );
  }

  PathCanvasObject copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    List<PathNode>? points,
    bool? closed,
    bool? arrowEnd,
    LineStyle? lineStyle,
    String? strokeColor,
    double? strokeWidth,
    String? fillColor,
    bool clearFillColor = false,
  }) {
    return PathCanvasObject(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      points: points ?? this.points,
      closed: closed ?? this.closed,
      arrowEnd: arrowEnd ?? this.arrowEnd,
      lineStyle: lineStyle ?? this.lineStyle,
      strokeColor: strokeColor ?? this.strokeColor,
      strokeWidth: strokeWidth ?? this.strokeWidth,
      fillColor: clearFillColor ? null : (fillColor ?? this.fillColor),
    );
  }

  factory PathCanvasObject.fromJson(Map<String, dynamic> j) => PathCanvasObject(
        id: j['id'] as String,
        x: (j['x'] as num).toDouble(),
        y: (j['y'] as num).toDouble(),
        width: (j['width'] as num).toDouble(),
        height: (j['height'] as num).toDouble(),
        points: (j['points'] as List<dynamic>? ?? [])
            .map((e) => PathNode.fromJson(e as Map<String, dynamic>))
            .toList(),
        closed: j['closed'] as bool? ?? false,
        arrowEnd: j['arrowEnd'] as bool? ?? false,
        lineStyle: LineStyle.fromWire(j['lineStyle'] as String?),
        strokeColor: j['strokeColor'] as String? ?? '#1E293B',
        strokeWidth: (j['strokeWidth'] as num?)?.toDouble() ?? 2.4,
        fillColor: j['fillColor'] as String?,
      );

  @override
  Map<String, dynamic> toJson() => {
        'type': 'path',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'points': points.map((e) => e.toJson()).toList(),
        'closed': closed,
        'arrowEnd': arrowEnd,
        'lineStyle': lineStyle.wire,
        'strokeColor': strokeColor,
        'strokeWidth': strokeWidth,
        'fillColor': fillColor,
      };
}

class BeamerBlockCanvasObject extends CanvasObject {
  @override
  final String id;
  @override
  final double x;
  @override
  final double y;
  @override
  final double width;
  @override
  final double height;
  final BeamerBlockKind blockKind;
  final String title;
  final String body;
  final String latex;
  final double fontSize;
  final String fontFamily;
  final String accentColor;

  BeamerBlockCanvasObject({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    this.blockKind = BeamerBlockKind.theorem,
    required this.title,
    required this.body,
    this.latex = '',
    this.fontSize = 16.0,
    this.fontFamily = 'Sans Serif',
    this.accentColor = '#1D4ED8',
  });

  BeamerBlockCanvasObject copyWith({
    double? x,
    double? y,
    double? width,
    double? height,
    BeamerBlockKind? blockKind,
    String? title,
    String? body,
    String? latex,
    double? fontSize,
    String? fontFamily,
    String? accentColor,
  }) {
    return BeamerBlockCanvasObject(
      id: id,
      x: x ?? this.x,
      y: y ?? this.y,
      width: width ?? this.width,
      height: height ?? this.height,
      blockKind: blockKind ?? this.blockKind,
      title: title ?? this.title,
      body: body ?? this.body,
      latex: latex ?? this.latex,
      fontSize: fontSize ?? this.fontSize,
      fontFamily: fontFamily ?? this.fontFamily,
      accentColor: accentColor ?? this.accentColor,
    );
  }

  factory BeamerBlockCanvasObject.fromJson(Map<String, dynamic> j) {
    final kind = BeamerBlockKind.fromWire(j['blockKind'] as String?);
    return BeamerBlockCanvasObject(
      id: j['id'] as String,
      x: (j['x'] as num).toDouble(),
      y: (j['y'] as num).toDouble(),
      width: (j['width'] as num).toDouble(),
      height: (j['height'] as num).toDouble(),
      blockKind: kind,
      title: j['title'] as String? ?? 'Theorem',
      body: j['body'] as String? ?? '',
      latex: j['latex'] as String? ?? '',
      fontSize: (j['fontSize'] as num?)?.toDouble() ?? 16.0,
      fontFamily: j['fontFamily'] as String? ?? 'Sans Serif',
      accentColor: (j['accentColor'] as String?)?.isNotEmpty == true
          ? j['accentColor'] as String
          : colorToHex(kind.defaultColor),
    );
  }

  @override
  Map<String, dynamic> toJson() => {
        'type': 'beamerblock',
        'id': id,
        'x': x,
        'y': y,
        'width': width,
        'height': height,
        'blockKind': blockKind.wire,
        'title': title,
        'body': body,
        'latex': latex,
        'fontSize': fontSize,
        'fontFamily': fontFamily,
        'accentColor': accentColor,
      };
}

class NotebookPage {
  final String id;
  final int index;
  final PaperConfig paperConfig;
  final List<InkStroke> strokes;
  final List<CanvasObject> objects;

  const NotebookPage({
    required this.id,
    required this.index,
    required this.paperConfig,
    required this.strokes,
    required this.objects,
  });

  NotebookPage copyWith({
    int? index,
    PaperConfig? paperConfig,
    List<InkStroke>? strokes,
    List<CanvasObject>? objects,
  }) {
    return NotebookPage(
      id: id,
      index: index ?? this.index,
      paperConfig: paperConfig ?? this.paperConfig,
      strokes: strokes ?? this.strokes,
      objects: objects ?? this.objects,
    );
  }

  factory NotebookPage.fromJson(Map<String, dynamic> j) => NotebookPage(
        id: j['id'] as String,
        index: (j['index'] as num?)?.toInt() ?? 0,
        paperConfig: PaperConfig.fromJson(j['paperConfig'] as Map<String, dynamic>),
        strokes: (j['strokes'] as List<dynamic>? ?? [])
            .map((e) => InkStroke.fromJson(e as Map<String, dynamic>))
            .toList(),
        objects: (j['objects'] as List<dynamic>? ?? [])
            .map((e) => CanvasObject.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'index': index,
        'paperConfig': paperConfig.toJson(),
        'strokes': strokes.map((e) => e.toJson()).toList(),
        'objects': objects.map((e) => e.toJson()).toList(),
      };
}

class NotebookDocument {
  final String id;
  final String? folderId;
  final String title;
  final List<String> tags;
  final bool favorite;
  final String mode;
  final PaperConfig paperConfig;
  final List<NotebookPage> pages;
  final int createdAt;
  final int updatedAt;

  const NotebookDocument({
    required this.id,
    this.folderId,
    required this.title,
    this.tags = const [],
    this.favorite = false,
    this.mode = 'notebook',
    this.paperConfig = const PaperConfig(),
    required this.pages,
    required this.createdAt,
    required this.updatedAt,
  });

  NotebookDocument copyWith({
    String? folderId,
    String? title,
    List<String>? tags,
    bool? favorite,
    String? mode,
    PaperConfig? paperConfig,
    List<NotebookPage>? pages,
    int? updatedAt,
  }) {
    return NotebookDocument(
      id: id,
      folderId: folderId ?? this.folderId,
      title: title ?? this.title,
      tags: tags ?? this.tags,
      favorite: favorite ?? this.favorite,
      mode: mode ?? this.mode,
      paperConfig: paperConfig ?? this.paperConfig,
      pages: pages ?? this.pages,
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  factory NotebookDocument.fromJson(Map<String, dynamic> j) => NotebookDocument(
        id: j['id'] as String,
        folderId: j['folderId'] as String?,
        title: j['title'] as String? ?? 'Untitled Notebook',
        tags: (j['tags'] as List<dynamic>? ?? []).cast<String>(),
        favorite: j['favorite'] as bool? ?? false,
        mode: j['mode'] as String? ?? 'notebook',
        paperConfig: PaperConfig.fromJson(
          (j['paperConfig'] as Map<String, dynamic>?) ?? const PaperConfig().toJson(),
        ),
        pages: (j['pages'] as List<dynamic>? ?? [])
            .map((e) => NotebookPage.fromJson(e as Map<String, dynamic>))
            .toList(),
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        updatedAt: (j['updatedAt'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'folderId': folderId,
        'title': title,
        'tags': tags,
        'favorite': favorite,
        'mode': mode,
        'paperConfig': paperConfig.toJson(),
        'pages': pages.map((e) => e.toJson()).toList(),
        'createdAt': createdAt,
        'updatedAt': updatedAt,
      };

  String toPrettyJson() => const JsonEncoder.withIndent('  ').convert(toJson());
}

class HwrStatus {
  final String modelsDir;
  final bool paddleOcrReady;
  final bool trocrInt8Ready;
  final bool rapidLatexReady;
  final String activeBackend;
  final int estimatedSizeMb;

  const HwrStatus({
    required this.modelsDir,
    required this.paddleOcrReady,
    required this.trocrInt8Ready,
    required this.rapidLatexReady,
    required this.activeBackend,
    required this.estimatedSizeMb,
  });

  factory HwrStatus.fromJson(Map<String, dynamic> j) => HwrStatus(
        modelsDir: j['modelsDir'] as String? ?? '',
        paddleOcrReady: j['paddleOcrReady'] as bool? ?? false,
        trocrInt8Ready: j['trocrInt8Ready'] as bool? ?? false,
        rapidLatexReady: j['rapidLatexReady'] as bool? ?? false,
        activeBackend: j['activeBackend'] as String? ?? 'Rust Geometric Fallback',
        estimatedSizeMb: (j['estimatedSizeMb'] as num?)?.toInt() ?? 0,
      );
}

class RecognitionResult {
  final String text;
  final String backend;
  final double confidence;
  final int glyphCount;
  final int lineCount;

  const RecognitionResult({
    required this.text,
    required this.backend,
    required this.confidence,
    required this.glyphCount,
    required this.lineCount,
  });

  factory RecognitionResult.fromJson(Map<String, dynamic> j) => RecognitionResult(
        text: j['text'] as String? ?? '',
        backend: j['backend'] as String? ?? 'offline',
        confidence: (j['confidence'] as num?)?.toDouble() ?? 0.0,
        glyphCount: (j['glyphCount'] as num?)?.toInt() ?? 0,
        lineCount: (j['lineCount'] as num?)?.toInt() ?? 1,
      );
}
