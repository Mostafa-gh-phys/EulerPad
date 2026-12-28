use std::fs;
use std::path::{Path, PathBuf};

use image::{imageops::FilterType, GrayImage, Luma, Rgb, RgbImage};
use ort::environment::Environment;
use ort::session::{builder::GraphOptimizationLevel, Session, SessionInputValue};
use ort::value::Tensor;

use crate::ink_engine::compute_stroke_width;
use crate::models::{InkStroke, PressureCurvePreset, RecognitionResponse};

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HwrModelStatus {
    pub models_dir: String,
    pub paddle_ocr_ready: bool,
    pub trocr_int8_ready: bool,
    pub rapid_latex_ready: bool,
    pub active_backend: String,
    pub estimated_size_mb: u32,
}

pub struct OfflineHwrEngine {
    models_dir: PathBuf,
    env: Option<Environment>,
    paddle_session: Option<Session>,
    paddle_vocab: Vec<String>,
    trocr_encoder: Option<Session>,
    trocr_decoder: Option<Session>,
    trocr_vocab: Vec<String>,
    latex_encoder: Option<Session>,
    latex_decoder: Option<Session>,
    latex_vocab: Vec<String>,
}

impl OfflineHwrEngine {
    pub fn new(models_dir: impl AsRef<Path>) -> Self {
        let dir = models_dir.as_ref().to_path_buf();
        let env = ort::init().with_name("eulerpad").build().ok();
        let mut engine = Self {
            models_dir: dir,
            env,
            paddle_session: None,
            paddle_vocab: Vec::new(),
            trocr_encoder: None,
            trocr_decoder: None,
            trocr_vocab: Vec::new(),
            latex_encoder: None,
            latex_decoder: None,
            latex_vocab: Vec::new(),
        };
        engine.reload_models();
        engine
    }

    pub fn reload_models(&mut self) {
        let Some(env) = self.env.as_ref() else {
            return;
        };

        let paddle_onnx = self.models_dir.join("en_PP-OCRv4_rec_infer.onnx");
        let paddle_dict = self.models_dir.join("en_dict.txt");
        if paddle_onnx.is_file() && paddle_dict.is_file() {
            if let (Ok(sess), Ok(dict_raw)) = (
                Self::load_session(env, &paddle_onnx),
                fs::read_to_string(&paddle_dict),
            ) {
                let mut vocab = vec!["".to_string()]; // index 0 = CTC blank
                for line in dict_raw.lines() {
                    vocab.push(line.to_string());
                }
                vocab.push(" ".to_string());
                self.paddle_session = Some(sess);
                self.paddle_vocab = vocab;
            }
        }

        let trocr_enc = self.models_dir.join("trocr_encoder_int8.onnx");
        let trocr_dec = self.models_dir.join("trocr_decoder_int8.onnx");
        let trocr_tok = self.models_dir.join("trocr_tokenizer.json");
        if trocr_enc.is_file() && trocr_dec.is_file() && trocr_tok.is_file() {
            if let (Ok(enc), Ok(dec), Ok(tok)) = (
                Self::load_session(env, &trocr_enc),
                Self::load_session(env, &trocr_dec),
                Self::load_hf_tokenizer_vocab(&trocr_tok),
            ) {
                self.trocr_encoder = Some(enc);
                self.trocr_decoder = Some(dec);
                self.trocr_vocab = tok;
            }
        }

        let latex_enc = self.models_dir.join("rapid_latex_encoder.onnx");
        let latex_dec = self.models_dir.join("rapid_latex_decoder.onnx");
        let latex_tok = self.models_dir.join("latex_tokenizer.json");
        if latex_enc.is_file() && latex_dec.is_file() && latex_tok.is_file() {
            if let (Ok(enc), Ok(dec), Ok(tok)) = (
                Self::load_session(env, &latex_enc),
                Self::load_session(env, &latex_dec),
                Self::load_hf_tokenizer_vocab(&latex_tok),
            ) {
                self.latex_encoder = Some(enc);
                self.latex_decoder = Some(dec);
                self.latex_vocab = tok;
            }
        }
    }

    pub fn status(&self) -> HwrModelStatus {
        let paddle = self.paddle_session.is_some();
        let trocr = self.trocr_encoder.is_some() && self.trocr_decoder.is_some();
        let latex = self.latex_encoder.is_some() && self.latex_decoder.is_some();

        let (active_backend, estimated_size_mb) = if trocr && latex {
            ("TrOCR-Small INT8 + RapidLaTeXOCR (ONNX)".to_string(), 196)
        } else if trocr {
            ("TrOCR-Small Handwritten INT8 (ONNX)".to_string(), 114)
        } else if paddle && latex {
            ("PP-OCRv4 + RapidLaTeXOCR (ONNX)".to_string(), 105)
        } else if paddle {
            ("PaddleOCR PP-OCRv4 CTC (ONNX)".to_string(), 15)
        } else {
            ("Rust Geometric Fallback (Install <200MB ONNX models for full HWR)".to_string(), 0)
        };

        HwrModelStatus {
            models_dir: self.models_dir.to_string_lossy().to_string(),
            paddle_ocr_ready: paddle,
            trocr_int8_ready: trocr,
            rapid_latex_ready: latex,
            active_backend,
            estimated_size_mb,
        }
    }

    fn load_session(env: &Environment, path: &Path) -> Result<Session, String> {
        Session::builder(env)
            .map_err(|e| e.to_string())?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| e.to_string())?
            .with_intra_threads(2)
            .map_err(|e| e.to_string())?
            .commit_from_file(path)
            .map_err(|e| e.to_string())
    }

    fn load_hf_tokenizer_vocab(path: &Path) -> Result<Vec<String>, String> {
        let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
        let val: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        let vocab_obj = val
            .get("model")
            .and_then(|m| m.get("vocab"))
            .and_then(|v| v.as_object())
            .ok_or_else(|| "Missing model.vocab in tokenizer.json".to_string())?;

        let max_id = vocab_obj
            .values()
            .filter_map(|v| v.as_u64())
            .max()
            .unwrap_or(0) as usize;
        let mut table = vec![String::new(); max_id + 1];
        for (tok, id_val) in vocab_obj {
            if let Some(idx) = id_val.as_u64() {
                let i = idx as usize;
                if i < table.len() {
                    table[i] = tok.replace('\u{0120}', " ");
                }
            }
        }
        Ok(table)
    }

    pub fn recognize(&mut self, strokes: &[InkStroke], domain: &str) -> RecognitionResponse {
        if strokes.is_empty() {
            return RecognitionResponse {
                text: String::new(),
                backend: "none".to_string(),
                confidence: 0.0,
                glyph_count: 0,
                line_count: 0,
            };
        }

        let lines = segment_strokes_into_lines(strokes);
        let line_count = lines.len().max(1);

        if domain == "math" && self.latex_encoder.is_some() && self.latex_decoder.is_some() {
            let img = rasterize_strokes(strokes, 384, 96, 18.0);
            if let Ok(latex) = self.run_rapid_latex(&img) {
                let cleaned = latex.trim().to_string();
                if !cleaned.is_empty() {
                    return RecognitionResponse {
                        text: cleaned,
                        backend: "RapidLaTeXOCR (ONNX)".to_string(),
                        confidence: 0.91,
                        glyph_count: strokes.len(),
                        line_count,
                    };
                }
            }
        }

        // General handwriting: prefer TrOCR INT8 (highest cursive/print accuracy <200MB),
        // then PaddleOCR PP-OCRv4 CTC (~15MB), then pure-Rust geometric fallback.
        if self.trocr_encoder.is_some() && self.trocr_decoder.is_some() {
            let mut recognized_lines = Vec::with_capacity(lines.len());
            for line in &lines {
                let img = rasterize_strokes(line, 384, 384, 24.0);
                if let Ok(text) = self.run_trocr_line(&img) {
                    if !text.trim().is_empty() {
                        recognized_lines.push(text.trim().to_string());
                    }
                }
            }
            if !recognized_lines.is_empty() {
                return RecognitionResponse {
                    text: recognized_lines.join("\n"),
                    backend: "TrOCR-Small INT8 (ONNX)".to_string(),
                    confidence: 0.93,
                    glyph_count: strokes.len(),
                    line_count,
                };
            }
        }

        if self.paddle_session.is_some() {
            let mut recognized_lines = Vec::with_capacity(lines.len());
            for line in &lines {
                let img = rasterize_strokes_aspect(line, 48, 320, 14.0);
                if let Ok(text) = self.run_paddle_line(&img) {
                    if !text.trim().is_empty() {
                        recognized_lines.push(text.trim().to_string());
                    }
                }
            }
            if !recognized_lines.is_empty() {
                return RecognitionResponse {
                    text: recognized_lines.join("\n"),
                    backend: "PaddleOCR PP-OCRv4 CTC (ONNX)".to_string(),
                    confidence: 0.89,
                    glyph_count: strokes.len(),
                    line_count,
                };
            }
        }

        let fallback = geometric_fallback_recognize(&lines, domain);
        RecognitionResponse {
            text: fallback,
            backend: "Rust Geometric Fallback".to_string(),
            confidence: 0.72,
            glyph_count: strokes.len(),
            line_count,
        }
    }

    fn run_paddle_line(&mut self, img: &RgbImage) -> Result<String, String> {
        let session = self.paddle_session.as_mut().ok_or("No Paddle session")?;
        let (w, h) = img.dimensions();
        let uw = w as usize;
        let uh = h as usize;
        let plane = uh * uw;
        let mut input = vec![0.0f32; 3 * plane];
        for y in 0..uh {
            for x in 0..uw {
                let p = img.get_pixel(x as u32, y as u32);
                let idx = y * uw + x;
                input[idx] = (p[0] as f32 / 255.0 - 0.5) / 0.5;
                input[plane + idx] = (p[1] as f32 / 255.0 - 0.5) / 0.5;
                input[2 * plane + idx] = (p[2] as f32 / 255.0 - 0.5) / 0.5;
            }
        }
        let tensor = Tensor::from_array(([1usize, 3, uh, uw], input)).map_err(|e| e.to_string())?;
        let outputs = session
            .run([SessionInputValue::from(tensor)])
            .map_err(|e| e.to_string())?;
        let (shape, data) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        if shape.len() != 3 {
            return Err("Unexpected CTC output rank".to_string());
        }
        let steps = shape[1] as usize;
        let classes = shape[2] as usize;
        let mut decoded = String::new();
        let mut prev_idx = 0usize;
        for t in 0..steps {
            let offset = t * classes;
            let mut best_idx = 0usize;
            let mut best_score = f32::NEG_INFINITY;
            for c in 0..classes {
                let val = data[offset + c];
                if val > best_score {
                    best_score = val;
                    best_idx = c;
                }
            }
            if best_idx != 0 && best_idx != prev_idx {
                if let Some(ch) = self.paddle_vocab.get(best_idx) {
                    decoded.push_str(ch);
                }
            }
            prev_idx = best_idx;
        }
        Ok(decoded)
    }

    fn run_trocr_line(&mut self, img: &RgbImage) -> Result<String, String> {
        let (w, h) = img.dimensions();
        let uw = w as usize;
        let uh = h as usize;
        let plane = uh * uw;
        let mut pixels = vec![0.0f32; 3 * plane];
        for y in 0..uh {
            for x in 0..uw {
                let p = img.get_pixel(x as u32, y as u32);
                let idx = y * uw + x;
                pixels[idx] = (p[0] as f32 / 255.0 - 0.5) / 0.5;
                pixels[plane + idx] = (p[1] as f32 / 255.0 - 0.5) / 0.5;
                pixels[2 * plane + idx] = (p[2] as f32 / 255.0 - 0.5) / 0.5;
            }
        }
        let enc_tensor = Tensor::from_array(([1usize, 3, uh, uw], pixels)).map_err(|e| e.to_string())?;
        let encoder = self.trocr_encoder.as_mut().ok_or("No TrOCR encoder")?;
        let enc_out = encoder
            .run([SessionInputValue::from(enc_tensor)])
            .map_err(|e| e.to_string())?;
        let (enc_shape, enc_data) = enc_out[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let enc_dims: Vec<usize> = enc_shape.iter().map(|&d| d as usize).collect();
        let enc_hidden = enc_data.to_vec();

        // Greedy autoregressive decode (EOS = 2, BOS = 2 in RoBERTa-base TrOCR decoder)
        let decoder = self.trocr_decoder.as_mut().ok_or("No TrOCR decoder")?;
        let mut token_ids: Vec<i64> = vec![2];
        for _step in 0..48 {
            let ids_tensor = Tensor::from_array(([1usize, token_ids.len()], token_ids.clone()))
                .map_err(|e| e.to_string())?;
            let hidden_tensor = Tensor::from_array((enc_dims.clone(), enc_hidden.clone()))
                .map_err(|e| e.to_string())?;
            let dec_out = decoder
                .run([
                    SessionInputValue::from(ids_tensor),
                    SessionInputValue::from(hidden_tensor),
                ])
                .map_err(|e| e.to_string())?;
            let (logits_shape, logits) = dec_out[0]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;
            if logits_shape.len() < 3 {
                break;
            }
            let seq_len = logits_shape[1] as usize;
            let vocab_sz = logits_shape[2] as usize;
            let last_off = (seq_len - 1) * vocab_sz;
            let mut next_tok = 2i64;
            let mut best = f32::NEG_INFINITY;
            for v in 0..vocab_sz {
                let s = logits[last_off + v];
                if s > best {
                    best = s;
                    next_tok = v as i64;
                }
            }
            if next_tok == 2 && token_ids.len() > 1 {
                break;
            }
            token_ids.push(next_tok);
        }

        let mut text = String::new();
        for &id in token_ids.iter().skip(1) {
            if let Some(tok) = self.trocr_vocab.get(id as usize) {
                if !tok.starts_with('<') {
                    text.push_str(tok);
                }
            }
        }
        Ok(text)
    }

    fn run_rapid_latex(&mut self, img: &RgbImage) -> Result<String, String> {
        let (w, h) = img.dimensions();
        let uw = w as usize;
        let uh = h as usize;
        let mut pixels = vec![0.0f32; uh * uw];
        for y in 0..uh {
            for x in 0..uw {
                let p = img.get_pixel(x as u32, y as u32);
                let luma = (0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32) / 255.0;
                pixels[y * uw + x] = (luma - 0.7931) / 0.1738;
            }
        }
        let enc_tensor = Tensor::from_array(([1usize, 1, uh, uw], pixels)).map_err(|e| e.to_string())?;
        let encoder = self.latex_encoder.as_mut().ok_or("No LaTeX encoder")?;
        let enc_out = encoder
            .run([SessionInputValue::from(enc_tensor)])
            .map_err(|e| e.to_string())?;
        let (enc_shape, enc_data) = enc_out[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let enc_dims: Vec<usize> = enc_shape.iter().map(|&d| d as usize).collect();
        let enc_hidden = enc_data.to_vec();

        let decoder = self.latex_decoder.as_mut().ok_or("No LaTeX decoder")?;
        let mut token_ids: Vec<i64> = vec![1]; // BOS = 1, EOS = 2
        for _step in 0..64 {
            let ids_tensor = Tensor::from_array(([1usize, token_ids.len()], token_ids.clone()))
                .map_err(|e| e.to_string())?;
            let hidden_tensor = Tensor::from_array((enc_dims.clone(), enc_hidden.clone()))
                .map_err(|e| e.to_string())?;
            let dec_out = decoder
                .run([
                    SessionInputValue::from(ids_tensor),
                    SessionInputValue::from(hidden_tensor),
                ])
                .map_err(|e| e.to_string())?;
            let (logits_shape, logits) = dec_out[0]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;
            if logits_shape.len() < 3 {
                break;
            }
            let seq_len = logits_shape[1] as usize;
            let vocab_sz = logits_shape[2] as usize;
            let last_off = (seq_len - 1) * vocab_sz;
            let mut next_tok = 2i64;
            let mut best = f32::NEG_INFINITY;
            for v in 0..vocab_sz {
                let s = logits[last_off + v];
                if s > best {
                    best = s;
                    next_tok = v as i64;
                }
            }
            if next_tok == 2 {
                break;
            }
            token_ids.push(next_tok);
        }

        let mut out = String::new();
        for &id in token_ids.iter().skip(1) {
            if let Some(tok) = self.latex_vocab.get(id as usize) {
                out.push_str(tok);
            }
        }
        Ok(out)
    }
}

pub fn segment_strokes_into_lines(strokes: &[InkStroke]) -> Vec<Vec<InkStroke>> {
    if strokes.is_empty() {
        return Vec::new();
    }
    let mut sorted = strokes.to_vec();
    sorted.sort_by(|a, b| {
        let ay = a.bbox.y + a.bbox.height * 0.5;
        let by = b.bbox.y + b.bbox.height * 0.5;
        ay.partial_cmp(&by).unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut lines: Vec<Vec<InkStroke>> = Vec::new();
    let mut line_centers: Vec<f64> = Vec::new();
    let mut line_heights: Vec<f64> = Vec::new();

    for stroke in sorted {
        let cy = stroke.bbox.y + stroke.bbox.height * 0.5;
        let mut matched_idx = None;
        for (i, &lc) in line_centers.iter().enumerate() {
            let tol = (line_heights[i].max(stroke.bbox.height) * 0.72).max(26.0);
            if (cy - lc).abs() <= tol {
                matched_idx = Some(i);
                break;
            }
        }
        if let Some(idx) = matched_idx {
            let n = lines[idx].len() as f64;
            line_centers[idx] = (line_centers[idx] * n + cy) / (n + 1.0);
            line_heights[idx] = line_heights[idx].max(stroke.bbox.height);
            lines[idx].push(stroke);
        } else {
            line_centers.push(cy);
            line_heights.push(stroke.bbox.height);
            lines.push(vec![stroke]);
        }
    }

    for line in &mut lines {
        line.sort_by(|a, b| {
            a.bbox
                .x
                .partial_cmp(&b.bbox.x)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    }
    lines
}

pub fn rasterize_strokes(strokes: &[InkStroke], out_w: u32, out_h: u32, pad: f64) -> RgbImage {
    let gray = rasterize_gray(strokes, 512, 192, pad);
    let resized = image::imageops::resize(&gray, out_w, out_h, FilterType::Triangle);
    let mut rgb = RgbImage::new(out_w, out_h);
    for (x, y, p) in resized.enumerate_pixels() {
        rgb.put_pixel(x, y, Rgb([p[0], p[0], p[0]]));
    }
    rgb
}

pub fn rasterize_strokes_aspect(strokes: &[InkStroke], target_h: u32, max_w: u32, pad: f64) -> RgbImage {
    let (min_x, min_y, span_w, span_h) = compute_strokes_span(strokes);
    let aspect = (span_w + pad * 2.0) / (span_h + pad * 2.0).max(1.0);
    let w = ((target_h as f64 * aspect).round() as u32).clamp(32, max_w);
    let gray = rasterize_gray_with_bounds(strokes, min_x, min_y, span_w, span_h, w, target_h, pad);
    let mut rgb = RgbImage::new(w, target_h);
    for (x, y, p) in gray.enumerate_pixels() {
        rgb.put_pixel(x, y, Rgb([p[0], p[0], p[0]]));
    }
    rgb
}

fn compute_strokes_span(strokes: &[InkStroke]) -> (f64, f64, f64, f64) {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for s in strokes {
        for p in &s.points {
            min_x = min_x.min(p.x);
            min_y = min_y.min(p.y);
            max_x = max_x.max(p.x);
            max_y = max_y.max(p.y);
        }
    }
    if !min_x.is_finite() {
        return (0.0, 0.0, 100.0, 40.0);
    }
    (min_x, min_y, (max_x - min_x).max(8.0), (max_y - min_y).max(8.0))
}

fn rasterize_gray(strokes: &[InkStroke], w: u32, h: u32, pad: f64) -> GrayImage {
    let (min_x, min_y, span_w, span_h) = compute_strokes_span(strokes);
    rasterize_gray_with_bounds(strokes, min_x, min_y, span_w, span_h, w, h, pad)
}

fn rasterize_gray_with_bounds(
    strokes: &[InkStroke],
    min_x: f64,
    min_y: f64,
    span_w: f64,
    span_h: f64,
    out_w: u32,
    out_h: u32,
    pad: f64,
) -> GrayImage {
    let mut canvas = GrayImage::from_pixel(out_w, out_h, Luma([255u8]));
    let avail_w = (out_w as f64 - pad * 2.0).max(4.0);
    let avail_h = (out_h as f64 - pad * 2.0).max(4.0);
    let scale = (avail_w / span_w).min(avail_h / span_h);
    let off_x = (out_w as f64 - span_w * scale) * 0.5;
    let off_y = (out_h as f64 - span_h * scale) * 0.5;

    for s in strokes {
        let pts = &s.points;
        if pts.is_empty() {
            continue;
        }
        for i in 0..pts.len() {
            let p0 = &pts[i];
            let p1 = if i + 1 < pts.len() { &pts[i + 1] } else { p0 };
            let x0 = (p0.x - min_x) * scale + off_x;
            let y0 = (p0.y - min_y) * scale + off_y;
            let x1 = (p1.x - min_x) * scale + off_x;
            let y1 = (p1.y - min_y) * scale + off_y;
            let w0 = compute_stroke_width(s.base_width, s.tool, p0, PressureCurvePreset::Linear) * scale;
            let radius = (w0 * 0.5).clamp(1.2, 6.0);
            draw_capsule(&mut canvas, x0, y0, x1, y1, radius);
        }
    }
    canvas
}

fn draw_capsule(img: &mut GrayImage, x0: f64, y0: f64, x1: f64, y1: f64, radius: f64) {
    let dist = (x1 - x0).hypot(y1 - y0);
    let steps = (dist * 1.5).ceil().max(1.0) as usize;
    let r_ceil = radius.ceil() as i32;
    let w = img.width() as i32;
    let h = img.height() as i32;
    for s in 0..=steps {
        let t = s as f64 / steps as f64;
        let cx = x0 + (x1 - x0) * t;
        let cy = y0 + (y1 - y0) * t;
        let ix = cx.round() as i32;
        let iy = cy.round() as i32;
        for dy in -r_ceil..=r_ceil {
            for dx in -r_ceil..=r_ceil {
                let px = ix + dx;
                let py = iy + dy;
                if px >= 0 && px < w && py >= 0 && py < h {
                    let d = ((px as f64 - cx).powi(2) + (py as f64 - cy).powi(2)).sqrt();
                    if d <= radius {
                        img.put_pixel(px as u32, py as u32, Luma([12u8]));
                    }
                }
            }
        }
    }
}

/// Pure-Rust offline geometric stroke-cluster fallback used when optional ONNX model files
/// have not yet been copied into `models_dir`.
fn geometric_fallback_recognize(lines: &[Vec<InkStroke>], domain: &str) -> String {
    let mut out_lines = Vec::new();
    for line in lines {
        let clusters = cluster_horizontally(line);
        let mut tokens = Vec::new();
        for cluster in clusters {
            tokens.push(classify_cluster(&cluster, domain));
        }
        out_lines.push(tokens.join(""));
    }
    out_lines.join("\n")
}

fn cluster_horizontally(strokes: &[InkStroke]) -> Vec<Vec<InkStroke>> {
    if strokes.is_empty() {
        return Vec::new();
    }
    let mut clusters: Vec<Vec<InkStroke>> = Vec::new();
    let mut current: Vec<InkStroke> = vec![strokes[0].clone()];
    let mut cur_right = strokes[0].bbox.x + strokes[0].bbox.width;
    let mut cur_h = strokes[0].bbox.height;

    for s in strokes.iter().skip(1) {
        let gap = s.bbox.x - cur_right;
        let merge_thresh = -(s.bbox.width.min(cur_h) * 0.12);
        let close_enough = gap <= (cur_h * 0.18).max(4.0) && gap >= merge_thresh - s.bbox.width * 0.85;
        if close_enough {
            cur_right = cur_right.max(s.bbox.x + s.bbox.width);
            cur_h = cur_h.max(s.bbox.height);
            current.push(s.clone());
        } else {
            clusters.push(current);
            current = vec![s.clone()];
            cur_right = s.bbox.x + s.bbox.width;
            cur_h = s.bbox.height;
        }
    }
    clusters.push(current);
    clusters
}

fn classify_cluster(cluster: &[InkStroke], domain: &str) -> String {
    let (min_x, min_y, w, h) = compute_strokes_span(cluster);
    let aspect = w / h.max(1.0);
    if cluster.len() == 2 {
        let a = &cluster[0];
        let b = &cluster[1];
        let a_wide = a.bbox.width > a.bbox.height * 2.0;
        let b_wide = b.bbox.width > b.bbox.height * 2.0;
        if a_wide && b_wide {
            return "=".to_string();
        }
        if (a_wide && b.bbox.height > b.bbox.width * 1.4)
            || (b_wide && a.bbox.height > a.bbox.width * 1.4)
        {
            return "+".to_string();
        }
        return if domain == "math" { "x".to_string() } else { "t".to_string() };
    }

    if cluster.len() == 1 {
        let pts = &cluster[0].points;
        if pts.len() >= 2 {
            let start = &pts[0];
            let end = &pts[pts.len() - 1];
            let closed = (start.x - end.x).hypot(start.y - end.y) < (w.max(h) * 0.35);
            if aspect > 2.4 && h < 18.0 {
                return "-".to_string();
            }
            if aspect < 0.36 && (end.y - start.y).abs() > h * 0.65 {
                return if domain == "math" { "1".to_string() } else { "l".to_string() };
            }
            if closed {
                return if domain == "math" { "0".to_string() } else { "o".to_string() };
            }
            let norm_sx = (start.x - min_x) / w.max(1.0);
            let norm_sy = (start.y - min_y) / h.max(1.0);
            if norm_sx < 0.4 && norm_sy < 0.4 && end.y < start.y + h * 0.3 {
                return "v".to_string();
            }
        }
    }
    if domain == "math" { "x".to_string() } else { "a".to_string() }
}
