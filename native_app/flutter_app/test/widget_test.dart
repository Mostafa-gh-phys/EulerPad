import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:eulerpad/main.dart';
import 'package:eulerpad/models/notebook_models.dart';

void main() {
  testWidgets('EulerPad renders Computer Modern title, Dashboard tabs, and opens Workspace',
      (tester) async {
    await tester.pumpWidget(
      const EulerPadApp(
        initialNotebooks: [],
        initialTheme: ThemeId.dayPaper,
        initialStylus: StylusSettings(),
        initialHwrStatus: HwrStatus(
          modelsDir: '/tmp/models',
          paddleOcrReady: false,
          trocrInt8Ready: false,
          rapidLatexReady: false,
          activeBackend: 'Rust Geometric Fallback',
          estimatedSizeMb: 0,
        ),
      ),
    );

    expect(find.text('EulerPad'), findsOneWidget);
    expect(find.text('Notebooks'), findsWidgets);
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

    // Return to Notebooks and create a new notebook to verify Workspace renders cleanly
    final notebooksTab = find.text('Notebooks').first;
    await tester.ensureVisible(notebooksTab);
    await tester.tap(notebooksTab);
    await tester.pumpAndSettle();
    await tester.tap(find.text('New Notebook'));
    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.arrow_back), findsOneWidget);
    expect(find.text('HWR Convert'), findsOneWidget);
  });
}
