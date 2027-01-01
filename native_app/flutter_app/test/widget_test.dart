import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:eulerpad/main.dart';
import 'package:eulerpad/models/notebook_models.dart';

void main() {
  testWidgets(
      'EulerPad renders Computer Modern title, Dashboard tabs, Beamer Deck, Shapes/B-Spline tools, and Paper & Layout modal',
      (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      const EulerPadApp(
        initialNotebooks: [],
        initialTheme: ThemeId.dayPaper,
        initialStylus: StylusSettings(),
        initialHwrStatus: HwrStatus(
          modelsDir: '/tmp/models',
          paddleOcrReady: true,
          trocrInt8Ready: true,
          rapidLatexReady: true,
          activeBackend: 'Embedded TrOCR-Base INT8 + RapidLaTeXOCR + PP-OCRv4 (ONNX)',
          estimatedSizeMb: 465,
        ),
      ),
    );

    expect(find.text('EulerPad'), findsOneWidget);
    expect(find.text('Notebooks'), findsWidgets);
    expect(find.text('New Notebook'), findsOneWidget);
    expect(find.text('New Beamer Deck'), findsOneWidget);
    expect(find.text('File and Save'), findsWidgets);
    expect(find.text('Setting and Guide'), findsWidgets);

    // Switch through File and Save and Setting and Guide tabs
    final fileTab = find.text('File and Save').first;
    await tester.ensureVisible(fileTab);
    await tester.tap(fileTab);
    await tester.pumpAndSettle();
    expect(find.text('Restore Backup (.json)'), findsOneWidget);

    final settingsTab = find.text('Setting and Guide').first;
    await tester.ensureVisible(settingsTab);
    await tester.tap(settingsTab);
    await tester.pumpAndSettle();
    expect(find.text('Day and Night Themes'), findsOneWidget);

    final settingsScrollable = find.descendant(
      of: find.byKey(const Key('settings_list_view')),
      matching: find.byType(Scrollable),
    );
    await tester.scrollUntilVisible(
      find.text('Pen Side / Barrel Button'),
      250,
      scrollable: settingsScrollable,
    );
    expect(find.text('Pen Side / Barrel Button'), findsOneWidget);

    // Return to Notebooks and create a Beamer Presentation Deck
    final notebooksTab = find.text('Notebooks').first;
    await tester.ensureVisible(notebooksTab);
    await tester.tap(notebooksTab);
    await tester.pumpAndSettle();

    await tester.tap(find.text('New Beamer Deck'));
    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.arrow_back), findsOneWidget);
    expect(find.text('HWR Convert'), findsOneWidget);
    expect(find.text('Slide 1 / 1'), findsOneWidget);
    expect(find.text('Add Slide'), findsOneWidget);
    expect(find.byIcon(Icons.slideshow_outlined), findsOneWidget);
    expect(find.byIcon(Icons.timeline), findsOneWidget);

    // Verify Shapes tool shows ShapeKind and LineStyle selectors
    await tester.tap(find.byIcon(Icons.category_outlined));
    await tester.pumpAndSettle();
    expect(find.byType(DropdownButton<ShapeKind>), findsOneWidget);
    expect(find.byType(DropdownButton<LineStyle>), findsOneWidget);
    await tester.tap(find.byType(DropdownButton<ShapeKind>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Vector Arrow').last);
    await tester.pumpAndSettle();
    expect(find.text('Vector Arrow'), findsOneWidget);

    // Open Paper, Canvas Mode, Beamer & Layout Settings
    final paperSettingsBtn = find.byIcon(Icons.grid_on_outlined);
    await tester.ensureVisible(paperSettingsBtn);
    await tester.tap(paperSettingsBtn);
    await tester.pumpAndSettle();
    expect(find.text('Paper, Canvas Mode & Layout Settings'), findsOneWidget);
    expect(find.text('Beamer Slide'), findsOneWidget);
    expect(find.text('Canvas Board'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    // Open Presenter Mode and close it
    await tester.tap(find.byIcon(Icons.slideshow_outlined));
    await tester.pumpAndSettle();
    expect(find.text('Exit (Esc)'), findsOneWidget);
    await tester.tap(find.text('Exit (Esc)'));
    await tester.pumpAndSettle();
  });
}
