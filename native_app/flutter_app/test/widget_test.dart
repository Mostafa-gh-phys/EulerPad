import 'package:flutter_test/flutter_test.dart';
import 'package:eulerpad/main.dart';
import 'package:eulerpad/models/notebook_models.dart';

void main() {
  testWidgets('EulerPad renders Computer Modern title and Dashboard tabs', (tester) async {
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
    expect(find.text('Notebooks'), findsOneWidget);
    expect(find.text('File and Save'), findsOneWidget);
    expect(find.text('Setting and Guide'), findsOneWidget);
  });
}
