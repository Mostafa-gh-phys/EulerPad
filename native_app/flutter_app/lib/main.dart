import 'package:flutter/material.dart';

import 'ffi/native_bridge.dart';
import 'models/notebook_models.dart';
import 'screens/dashboard_screen.dart';
import 'screens/workspace_screen.dart';
import 'theme/app_themes.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final hwrStatus = await NativeBridge.instance.initialize();
  final (theme, stylus) = NativeBridge.instance.loadPreferences();
  var notebooks = NativeBridge.instance.listNotebooks();

  if (notebooks.isEmpty) {
    final starter = _createStarterNotebook();
    NativeBridge.instance.upsertNotebook(starter);
    notebooks = [starter];
  }

  runApp(
    EulerPadApp(
      initialNotebooks: notebooks,
      initialTheme: theme,
      initialStylus: stylus,
      initialHwrStatus: hwrStatus,
    ),
  );
}

NotebookDocument _createStarterNotebook() {
  final now = DateTime.now().millisecondsSinceEpoch;
  const paper = PaperConfig(
    templateId: 'grid',
    sizeId: 'a4',
    orientation: 'portrait',
    width: 794.0,
    height: 1123.0,
    backgroundColor: '#FFFFFF',
    gridColor: '#CBD5E1',
    gridSpacing: 24.0,
    gridOpacity: 0.55,
    showMargins: true,
  );
  return NotebookDocument(
    id: 'starter_euler',
    title: 'Euler Identity & Wave Lab',
    mode: 'notebook',
    paperConfig: paper,
    createdAt: now,
    updatedAt: now,
    pages: [
      NotebookPage(
        id: 'starter_page_1',
        index: 0,
        paperConfig: paper,
        strokes: const [],
        objects: [
          LatexCanvasObject(
            id: 'obj_euler_eq',
            x: 84,
            y: 68,
            width: 340,
            height: 70,
            latex: r'e^{i\theta} = \cos\theta + i\sin\theta \implies e^{i\pi} + 1 = 0',
            fontSize: 22,
          ),
          PlotCanvasObject(
            id: 'obj_wave_plot',
            x: 84,
            y: 168,
            width: 460,
            height: 260,
            title: 'Damped Harmonic Oscillator',
            expression: 'cos(2x) * exp(-0.18*abs(x))',
            plotMode: 'cartesian',
            xMin: -6.28,
            xMax: 6.28,
            yMin: -1.4,
            yMax: 1.4,
          ),
        ],
      ),
    ],
  );
}

class EulerPadApp extends StatefulWidget {
  final List<NotebookDocument> initialNotebooks;
  final ThemeId initialTheme;
  final StylusSettings initialStylus;
  final HwrStatus initialHwrStatus;

  const EulerPadApp({
    super.key,
    required this.initialNotebooks,
    required this.initialTheme,
    required this.initialStylus,
    required this.initialHwrStatus,
  });

  @override
  State<EulerPadApp> createState() => _EulerPadAppState();
}

class _EulerPadAppState extends State<EulerPadApp> {
  late List<NotebookDocument> _notebooks;
  late ThemeId _theme;
  late StylusSettings _stylus;
  late HwrStatus _hwrStatus;
  String? _activeNotebookId;

  @override
  void initState() {
    super.initState();
    _notebooks = widget.initialNotebooks;
    _theme = widget.initialTheme;
    _stylus = widget.initialStylus;
    _hwrStatus = widget.initialHwrStatus;
  }

  void _saveNotebook(NotebookDocument updated) {
    NativeBridge.instance.upsertNotebook(updated);
    setState(() {
      _notebooks = [
        updated,
        ..._notebooks.where((n) => n.id != updated.id),
      ];
    });
  }

  void _deleteNotebook(String id) {
    NativeBridge.instance.deleteNotebook(id);
    setState(() {
      _notebooks = _notebooks.where((n) => n.id != id).toList();
      if (_activeNotebookId == id) _activeNotebookId = null;
    });
  }

  void _changeTheme(ThemeId next) {
    NativeBridge.instance.savePreferences(next, _stylus);
    setState(() => _theme = next);
  }

  void _updateStylus(StylusSettings next) {
    NativeBridge.instance.savePreferences(_theme, next);
    setState(() => _stylus = next);
  }

  @override
  Widget build(BuildContext context) {
    final palette = resolvePalette(_theme, MediaQuery.platformBrightnessOf(context));
    final activeDoc = _activeNotebookId == null
        ? null
        : _notebooks.cast<NotebookDocument?>().firstWhere(
              (n) => n?.id == _activeNotebookId,
              orElse: () => null,
            );

    return MaterialApp(
      title: 'EulerPad',
      debugShowCheckedModeBanner: false,
      theme: palette.toMaterialTheme(),
      home: activeDoc != null
          ? WorkspaceScreen(
              key: ValueKey(activeDoc.id),
              notebook: activeDoc,
              activeTheme: _theme,
              stylus: _stylus,
              onSaveNotebook: _saveNotebook,
              onUpdateStylus: _updateStylus,
              onBack: () => setState(() => _activeNotebookId = null),
            )
          : DashboardScreen(
              notebooks: _notebooks,
              activeTheme: _theme,
              stylus: _stylus,
              hwrStatus: _hwrStatus,
              onOpenNotebook: (nb) => setState(() => _activeNotebookId = nb.id),
              onCreateNotebook: (nb) {
                _saveNotebook(nb);
                setState(() => _activeNotebookId = nb.id);
              },
              onDeleteNotebook: _deleteNotebook,
              onRestoreNotebooks: (restored) {
                for (final n in restored) {
                  NativeBridge.instance.upsertNotebook(n);
                }
                setState(() {
                  _notebooks = NativeBridge.instance.listNotebooks();
                });
              },
              onChangeTheme: _changeTheme,
              onUpdateStylus: _updateStylus,
            ),
    );
  }
}
