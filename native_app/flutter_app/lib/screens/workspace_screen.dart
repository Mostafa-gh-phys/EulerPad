import 'dart:io';
import 'dart:math' as math;

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../ffi/native_bridge.dart';
import '../models/notebook_models.dart';
import '../theme/app_themes.dart';
import '../widgets/ink_canvas.dart';

class WorkspaceScreen extends StatefulWidget {
  final NotebookDocument notebook;
  final ThemeId activeTheme;
  final StylusSettings stylus;
  final ValueChanged<NotebookDocument> onSaveNotebook;
  final ValueChanged<StylusSettings> onUpdateStylus;
  final VoidCallback onBack;

  const WorkspaceScreen({
    super.key,
    required this.notebook,
    required this.activeTheme,
    required this.stylus,
    required this.onSaveNotebook,
    required this.onUpdateStylus,
    required this.onBack,
  });

  @override
  State<WorkspaceScreen> createState() => _WorkspaceScreenState();
}

class _WorkspaceScreenState extends State<WorkspaceScreen> {
  late NotebookDocument _doc;
  int _pageIdx = 0;
  ActiveTool _activeTool = ActiveTool.pen;
  PenToolType _penTool = PenToolType.fountain;
  Color _penColor = const Color(0xFF0F172A);
  double _penWidth = 2.6;
  LineStyle _lineStyle = LineStyle.solid;
  ShapeKind _activeShape = ShapeKind.axes;
  double _zoom = 1.0;

  String? _selectedObjectId;
  Set<String> _selectedStrokeIds = {};
  final List<NotebookPage> _undoStack = [];
  final List<NotebookPage> _redoStack = [];

  @override
  void initState() {
    super.initState();
    _doc = widget.notebook;
  }

  NotebookPage get _currentPage => _doc.pages[_pageIdx];

  void _mutateCurrentPage(NotebookPage nextPage, {bool recordUndo = true}) {
    setState(() {
      if (recordUndo) {
        _undoStack.add(_currentPage);
        _redoStack.clear();
      }
      final updatedPages = List<NotebookPage>.of(_doc.pages);
      updatedPages[_pageIdx] = nextPage;
      _doc = _doc.copyWith(
        pages: updatedPages,
        updatedAt: DateTime.now().millisecondsSinceEpoch,
      );
    });
    widget.onSaveNotebook(_doc);
  }

  void _undo() {
    if (_undoStack.isEmpty) return;
    setState(() {
      _redoStack.add(_currentPage);
      final prev = _undoStack.removeLast();
      final pages = List<NotebookPage>.of(_doc.pages);
      pages[_pageIdx] = prev;
      _doc = _doc.copyWith(pages: pages, updatedAt: DateTime.now().millisecondsSinceEpoch);
    });
    widget.onSaveNotebook(_doc);
  }

  void _redo() {
    if (_redoStack.isEmpty) return;
    setState(() {
      _undoStack.add(_currentPage);
      final next = _redoStack.removeLast();
      final pages = List<NotebookPage>.of(_doc.pages);
      pages[_pageIdx] = next;
      _doc = _doc.copyWith(pages: pages, updatedAt: DateTime.now().millisecondsSinceEpoch);
    });
    widget.onSaveNotebook(_doc);
  }

  void _addPage() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final newPage = NotebookPage(
      id: 'pg_$now',
      index: _doc.pages.length,
      paperConfig: _doc.paperConfig,
      strokes: const [],
      objects: const [],
    );
    setState(() {
      _doc = _doc.copyWith(
        pages: [..._doc.pages, newPage],
        updatedAt: now,
      );
      _pageIdx = _doc.pages.length - 1;
      _selectedStrokeIds = {};
      _selectedObjectId = null;
    });
    widget.onSaveNotebook(_doc);
  }

  Future<void> _convertSelectedOrAllStrokes({required String domain}) async {
    final targetStrokes = _selectedStrokeIds.isNotEmpty
        ? _currentPage.strokes.where((s) => _selectedStrokeIds.contains(s.id)).toList()
        : _currentPage.strokes;

    if (targetStrokes.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Write or lasso handwriting strokes first')),
      );
      return;
    }

    final result = NativeBridge.instance.recognizeStrokes(targetStrokes, domain: domain);
    var minX = double.infinity;
    var minY = double.infinity;
    var maxX = double.negativeInfinity;
    for (final s in targetStrokes) {
      minX = math.min(minX, s.bbox.x);
      minY = math.min(minY, s.bbox.y);
      maxX = math.max(maxX, s.bbox.x + s.bbox.width);
    }
    final width = math.max(180.0, maxX - minX);
    final nowId = 'obj_${DateTime.now().microsecondsSinceEpoch}';

    final CanvasObject newObj = domain == 'math'
        ? LatexCanvasObject(
            id: nowId,
            x: minX,
            y: minY,
            width: width,
            height: 60,
            latex: result.text.isEmpty ? r'f(x) = x^2' : result.text,
            fontSize: 22,
            color: colorToHex(_penColor),
          )
        : TextCanvasObject(
            id: nowId,
            x: minX,
            y: minY,
            width: width,
            height: 54,
            text: result.text.isEmpty ? 'Handwritten Note' : result.text,
            fontSize: 18,
            color: colorToHex(_penColor),
          );

    final removedIds = targetStrokes.map((s) => s.id).toSet();
    _mutateCurrentPage(
      _currentPage.copyWith(
        strokes: _currentPage.strokes.where((s) => !removedIds.contains(s.id)).toList(),
        objects: [..._currentPage.objects, newObj],
      ),
    );
    setState(() {
      _selectedStrokeIds = {};
      _selectedObjectId = nowId;
    });
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Converted via ${result.backend} (${(result.confidence * 100).round()}%)'),
        ),
      );
    }
  }

  Future<void> _openObjectInsertDialog(Offset pos) async {
    if (_activeTool == ActiveTool.text) {
      final ctrl = TextEditingController();
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Insert Typed Note'),
          content: TextField(
            controller: ctrl,
            maxLines: 3,
            autofocus: true,
            decoration: const InputDecoration(hintText: 'Enter scientific note or derivation...'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Insert')),
          ],
        ),
      );
      if (ok == true && ctrl.text.trim().isNotEmpty) {
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: [
              ..._currentPage.objects,
              TextCanvasObject(
                id: 'txt_${DateTime.now().microsecondsSinceEpoch}',
                x: pos.dx,
                y: pos.dy,
                width: 260,
                height: 60,
                text: ctrl.text.trim(),
                color: colorToHex(_penColor),
              ),
            ],
          ),
        );
      }
    } else if (_activeTool == ActiveTool.latex) {
      final ctrl = TextEditingController(text: r'\int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}');
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Insert Vector LaTeX Equation'),
          content: TextField(
            controller: ctrl,
            maxLines: 2,
            autofocus: true,
            decoration: const InputDecoration(labelText: 'LaTeX Expression'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Insert')),
          ],
        ),
      );
      if (ok == true && ctrl.text.trim().isNotEmpty) {
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: [
              ..._currentPage.objects,
              LatexCanvasObject(
                id: 'tex_${DateTime.now().microsecondsSinceEpoch}',
                x: pos.dx,
                y: pos.dy,
                width: 280,
                height: 70,
                latex: ctrl.text.trim(),
                color: colorToHex(_penColor),
              ),
            ],
          ),
        );
      }
    } else if (_activeTool == ActiveTool.plot) {
      final exprCtrl = TextEditingController(text: 'sin(x) * exp(-0.15x)');
      String mode = 'cartesian';
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setInner) => AlertDialog(
            title: const Text('Insert Rust-Evaluated Function Plot'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: exprCtrl,
                  decoration: const InputDecoration(labelText: 'Expression (e.g. x^2, sin(x), 2cos(3theta))'),
                ),
                const SizedBox(height: 12),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'cartesian', label: Text('Cartesian y=f(x)')),
                    ButtonSegment(value: 'polar', label: Text('Polar r=f(theta)')),
                  ],
                  selected: {mode},
                  onSelectionChanged: (v) => setInner(() => mode = v.first),
                ),
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Plot')),
            ],
          ),
        ),
      );
      if (ok == true && exprCtrl.text.trim().isNotEmpty) {
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: [
              ..._currentPage.objects,
              PlotCanvasObject(
                id: 'plt_${DateTime.now().microsecondsSinceEpoch}',
                x: pos.dx,
                y: pos.dy,
                width: 340,
                height: 230,
                title: mode == 'polar' ? 'Polar Curve' : 'Cartesian Plot',
                expression: exprCtrl.text.trim(),
                plotMode: mode,
                color: colorToHex(_penColor),
              ),
            ],
          ),
        );
      }
    }
  }

  Future<void> _openPaperSettingsModal() async {
    var cfg = _currentPage.paperConfig;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: const Text('Paper & Grid Settings'),
          content: SizedBox(
            width: 380,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Page Dimensions: ${widget.stylus.unit.formatPx(cfg.width)} × ${widget.stylus.unit.formatPx(cfg.height)}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  children: ['blank', 'ruled', 'grid', 'dotted', 'cornell'].map((tpl) {
                    return ChoiceChip(
                      selected: cfg.templateId == tpl,
                      label: Text(tpl),
                      onSelected: (_) => setInner(() => cfg = cfg.copyWith(templateId: tpl)),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 14),
                Text('Grid Spacing (${widget.stylus.unit.formatPx(cfg.gridSpacing)})'),
                Slider(
                  value: cfg.gridSpacing,
                  min: 14,
                  max: 64,
                  onChanged: (v) => setInner(() => cfg = cfg.copyWith(gridSpacing: v)),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Show Margin Line'),
                  value: cfg.showMargins,
                  onChanged: (v) => setInner(() => cfg = cfg.copyWith(showMargins: v)),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
            FilledButton(
              onPressed: () {
                _mutateCurrentPage(_currentPage.copyWith(paperConfig: cfg));
                Navigator.pop(ctx);
              },
              child: const Text('Apply to Page'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openExportModal() async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Export Notebook'),
        content: SizedBox(
          width: 360,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_outlined),
                title: const Text('Export Vector PDF'),
                subtitle: const Text('Prints/saves sharp vector strokes and equations'),
                onTap: () async {
                  Navigator.pop(ctx);
                  await _exportVectorPdf();
                },
              ),
              ListTile(
                leading: const Icon(Icons.code),
                title: const Text('Export Portable Archive (.json)'),
                subtitle: const Text('Lossless backup of strokes, plots, and metadata'),
                onTap: () async {
                  Navigator.pop(ctx);
                  final path = await FilePicker.platform.saveFile(
                    fileName: '${_doc.title.replaceAll(' ', '_')}.json',
                    type: FileType.custom,
                    allowedExtensions: const ['json'],
                  );
                  if (path != null) {
                    await File(path).writeAsString(_doc.toPrettyJson());
                  }
                },
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        ],
      ),
    );
  }

  Future<void> _exportVectorPdf() async {
    final pdf = pw.Document();
    for (final page in _doc.pages) {
      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat(page.paperConfig.width, page.paperConfig.height),
          build: (pw.Context ctx) {
            return pw.Stack(
              children: [
                pw.CustomPaint(
                  size: PdfPoint(page.paperConfig.width, page.paperConfig.height),
                  painter: (canvas, size) {
                    for (final s in page.strokes) {
                      if (s.points.length < 2) continue;
                      canvas.setStrokeColor(PdfColor.fromHex(s.color));
                      canvas.setLineWidth(s.baseWidth);
                      canvas.moveTo(s.points.first.x, size.y - s.points.first.y);
                      for (var i = 1; i < s.points.length; i++) {
                        canvas.lineTo(s.points[i].x, size.y - s.points[i].y);
                      }
                      canvas.strokePath();
                    }
                  },
                ),
                ...page.objects.map((o) {
                  final label = switch (o) {
                    TextCanvasObject t => t.text,
                    LatexCanvasObject l => l.latex,
                    PlotCanvasObject p => '${p.title}: ${p.expression}',
                    ShapeCanvasObject s => '[${s.shapeKind.label}]',
                  };
                  return pw.Positioned(
                    left: o.x,
                    top: o.y,
                    child: pw.Text(label, style: const pw.TextStyle(fontSize: 13)),
                  );
                }),
              ],
            );
          },
        ),
      );
    }
    await Printing.layoutPdf(onLayout: (_) async => pdf.save());
  }

  @override
  Widget build(BuildContext context) {
    final palette = resolvePalette(widget.activeTheme, MediaQuery.platformBrightnessOf(context));
    final isTabletDockLeft =
        widget.stylus.deviceMode == DeviceInputMode.tablet || widget.stylus.toolbarPosition == 'left';

    final canvasArea = Stack(
      children: [
        InkCanvasViewport(
          page: _currentPage,
          activeTool: _activeTool,
          penTool: _penTool,
          penColor: _penColor,
          penWidth: _penWidth,
          lineStyle: _lineStyle,
          activeShape: _activeShape,
          stylus: widget.stylus,
          zoom: _zoom,
          selectedObjectId: _selectedObjectId,
          selectedStrokeIds: _selectedStrokeIds,
          onCommitStroke: (s) {
            _mutateCurrentPage(
              _currentPage.copyWith(strokes: [..._currentPage.strokes, s]),
            );
          },
          onEraseStrokes: (ids) {
            final set = ids.toSet();
            _mutateCurrentPage(
              _currentPage.copyWith(
                strokes: _currentPage.strokes.where((s) => !set.contains(s.id)).toList(),
              ),
            );
          },
          onSelectStrokes: (ids) => setState(() => _selectedStrokeIds = ids),
          onAddObject: (obj) {
            _mutateCurrentPage(
              _currentPage.copyWith(objects: [..._currentPage.objects, obj]),
            );
          },
          onUpdateObject: (updated) {
            _mutateCurrentPage(
              _currentPage.copyWith(
                objects: _currentPage.objects.map((o) => o.id == updated.id ? updated : o).toList(),
              ),
              recordUndo: false,
            );
          },
          onSelectObject: (id) => setState(() => _selectedObjectId = id),
          onTapPlaceTool: _openObjectInsertDialog,
        ),

        // Floating Instant HWR Action Bar when strokes are lassoed
        if (_selectedStrokeIds.isNotEmpty)
          Positioned(
            top: 16,
            left: 0,
            right: 0,
            child: Center(
              child: Material(
                elevation: 4,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('${_selectedStrokeIds.length} strokes selected'),
                      const SizedBox(width: 12),
                      FilledButton.icon(
                        onPressed: () => _convertSelectedOrAllStrokes(domain: 'text'),
                        icon: const Icon(Icons.text_fields, size: 16),
                        label: const Text('Instant Text'),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.tonalIcon(
                        onPressed: () => _convertSelectedOrAllStrokes(domain: 'math'),
                        icon: const Icon(Icons.functions, size: 16),
                        label: const Text('To LaTeX'),
                      ),
                      const SizedBox(width: 8),
                      IconButton(
                        tooltip: 'Delete Selected Strokes',
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                        onPressed: () {
                          _mutateCurrentPage(
                            _currentPage.copyWith(
                              strokes: _currentPage.strokes
                                  .where((s) => !_selectedStrokeIds.contains(s.id))
                                  .toList(),
                            ),
                          );
                          setState(() => _selectedStrokeIds = {});
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        child: Column(
          children: [
            // Top Workspace Header
            Container(
              height: 54,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: palette.surface,
                border: Border(bottom: BorderSide(color: palette.border)),
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: const Icon(Icons.arrow_back),
                    tooltip: 'Dashboard',
                    onPressed: widget.onBack,
                  ),
                  Flexible(
                    child: Text(
                      _doc.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 15,
                        color: palette.textPrimary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Align(
                      alignment: Alignment.centerRight,
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              icon: const Icon(Icons.undo, size: 20),
                              tooltip: 'Undo',
                              onPressed: _undoStack.isEmpty ? null : _undo,
                            ),
                            IconButton(
                              icon: const Icon(Icons.redo, size: 20),
                              tooltip: 'Redo',
                              onPressed: _redoStack.isEmpty ? null : _redo,
                            ),
                            const SizedBox(width: 8),
                            IconButton.filledTonal(
                              tooltip: 'Laptop / PC Mode',
                              isSelected: widget.stylus.deviceMode == DeviceInputMode.pc,
                              icon: const Icon(Icons.laptop_mac, size: 18),
                              onPressed: () => widget.onUpdateStylus(
                                widget.stylus.copyWith(
                                  deviceMode: DeviceInputMode.pc,
                                  penOnlyMode: false,
                                  toolbarPosition: 'top',
                                ),
                              ),
                            ),
                            const SizedBox(width: 4),
                            IconButton.filledTonal(
                              tooltip: 'Tablet / Stylus Mode',
                              isSelected: widget.stylus.deviceMode == DeviceInputMode.tablet,
                              icon: const Icon(Icons.tablet_mac, size: 18),
                              onPressed: () => widget.onUpdateStylus(
                                widget.stylus.copyWith(
                                  deviceMode: DeviceInputMode.tablet,
                                  penOnlyMode: true,
                                  toolbarPosition: 'left',
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            IconButton(
                              icon: const Icon(Icons.zoom_out, size: 18),
                              onPressed: () =>
                                  setState(() => _zoom = math.max(0.4, _zoom - 0.15)),
                            ),
                            Text('${(_zoom * 100).round()}%',
                                style: const TextStyle(fontSize: 12)),
                            IconButton(
                              icon: const Icon(Icons.zoom_in, size: 18),
                              onPressed: () =>
                                  setState(() => _zoom = math.min(4.0, _zoom + 0.15)),
                            ),
                            const SizedBox(width: 6),
                            OutlinedButton.icon(
                              onPressed: () => _convertSelectedOrAllStrokes(domain: 'text'),
                              icon: const Icon(Icons.auto_fix_high, size: 16),
                              label: const Text('HWR Convert'),
                            ),
                            const SizedBox(width: 6),
                            IconButton(
                              icon: const Icon(Icons.grid_on_outlined),
                              tooltip: 'Paper Settings',
                              onPressed: _openPaperSettingsModal,
                            ),
                            IconButton(
                              icon: const Icon(Icons.ios_share_outlined),
                              tooltip: 'Export PDF / JSON',
                              onPressed: _openExportModal,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Top Horizontal Toolbar (when in Laptop/PC mode)
            if (!isTabletDockLeft) _buildToolDock(palette, vertical: false),

            // Main Canvas + Optional Left Tablet Dock
            Expanded(
              child: Row(
                children: [
                  if (isTabletDockLeft) _buildToolDock(palette, vertical: true),
                  Expanded(child: canvasArea),
                ],
              ),
            ),

            // Bottom Page Strip
            Container(
              height: 44,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              decoration: BoxDecoration(
                color: palette.surface,
                border: Border(top: BorderSide(color: palette.border)),
              ),
              child: Row(
                children: [
                  IconButton(
                    icon: const Icon(Icons.chevron_left, size: 18),
                    onPressed: _pageIdx > 0 ? () => setState(() => _pageIdx--) : null,
                  ),
                  Text('Page ${_pageIdx + 1} / ${_doc.pages.length}',
                      style: TextStyle(fontSize: 12, color: palette.textPrimary)),
                  IconButton(
                    icon: const Icon(Icons.chevron_right, size: 18),
                    onPressed:
                        _pageIdx < _doc.pages.length - 1 ? () => setState(() => _pageIdx++) : null,
                  ),
                  TextButton.icon(
                    onPressed: _addPage,
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Add Page'),
                  ),
                  const Spacer(),
                  Text(
                    'Width: ${widget.stylus.unit.formatPx(_penWidth)} · ${_penTool.label}',
                    style: TextStyle(fontSize: 12, color: palette.textMuted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildToolDock(EulerThemePalette palette, {required bool vertical}) {
    final toolItems = <(ActiveTool, IconData, String)>[
      (ActiveTool.pen, Icons.edit_outlined, 'Pen'),
      (ActiveTool.eraser, Icons.cleaning_services_outlined, 'Eraser'),
      (ActiveTool.lasso, Icons.gesture_outlined, 'Lasso & HWR'),
      (ActiveTool.text, Icons.title, 'Text Box'),
      (ActiveTool.latex, Icons.functions, 'LaTeX Math'),
      (ActiveTool.plot, Icons.show_chart, 'Plot Graph'),
      (ActiveTool.shape, Icons.category_outlined, 'Shapes'),
      (ActiveTool.ruler, Icons.straighten, 'Ruler'),
      (ActiveTool.pan, Icons.pan_tool_alt_outlined, 'Pan'),
    ];

    final colors = [
      const Color(0xFF0F172A),
      const Color(0xFF4338CA),
      const Color(0xFF0F766E),
      const Color(0xFFDC2626),
      const Color(0xFFD97706),
    ];

    final children = <Widget>[
      ...toolItems.map((item) {
        final selected = _activeTool == item.$1;
        return Tooltip(
          message: item.$3,
          child: IconButton(
            isSelected: selected,
            style: IconButton.styleFrom(
              backgroundColor: selected ? palette.accent.withValues(alpha: 0.14) : null,
              foregroundColor: selected ? palette.accent : palette.textPrimary,
            ),
            icon: Icon(item.$2, size: 20),
            onPressed: () => setState(() => _activeTool = item.$1),
          ),
        );
      }),
      vertical ? const Divider(height: 24) : const VerticalDivider(width: 16),
      ...colors.map((c) {
        final selected = _penColor == c;
        return GestureDetector(
          onTap: () => setState(() => _penColor = c),
          child: Container(
            margin: const EdgeInsets.all(4),
            width: 20,
            height: 20,
            decoration: BoxDecoration(
              color: c,
              shape: BoxShape.circle,
              border: Border.all(
                color: selected ? palette.accent : Colors.white,
                width: selected ? 2.5 : 1.5,
              ),
            ),
          ),
        );
      }),
      if (!vertical) ...[
        const VerticalDivider(width: 16),
        DropdownButton<PenToolType>(
          value: _penTool,
          underline: const SizedBox.shrink(),
          items: PenToolType.values
              .map((p) => DropdownMenuItem(value: p, child: Text(p.label, style: const TextStyle(fontSize: 13))))
              .toList(),
          onChanged: (v) {
            if (v != null) setState(() => _penTool = v);
          },
        ),
        SizedBox(
          width: 110,
          child: Slider(
            value: _penWidth,
            min: 1.0,
            max: 12.0,
            onChanged: (v) => setState(() => _penWidth = v),
          ),
        ),
      ],
    ];

    if (vertical) {
      return Container(
        width: 58,
        padding: const EdgeInsets.symmetric(vertical: 8),
        decoration: BoxDecoration(
          color: palette.surface,
          border: Border(right: BorderSide(color: palette.border)),
        ),
        child: SingleChildScrollView(child: Column(children: children)),
      );
    }

    return Container(
      height: 50,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: palette.surfaceElevated,
        border: Border(bottom: BorderSide(color: palette.border)),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: children),
      ),
    );
  }
}
