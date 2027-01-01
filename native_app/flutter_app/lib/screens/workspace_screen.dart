import 'dart:io';
import 'dart:math' as math;

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
  ShapeKind _activeShape = ShapeKind.rectangle;
  double _zoom = 1.0;
  int _fitTriggerId = 0;
  CanvasFitRequest _fitRequest = CanvasFitRequest.none;

  late String _activeFontFamily;
  late double _activeFontSize;

  String? _selectedObjectId;
  Set<String> _selectedStrokeIds = {};
  List<Offset> _activePathNodes = [];
  final List<NotebookPage> _undoStack = [];
  final List<NotebookPage> _redoStack = [];

  @override
  void initState() {
    super.initState();
    _doc = widget.notebook;
    _activeFontFamily = widget.stylus.defaultFontFamily;
    _activeFontSize = widget.stylus.defaultFontSize;
  }

  NotebookPage get _currentPage => _doc.pages[_pageIdx];

  CanvasObject? get _selectedObject {
    if (_selectedObjectId == null) return null;
    for (final o in _currentPage.objects) {
      if (o.id == _selectedObjectId) return o;
    }
    return null;
  }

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
    final basePaper = _currentPage.paperConfig;
    final nextNum = _doc.pages.length + 1;
    final newPaper = basePaper.pageMode == 'beamer'
        ? basePaper.copyWith(beamerTitle: 'Slide $nextNum')
        : basePaper;
    final newPage = NotebookPage(
      id: 'pg_$now',
      index: _doc.pages.length,
      paperConfig: newPaper,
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
      _activePathNodes = [];
    });
    widget.onSaveNotebook(_doc);
  }

  void _addPathNode(Offset pos) {
    setState(() {
      _activePathNodes = [..._activePathNodes, pos];
    });
  }

  void _undoPathNode() {
    if (_activePathNodes.isEmpty) return;
    setState(() {
      _activePathNodes = _activePathNodes.sublist(0, _activePathNodes.length - 1);
    });
  }

  void _finishBSplinePath({required bool closed}) {
    if (_activePathNodes.length < 2) {
      setState(() => _activePathNodes = []);
      return;
    }
    final newId = 'path_${DateTime.now().microsecondsSinceEpoch}';
    final obj = PathCanvasObject.fromAbsoluteNodes(
      id: newId,
      absNodes: List<Offset>.of(_activePathNodes),
      closed: closed,
      arrowEnd: false,
      lineStyle: _lineStyle,
      strokeColor: colorToHex(_penColor),
      strokeWidth: _penWidth,
      fillColor: closed ? colorToHex(_penColor) : null,
    );
    _mutateCurrentPage(
      _currentPage.copyWith(objects: [..._currentPage.objects, obj]),
    );
    setState(() {
      _activePathNodes = [];
      _selectedObjectId = newId;
      _selectedStrokeIds = {};
    });
  }

  void _triggerFit(CanvasFitRequest req) {
    setState(() {
      _fitRequest = req;
      _fitTriggerId++;
    });
  }

  Future<void> _convertStrokes({
    required String domain,
    List<InkStroke>? explicitStrokes,
  }) async {
    final targetStrokes = explicitStrokes ??
        (_selectedStrokeIds.isNotEmpty
            ? _currentPage.strokes.where((s) => _selectedStrokeIds.contains(s.id)).toList()
            : _currentPage.strokes);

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
            height: math.max(54.0, _activeFontSize * 2.4),
            latex: result.text.isEmpty ? r'f(x) = x^2' : result.text,
            fontSize: _activeFontSize,
            fontFamily: _activeFontFamily,
            color: colorToHex(_penColor),
          )
        : TextCanvasObject(
            id: nowId,
            x: minX,
            y: minY,
            width: width,
            height: math.max(48.0, _activeFontSize * 2.2),
            text: result.text.isEmpty ? 'Handwritten Note' : result.text,
            fontSize: _activeFontSize,
            fontFamily: _activeFontFamily,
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

  List<InkStroke> _strokesNearCursorOrSelected(Offset canvasPos) {
    if (_selectedStrokeIds.isNotEmpty) {
      return _currentPage.strokes.where((s) => _selectedStrokeIds.contains(s.id)).toList();
    }
    final nearby = _currentPage.strokes.where((s) {
      final b = s.bbox;
      return canvasPos.dx >= b.x - 140 &&
          canvasPos.dx <= b.x + b.width + 140 &&
          canvasPos.dy >= b.y - 120 &&
          canvasPos.dy <= b.y + b.height + 120;
    }).toList();
    return nearby.isNotEmpty ? nearby : _currentPage.strokes;
  }

  Future<void> _showCanvasContextMenu(Offset canvasPos, Offset globalPos) async {
    final overlay = Overlay.of(context).context.findRenderObject() as RenderBox?;
    final size = overlay?.size ?? const Size(1280, 800);
    final action = await showMenu<String>(
      context: context,
      position: RelativeRect.fromLTRB(
        globalPos.dx,
        globalPos.dy,
        size.width - globalPos.dx,
        size.height - globalPos.dy,
      ),
      items: [
        const PopupMenuItem(
          value: 'hwr_text',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.text_fields),
            title: Text('HWR → Typed Text'),
          ),
        ),
        const PopupMenuItem(
          value: 'hwr_math',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.functions),
            title: Text('HWR → LaTeX Math'),
          ),
        ),
        const PopupMenuDivider(),
        const PopupMenuItem(
          value: 'tool_lasso',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.gesture_outlined),
            title: Text('Lasso & HWR Select'),
          ),
        ),
        const PopupMenuItem(
          value: 'select_all',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.select_all),
            title: Text('Select All Strokes'),
          ),
        ),
        const PopupMenuDivider(),
        const PopupMenuItem(
          value: 'insert_text',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.title),
            title: Text('Insert Typed Text Here'),
          ),
        ),
        const PopupMenuItem(
          value: 'insert_latex',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.calculate_outlined),
            title: Text('Insert LaTeX Equation Here'),
          ),
        ),
        const PopupMenuItem(
          value: 'insert_plot',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.show_chart),
            title: Text('Insert Function Plot Here'),
          ),
        ),
        const PopupMenuItem(
          value: 'insert_beamer_block',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.view_agenda_outlined),
            title: Text('Insert Beamer Highlight Block'),
          ),
        ),
        const PopupMenuItem(
          value: 'paper_settings',
          child: ListTile(
            dense: true,
            leading: Icon(Icons.grid_on_outlined),
            title: Text('Paper, Beamer & Layout Settings'),
          ),
        ),
        if (_selectedStrokeIds.isNotEmpty || _selectedObjectId != null)
          const PopupMenuItem(
            value: 'delete_sel',
            child: ListTile(
              dense: true,
              leading: Icon(Icons.delete_outline, color: Colors.redAccent),
              title: Text('Delete Selection'),
            ),
          ),
      ],
    );

    if (!mounted || action == null) return;
    switch (action) {
      case 'hwr_text':
        await _convertStrokes(
          domain: 'text',
          explicitStrokes: _strokesNearCursorOrSelected(canvasPos),
        );
      case 'hwr_math':
        await _convertStrokes(
          domain: 'math',
          explicitStrokes: _strokesNearCursorOrSelected(canvasPos),
        );
      case 'tool_lasso':
        setState(() => _activeTool = ActiveTool.lasso);
      case 'select_all':
        setState(() {
          _activeTool = ActiveTool.lasso;
          _selectedStrokeIds = _currentPage.strokes.map((s) => s.id).toSet();
        });
      case 'insert_text':
        await _openObjectInsertDialog(canvasPos, forcedTool: ActiveTool.text);
      case 'insert_latex':
        await _openObjectInsertDialog(canvasPos, forcedTool: ActiveTool.latex);
      case 'insert_plot':
        await _openObjectInsertDialog(canvasPos, forcedTool: ActiveTool.plot);
      case 'insert_beamer_block':
        await _openObjectInsertDialog(canvasPos, forcedTool: ActiveTool.beamerBlock);
      case 'paper_settings':
        await _openPaperSettingsModal();
      case 'delete_sel':
        _deleteSelection();
    }
  }

  void _deleteSelection() {
    if (_selectedStrokeIds.isNotEmpty) {
      _mutateCurrentPage(
        _currentPage.copyWith(
          strokes:
              _currentPage.strokes.where((s) => !_selectedStrokeIds.contains(s.id)).toList(),
        ),
      );
      setState(() => _selectedStrokeIds = {});
    } else if (_selectedObjectId != null) {
      _mutateCurrentPage(
        _currentPage.copyWith(
          objects: _currentPage.objects.where((o) => o.id != _selectedObjectId).toList(),
        ),
      );
      setState(() => _selectedObjectId = null);
    }
  }

  Future<void> _editCanvasObject(CanvasObject obj) async {
    if (obj is TextCanvasObject) {
      final ctrl = TextEditingController(text: obj.text);
      var font = obj.fontFamily;
      var size = obj.fontSize;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setInner) => AlertDialog(
            title: const Text('Edit Converted / Typed Text'),
            content: SizedBox(
              width: 400,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: ctrl,
                    maxLines: 4,
                    autofocus: true,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: kCanvasFontFamilies.contains(font) ? font : 'CMU Serif',
                          decoration: const InputDecoration(labelText: 'Font Type'),
                          items: kCanvasFontFamilies
                              .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setInner(() => font = v);
                          },
                        ),
                      ),
                      const SizedBox(width: 12),
                      Text('${size.round()} pt'),
                    ],
                  ),
                  Slider(
                    value: size.clamp(8.0, 72.0),
                    min: 8,
                    max: 72,
                    onChanged: (v) => setInner(() => size = v),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
            ],
          ),
        ),
      );
      if (ok == true) {
        final updated = obj.copyWith(
          text: ctrl.text,
          fontFamily: font,
          fontSize: size,
        );
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: _currentPage.objects.map((o) => o.id == obj.id ? updated : o).toList(),
          ),
        );
      }
    } else if (obj is LatexCanvasObject) {
      final ctrl = TextEditingController(text: obj.latex);
      var size = obj.fontSize;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setInner) => AlertDialog(
            title: const Text('Edit LaTeX Equation'),
            content: SizedBox(
              width: 400,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: ctrl,
                    maxLines: 3,
                    autofocus: true,
                    decoration: const InputDecoration(border: OutlineInputBorder()),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Text('Equation Size'),
                      Expanded(
                        child: Slider(
                          value: size.clamp(10.0, 72.0),
                          min: 10,
                          max: 72,
                          onChanged: (v) => setInner(() => size = v),
                        ),
                      ),
                      Text('${size.round()} pt'),
                    ],
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
            ],
          ),
        ),
      );
      if (ok == true) {
        final updated = obj.copyWith(latex: ctrl.text, fontSize: size);
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: _currentPage.objects.map((o) => o.id == obj.id ? updated : o).toList(),
          ),
        );
      }
    } else if (obj is BeamerBlockCanvasObject) {
      await _openBeamerBlockDialog(Offset(obj.x, obj.y), existing: obj);
    }
  }

  Future<void> _openBeamerBlockDialog(
    Offset pos, {
    BeamerBlockCanvasObject? existing,
  }) async {
    var kind = existing?.blockKind ?? BeamerBlockKind.theorem;
    final titleCtrl = TextEditingController(
      text: existing?.title ?? 'Theorem / Key Point',
    );
    final bodyCtrl = TextEditingController(
      text: existing?.body ?? 'Concise scientific statement or bullet summary.',
    );
    final latexCtrl = TextEditingController(text: existing?.latex ?? '');
    var font = existing?.fontFamily ?? _activeFontFamily;
    var size = existing?.fontSize ?? 16.0;
    var accentHex = existing?.accentColor ?? colorToHex(kind.defaultColor);

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: Text(existing == null ? 'Insert Beamer Highlight Block' : 'Edit Beamer Block'),
          content: SizedBox(
            width: 440,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Block Environment', style: TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: BeamerBlockKind.values.map((k) {
                      return ChoiceChip(
                        selected: kind == k,
                        avatar: CircleAvatar(backgroundColor: k.defaultColor, radius: 7),
                        label: Text(k.label),
                        onSelected: (_) => setInner(() {
                          kind = k;
                          accentHex = colorToHex(k.defaultColor);
                        }),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: titleCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Block Header Title',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: bodyCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Body Content',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: latexCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Optional Display Equation (LaTeX)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: kCanvasFontFamilies.contains(font) ? font : 'Sans Serif',
                          decoration: const InputDecoration(labelText: 'Font Type'),
                          items: kCanvasFontFamilies
                              .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setInner(() => font = v);
                          },
                        ),
                      ),
                      const SizedBox(width: 12),
                      Text('${size.round()} pt'),
                    ],
                  ),
                  Slider(
                    value: size.clamp(10.0, 42.0),
                    min: 10,
                    max: 42,
                    onChanged: (v) => setInner(() => size = v),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save Block')),
          ],
        ),
      ),
    );

    if (ok == true) {
      if (existing != null) {
        final updated = existing.copyWith(
          blockKind: kind,
          title: titleCtrl.text.trim(),
          body: bodyCtrl.text.trim(),
          latex: latexCtrl.text.trim(),
          fontFamily: font,
          fontSize: size,
          accentColor: accentHex,
        );
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: _currentPage.objects.map((o) => o.id == existing.id ? updated : o).toList(),
          ),
        );
      } else {
        final newId = 'blk_${DateTime.now().microsecondsSinceEpoch}';
        _mutateCurrentPage(
          _currentPage.copyWith(
            objects: [
              ..._currentPage.objects,
              BeamerBlockCanvasObject(
                id: newId,
                x: pos.dx,
                y: pos.dy,
                width: 480,
                height: 130,
                blockKind: kind,
                title: titleCtrl.text.trim(),
                body: bodyCtrl.text.trim(),
                latex: latexCtrl.text.trim(),
                fontFamily: font,
                fontSize: size,
                accentColor: accentHex,
              ),
            ],
          ),
        );
        setState(() => _selectedObjectId = newId);
      }
    }
  }

  Future<void> _openObjectInsertDialog(Offset pos, {ActiveTool? forcedTool}) async {
    final tool = forcedTool ?? _activeTool;
    if (tool == ActiveTool.text) {
      final ctrl = TextEditingController();
      var font = _activeFontFamily;
      var size = _activeFontSize;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setInner) => AlertDialog(
            title: const Text('Insert Typed Note'),
            content: SizedBox(
              width: 400,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: ctrl,
                    maxLines: 3,
                    autofocus: true,
                    decoration:
                        const InputDecoration(hintText: 'Enter scientific note or derivation...'),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: kCanvasFontFamilies.contains(font) ? font : 'CMU Serif',
                    decoration: const InputDecoration(labelText: 'Font Type'),
                    items: kCanvasFontFamilies
                        .map((f) => DropdownMenuItem(value: f, child: Text(f)))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setInner(() => font = v);
                    },
                  ),
                  Row(
                    children: [
                      const Text('Size'),
                      Expanded(
                        child: Slider(
                          value: size.clamp(8.0, 72.0),
                          min: 8,
                          max: 72,
                          onChanged: (v) => setInner(() => size = v),
                        ),
                      ),
                      Text('${size.round()} pt'),
                    ],
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Insert')),
            ],
          ),
        ),
      );
      if (ok == true && ctrl.text.trim().isNotEmpty) {
        setState(() {
          _activeFontFamily = font;
          _activeFontSize = size;
        });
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
                fontFamily: font,
                fontSize: size,
                color: colorToHex(_penColor),
              ),
            ],
          ),
        );
      }
    } else if (tool == ActiveTool.latex) {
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
                fontSize: _activeFontSize,
                fontFamily: _activeFontFamily,
                color: colorToHex(_penColor),
              ),
            ],
          ),
        );
      }
    } else if (tool == ActiveTool.plot) {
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
                  decoration: const InputDecoration(
                      labelText: 'Expression (e.g. x^2, sin(x), 2cos(3theta))'),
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
    } else if (tool == ActiveTool.beamerBlock) {
      await _openBeamerBlockDialog(pos);
    }
  }

  Future<void> _openPaperSettingsModal() async {
    var cfg = _currentPage.paperConfig;
    final unit = widget.stylus.unit;
    final wCtrl = TextEditingController(text: unit.fromPx(cfg.width).toStringAsFixed(1));
    final hCtrl = TextEditingController(text: unit.fromPx(cfg.height).toStringAsFixed(1));
    final frameTitleCtrl = TextEditingController(text: cfg.beamerTitle);
    final frameSubCtrl = TextEditingController(text: cfg.beamerSubtitle);
    final authorCtrl = TextEditingController(text: cfg.beamerAuthor);
    final runTitleCtrl = TextEditingController(text: cfg.beamerRunningTitle);

    const paperSwatches = <(String, String, String)>[
      ('Pure White', '#FFFFFF', '#CBD5E1'),
      ('Warm Cream', '#FCF8EE', '#D9CBB3'),
      ('Soft Sage', '#F6FBF8', '#BED4C8'),
      ('Blueprint', '#EFF6FF', '#93C5FD'),
      ('Midnight', '#0F172A', '#334155'),
    ];

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: const Text('Paper, Canvas Mode & Layout Settings'),
          content: SizedBox(
            width: 540,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Workspace Surface Mode', style: TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(
                        value: 'paper',
                        icon: Icon(Icons.description_outlined, size: 16),
                        label: Text('Paper'),
                      ),
                      ButtonSegment(
                        value: 'canvas',
                        icon: Icon(Icons.dashboard_outlined, size: 16),
                        label: Text('Canvas Board'),
                      ),
                      ButtonSegment(
                        value: 'beamer',
                        icon: Icon(Icons.slideshow_outlined, size: 16),
                        label: Text('Beamer Slide'),
                      ),
                    ],
                    selected: {
                      cfg.pageMode == 'beamer'
                          ? 'beamer'
                          : (cfg.pageMode == 'canvas' ? 'canvas' : 'paper')
                    },
                    onSelectionChanged: (s) {
                      final nextMode = s.first;
                      setInner(() {
                        if (nextMode == 'beamer') {
                          cfg = cfg.copyWith(
                            pageMode: 'beamer',
                            sizeId: cfg.sizeId.startsWith('beamer') ? cfg.sizeId : 'beamer16x9',
                            orientation: 'landscape',
                            width: cfg.sizeId == 'beamer4x3' ? 1024.0 : 1280.0,
                            height: cfg.sizeId == 'beamer16x10'
                                ? 800.0
                                : (cfg.sizeId == 'beamer4x3' ? 768.0 : 720.0),
                            templateId: 'blank',
                            showMargins: false,
                            showBeamerChrome: true,
                          );
                        } else if (nextMode == 'canvas' && cfg.width < 1400) {
                          cfg = cfg.copyWith(
                            pageMode: 'canvas',
                            sizeId: 'board',
                            width: 2400.0,
                            height: 1800.0,
                            templateId: 'dotted',
                            showMargins: false,
                          );
                        } else if (nextMode == 'paper' &&
                            (cfg.sizeId == 'board' || cfg.sizeId.startsWith('beamer'))) {
                          cfg = cfg.copyWith(
                            pageMode: 'paper',
                            sizeId: 'a4',
                            width: 794.0,
                            height: 1123.0,
                            orientation: 'portrait',
                            showMargins: true,
                          );
                        } else {
                          cfg = cfg.copyWith(
                            pageMode: nextMode,
                            showMargins: nextMode == 'paper',
                          );
                        }
                        wCtrl.text = unit.fromPx(cfg.width).toStringAsFixed(1);
                        hCtrl.text = unit.fromPx(cfg.height).toStringAsFixed(1);
                      });
                    },
                  ),
                  const SizedBox(height: 16),

                  if (cfg.pageMode == 'beamer') ...[
                    const Text('Beamer Theme & Frame Header / Footer',
                        style: TextStyle(fontWeight: FontWeight.w600)),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: kBeamerThemes.map((bt) {
                        return ChoiceChip(
                          selected: cfg.beamerTheme == bt.id,
                          avatar: CircleAvatar(backgroundColor: bt.primary, radius: 7),
                          label: Text(bt.label),
                          onSelected: (_) => setInner(() => cfg = cfg.copyWith(beamerTheme: bt.id)),
                        );
                      }).toList(),
                    ),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Show Beamer Header Banner & Footer Infoline'),
                      value: cfg.showBeamerChrome,
                      onChanged: (v) => setInner(() => cfg = cfg.copyWith(showBeamerChrome: v)),
                    ),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: frameTitleCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Frame Title',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            onChanged: (v) => cfg = cfg.copyWith(beamerTitle: v),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: frameSubCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Frame Subtitle',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            onChanged: (v) => cfg = cfg.copyWith(beamerSubtitle: v),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: authorCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Presenter / Author',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            onChanged: (v) => cfg = cfg.copyWith(beamerAuthor: v),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: runTitleCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Running Deck Title',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            onChanged: (v) => cfg = cfg.copyWith(beamerRunningTitle: v),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                  ],

                  const Text('Paper Size & Orientation', style: TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    isExpanded: true,
                    value: kPaperSizePresets.any((p) => p.id == cfg.sizeId)
                        ? cfg.sizeId
                        : 'custom',
                    decoration: const InputDecoration(
                      labelText: 'Size Preset',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: kPaperSizePresets
                        .map((p) => DropdownMenuItem(
                              value: p.id,
                              child: Text(p.label, overflow: TextOverflow.ellipsis),
                            ))
                        .toList(),
                    onChanged: (id) {
                      if (id == null) return;
                      final preset = kPaperSizePresets.firstWhere((p) => p.id == id);
                      setInner(() {
                        final nextMode = id.startsWith('beamer')
                            ? 'beamer'
                            : (id == 'board' ? 'canvas' : cfg.pageMode);
                        final isLand =
                            nextMode == 'beamer' ? true : (cfg.orientation == 'landscape');
                        final w = id == 'custom'
                            ? cfg.width
                            : (isLand
                                ? math.max(preset.width, preset.height)
                                : math.min(preset.width, preset.height));
                        final h = id == 'custom'
                            ? cfg.height
                            : (isLand
                                ? math.min(preset.width, preset.height)
                                : math.max(preset.width, preset.height));
                        cfg = cfg.copyWith(
                          sizeId: id,
                          width: w,
                          height: h,
                          orientation: isLand ? 'landscape' : 'portrait',
                          pageMode: nextMode,
                        );
                        wCtrl.text = unit.fromPx(cfg.width).toStringAsFixed(1);
                        hCtrl.text = unit.fromPx(cfg.height).toStringAsFixed(1);
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'portrait', label: Text('Portrait')),
                      ButtonSegment(value: 'landscape', label: Text('Landscape')),
                    ],
                    selected: {cfg.orientation == 'landscape' ? 'landscape' : 'portrait'},
                    onSelectionChanged: (s) {
                      final nextOrient = s.first;
                      if (nextOrient == cfg.orientation) return;
                      setInner(() {
                        cfg = cfg.copyWith(
                          orientation: nextOrient,
                          width: cfg.height,
                          height: cfg.width,
                        );
                        wCtrl.text = unit.fromPx(cfg.width).toStringAsFixed(1);
                        hCtrl.text = unit.fromPx(cfg.height).toStringAsFixed(1);
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: wCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: InputDecoration(
                            labelText: 'Width (${unit.wire})',
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                          onChanged: (val) {
                            final parsed = double.tryParse(val);
                            if (parsed != null && parsed > 0) {
                              cfg = cfg.copyWith(
                                sizeId: 'custom',
                                width: unit.toPx(parsed).clamp(240.0, 6000.0),
                              );
                            }
                          },
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: TextField(
                          controller: hCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: InputDecoration(
                            labelText: 'Height (${unit.wire})',
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                          onChanged: (val) {
                            final parsed = double.tryParse(val);
                            if (parsed != null && parsed > 0) {
                              cfg = cfg.copyWith(
                                sizeId: 'custom',
                                height: unit.toPx(parsed).clamp(240.0, 6000.0),
                              );
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  const Text('Paper Pattern & Background', style: TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: ['blank', 'ruled', 'grid', 'dotted', 'cornell', 'engineering']
                        .map((tpl) {
                      return ChoiceChip(
                        selected: cfg.templateId == tpl,
                        label: Text(tpl),
                        onSelected: (_) => setInner(() => cfg = cfg.copyWith(templateId: tpl)),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: paperSwatches.map((sw) {
                      final selected =
                          cfg.backgroundColor.toUpperCase() == sw.$2.toUpperCase();
                      return ChoiceChip(
                        selected: selected,
                        avatar: CircleAvatar(
                          backgroundColor: hexToColor(sw.$2),
                          radius: 8,
                        ),
                        label: Text(sw.$1),
                        onSelected: (_) => setInner(() {
                          cfg = cfg.copyWith(backgroundColor: sw.$2, gridColor: sw.$3);
                        }),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),

                  const Text('Layout & Margin Controls', style: TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 6),
                  Text('Grid Spacing: ${unit.formatPx(cfg.gridSpacing)}'),
                  Slider(
                    value: cfg.gridSpacing.clamp(12.0, 64.0),
                    min: 12,
                    max: 64,
                    onChanged: (v) => setInner(() => cfg = cfg.copyWith(gridSpacing: v)),
                  ),
                  Text('Grid Line Opacity: ${(cfg.gridOpacity * 100).round()}%'),
                  Slider(
                    value: cfg.gridOpacity.clamp(0.15, 1.0),
                    min: 0.15,
                    max: 1.0,
                    onChanged: (v) => setInner(() => cfg = cfg.copyWith(gridOpacity: v)),
                  ),
                  if (cfg.pageMode == 'paper') ...[
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Show Vertical Margin Guide'),
                      value: cfg.showMargins,
                      onChanged: (v) => setInner(() => cfg = cfg.copyWith(showMargins: v)),
                    ),
                    if (cfg.showMargins) ...[
                      Text('Margin Offset: ${unit.formatPx(cfg.marginLeft)}'),
                      Slider(
                        value: cfg.marginLeft.clamp(36.0, 180.0),
                        min: 36,
                        max: 180,
                        onChanged: (v) => setInner(() => cfg = cfg.copyWith(marginLeft: v)),
                      ),
                    ],
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            OutlinedButton(
              onPressed: () {
                setState(() {
                  _doc = _doc.copyWith(
                    mode: cfg.pageMode == 'canvas'
                        ? 'canvas'
                        : (cfg.pageMode == 'beamer' ? 'beamer' : 'notebook'),
                    paperConfig: cfg,
                    pages: _doc.pages.map((p) => p.copyWith(paperConfig: cfg)).toList(),
                    updatedAt: DateTime.now().millisecondsSinceEpoch,
                  );
                });
                widget.onSaveNotebook(_doc);
                Navigator.pop(ctx);
                _triggerFit(CanvasFitRequest.centerPage);
              },
              child: const Text('Apply to All Pages'),
            ),
            FilledButton(
              onPressed: () {
                _mutateCurrentPage(_currentPage.copyWith(paperConfig: cfg));
                Navigator.pop(ctx);
                _triggerFit(CanvasFitRequest.centerPage);
              },
              child: const Text('Apply to Page'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openPresenterMode() async {
    var slideIndex = _pageIdx;
    final focusNode = FocusNode();
    await showDialog<void>(
      context: context,
      barrierColor: Colors.black,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSlide) {
          final currentSlide = _doc.pages[slideIndex];
          return Dialog.fullscreen(
            backgroundColor: const Color(0xFF090D16),
            child: KeyboardListener(
              focusNode: focusNode,
              autofocus: true,
              onKeyEvent: (ev) {
                if (ev is! KeyDownEvent) return;
                if (ev.logicalKey == LogicalKeyboardKey.arrowRight ||
                    ev.logicalKey == LogicalKeyboardKey.space ||
                    ev.logicalKey == LogicalKeyboardKey.pageDown) {
                  if (slideIndex < _doc.pages.length - 1) {
                    setSlide(() => slideIndex++);
                  }
                } else if (ev.logicalKey == LogicalKeyboardKey.arrowLeft ||
                    ev.logicalKey == LogicalKeyboardKey.pageUp) {
                  if (slideIndex > 0) {
                    setSlide(() => slideIndex--);
                  }
                } else if (ev.logicalKey == LogicalKeyboardKey.escape) {
                  Navigator.pop(ctx);
                }
              },
              child: Stack(
                children: [
                  Positioned.fill(
                    child: InkCanvasViewport(
                      page: currentSlide,
                      pageIndex: slideIndex,
                      totalPages: _doc.pages.length,
                      readOnly: true,
                      activeTool: ActiveTool.pan,
                      penTool: _penTool,
                      penColor: _penColor,
                      penWidth: _penWidth,
                      lineStyle: _lineStyle,
                      activeShape: _activeShape,
                      stylus: widget.stylus,
                      zoom: 1.0,
                      selectedObjectId: null,
                      selectedStrokeIds: const {},
                      onCommitStroke: (_) {},
                      onEraseStrokes: (_) {},
                      onSelectStrokes: (_) {},
                      onAddObject: (_) {},
                      onUpdateObject: (_) {},
                      onSelectObject: (_) {},
                    ),
                  ),
                  Positioned(
                    bottom: 20,
                    left: 0,
                    right: 0,
                    child: Center(
                      child: Material(
                        color: const Color(0xFF111827).withValues(alpha: 0.90),
                        borderRadius: BorderRadius.circular(24),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(
                                color: Colors.white,
                                icon: const Icon(Icons.chevron_left),
                                onPressed:
                                    slideIndex > 0 ? () => setSlide(() => slideIndex--) : null,
                              ),
                              Text(
                                'Slide ${slideIndex + 1} / ${_doc.pages.length}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              IconButton(
                                color: Colors.white,
                                icon: const Icon(Icons.chevron_right),
                                onPressed: slideIndex < _doc.pages.length - 1
                                    ? () => setSlide(() => slideIndex++)
                                    : null,
                              ),
                              const SizedBox(width: 8),
                              TextButton.icon(
                                onPressed: () => Navigator.pop(ctx),
                                icon: const Icon(Icons.close, color: Colors.white70, size: 16),
                                label: const Text('Exit (Esc)',
                                    style: TextStyle(color: Colors.white70)),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    focusNode.dispose();
  }

  Future<void> _openExportModal() async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Export Notebook & Slides'),
        content: SizedBox(
          width: 380,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_outlined),
                title: const Text('Export Vector PDF'),
                subtitle: const Text('Sharp vector strokes, Beamer chrome, shapes, B-splines & equations'),
                onTap: () async {
                  Navigator.pop(ctx);
                  await _exportVectorPdf();
                },
              ),
              ListTile(
                leading: const Icon(Icons.slideshow_outlined),
                title: const Text('Export LaTeX Beamer Deck (.tex)'),
                subtitle: const Text('Compilable \\documentclass{beamer} source with frames & blocks'),
                onTap: () async {
                  Navigator.pop(ctx);
                  await _exportBeamerTex();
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

  Future<void> _exportBeamerTex() async {
    final baseCfg = _doc.pages.isNotEmpty ? _doc.pages.first.paperConfig : _doc.paperConfig;
    final themeName = switch (baseCfg.beamerTheme) {
      'berkeley' => 'Berkeley',
      'metropolis' => 'metropolis',
      'cambridge' => 'CambridgeUS',
      'emerald' => 'Boadilla',
      _ => 'Madrid',
    };
    final buf = StringBuffer()
      ..writeln(r'\documentclass{beamer}')
      ..writeln('\\usetheme{$themeName}')
      ..writeln(r'\usepackage{amsmath,amssymb,tikz}')
      ..writeln('\\title{${_doc.title}}')
      ..writeln('\\author{${baseCfg.beamerAuthor.isEmpty ? "EulerPad Author" : baseCfg.beamerAuthor}}')
      ..writeln('\\begin{document}')
      ..writeln();

    for (var i = 0; i < _doc.pages.length; i++) {
      final pg = _doc.pages[i];
      final frameTitle = pg.paperConfig.beamerTitle.isNotEmpty
          ? pg.paperConfig.beamerTitle
          : 'Slide ${i + 1}';
      final frameSub = pg.paperConfig.beamerSubtitle;
      buf.writeln('\\begin{frame}{$frameTitle}{$frameSub}');
      for (final o in pg.objects) {
        switch (o) {
          case BeamerBlockCanvasObject b:
            final env = switch (b.blockKind) {
              BeamerBlockKind.alert => 'alertblock',
              BeamerBlockKind.example => 'exampleblock',
              _ => 'block',
            };
            buf.writeln('\\begin{$env}{${b.title}}');
            if (b.body.trim().isNotEmpty) buf.writeln(b.body.trim());
            if (b.latex.trim().isNotEmpty) buf.writeln('\\[ ${b.latex.trim()} \\]');
            buf.writeln('\\end{$env}');
          case LatexCanvasObject l:
            buf.writeln('\\[ ${l.latex} \\]');
          case TextCanvasObject t:
            buf.writeln('${t.text}\n');
          case PlotCanvasObject p:
            buf.writeln('% Plot: ${p.title} -> ${p.expression}');
          case ShapeCanvasObject s:
            buf.writeln('% Shape: ${s.shapeKind.label} (${s.lineStyle.wire})');
          case PathCanvasObject p:
            buf.writeln('% B-Spline Path with ${p.points.length} nodes (${p.lineStyle.wire})');
        }
      }
      buf.writeln('\\end{frame}\n');
    }
    buf.writeln(r'\end{document}');

    final path = await FilePicker.platform.saveFile(
      dialogTitle: 'Export LaTeX Beamer Source',
      fileName: '${_doc.title.replaceAll(' ', '_')}.tex',
      type: FileType.custom,
      allowedExtensions: const ['tex'],
    );
    if (path != null) {
      await File(path).writeAsString(buf.toString());
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Exported Beamer .tex to $path')),
        );
      }
    }
  }

  PdfColor _toPdfColor(String hex) {
    final c = hexToColor(hex);
    return PdfColor(c.r, c.g, c.b);
  }

  Future<void> _exportVectorPdf() async {
    final pdf = pw.Document();
    for (var idx = 0; idx < _doc.pages.length; idx++) {
      final page = _doc.pages[idx];
      final cfg = page.paperConfig;
      final isBeamer = cfg.pageMode == 'beamer';
      final bTheme = resolveBeamerTheme(cfg.beamerTheme);
      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat(cfg.width, cfg.height),
          build: (pw.Context ctx) {
            return pw.Stack(
              children: [
                if (isBeamer && cfg.showBeamerChrome) ...[
                  pw.Positioned(
                    left: 0,
                    top: 0,
                    child: pw.Container(
                      width: cfg.width,
                      height: 76,
                      color: PdfColor(bTheme.primary.r, bTheme.primary.g, bTheme.primary.b),
                      padding: const pw.EdgeInsets.symmetric(horizontal: 24, vertical: 14),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text(
                            cfg.beamerTitle.isNotEmpty ? cfg.beamerTitle : 'Slide ${idx + 1}',
                            style: pw.TextStyle(
                              color: PdfColors.white,
                              fontSize: 20,
                              fontWeight: pw.FontWeight.bold,
                            ),
                          ),
                          if (cfg.beamerSubtitle.isNotEmpty)
                            pw.Text(
                              cfg.beamerSubtitle,
                              style: const pw.TextStyle(color: PdfColors.white, fontSize: 12),
                            ),
                        ],
                      ),
                    ),
                  ),
                ],
                pw.CustomPaint(
                  size: PdfPoint(cfg.width, cfg.height),
                  painter: (canvas, size) {
                    for (final s in page.strokes) {
                      if (s.points.length < 2) continue;
                      canvas.setStrokeColor(_toPdfColor(s.color));
                      canvas.setLineWidth(s.baseWidth);
                      canvas.moveTo(s.points.first.x, size.y - s.points.first.y);
                      for (var i = 1; i < s.points.length; i++) {
                        canvas.lineTo(s.points[i].x, size.y - s.points[i].y);
                      }
                      canvas.strokePath();
                    }
                    for (final o in page.objects) {
                      if (o is PathCanvasObject && o.points.length >= 2) {
                        canvas.setStrokeColor(_toPdfColor(o.strokeColor));
                        canvas.setLineWidth(o.strokeWidth);
                        canvas.moveTo(o.x + o.points.first.x, size.y - (o.y + o.points.first.y));
                        for (var i = 1; i < o.points.length; i++) {
                          canvas.lineTo(o.x + o.points[i].x, size.y - (o.y + o.points[i].y));
                        }
                        if (o.closed) canvas.closePath();
                        canvas.strokePath();
                      } else if (o is ShapeCanvasObject) {
                        canvas.setStrokeColor(_toPdfColor(o.strokeColor));
                        canvas.setLineWidth(o.strokeWidth);
                        if (o.shapeKind == ShapeKind.line || o.shapeKind == ShapeKind.arrow) {
                          canvas.moveTo(o.x + o.startX * o.width, size.y - (o.y + o.startY * o.height));
                          canvas.lineTo(o.x + o.endX * o.width, size.y - (o.y + o.endY * o.height));
                          canvas.strokePath();
                        } else {
                          canvas.drawRect(o.x, size.y - (o.y + o.height), o.width, o.height);
                          canvas.strokePath();
                        }
                      }
                    }
                  },
                ),
                ...page.objects.map((o) {
                  if (o is PathCanvasObject || o is ShapeCanvasObject) {
                    return pw.Positioned(left: 0, top: 0, child: pw.SizedBox.shrink());
                  }
                  if (o is BeamerBlockCanvasObject) {
                    return pw.Positioned(
                      left: o.x,
                      top: o.y,
                      child: pw.Container(
                        width: o.width,
                        padding: const pw.EdgeInsets.all(10),
                        decoration: pw.BoxDecoration(
                          border: pw.Border.all(color: _toPdfColor(o.accentColor), width: 1.5),
                          borderRadius: pw.BorderRadius.circular(6),
                        ),
                        child: pw.Column(
                          crossAxisAlignment: pw.CrossAxisAlignment.start,
                          children: [
                            pw.Text(o.title,
                                style: pw.TextStyle(
                                    fontWeight: pw.FontWeight.bold,
                                    fontSize: 13,
                                    color: _toPdfColor(o.accentColor))),
                            if (o.body.isNotEmpty)
                              pw.Text(o.body, style: pw.TextStyle(fontSize: o.fontSize * 0.85)),
                            if (o.latex.isNotEmpty)
                              pw.Text(o.latex, style: pw.TextStyle(fontSize: o.fontSize)),
                          ],
                        ),
                      ),
                    );
                  }
                  final (label, sz) = switch (o) {
                    TextCanvasObject t => (t.text, t.fontSize),
                    LatexCanvasObject l => (l.latex, l.fontSize),
                    PlotCanvasObject p => ('${p.title}: ${p.expression}', 12.0),
                    _ => ('', 12.0),
                  };
                  return pw.Positioned(
                    left: o.x,
                    top: o.y,
                    child: pw.Text(label, style: pw.TextStyle(fontSize: sz)),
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
    final selObj = _selectedObject;

    final canvasArea = Stack(
      children: [
        InkCanvasViewport(
          page: _currentPage,
          pageIndex: _pageIdx,
          totalPages: _doc.pages.length,
          activeTool: _activeTool,
          penTool: _penTool,
          penColor: _penColor,
          penWidth: _penWidth,
          lineStyle: _lineStyle,
          activeShape: _activeShape,
          stylus: widget.stylus,
          zoom: _zoom,
          fitTriggerId: _fitTriggerId,
          fitRequest: _fitRequest,
          selectedObjectId: _selectedObjectId,
          selectedStrokeIds: _selectedStrokeIds,
          activePathNodes: _activePathNodes,
          onZoomChanged: (z) {
            if ((z - _zoom).abs() > 0.008) {
              setState(() => _zoom = z);
            }
          },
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
          onSelectStrokes: (ids) => setState(() {
            _selectedStrokeIds = ids;
            if (ids.isNotEmpty) _selectedObjectId = null;
          }),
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
          onSelectObject: (id) => setState(() {
            _selectedObjectId = id;
            if (id != null) _selectedStrokeIds = {};
          }),
          onEditObject: _editCanvasObject,
          onTapPlaceTool: _openObjectInsertDialog,
          onAddPathNode: _addPathNode,
          onFinishPathOpen: () => _finishBSplinePath(closed: false),
          onFinishPathClosed: () => _finishBSplinePath(closed: true),
          onContextMenuRequest: _showCanvasContextMenu,
        ),

        // Floating Inkscape B-Spline Path Builder Bar
        if (_activeTool == ActiveTool.bspline)
          Positioned(
            bottom: 14,
            left: 16,
            right: 16,
            child: Center(
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        _activePathNodes.isEmpty
                            ? 'B-Spline: Click canvas to place curve nodes (double-click to finish)'
                            : 'B-Spline Nodes: ${_activePathNodes.length}',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                      ),
                      if (_activePathNodes.isNotEmpty) ...[
                        TextButton.icon(
                          onPressed: _undoPathNode,
                          icon: const Icon(Icons.undo, size: 15),
                          label: const Text('Undo Node'),
                        ),
                        FilledButton.tonal(
                          onPressed: _activePathNodes.length >= 2
                              ? () => _finishBSplinePath(closed: false)
                              : null,
                          child: const Text('Finish Open'),
                        ),
                        FilledButton(
                          onPressed: _activePathNodes.length >= 3
                              ? () => _finishBSplinePath(closed: true)
                              : null,
                          child: const Text('Close & Fill'),
                        ),
                        IconButton(
                          tooltip: 'Discard Path',
                          icon: const Icon(Icons.close, size: 18),
                          onPressed: () => setState(() => _activePathNodes = []),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),

        // Floating Combined Lasso + HWR + Font Action Bar when strokes are lassoed
        if (_selectedStrokeIds.isNotEmpty)
          Positioned(
            top: 14,
            left: 16,
            right: 16,
            child: Center(
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        '${_selectedStrokeIds.length} strokes',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      DropdownButton<String>(
                        value: kCanvasFontFamilies.contains(_activeFontFamily)
                            ? _activeFontFamily
                            : 'CMU Serif',
                        isDense: true,
                        underline: const SizedBox.shrink(),
                        items: kCanvasFontFamilies
                            .map((f) => DropdownMenuItem(
                                  value: f,
                                  child: Text(f, style: const TextStyle(fontSize: 12)),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _activeFontFamily = v);
                        },
                      ),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            visualDensity: VisualDensity.compact,
                            icon: const Icon(Icons.remove, size: 16),
                            onPressed: () => setState(
                                () => _activeFontSize = math.max(8.0, _activeFontSize - 2)),
                          ),
                          Text('${_activeFontSize.round()}pt',
                              style: const TextStyle(fontSize: 12)),
                          IconButton(
                            visualDensity: VisualDensity.compact,
                            icon: const Icon(Icons.add, size: 16),
                            onPressed: () => setState(
                                () => _activeFontSize = math.min(96.0, _activeFontSize + 2)),
                          ),
                        ],
                      ),
                      FilledButton.icon(
                        onPressed: () => _convertStrokes(domain: 'text'),
                        icon: const Icon(Icons.text_fields, size: 16),
                        label: const Text('HWR → Text'),
                      ),
                      FilledButton.tonalIcon(
                        onPressed: () => _convertStrokes(domain: 'math'),
                        icon: const Icon(Icons.functions, size: 16),
                        label: const Text('HWR → LaTeX'),
                      ),
                      IconButton(
                        tooltip: 'Delete Selected Strokes',
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                        onPressed: _deleteSelection,
                      ),
                      IconButton(
                        tooltip: 'Clear Selection',
                        icon: const Icon(Icons.close, size: 18),
                        onPressed: () => setState(() => _selectedStrokeIds = {}),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),

        // Floating Object Font & Size Inspector when a Text or LaTeX block is selected
        if (_selectedStrokeIds.isEmpty &&
            (selObj is TextCanvasObject || selObj is LatexCanvasObject))
          Positioned(
            top: 14,
            left: 16,
            right: 16,
            child: Center(
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (selObj is TextCanvasObject)
                        DropdownButton<String>(
                          value: kCanvasFontFamilies.contains(selObj.fontFamily)
                              ? selObj.fontFamily
                              : 'CMU Serif',
                          isDense: true,
                          underline: const SizedBox.shrink(),
                          items: kCanvasFontFamilies
                              .map((f) => DropdownMenuItem(
                                    value: f,
                                    child: Text(f, style: const TextStyle(fontSize: 12)),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            if (v == null) return;
                            final updated = selObj.copyWith(fontFamily: v);
                            _mutateCurrentPage(
                              _currentPage.copyWith(
                                objects: _currentPage.objects
                                    .map((o) => o.id == selObj.id ? updated : o)
                                    .toList(),
                              ),
                            );
                          },
                        ),
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        icon: const Icon(Icons.text_decrease, size: 17),
                        onPressed: () {
                          final current = selObj;
                          if (current == null) return;
                          final CanvasObject updated = current is TextCanvasObject
                              ? current.copyWith(fontSize: math.max(8.0, current.fontSize - 2))
                              : current is LatexCanvasObject
                                  ? current.copyWith(fontSize: math.max(10.0, current.fontSize - 2))
                                  : current;
                          _mutateCurrentPage(
                            _currentPage.copyWith(
                              objects: _currentPage.objects
                                  .map((o) => o.id == current.id ? updated : o)
                                  .toList(),
                            ),
                          );
                        },
                      ),
                      Text(
                        '${(selObj is TextCanvasObject ? selObj.fontSize : (selObj as LatexCanvasObject).fontSize).round()} pt',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        icon: const Icon(Icons.text_increase, size: 17),
                        onPressed: () {
                          final current = selObj;
                          if (current == null) return;
                          final CanvasObject updated = current is TextCanvasObject
                              ? current.copyWith(fontSize: math.min(96.0, current.fontSize + 2))
                              : current is LatexCanvasObject
                                  ? current.copyWith(fontSize: math.min(96.0, current.fontSize + 2))
                                  : current;
                          _mutateCurrentPage(
                            _currentPage.copyWith(
                              objects: _currentPage.objects
                                  .map((o) => o.id == current.id ? updated : o)
                                  .toList(),
                            ),
                          );
                        },
                      ),
                      TextButton.icon(
                        onPressed: () {
                          final current = selObj;
                          if (current != null) _editCanvasObject(current);
                        },
                        icon: const Icon(Icons.edit_outlined, size: 16),
                        label: const Text('Edit'),
                      ),
                      IconButton(
                        tooltip: 'Delete Object',
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent, size: 18),
                        onPressed: _deleteSelection,
                      ),
                      IconButton(
                        tooltip: 'Done',
                        icon: const Icon(Icons.close, size: 17),
                        onPressed: () => setState(() => _selectedObjectId = null),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),

        // Floating Shape & B-Spline Path Style/Thickness Inspector
        if (_selectedStrokeIds.isEmpty &&
            (selObj is ShapeCanvasObject || selObj is PathCanvasObject))
          Positioned(
            top: 14,
            left: 16,
            right: 16,
            child: Center(
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (selObj is ShapeCanvasObject)
                        DropdownButton<ShapeKind>(
                          value: selObj.shapeKind,
                          isDense: true,
                          underline: const SizedBox.shrink(),
                          items: ShapeKind.values
                              .map((k) => DropdownMenuItem(
                                    value: k,
                                    child: Text(k.label, style: const TextStyle(fontSize: 12)),
                                  ))
                              .toList(),
                          onChanged: (k) {
                            if (k == null) return;
                            final updated = selObj.copyWith(shapeKind: k);
                            _mutateCurrentPage(_currentPage.copyWith(
                              objects: _currentPage.objects
                                  .map((o) => o.id == selObj.id ? updated : o)
                                  .toList(),
                            ));
                          },
                        ),
                      DropdownButton<LineStyle>(
                        value: selObj is ShapeCanvasObject
                            ? selObj.lineStyle
                            : (selObj as PathCanvasObject).lineStyle,
                        isDense: true,
                        underline: const SizedBox.shrink(),
                        items: LineStyle.values
                            .map((ls) => DropdownMenuItem(
                                  value: ls,
                                  child: Text(ls.label, style: const TextStyle(fontSize: 12)),
                                ))
                            .toList(),
                        onChanged: (ls) {
                          if (ls == null) return;
                          final updated = selObj is ShapeCanvasObject
                              ? selObj.copyWith(lineStyle: ls)
                              : (selObj as PathCanvasObject).copyWith(lineStyle: ls);
                          _mutateCurrentPage(_currentPage.copyWith(
                            objects: _currentPage.objects
                                .map((o) => o.id == selObj.id ? updated : o)
                                .toList(),
                          ));
                        },
                      ),
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        tooltip: 'Thinner Stroke',
                        icon: const Icon(Icons.remove, size: 16),
                        onPressed: () {
                          final nextW = math.max(
                            1.0,
                            (selObj is ShapeCanvasObject
                                    ? selObj.strokeWidth
                                    : (selObj as PathCanvasObject).strokeWidth) -
                                1.0,
                          );
                          final updated = selObj is ShapeCanvasObject
                              ? selObj.copyWith(strokeWidth: nextW)
                              : (selObj as PathCanvasObject).copyWith(strokeWidth: nextW);
                          _mutateCurrentPage(_currentPage.copyWith(
                            objects: _currentPage.objects
                                .map((o) => o.id == selObj.id ? updated : o)
                                .toList(),
                          ));
                        },
                      ),
                      Text(
                        '${(selObj is ShapeCanvasObject ? selObj.strokeWidth : (selObj as PathCanvasObject).strokeWidth).toStringAsFixed(1)} px',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                      IconButton(
                        visualDensity: VisualDensity.compact,
                        tooltip: 'Thicker Stroke',
                        icon: const Icon(Icons.add, size: 16),
                        onPressed: () {
                          final nextW = math.min(
                            16.0,
                            (selObj is ShapeCanvasObject
                                    ? selObj.strokeWidth
                                    : (selObj as PathCanvasObject).strokeWidth) +
                                1.0,
                          );
                          final updated = selObj is ShapeCanvasObject
                              ? selObj.copyWith(strokeWidth: nextW)
                              : (selObj as PathCanvasObject).copyWith(strokeWidth: nextW);
                          _mutateCurrentPage(_currentPage.copyWith(
                            objects: _currentPage.objects
                                .map((o) => o.id == selObj.id ? updated : o)
                                .toList(),
                          ));
                        },
                      ),
                      if (selObj is PathCanvasObject) ...[
                        FilterChip(
                          label: const Text('Closed', style: TextStyle(fontSize: 12)),
                          selected: selObj.closed,
                          onSelected: (v) {
                            final updated = selObj.copyWith(closed: v);
                            _mutateCurrentPage(_currentPage.copyWith(
                              objects: _currentPage.objects
                                  .map((o) => o.id == selObj.id ? updated : o)
                                  .toList(),
                            ));
                          },
                        ),
                        FilterChip(
                          label: const Text('Arrow', style: TextStyle(fontSize: 12)),
                          selected: selObj.arrowEnd,
                          onSelected: (v) {
                            final updated = selObj.copyWith(arrowEnd: v);
                            _mutateCurrentPage(_currentPage.copyWith(
                              objects: _currentPage.objects
                                  .map((o) => o.id == selObj.id ? updated : o)
                                  .toList(),
                            ));
                          },
                        ),
                      ],
                      FilterChip(
                        label: const Text('Fill', style: TextStyle(fontSize: 12)),
                        selected: (selObj is ShapeCanvasObject
                                ? selObj.fillColor
                                : (selObj as PathCanvasObject).fillColor) !=
                            null,
                        onSelected: (v) {
                          final fillHex = v ? colorToHex(_penColor) : null;
                          final updated = selObj is ShapeCanvasObject
                              ? selObj.copyWith(fillColor: fillHex, clearFillColor: !v)
                              : (selObj as PathCanvasObject)
                                  .copyWith(fillColor: fillHex, clearFillColor: !v);
                          _mutateCurrentPage(_currentPage.copyWith(
                            objects: _currentPage.objects
                                .map((o) => o.id == selObj.id ? updated : o)
                                .toList(),
                          ));
                        },
                      ),
                      IconButton(
                        tooltip: 'Delete Shape/Path',
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent, size: 18),
                        onPressed: _deleteSelection,
                      ),
                      IconButton(
                        tooltip: 'Done',
                        icon: const Icon(Icons.close, size: 17),
                        onPressed: () => setState(() => _selectedObjectId = null),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),

        // Floating Beamer Block Inspector
        if (_selectedStrokeIds.isEmpty && selObj is BeamerBlockCanvasObject)
          Positioned(
            top: 14,
            left: 16,
            right: 16,
            child: Center(
              child: Material(
                elevation: 6,
                borderRadius: BorderRadius.circular(12),
                color: palette.surface,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  child: Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      DropdownButton<BeamerBlockKind>(
                        value: selObj.blockKind,
                        isDense: true,
                        underline: const SizedBox.shrink(),
                        items: BeamerBlockKind.values
                            .map((k) => DropdownMenuItem(
                                  value: k,
                                  child: Text(k.label, style: const TextStyle(fontSize: 12)),
                                ))
                            .toList(),
                        onChanged: (k) {
                          if (k == null) return;
                          final updated = selObj.copyWith(
                            blockKind: k,
                            accentColor: colorToHex(k.defaultColor),
                          );
                          _mutateCurrentPage(_currentPage.copyWith(
                            objects: _currentPage.objects
                                .map((o) => o.id == selObj.id ? updated : o)
                                .toList(),
                          ));
                        },
                      ),
                      TextButton.icon(
                        onPressed: () => _editCanvasObject(selObj),
                        icon: const Icon(Icons.edit_outlined, size: 16),
                        label: const Text('Edit Block'),
                      ),
                      IconButton(
                        tooltip: 'Delete Block',
                        icon: const Icon(Icons.delete_outline, color: Colors.redAccent, size: 18),
                        onPressed: _deleteSelection,
                      ),
                      IconButton(
                        tooltip: 'Done',
                        icon: const Icon(Icons.close, size: 17),
                        onPressed: () => setState(() => _selectedObjectId = null),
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
                            const SizedBox(width: 6),
                            IconButton.filledTonal(
                              visualDensity: VisualDensity.compact,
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
                              visualDensity: VisualDensity.compact,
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
                              tooltip: 'Zoom Out',
                              icon: const Icon(Icons.zoom_out, size: 18),
                              onPressed: () =>
                                  setState(() => _zoom = math.max(0.3, _zoom - 0.15)),
                            ),
                            InkWell(
                              borderRadius: BorderRadius.circular(6),
                              onTap: () => _triggerFit(CanvasFitRequest.actual100),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                                child: Text('${(_zoom * 100).round()}%',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                              ),
                            ),
                            IconButton(
                              tooltip: 'Zoom In',
                              icon: const Icon(Icons.zoom_in, size: 18),
                              onPressed: () =>
                                  setState(() => _zoom = math.min(5.0, _zoom + 0.15)),
                            ),
                            IconButton(
                              tooltip: 'Fit Page Width',
                              icon: const Icon(Icons.fit_screen_outlined, size: 18),
                              onPressed: () => _triggerFit(CanvasFitRequest.fitWidth),
                            ),
                            IconButton(
                              tooltip: 'Center Whole Page',
                              icon: const Icon(Icons.center_focus_strong_outlined, size: 18),
                              onPressed: () => _triggerFit(CanvasFitRequest.fitPage),
                            ),
                            const SizedBox(width: 6),
                            OutlinedButton.icon(
                              onPressed: () => _convertStrokes(domain: 'text'),
                              icon: const Icon(Icons.auto_fix_high, size: 16),
                              label: const Text('HWR Convert'),
                            ),
                            const SizedBox(width: 4),
                            IconButton(
                              tooltip: 'Convert Math Ink → LaTeX Formula',
                              icon: const Icon(Icons.functions, size: 19),
                              onPressed: () => _convertStrokes(domain: 'math'),
                            ),
                            IconButton(
                              tooltip: 'Present Slideshow (Beamer)',
                              icon: const Icon(Icons.slideshow_outlined, size: 20),
                              onPressed: _openPresenterMode,
                            ),
                            IconButton(
                              icon: const Icon(Icons.grid_on_outlined),
                              tooltip: 'Paper, Beamer & Layout Settings',
                              onPressed: _openPaperSettingsModal,
                            ),
                            IconButton(
                              icon: const Icon(Icons.ios_share_outlined),
                              tooltip: 'Export PDF / Beamer .tex / JSON',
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
            if (isTabletDockLeft &&
                (_activeTool == ActiveTool.pen ||
                    _activeTool == ActiveTool.shape ||
                    _activeTool == ActiveTool.bspline))
              Container(
                height: 44,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                decoration: BoxDecoration(
                  color: palette.surfaceElevated,
                  border: Border(bottom: BorderSide(color: palette.border)),
                ),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      if (_activeTool == ActiveTool.shape)
                        DropdownButton<ShapeKind>(
                          value: _activeShape,
                          underline: const SizedBox.shrink(),
                          items: ShapeKind.values
                              .map((k) => DropdownMenuItem(
                                    value: k,
                                    child: Text(k.label, style: const TextStyle(fontSize: 13)),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setState(() => _activeShape = v);
                          },
                        )
                      else if (_activeTool == ActiveTool.pen)
                        DropdownButton<PenToolType>(
                          value: _penTool,
                          underline: const SizedBox.shrink(),
                          items: PenToolType.values
                              .map((p) => DropdownMenuItem(
                                    value: p,
                                    child: Text(p.label, style: const TextStyle(fontSize: 13)),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setState(() => _penTool = v);
                          },
                        )
                      else
                        const Text('B-Spline Style:', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                      const SizedBox(width: 10),
                      DropdownButton<LineStyle>(
                        value: _lineStyle,
                        underline: const SizedBox.shrink(),
                        items: LineStyle.values
                            .map((ls) => DropdownMenuItem(
                                  value: ls,
                                  child: Text(ls.label, style: const TextStyle(fontSize: 13)),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setState(() => _lineStyle = v);
                        },
                      ),
                      SizedBox(
                        width: 110,
                        child: Slider(
                          value: _penWidth.clamp(1.0, 16.0),
                          min: 1.0,
                          max: 16.0,
                          onChanged: (v) => setState(() => _penWidth = v),
                        ),
                      ),
                      Text(
                        '${_penWidth.toStringAsFixed(1)}px',
                        style: TextStyle(fontSize: 12, color: palette.textMuted),
                      ),
                    ],
                  ),
                ),
              ),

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
                  Text(
                    _currentPage.paperConfig.pageMode == 'beamer'
                        ? 'Slide ${_pageIdx + 1} / ${_doc.pages.length}'
                        : 'Page ${_pageIdx + 1} / ${_doc.pages.length}',
                    style: TextStyle(fontSize: 12, color: palette.textPrimary),
                  ),
                  IconButton(
                    icon: const Icon(Icons.chevron_right, size: 18),
                    onPressed:
                        _pageIdx < _doc.pages.length - 1 ? () => setState(() => _pageIdx++) : null,
                  ),
                  TextButton.icon(
                    onPressed: _addPage,
                    icon: const Icon(Icons.add, size: 16),
                    label: Text(_currentPage.paperConfig.pageMode == 'beamer'
                        ? 'Add Slide'
                        : 'Add Page'),
                  ),
                  const Spacer(),
                  Flexible(
                    child: Text(
                      '${_currentPage.paperConfig.pageMode == "beamer" ? "Beamer" : (_currentPage.paperConfig.pageMode == "canvas" ? "Canvas" : _currentPage.paperConfig.sizeId.toUpperCase())} · ${widget.stylus.unit.formatPx(_currentPage.paperConfig.width, decimals: 0)} × ${widget.stylus.unit.formatPx(_currentPage.paperConfig.height, decimals: 0)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 12, color: palette.textMuted),
                    ),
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
      (ActiveTool.bspline, Icons.timeline, 'B-Spline Path (Inkscape)'),
      (ActiveTool.beamerBlock, Icons.view_agenda_outlined, 'Beamer Block'),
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
            onPressed: () => setState(() {
              if (_activeTool != item.$1 && item.$1 != ActiveTool.bspline) {
                _activePathNodes = [];
              }
              _activeTool = item.$1;
            }),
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
        if (_activeTool == ActiveTool.shape)
          DropdownButton<ShapeKind>(
            value: _activeShape,
            underline: const SizedBox.shrink(),
            items: ShapeKind.values
                .map((k) =>
                    DropdownMenuItem(value: k, child: Text(k.label, style: const TextStyle(fontSize: 13))))
                .toList(),
            onChanged: (v) {
              if (v != null) setState(() => _activeShape = v);
            },
          )
        else
          DropdownButton<PenToolType>(
            value: _penTool,
            underline: const SizedBox.shrink(),
            items: PenToolType.values
                .map((p) =>
                    DropdownMenuItem(value: p, child: Text(p.label, style: const TextStyle(fontSize: 13))))
                .toList(),
            onChanged: (v) {
              if (v != null) setState(() => _penTool = v);
            },
          ),
        const SizedBox(width: 8),
        DropdownButton<LineStyle>(
          value: _lineStyle,
          underline: const SizedBox.shrink(),
          items: LineStyle.values
              .map((ls) =>
                  DropdownMenuItem(value: ls, child: Text(ls.label, style: const TextStyle(fontSize: 13))))
              .toList(),
          onChanged: (v) {
            if (v != null) setState(() => _lineStyle = v);
          },
        ),
        SizedBox(
          width: 110,
          child: Slider(
            value: _penWidth.clamp(1.0, 16.0),
            min: 1.0,
            max: 16.0,
            onChanged: (v) => setState(() => _penWidth = v),
          ),
        ),
        Text(
          '${_penWidth.toStringAsFixed(1)}px',
          style: TextStyle(fontSize: 12, color: palette.textMuted),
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
