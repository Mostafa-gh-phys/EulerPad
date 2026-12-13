import type {InkStroke} from '../types/notebook';
import {recognizeStrokesLocally} from './localHwr';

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
    status: 'local-provider-ready',
    providerName: 'Built-In Instant On-Device HWR Engine',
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
 * Runs on-device handwriting/math recognition through a custom registered provider
 * or the built-in instant local HWR engine.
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

  const instant = recognizeStrokesLocally(strokes, domain);
  return {
    status: 'local-provider-ready',
    providerName: 'Built-In Instant On-Device HWR Engine',
    output: instant.text,
    confidence: instant.confidence,
    message:
      instant.text.length > 0
        ? `Instantly converted ${instant.glyphCount} handwritten glyph${instant.glyphCount === 1 ? '' : 's'} across ${instant.lineCount} line${instant.lineCount === 1 ? '' : 's'} on-device (${Math.round(instant.confidence * 100)}% match). Refine below if needed.`
        : 'Select handwritten ink strokes to convert them instantly on-device.',
    diagnostics,
  };
}
