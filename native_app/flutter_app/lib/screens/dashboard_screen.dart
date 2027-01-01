import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:file_picker/file_picker.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../ffi/native_bridge.dart';
import '../models/notebook_models.dart';
import '../theme/app_themes.dart';

class DashboardScreen extends StatefulWidget {
  final List<NotebookDocument> notebooks;
  final ThemeId activeTheme;
  final StylusSettings stylus;
  final HwrStatus hwrStatus;
  final ValueChanged<NotebookDocument> onOpenNotebook;
  final ValueChanged<NotebookDocument> onCreateNotebook;
  final ValueChanged<String> onDeleteNotebook;
  final ValueChanged<List<NotebookDocument>> onRestoreNotebooks;
  final ValueChanged<ThemeId> onChangeTheme;
  final ValueChanged<StylusSettings> onUpdateStylus;

  const DashboardScreen({
    super.key,
    required this.notebooks,
    required this.activeTheme,
    required this.stylus,
    required this.hwrStatus,
    required this.onOpenNotebook,
    required this.onCreateNotebook,
    required this.onDeleteNotebook,
    required this.onRestoreNotebooks,
    required this.onChangeTheme,
    required this.onUpdateStylus,
  });

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _tabIndex = 0;
  String _search = '';
  double _livePressure = 0.0;
  double _liveTilt = 0.0;
  final List<Offset> _calibrationPoints = [];

  void _createDoc({required String mode}) {
    final now = DateTime.now().millisecondsSinceEpoch;
    final palette = resolvePalette(widget.activeTheme, MediaQuery.platformBrightnessOf(context));
    final isCanvas = mode == 'canvas';
    final isBeamer = mode == 'beamer';
    final idxLabel = widget.notebooks.length + 1;
    final paper = isBeamer
        ? PaperConfig(
            templateId: 'blank',
            sizeId: 'beamer16x9',
            orientation: 'landscape',
            width: 1280.0,
            height: 720.0,
            backgroundColor: '#FFFFFF',
            gridColor: '#CBD5E1',
            gridSpacing: 24.0,
            gridOpacity: 0.45,
            showMargins: false,
            pageMode: 'beamer',
            marginLeft: 48.0,
            beamerTheme: 'madrid',
            beamerTitle: 'Slide 1: Key Concepts & Equations',
            beamerSubtitle: 'Scientific Lecture & Presentation',
            beamerAuthor: 'Presenter',
            beamerRunningTitle: 'EulerPad Beamer Deck $idxLabel',
            showBeamerChrome: true,
          )
        : PaperConfig(
            templateId: isCanvas ? 'dotted' : 'grid',
            sizeId: isCanvas ? 'board' : 'a4',
            orientation: isCanvas ? 'landscape' : 'portrait',
            width: isCanvas ? 2400.0 : 794.0,
            height: isCanvas ? 1800.0 : 1123.0,
            backgroundColor: colorToHex(palette.paperDefaultBg),
            gridColor: colorToHex(palette.paperDefaultGrid),
            gridSpacing: 24.0,
            gridOpacity: 0.55,
            showMargins: !isCanvas,
            pageMode: isCanvas ? 'canvas' : 'paper',
            marginLeft: 68.0,
          );
    final initialObjects = isBeamer
        ? <CanvasObject>[
            BeamerBlockCanvasObject(
              id: 'blk_$now',
              x: 48,
              y: 118,
              width: 560,
              height: 150,
              blockKind: BeamerBlockKind.theorem,
              title: 'Main Theorem (Euler Identity)',
              body: 'Every smooth slide can combine handwritten derivations, vector B-splines, and Beamer theorem blocks.',
              latex: r'e^{i\pi} + 1 = 0',
              fontSize: 16,
              fontFamily: 'Sans Serif',
              accentColor: '#1D4ED8',
            ),
          ]
        : const <CanvasObject>[];
    final doc = NotebookDocument(
      id: 'nb_$now',
      title: isBeamer
          ? 'Beamer Deck $idxLabel'
          : (isCanvas ? 'Scientific Board $idxLabel' : 'Physics & Math $idxLabel'),
      mode: mode,
      paperConfig: paper,
      pages: [
        NotebookPage(
          id: 'pg_$now',
          index: 0,
          paperConfig: paper,
          strokes: const [],
          objects: initialObjects,
        ),
      ],
      createdAt: now,
      updatedAt: now,
    );
    widget.onCreateNotebook(doc);
  }

  Future<void> _exportJsonBackup() async {
    final path = await FilePicker.platform.saveFile(
      dialogTitle: 'Save EulerPad Backup',
      fileName: 'eulerpad_backup.json',
      type: FileType.custom,
      allowedExtensions: const ['json'],
    );
    if (path == null) return;
    final payload = const JsonEncoder.withIndent('  ').convert({
      'app': 'EulerPad Native',
      'exportedAt': DateTime.now().toIso8601String(),
      'notebooks': widget.notebooks.map((n) => n.toJson()).toList(),
    });
    await File(path).writeAsString(payload);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Backup saved to $path')),
      );
    }
  }

  Future<void> _importJsonBackup() async {
    final picked = await FilePicker.platform.pickFiles(
      dialogTitle: 'Restore EulerPad JSON Backup',
      type: FileType.custom,
      allowedExtensions: const ['json'],
    );
    if (picked == null || picked.files.single.path == null) return;
    try {
      final raw = await File(picked.files.single.path!).readAsString();
      final decoded = jsonDecode(raw);
      final List<dynamic> list = decoded is Map<String, dynamic>
          ? (decoded['notebooks'] as List<dynamic>? ?? [])
          : (decoded as List<dynamic>);
      final docs = list.map((e) => NotebookDocument.fromJson(e as Map<String, dynamic>)).toList();
      if (docs.isNotEmpty) {
        widget.onRestoreNotebooks(docs);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Restored ${docs.length} notebooks from backup')),
          );
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Backup import failed: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = resolvePalette(widget.activeTheme, MediaQuery.platformBrightnessOf(context));
    final filtered = widget.notebooks.where((n) {
      if (_search.trim().isEmpty) return true;
      return n.title.toLowerCase().contains(_search.trim().toLowerCase());
    }).toList();

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        child: Column(
          children: [
            // Top bar with Computer Modern logo, separate PC & Tablet icons, and tabs
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: palette.surface,
                border: Border(bottom: BorderSide(color: palette.border)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.draw_rounded, size: 22),
                  const SizedBox(width: 8),
                  Text(
                    'EulerPad',
                    style: computerModernBrandStyle(color: palette.textPrimary, fontSize: 21),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          _NavTabButton(
                            label: 'Notebooks',
                            icon: Icons.menu_book_outlined,
                            active: _tabIndex == 0,
                            palette: palette,
                            onTap: () => setState(() => _tabIndex = 0),
                          ),
                          const SizedBox(width: 4),
                          _NavTabButton(
                            label: 'File and Save',
                            icon: Icons.folder_copy_outlined,
                            active: _tabIndex == 1,
                            palette: palette,
                            onTap: () => setState(() => _tabIndex = 1),
                          ),
                          const SizedBox(width: 4),
                          _NavTabButton(
                            label: 'Setting and Guide',
                            icon: Icons.tune_rounded,
                            active: _tabIndex == 2,
                            palette: palette,
                            onTap: () => setState(() => _tabIndex = 2),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  // Separate PC (Laptop) and Tablet mode icons
                  Tooltip(
                    message: 'Laptop / PC Mode',
                    child: IconButton.filledTonal(
                      visualDensity: VisualDensity.compact,
                      isSelected: widget.stylus.deviceMode == DeviceInputMode.pc,
                      icon: const Icon(Icons.laptop_mac, size: 20),
                      onPressed: () {
                        widget.onUpdateStylus(
                          widget.stylus.copyWith(
                            deviceMode: DeviceInputMode.pc,
                            penOnlyMode: false,
                            toolbarPosition: 'top',
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(width: 4),
                  Tooltip(
                    message: 'Tablet / Stylus Mode',
                    child: IconButton.filledTonal(
                      visualDensity: VisualDensity.compact,
                      isSelected: widget.stylus.deviceMode == DeviceInputMode.tablet,
                      icon: const Icon(Icons.tablet_mac, size: 20),
                      onPressed: () {
                        widget.onUpdateStylus(
                          widget.stylus.copyWith(
                            deviceMode: DeviceInputMode.tablet,
                            penOnlyMode: true,
                            toolbarPosition: 'left',
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),

            // Body Content
            Expanded(
              child: IndexedStack(
                index: _tabIndex,
                children: [
                  _buildNotebooksTab(palette, filtered),
                  _buildFileAndSaveTab(palette),
                  _buildSettingsAndGuideTab(palette),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildNotebooksTab(EulerThemePalette palette, List<NotebookDocument> filtered) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 10,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 300),
                child: TextField(
                  onChanged: (v) => setState(() => _search = v),
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search, size: 18),
                    hintText: 'Search notebooks...',
                    filled: true,
                    fillColor: palette.surface,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                      borderSide: BorderSide(color: palette.border),
                    ),
                  ),
                ),
              ),
              FilledButton.icon(
                onPressed: () => _createDoc(mode: 'notebook'),
                icon: const Icon(Icons.add),
                label: const Text('New Notebook'),
              ),
              OutlinedButton.icon(
                onPressed: () => _createDoc(mode: 'beamer'),
                icon: const Icon(Icons.slideshow_outlined),
                label: const Text('New Beamer Deck'),
              ),
              OutlinedButton.icon(
                onPressed: () => _createDoc(mode: 'canvas'),
                icon: const Icon(Icons.dashboard_customize_outlined),
                label: const Text('New Research Board'),
              ),
            ],
          ),
          const SizedBox(height: 20),
          Expanded(
            child: filtered.isEmpty
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.auto_stories_outlined, size: 48, color: palette.textMuted),
                        const SizedBox(height: 12),
                        Text(
                          'No notebooks yet',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w600,
                            color: palette.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Create a structured A4 notebook or a wide scientific board.',
                          style: TextStyle(color: palette.textMuted),
                        ),
                      ],
                    ),
                  )
                : GridView.builder(
                    gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 280,
                      mainAxisSpacing: 16,
                      crossAxisSpacing: 16,
                      childAspectRatio: 0.92,
                    ),
                    itemCount: filtered.length,
                    itemBuilder: (context, idx) {
                      final nb = filtered[idx];
                      final strokeCount = nb.pages.fold<int>(0, (s, p) => s + p.strokes.length);
                      return Material(
                        color: palette.surface,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(color: palette.border),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: InkWell(
                          onTap: () => widget.onOpenNotebook(nb),
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: Container(
                                  width: double.infinity,
                                  decoration: BoxDecoration(
                                    color: hexToColor(nb.paperConfig.backgroundColor),
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(color: palette.border),
                                  ),
                                  child: Center(
                                    child: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          nb.mode == 'beamer'
                                              ? Icons.slideshow_outlined
                                              : (nb.mode == 'canvas'
                                                  ? Icons.hub_outlined
                                                  : Icons.description_outlined),
                                          size: 32,
                                          color: palette.accent,
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          nb.mode == 'beamer'
                                              ? '${nb.pages.length} slides · $strokeCount strokes'
                                              : '${nb.pages.length} pg · $strokeCount strokes',
                                          style: TextStyle(fontSize: 12, color: palette.textMuted),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      nb.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontWeight: FontWeight.w600,
                                        fontSize: 15,
                                        color: palette.textPrimary,
                                      ),
                                    ),
                                  ),
                                  IconButton(
                                    icon: const Icon(Icons.delete_outline, size: 18),
                                    tooltip: 'Delete notebook',
                                    onPressed: () => widget.onDeleteNotebook(nb.id),
                                  ),
                                ],
                              ),
                              Text(
                                '${widget.stylus.unit.formatPx(nb.paperConfig.width, decimals: 0)} × ${widget.stylus.unit.formatPx(nb.paperConfig.height, decimals: 0)}',
                                style: TextStyle(fontSize: 12, color: palette.textMuted),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildFileAndSaveTab(EulerThemePalette palette) {
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text(
          'File and Save',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: palette.textPrimary),
        ),
        const SizedBox(height: 6),
        Text(
          'All notebooks are persisted locally via Rust bundled SQLite (WAL mode). Export or restore portable archives anytime.',
          style: TextStyle(color: palette.textMuted),
        ),
        const SizedBox(height: 20),
        Wrap(
          spacing: 16,
          runSpacing: 16,
          children: [
            _ActionCard(
              palette: palette,
              icon: Icons.upload_file_outlined,
              title: 'Restore Backup (.json)',
              description: 'Import an EulerPad JSON notebook archive directly into local SQLite storage.',
              buttonLabel: 'Choose JSON Backup',
              onPressed: _importJsonBackup,
            ),
            _ActionCard(
              palette: palette,
              icon: Icons.save_alt_outlined,
              title: 'Export Full Backup (.json)',
              description: 'Save every notebook, ink stroke, LaTeX block, and function plot cleanly.',
              buttonLabel: 'Save JSON Archive',
              onPressed: _exportJsonBackup,
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildSettingsAndGuideTab(EulerThemePalette palette) {
    final status = widget.hwrStatus;
    return ListView(
      key: const Key('settings_list_view'),
      padding: const EdgeInsets.all(24),
      children: [
        Text(
          'Setting and Guide',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: palette.textPrimary),
        ),
        const SizedBox(height: 20),

        // 1. Themes (Day & Night)
        _SectionCard(
          palette: palette,
          title: 'Day and Night Themes',
          child: Wrap(
            spacing: 10,
            runSpacing: 10,
            children: ThemeId.values.map((t) {
              final selected = widget.activeTheme == t;
              return ChoiceChip(
                selected: selected,
                label: Text(t.label),
                avatar: Icon(
                  t.isDark ? Icons.dark_mode_outlined : Icons.light_mode_outlined,
                  size: 16,
                ),
                onSelected: (_) => widget.onChangeTheme(t),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 16),

        // 2. Measurement Units (px, mm, cm, pt) + Input Device Mode
        _SectionCard(
          palette: palette,
          title: 'Measurement Units & Input Device',
          child: Wrap(
            spacing: 24,
            runSpacing: 16,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Canvas & Ruler Units', style: TextStyle(color: palette.textMuted, fontSize: 12)),
                  const SizedBox(height: 8),
                  SegmentedButton<MeasurementUnit>(
                    segments: const [
                      ButtonSegment(value: MeasurementUnit.px, label: Text('px')),
                      ButtonSegment(value: MeasurementUnit.mm, label: Text('mm')),
                      ButtonSegment(value: MeasurementUnit.cm, label: Text('cm')),
                      ButtonSegment(value: MeasurementUnit.pt, label: Text('pt')),
                    ],
                    selected: {widget.stylus.unit},
                    onSelectionChanged: (set) {
                      widget.onUpdateStylus(widget.stylus.copyWith(unit: set.first));
                    },
                  ),
                ],
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Pressure Curve Preset', style: TextStyle(color: palette.textMuted, fontSize: 12)),
                  const SizedBox(height: 8),
                  SegmentedButton<PressureCurvePreset>(
                    segments: PressureCurvePreset.values
                        .map((p) => ButtonSegment(value: p, label: Text(p.label)))
                        .toList(),
                    selected: {widget.stylus.pressureCurve},
                    onSelectionChanged: (set) {
                      widget.onUpdateStylus(widget.stylus.copyWith(pressureCurve: set.first));
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        // 3. Stylus Calibration & Hardware
        _SectionCard(
          palette: palette,
          title: 'Stylus Calibration & Hardware Test Pad',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Palm Rejection'),
                      subtitle: const Text('Filter broad capacitive palm touches automatically'),
                      value: widget.stylus.palmRejection,
                      onChanged: (v) =>
                          widget.onUpdateStylus(widget.stylus.copyWith(palmRejection: v)),
                    ),
                  ),
                  Expanded(
                    child: SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Pen-Only Ink Mode'),
                      subtitle: const Text('Finger touch pans/zooms; only stylus draws'),
                      value: widget.stylus.penOnlyMode,
                      onChanged: (v) =>
                          widget.onUpdateStylus(widget.stylus.copyWith(penOnlyMode: v)),
                    ),
                  ),
                ],
              ),
              Row(
                children: [
                  Text('Stroke Stabilization: ${(widget.stylus.stabilization * 100).round()}%'),
                  Expanded(
                    child: Slider(
                      value: widget.stylus.stabilization,
                      min: 0.0,
                      max: 0.85,
                      onChanged: (v) =>
                          widget.onUpdateStylus(widget.stylus.copyWith(stabilization: v)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 16,
                runSpacing: 12,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Pen Side / Barrel Button',
                          style: TextStyle(color: palette.textMuted, fontSize: 12)),
                      const SizedBox(height: 6),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'menu', label: Text('HWR Menu')),
                          ButtonSegment(value: 'lasso', label: Text('Lasso + HWR')),
                          ButtonSegment(value: 'eraser', label: Text('Eraser')),
                        ],
                        selected: {widget.stylus.barrelAction},
                        onSelectionChanged: (s) => widget.onUpdateStylus(
                          widget.stylus.copyWith(barrelAction: s.first),
                        ),
                      ),
                    ],
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Default Converted Text Font & Size (${widget.stylus.defaultFontSize.round()} pt)',
                          style: TextStyle(color: palette.textMuted, fontSize: 12)),
                      const SizedBox(height: 6),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          DropdownButton<String>(
                            value: kCanvasFontFamilies.contains(widget.stylus.defaultFontFamily)
                                ? widget.stylus.defaultFontFamily
                                : 'CMU Serif',
                            items: kCanvasFontFamilies
                                .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                                .toList(),
                            onChanged: (v) {
                              if (v != null) {
                                widget.onUpdateStylus(
                                    widget.stylus.copyWith(defaultFontFamily: v));
                              }
                            },
                          ),
                          const SizedBox(width: 8),
                          SizedBox(
                            width: 140,
                            child: Slider(
                              value: widget.stylus.defaultFontSize.clamp(8.0, 72.0),
                              min: 8,
                              max: 72,
                              onChanged: (v) => widget.onUpdateStylus(
                                  widget.stylus.copyWith(defaultFontSize: v)),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Text('Live Pressure: ${(_livePressure * 100).toStringAsFixed(0)}%'),
                  const SizedBox(width: 20),
                  Text('Live Tilt: ${_liveTilt.toStringAsFixed(1)}°'),
                  const Spacer(),
                  TextButton(
                    onPressed: () => setState(() => _calibrationPoints.clear()),
                    child: const Text('Clear Test Pad'),
                  ),
                ],
              ),
              Container(
                height: 120,
                width: double.infinity,
                decoration: BoxDecoration(
                  color: palette.background,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: palette.border),
                ),
                child: Listener(
                  behavior: HitTestBehavior.opaque,
                  onPointerMove: (e) {
                    final p = e.pressureMax > e.pressureMin
                        ? ((e.pressure - e.pressureMin) / (e.pressureMax - e.pressureMin))
                            .clamp(0.05, 1.0)
                        : 0.5;
                    setState(() {
                      _livePressure = p;
                      _liveTilt = e.tilt * 180 / math.pi;
                      _calibrationPoints.add(e.localPosition);
                      if (_calibrationPoints.length > 200) {
                        _calibrationPoints.removeAt(0);
                      }
                    });
                  },
                  child: CustomPaint(
                    painter: _CalibrationPadPainter(
                      points: _calibrationPoints,
                      color: palette.accent,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        // 4. Local Offline ONNX Handwriting & Math Recognition
        _SectionCard(
          palette: palette,
          title: 'Embedded Offline ONNX Handwriting & Math LaTeX Engine',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 10,
                runSpacing: 8,
                children: [
                  Chip(
                    avatar: const Icon(Icons.memory, size: 16),
                    label: Text('Active Backend: ${status.activeBackend}'),
                  ),
                  Chip(
                    label: Text(
                      NativeBridge.instance.isNativeLoaded
                          ? 'Rust FFI Core Loaded'
                          : 'Dart Preview Fallback',
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                'Models directory: ${status.modelsDir}',
                style: TextStyle(fontSize: 12, color: palette.textMuted),
              ),
              const SizedBox(height: 12),
              const Text(
                'Embedded Offline ONNX Neural Models:',
                style: TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              Text(
                '• High-Accuracy Handwritten Text (~323 MB TrOCR-Base INT8): trocr_encoder_int8.onnx + trocr_decoder_int8.onnx (${status.trocrInt8Ready ? "Embedded & Ready" : "Not Found"})\n'
                '• Handwritten Math Formula → LaTeX (~134 MB RapidLaTeXOCR): rapid_latex_encoder.onnx + rapid_latex_decoder.onnx (${status.rapidLatexReady ? "Embedded & Ready" : "Not Found"})\n'
                '• Fast English CTC Backup (~8 MB PP-OCRv4): en_PP-OCRv4_rec_infer.onnx + en_dict.txt (${status.paddleOcrReady ? "Embedded & Ready" : "Not Found"})',
                style: TextStyle(height: 1.5, color: palette.textPrimary),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _NavTabButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool active;
  final EulerThemePalette palette;
  final VoidCallback onTap;

  const _NavTabButton({
    required this.label,
    required this.icon,
    required this.active,
    required this.palette,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: active ? palette.accent.withValues(alpha: 0.12) : Colors.transparent,
      borderRadius: BorderRadius.circular(10),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 17, color: active ? palette.accent : palette.textMuted),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                  color: active ? palette.accent : palette.textPrimary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ActionCard extends StatelessWidget {
  final EulerThemePalette palette;
  final IconData icon;
  final String title;
  final String description;
  final String buttonLabel;
  final VoidCallback onPressed;

  const _ActionCard({
    required this.palette,
    required this.icon,
    required this.title,
    required this.description,
    required this.buttonLabel,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 340,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: palette.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 28, color: palette.accent),
          const SizedBox(height: 12),
          Text(title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: palette.textPrimary)),
          const SizedBox(height: 6),
          Text(description, style: TextStyle(fontSize: 13, color: palette.textMuted, height: 1.4)),
          const SizedBox(height: 16),
          FilledButton(onPressed: onPressed, child: Text(buttonLabel)),
        ],
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  final EulerThemePalette palette;
  final String title;
  final Widget child;

  const _SectionCard({
    required this.palette,
    required this.title,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: palette.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: palette.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: palette.textPrimary)),
            const SizedBox(height: 14),
            child,
          ],
        ),
      ),
    );
  }
}

class _CalibrationPadPainter extends CustomPainter {
  final List<Offset> points;
  final Color color;

  _CalibrationPadPainter({required this.points, required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2) return;
    final p = Paint()
      ..color = color
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;
    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 1; i < points.length; i++) {
      path.lineTo(points[i].dx, points[i].dy);
    }
    canvas.drawPath(path, p);
  }

  @override
  bool shouldRepaint(covariant _CalibrationPadPainter oldDelegate) => true;
}
