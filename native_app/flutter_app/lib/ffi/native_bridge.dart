import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:io';
import 'dart:math' as math;

import 'package:ffi/ffi.dart';
import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

import '../models/notebook_models.dart';

typedef _FreeStrNative = ffi.Void Function(ffi.Pointer<Utf8>);
typedef _FreeStrDart = void Function(ffi.Pointer<Utf8>);

typedef _InitNative = ffi.Pointer<Utf8> Function(ffi.Pointer<Utf8>, ffi.Pointer<Utf8>);
typedef _InitDart = ffi.Pointer<Utf8> Function(ffi.Pointer<Utf8>, ffi.Pointer<Utf8>);

typedef _NoArgNative = ffi.Pointer<Utf8> Function();
typedef _NoArgDart = ffi.Pointer<Utf8> Function();

typedef _OneArgNative = ffi.Pointer<Utf8> Function(ffi.Pointer<Utf8>);
typedef _OneArgDart = ffi.Pointer<Utf8> Function(ffi.Pointer<Utf8>);

typedef _ConvertUnitNative = ffi.Double Function(
  ffi.Double,
  ffi.Pointer<Utf8>,
  ffi.Pointer<Utf8>,
);
typedef _ConvertUnitDart = double Function(
  double,
  ffi.Pointer<Utf8>,
  ffi.Pointer<Utf8>,
);

class NativeBridge {
  NativeBridge._internal();
  static final NativeBridge instance = NativeBridge._internal();

  ffi.DynamicLibrary? _lib;
  _FreeStrDart? _freeStr;
  _InitDart? _initCore;
  _NoArgDart? _hwrStatus;
  _NoArgDart? _listNotebooks;
  _OneArgDart? _upsertNotebook;
  _OneArgDart? _deleteNotebook;
  _NoArgDart? _loadPrefs;
  _OneArgDart? _savePrefs;
  _OneArgDart? _recognizeStrokes;
  _OneArgDart? _samplePlot;
  _ConvertUnitDart? _convertUnit;

  bool get isNativeLoaded => _lib != null;

  // Fallback in-memory/file storage only when running widget tests without compiled .so/.dll.
  final List<NotebookDocument> _fallbackNotebooks = [];
  ThemeId _fallbackTheme = ThemeId.dayPaper;
  StylusSettings _fallbackStylus = const StylusSettings();
  String _modelsDir = '';

  bool _hasOnnxModels(Directory dir) {
    if (!dir.existsSync()) return false;
    try {
      return dir.listSync().any((f) => f.path.endsWith('.onnx'));
    } catch (_) {
      return false;
    }
  }

  Directory _resolveModelsDirectory(Directory supportDir) {
    final userModelsDir = Directory('${supportDir.path}${Platform.pathSeparator}onnx_models');
    if (_hasOnnxModels(userModelsDir)) {
      return userModelsDir;
    }
    try {
      final exeDir = File(Platform.resolvedExecutable).parent;
      final bundledCandidates = <Directory>[
        Directory('${exeDir.path}${Platform.pathSeparator}onnx_models'),
        Directory('${exeDir.path}${Platform.pathSeparator}data${Platform.pathSeparator}onnx_models'),
        Directory('${exeDir.parent.path}${Platform.pathSeparator}Resources${Platform.pathSeparator}onnx_models'),
      ];
      for (final candidate in bundledCandidates) {
        if (_hasOnnxModels(candidate)) {
          return candidate;
        }
      }
    } catch (_) {}
    if (!userModelsDir.existsSync()) {
      userModelsDir.createSync(recursive: true);
    }
    return userModelsDir;
  }

  Future<HwrStatus> initialize() async {
    final supportDir = await getApplicationSupportDirectory();
    if (!supportDir.existsSync()) {
      supportDir.createSync(recursive: true);
    }
    final dbFile = File('${supportDir.path}${Platform.pathSeparator}eulerpad.sqlite3');
    final modelsDir = _resolveModelsDirectory(supportDir);
    _modelsDir = modelsDir.path;

    _tryLoadLibrary();
    if (_initCore != null) {
      final dbPtr = dbFile.path.toNativeUtf8();
      final modPtr = modelsDir.path.toNativeUtf8();
      try {
        final raw = _consumeCString(_initCore!(dbPtr, modPtr));
        final decoded = jsonDecode(raw) as Map<String, dynamic>;
        return HwrStatus.fromJson(decoded);
      } finally {
        calloc.free(dbPtr);
        calloc.free(modPtr);
      }
    }
    return getHwrStatus();
  }

  void _tryLoadLibrary() {
    if (_lib != null) return;
    final candidates = <String>[
      if (Platform.isLinux || Platform.isAndroid) ...[
        'libeulerpad_core.so',
        '${File(Platform.resolvedExecutable).parent.path}/lib/libeulerpad_core.so',
        '${File(Platform.resolvedExecutable).parent.path}/libeulerpad_core.so',
      ] else if (Platform.isWindows) ...[
        'eulerpad_core.dll',
        '${File(Platform.resolvedExecutable).parent.path}\\eulerpad_core.dll',
      ] else if (Platform.isMacOS || Platform.isIOS) ...[
        'libeulerpad_core.dylib',
        '${File(Platform.resolvedExecutable).parent.parent.path}/Frameworks/libeulerpad_core.dylib',
      ],
    ];

    for (final path in candidates) {
      try {
        final dl = ffi.DynamicLibrary.open(path);
        _lib = dl;
        _freeStr = dl.lookupFunction<_FreeStrNative, _FreeStrDart>('eulerpad_free_string');
        _initCore = dl.lookupFunction<_InitNative, _InitDart>('eulerpad_init');
        _hwrStatus = dl.lookupFunction<_NoArgNative, _NoArgDart>('eulerpad_hwr_status');
        _listNotebooks = dl.lookupFunction<_NoArgNative, _NoArgDart>('eulerpad_list_notebooks');
        _upsertNotebook = dl.lookupFunction<_OneArgNative, _OneArgDart>('eulerpad_upsert_notebook');
        _deleteNotebook = dl.lookupFunction<_OneArgNative, _OneArgDart>('eulerpad_delete_notebook');
        _loadPrefs = dl.lookupFunction<_NoArgNative, _NoArgDart>('eulerpad_load_prefs');
        _savePrefs = dl.lookupFunction<_OneArgNative, _OneArgDart>('eulerpad_save_prefs');
        _recognizeStrokes =
            dl.lookupFunction<_OneArgNative, _OneArgDart>('eulerpad_recognize_strokes');
        _samplePlot = dl.lookupFunction<_OneArgNative, _OneArgDart>('eulerpad_sample_plot');
        _convertUnit = dl.lookupFunction<_ConvertUnitNative, _ConvertUnitDart>('eulerpad_convert_unit');
        break;
      } catch (e) {
        debugPrint('NativeBridge probe skipped $path: $e');
      }
    }
  }

  String _consumeCString(ffi.Pointer<Utf8> ptr) {
    final text = ptr.toDartString();
    _freeStr?.call(ptr);
    return text;
  }

  HwrStatus getHwrStatus() {
    if (_hwrStatus != null) {
      final raw = _consumeCString(_hwrStatus!());
      final map = jsonDecode(raw) as Map<String, dynamic>;
      if (!map.containsKey('error')) {
        return HwrStatus.fromJson(map);
      }
    }
    return HwrStatus(
      modelsDir: _modelsDir,
      paddleOcrReady: false,
      trocrInt8Ready: false,
      rapidLatexReady: false,
      activeBackend: 'Rust Geometric Fallback (Awaiting libeulerpad_core)',
      estimatedSizeMb: 0,
    );
  }

  List<NotebookDocument> listNotebooks() {
    if (_listNotebooks != null) {
      final raw = _consumeCString(_listNotebooks!());
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        return decoded
            .map((e) => NotebookDocument.fromJson(e as Map<String, dynamic>))
            .toList();
      }
    }
    return List.of(_fallbackNotebooks);
  }

  void upsertNotebook(NotebookDocument doc) {
    if (_upsertNotebook != null) {
      final ptr = jsonEncode(doc.toJson()).toNativeUtf8();
      try {
        _consumeCString(_upsertNotebook!(ptr));
        return;
      } finally {
        calloc.free(ptr);
      }
    }
    _fallbackNotebooks.removeWhere((n) => n.id == doc.id);
    _fallbackNotebooks.insert(0, doc);
  }

  void deleteNotebook(String id) {
    if (_deleteNotebook != null) {
      final ptr = id.toNativeUtf8();
      try {
        _consumeCString(_deleteNotebook!(ptr));
        return;
      } finally {
        calloc.free(ptr);
      }
    }
    _fallbackNotebooks.removeWhere((n) => n.id == id);
  }

  (ThemeId, StylusSettings) loadPreferences() {
    if (_loadPrefs != null) {
      final raw = _consumeCString(_loadPrefs!());
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      if (!decoded.containsKey('error')) {
        return (
          ThemeId.fromWire(decoded['theme'] as String?),
          StylusSettings.fromJson((decoded['stylus'] as Map<String, dynamic>?) ?? {}),
        );
      }
    }
    return (_fallbackTheme, _fallbackStylus);
  }

  void savePreferences(ThemeId theme, StylusSettings stylus) {
    if (_savePrefs != null) {
      final ptr = jsonEncode({
        'theme': theme.wire,
        'stylus': stylus.toJson(),
      }).toNativeUtf8();
      try {
        _consumeCString(_savePrefs!(ptr));
        return;
      } finally {
        calloc.free(ptr);
      }
    }
    _fallbackTheme = theme;
    _fallbackStylus = stylus;
  }

  RecognitionResult recognizeStrokes(List<InkStroke> strokes, {String domain = 'text'}) {
    if (_recognizeStrokes != null) {
      final ptr = jsonEncode({
        'strokes': strokes.map((s) => s.toJson()).toList(),
        'domain': domain,
      }).toNativeUtf8();
      try {
        final raw = _consumeCString(_recognizeStrokes!(ptr));
        final decoded = jsonDecode(raw) as Map<String, dynamic>;
        if (!decoded.containsKey('error')) {
          return RecognitionResult.fromJson(decoded);
        }
      } finally {
        calloc.free(ptr);
      }
    }
    return RecognitionResult(
      text: domain == 'math' ? r'x + y = z' : 'handwritten note',
      backend: 'Dart Preview Fallback',
      confidence: 0.70,
      glyphCount: strokes.length,
      lineCount: 1,
    );
  }

  List<(double, double)> samplePlot(
    String expression, {
    String mode = 'cartesian',
    double min = -6.28,
    double max = 6.28,
    int samples = 240,
  }) {
    if (_samplePlot != null) {
      final ptr = jsonEncode({
        'expression': expression,
        'mode': mode,
        'min': min,
        'max': max,
        'samples': samples,
      }).toNativeUtf8();
      try {
        final raw = _consumeCString(_samplePlot!(ptr));
        final decoded = jsonDecode(raw);
        if (decoded is List) {
          return decoded.map<(double, double)>((item) {
            final pair = item as List<dynamic>;
            final x = (pair[0] as num?)?.toDouble() ?? double.nan;
            final y = (pair[1] as num?)?.toDouble() ?? double.nan;
            return (x, y);
          }).toList();
        }
      } finally {
        calloc.free(ptr);
      }
    }
    // Lightweight Dart fallback when native lib is absent during widget tests
    final pts = <(double, double)>[];
    final step = (max - min) / samples;
    for (var i = 0; i <= samples; i++) {
      final t = min + step * i;
      final val = expression.contains('cos')
          ? math.cos(t)
          : expression.contains('x^2')
              ? t * t
              : math.sin(t);
      if (mode == 'polar') {
        pts.add((val * math.cos(t), val * math.sin(t)));
      } else {
        pts.add((t, val));
      }
    }
    return pts;
  }

  double convertUnit(double value, MeasurementUnit from, MeasurementUnit to) {
    if (_convertUnit != null) {
      final fPtr = from.wire.toNativeUtf8();
      final tPtr = to.wire.toNativeUtf8();
      try {
        return _convertUnit!(value, fPtr, tPtr);
      } finally {
        calloc.free(fPtr);
        calloc.free(tPtr);
      }
    }
    return to.fromPx(from.toPx(value));
  }
}
