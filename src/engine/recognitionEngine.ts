import type {InkStroke} from '../types/notebook';

export type RecognitionDomain = 'text' | 'math';

export type RecognitionEngineStatus = 'not-configured' | 'local-provider-ready';

export interface StrokeClusterDiagnostics {
  strokeCount: number;
  totalPoints: number;
  boundingWidth: number;
  boundingHeight: number;
  aspectRatio: number;
  avgPressure: number;
  estimatedBaselineY: number;
}

export interface LocalRecognitionResult {
  status: RecognitionEngineStatus;
  providerName: string;
  output: string;
  confidence: number | null;
  message: string;
  diagnostics: StrokeClusterDiagnostics;
}

export interface LocalRecognitionProvider {
  id: string;
  name: string;
  supports: RecognitionDomain[];
  recognize(
    strokes: InkStroke[],
    domain: RecognitionDomain,
    language: string
  ): Promise<{text: string; confidence: number}>;
}

let activeLocalProvider: LocalRecognitionProvider | null = null;

export function registerLocalRecognitionProvider(
  provider: LocalRecognitionProvider | null
): void {
  activeLocalProvider = provider;
}

export function getLocalRecognitionStatus(): {
  status: RecognitionEngineStatus;
  providerName: string;
} {
  if (activeLocalProvider) {
    return {
      status: 'local-provider-ready',
      providerName: activeLocalProvider.name,
    };
  }
  return {
    status: 'not-configured',
    providerName: 'No On-Device OCR / Math Model Configured',
  };
}

/**
 * Extracts real geometric diagnostics from selected strokes locally on-device.
 * Never transmits stroke data over the network.
 */
export function analyzeStrokeCluster(
  strokes: InkStroke[]
): StrokeClusterDiagnostics {
  if (strokes.length === 0) {
    return {
      strokeCount: 0,
      totalPoints: 0,
      boundingWidth: 0,
      boundingHeight: 0,
      aspectRatio: 1,
      avgPressure: 0,
      estimatedBaselineY: 0,
    };
  }

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalPoints = 0;
  let pressureSum = 0;
  let ySum = 0;

  for (const s of strokes) {
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      totalPoints++;
      pressureSum += p.pressure;
      ySum += p.y;
    }
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);

  return {
    strokeCount: strokes.length,
    totalPoints,
    boundingWidth: Math.round(width),
    boundingHeight: Math.round(height),
    aspectRatio: Number((width / height).toFixed(2)),
    avgPressure: totalPoints > 0 ? Number((pressureSum / totalPoints).toFixed(2)) : 0,
    estimatedBaselineY: totalPoints > 0 ? Math.round(ySum / totalPoints) : 0,
  };
}

/**
 * Runs on-device handwriting/math recognition through the registered LocalRecognitionProvider.
 * When no model is configured, honestly reports 'not-configured' without fabricating output.
 */
export async function runLocalRecognition(
  strokes: InkStroke[],
  domain: RecognitionDomain,
  language: string
): Promise<LocalRecognitionResult> {
  const diagnostics = analyzeStrokeCluster(strokes);

  if (activeLocalProvider && activeLocalProvider.supports.includes(domain)) {
    const res = await activeLocalProvider.recognize(strokes, domain, language);
    return {
      status: 'local-provider-ready',
      providerName: activeLocalProvider.name,
      output: res.text,
      confidence: res.confidence,
      message: `Recognized locally via ${activeLocalProvider.name}.`,
      diagnostics,
    };
  }

  return {
    status: 'not-configured',
    providerName: 'Local Model Not Configured',
    output: '',
    confidence: null,
    message:
      domain === 'math'
        ? 'No local LaTeX OCR model (e.g., ONNX WebWorker / Pix2Tex local runtime) is currently loaded. Enter or refine the LaTeX expression below, or connect a local model adapter.'
        : 'No local handwriting OCR model (e.g., Tesseract WASM / ONNX CRNN) is currently loaded. Transcribe or edit the text below, or connect a local model adapter.',
    diagnostics,
  };
}
