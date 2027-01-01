use std::fs;
use std::path::{Path, PathBuf};

use image::{GrayImage, Luma, Rgb, RgbImage};
use ort::environment::Environment;
use ort::inputs;
use ort::session::{builder::GraphOptimizationLevel, Session};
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
    models_loaded: bool,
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
        Self {
            models_dir: dir,
            env: None,
            models_loaded: false,
            paddle_session: None,
            paddle_vocab: Vec::new(),
            trocr_encoder: None,
            trocr_decoder: None,
            trocr_vocab: Vec::new(),
            latex_encoder: None,
            latex_decoder: None,
            latex_vocab: Vec::new(),
        }
    }

    pub fn ensure_loaded(&mut self) {
        if !self.models_loaded {
            self.reload_models();
            self.models_loaded = true;
        }
    }

    fn init_ort_env(models_dir: &Path) -> Option<Environment> {
        #[cfg(target_os = "windows")]
        const LIB_NAMES: &[&str] = &["onnxruntime.dll"];
        #[cfg(target_os = "macos")]
        const LIB_NAMES: &[&str] = &["libonnxruntime.dylib"];
        #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
        const LIB_NAMES: &[&str] = &[
            "libonnxruntime.so",
            "libonnxruntime.so.1",
            "libonnxruntime.so.1.31.1",
        ];

        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(env_path) = std::env::var("ORT_DYLIB_PATH") {
            if !env_path.is_empty() {
                candidates.push(PathBuf::from(env_path));
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                for name in LIB_NAMES {
                    candidates.push(dir.join("lib").join(name));
                    candidates.push(dir.join(name));
                }
                if let Some(parent) = dir.parent() {
                    for name in LIB_NAMES {
                        candidates.push(parent.join("Frameworks").join(name));
                    }
                }
            }
        }
        for name in LIB_NAMES {
            candidates.push(models_dir.join(name));
            candidates.push(PathBuf::from(name));
        }

        for candidate in candidates {
            if let Ok(builder) = ort::init_from(&candidate) {
                if let Ok(env) = builder.with_name("eulerpad").build() {
                    return Some(env);
                }
            }
        }
        None
    }

    pub fn reload_models(&mut self) {
        if self.env.is_none() {
            self.env = Self::init_ort_env(&self.models_dir);
        }
        let Some(env) = self.env.as_ref() else {
            return;
        };

        let paddle_onnx = self.models_dir.join("en_PP-OCRv4_rec_infer.onnx");
        let paddle_dict = self.models_dir.join("en_dict.txt");
        if self.paddle_session.is_none() && paddle_onnx.is_file() && paddle_dict.is_file() {
            if let (Ok(sess), Ok(dict_raw)) = (
                Self::load_session(env, &paddle_onnx),
                fs::read_to_string(&paddle_dict),
            ) {
                self.paddle_session = Some(sess);
                self.paddle_vocab = Self::parse_paddle_dict_lines(&dict_raw);
            }
        }

        let trocr_enc = self.models_dir.join("trocr_encoder_int8.onnx");
        let trocr_dec = self.models_dir.join("trocr_decoder_int8.onnx");
        let trocr_tok = self.models_dir.join("trocr_tokenizer.json");
        if self.trocr_encoder.is_none()
            && trocr_enc.is_file()
            && trocr_dec.is_file()
            && trocr_tok.is_file()
        {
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
        if self.latex_encoder.is_none()
            && latex_enc.is_file()
            && latex_dec.is_file()
            && latex_tok.is_file()
        {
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
        let paddle = self.paddle_session.is_some()
            || (self.models_dir.join("en_PP-OCRv4_rec_infer.onnx").is_file()
                && self.models_dir.join("en_dict.txt").is_file());
        let trocr = (self.trocr_encoder.is_some() && self.trocr_decoder.is_some())
            || (self.models_dir.join("trocr_encoder_int8.onnx").is_file()
                && self.models_dir.join("trocr_decoder_int8.onnx").is_file()
                && self.models_dir.join("trocr_tokenizer.json").is_file());
        let latex = (self.latex_encoder.is_some() && self.latex_decoder.is_some())
            || (self.models_dir.join("rapid_latex_encoder.onnx").is_file()
                && self.models_dir.join("rapid_latex_decoder.onnx").is_file()
                && self.models_dir.join("latex_tokenizer.json").is_file());

        let (active_backend, estimated_size_mb) = if trocr && paddle && latex {
            ("Embedded TrOCR-Base INT8 + RapidLaTeXOCR + PP-OCRv4 (ONNX)".to_string(), 465)
        } else if trocr && latex {
            ("Embedded TrOCR-Base INT8 + RapidLaTeXOCR (ONNX)".to_string(), 457)
        } else if trocr && paddle {
            ("Embedded TrOCR-Base Handwritten INT8 + PP-OCRv4 (ONNX)".to_string(), 331)
        } else if trocr {
            ("Embedded TrOCR-Base Handwritten INT8 (ONNX)".to_string(), 323)
        } else if paddle && latex {
            ("PP-OCRv4 + RapidLaTeXOCR (ONNX)".to_string(), 142)
        } else if paddle {
            ("PaddleOCR PP-OCRv4 CTC (ONNX)".to_string(), 8)
        } else {
            ("Rust Geometric Fallback (No ONNX models detected)".to_string(), 0)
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

    fn parse_paddle_dict_lines(raw: &str) -> Vec<String> {
        let mut lines: Vec<String> = raw
            .split('\n')
            .map(|l| l.trim_end_matches('\r').to_string())
            .collect();
        if lines.last().is_some_and(|l| l.is_empty()) {
            lines.pop();
        }
        lines
    }

    fn resolve_paddle_token(vocab: &[String], best_idx: usize, classes: usize) -> Option<&str> {
        if best_idx == 0 {
            return None;
        }
        if vocab.len() == classes {
            vocab.get(best_idx).map(|s| s.as_str())
        } else if vocab.len() + 2 == classes {
            if best_idx == classes - 1 {
                Some(" ")
            } else {
                vocab.get(best_idx - 1).map(|s| s.as_str())
            }
        } else {
            vocab.get(best_idx - 1).map(|s| s.as_str())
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

    /// Parses HuggingFace `tokenizer.json` supporting BOTH:
    /// - BPE object vocab (`model.vocab: { token: id }`)
    /// - SentencePiece/Unigram array vocab (`model.vocab: [ [token, score], ... ]`)
    /// plus `added_tokens`.
    pub fn load_hf_tokenizer_vocab(path: &Path) -> Result<Vec<String>, String> {
        let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
        Self::parse_hf_tokenizer_json(&raw)
    }

    pub fn parse_hf_tokenizer_json(raw: &str) -> Result<Vec<String>, String> {
        let val: serde_json::Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        let vocab_val = val
            .get("model")
            .and_then(|m| m.get("vocab"))
            .ok_or_else(|| "Missing model.vocab in tokenizer.json".to_string())?;

        let mut pairs: Vec<(usize, String)> = Vec::new();
        if let Some(obj) = vocab_val.as_object() {
            for (tok, id_val) in obj {
                if let Some(idx) = id_val.as_u64() {
                    pairs.push((idx as usize, Self::decode_token_piece(tok)));
                }
            }
        } else if let Some(arr) = vocab_val.as_array() {
            for (idx, item) in arr.iter().enumerate() {
                if let Some(tok) = item.as_array().and_then(|pair| pair.first()).and_then(|v| v.as_str()) {
                    pairs.push((idx, Self::decode_token_piece(tok)));
                } else if let Some(tok) = item.as_str() {
                    pairs.push((idx, Self::decode_token_piece(tok)));
                }
            }
        } else {
            return Err("Unsupported model.vocab format in tokenizer.json".to_string());
        }

        if let Some(added) = val.get("added_tokens").and_then(|a| a.as_array()) {
            for entry in added {
                if let (Some(id), Some(content)) = (
                    entry.get("id").and_then(|v| v.as_u64()),
                    entry.get("content").and_then(|v| v.as_str()),
                ) {
                    pairs.push((id as usize, Self::decode_token_piece(content)));
                }
            }
        }

        let max_id = pairs.iter().map(|(id, _)| *id).max().unwrap_or(0);
        let mut table = vec![String::new(); max_id + 1];
        for (idx, piece) in pairs {
            if idx < table.len() {
                table[idx] = piece;
            }
        }
        Ok(table)
    }

    fn decode_token_piece(tok: &str) -> String {
        tok.replace('\u{0120}', " ")
            .replace('\u{2581}', " ")
            .replace('\u{010A}', "\n")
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

        self.ensure_loaded();

        let lines = segment_strokes_into_lines(strokes);
        let line_count = lines.len().max(1);

        if domain == "math" && self.latex_encoder.is_some() && self.latex_decoder.is_some() {
            let img = rasterize_rapid_latex(strokes);
            if let Ok(latex) = self.run_rapid_latex(&img) {
                let cleaned = clean_latex_output(&latex);
                if !cleaned.is_empty() {
                    return RecognitionResponse {
                        text: cleaned,
                        backend: "Embedded RapidLaTeXOCR (ONNX)".to_string(),
                        confidence: 0.94,
                        glyph_count: strokes.len(),
                        line_count,
                    };
                }
            }
        }

        // General handwriting: prefer TrOCR-Base INT8 (highest cursive/print accuracy),
        // then PaddleOCR PP-OCRv4 CTC (~8MB), then pure-Rust geometric fallback.
        if self.trocr_encoder.is_some() && self.trocr_decoder.is_some() {
            let mut recognized_lines = Vec::with_capacity(lines.len());
            for line in &lines {
                let img = rasterize_trocr_line(line);
                if let Ok(text) = self.run_trocr_line(&img) {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        recognized_lines.push(trimmed.to_string());
                    }
                }
            }
            if !recognized_lines.is_empty() {
                let joined = recognized_lines.join("\n");
                return RecognitionResponse {
                    text: if domain == "math" {
                        clean_latex_output(&joined)
                    } else {
                        joined
                    },
                    backend: "Embedded TrOCR-Base INT8 (ONNX)".to_string(),
                    confidence: 0.95,
                    glyph_count: strokes.len(),
                    line_count,
                };
            }
        }

        if self.paddle_session.is_some() {
            let mut recognized_lines = Vec::with_capacity(lines.len());
            for line in &lines {
                let img = rasterize_strokes_aspect(line, 48, 320, 960, 5.0);
                if let Ok(text) = self.run_paddle_line(&img) {
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        recognized_lines.push(trimmed.to_string());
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
        let input_name = session
            .inputs()
            .first()
            .map(|i| i.name().to_string())
            .unwrap_or_else(|| "x".to_string());

        let (w, h) = img.dimensions();
        let uw = w as usize;
        let uh = h as usize;
        let plane = uh * uw;
        let mut input = vec![0.0f32; 3 * plane];
        for y in 0..uh {
            for x in 0..uw {
                let p = img.get_pixel(x as u32, y as u32);
                let idx = y * uw + x;
                // BGR order matching PaddleOCR normalization
                input[idx] = (p[2] as f32 / 255.0 - 0.5) / 0.5;
                input[plane + idx] = (p[1] as f32 / 255.0 - 0.5) / 0.5;
                input[2 * plane + idx] = (p[0] as f32 / 255.0 - 0.5) / 0.5;
            }
        }
        let tensor = Tensor::from_array(([1usize, 3, uh, uw], input)).map_err(|e| e.to_string())?;
        let session_inputs = inputs![input_name.as_str() => tensor];
        let outputs = session.run(session_inputs).map_err(|e| e.to_string())?;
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
                if let Some(ch) = Self::resolve_paddle_token(&self.paddle_vocab, best_idx, classes) {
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
        let enc_in_name = encoder
            .inputs()
            .first()
            .map(|i| i.name().to_string())
            .unwrap_or_else(|| "pixel_values".to_string());
        let enc_inputs = inputs![enc_in_name.as_str() => enc_tensor];
        let enc_out = encoder.run(enc_inputs).map_err(|e| e.to_string())?;
        let (enc_shape, enc_data) = enc_out[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let enc_dims: Vec<usize> = enc_shape.iter().map(|&d| d as usize).collect();
        let enc_seq_len = *enc_dims.get(1).unwrap_or(&1);
        let enc_hidden = enc_data.to_vec();

        // Greedy autoregressive decode (decoder_start_token_id = 2, eos = 2)
        let decoder = self.trocr_decoder.as_mut().ok_or("No TrOCR decoder")?;
        let dec_input_names: Vec<String> = decoder.inputs().iter().map(|i| i.name().to_string()).collect();
        let needs_mask = dec_input_names.iter().any(|n| n == "encoder_attention_mask");

        let mut token_ids: Vec<i64> = vec![2];
        for _step in 0..96 {
            let ids_tensor = Tensor::from_array(([1usize, token_ids.len()], token_ids.clone()))
                .map_err(|e| e.to_string())?;
            let hidden_tensor = Tensor::from_array((enc_dims.clone(), enc_hidden.clone()))
                .map_err(|e| e.to_string())?;
            let dec_inputs = if needs_mask {
                let mask_tensor = Tensor::from_array(([1usize, enc_seq_len], vec![1i64; enc_seq_len]))
                    .map_err(|e| e.to_string())?;
                inputs![
                    "input_ids" => ids_tensor,
                    "encoder_hidden_states" => hidden_tensor,
                    "encoder_attention_mask" => mask_tensor,
                ]
            } else {
                inputs![
                    "input_ids" => ids_tensor,
                    "encoder_hidden_states" => hidden_tensor,
                ]
            };

            let dec_out = decoder.run(dec_inputs).map_err(|e| e.to_string())?;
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
            if id <= 2 {
                continue;
            }
            if let Some(tok) = self.trocr_vocab.get(id as usize) {
                if !tok.starts_with('<') && !tok.ends_with('>') {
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
        let enc_in_name = encoder
            .inputs()
            .first()
            .map(|i| i.name().to_string())
            .unwrap_or_else(|| "data".to_string());
        let enc_inputs = inputs![enc_in_name.as_str() => enc_tensor];
        let enc_out = encoder.run(enc_inputs).map_err(|e| e.to_string())?;
        let (enc_shape, enc_data) = enc_out[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let enc_dims: Vec<usize> = enc_shape.iter().map(|&d| d as usize).collect();
        let enc_hidden = enc_data.to_vec();

        let decoder = self.latex_decoder.as_mut().ok_or("No LaTeX decoder")?;
        let dec_names: Vec<String> = decoder.inputs().iter().map(|i| i.name().to_string()).collect();
        let has_mask = dec_names.len() >= 3 || dec_names.iter().any(|n| n == "mask");
        let seq_name = dec_names
            .iter()
            .find(|n| *n == "x" || *n == "input_seq" || *n == "input_ids")
            .cloned()
            .unwrap_or_else(|| dec_names.first().cloned().unwrap_or_else(|| "x".to_string()));
        let mask_name = dec_names
            .iter()
            .find(|n| *n == "mask")
            .cloned()
            .unwrap_or_else(|| dec_names.get(1).cloned().unwrap_or_else(|| "mask".to_string()));
        let ctx_name = dec_names
            .iter()
            .find(|n| *n == "context" || *n == "input_context" || *n == "encoder_hidden_states")
            .cloned()
            .unwrap_or_else(|| {
                if has_mask {
                    dec_names.get(2).cloned().unwrap_or_else(|| "context".to_string())
                } else {
                    dec_names.get(1).cloned().unwrap_or_else(|| "context".to_string())
                }
            });

        let mut token_ids: Vec<i64> = vec![1]; // [PAD]=0, [BOS]=1, [EOS]=2
        for _step in 0..128 {
            let ids_tensor = Tensor::from_array(([1usize, token_ids.len()], token_ids.clone()))
                .map_err(|e| e.to_string())?;
            let hidden_tensor = Tensor::from_array((enc_dims.clone(), enc_hidden.clone()))
                .map_err(|e| e.to_string())?;
            let dec_inputs = if has_mask {
                let mask_tensor = Tensor::from_array(([1usize, token_ids.len()], vec![true; token_ids.len()]))
                    .map_err(|e| e.to_string())?;
                inputs![
                    seq_name.as_str() => ids_tensor,
                    mask_name.as_str() => mask_tensor,
                    ctx_name.as_str() => hidden_tensor,
                ]
            } else {
                inputs![
                    seq_name.as_str() => ids_tensor,
                    ctx_name.as_str() => hidden_tensor,
                ]
            };
            let dec_out = decoder.run(dec_inputs).map_err(|e| e.to_string())?;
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
            if id <= 2 {
                continue;
            }
            if let Some(tok) = self.latex_vocab.get(id as usize) {
                if tok != "[PAD]" && tok != "[BOS]" && tok != "[EOS]" {
                    out.push_str(tok);
                }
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
            let tol = (line_heights[i].max(stroke.bbox.height) * 0.85).max(32.0);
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

/// Rasterizes strokes directly to target `(out_w, out_h)` preserving natural aspect ratio.
pub fn rasterize_strokes(strokes: &[InkStroke], out_w: u32, out_h: u32, pad: f64) -> RgbImage {
    let gray = rasterize_gray(strokes, out_w, out_h, pad);
    gray_to_rgb(&gray)
}

fn gray_to_rgb(gray: &GrayImage) -> RgbImage {
    let (w, h) = gray.dimensions();
    let mut rgb = RgbImage::new(w, h);
    for (x, y, p) in gray.enumerate_pixels() {
        rgb.put_pixel(x, y, Rgb([p[0], p[0], p[0]]));
    }
    rgb
}

/// Rasterizes a line of handwriting tightly and directly resizes to 384x384 to match
/// HuggingFace ViTFeatureExtractor (`do_resize: true`, `{384, 384}`) so glyph vertical
/// patches populate ViT attention maps richly.
pub fn rasterize_trocr_line(strokes: &[InkStroke]) -> RgbImage {
    let (min_x, min_y, span_w, span_h) = compute_strokes_span(strokes);
    let target_line_h = 84u32;
    let pad = 10.0f64;
    let eff_span_h = span_h.max(24.0);
    let scale = (target_line_h as f64 - pad * 2.0) / eff_span_h;
    let line_w = ((span_w * scale + pad * 2.0).ceil() as u32).clamp(120, 960);

    let mut canvas = GrayImage::from_pixel(line_w, target_line_h, Luma([255u8]));
    let off_x = (line_w as f64 - span_w * scale) * 0.5;
    let off_y = (target_line_h as f64 - span_h * scale) * 0.5;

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
            let radius = (w0 * 0.7).clamp(2.0, 4.2);
            draw_capsule(&mut canvas, x0, y0, x1, y1, radius);
        }
    }

    let resized = image::imageops::resize(&canvas, 384, 384, image::imageops::FilterType::Triangle);
    gray_to_rgb(&resized)
}

/// Rasterizes math strokes onto a white canvas whose width and height are strictly multiples
/// of 32 (`32..=672` x `32..=192`), matching `RapidLaTeXOCR`'s ResNet+ViT encoder requirements.
pub fn rasterize_rapid_latex(strokes: &[InkStroke]) -> RgbImage {
    let (min_x, min_y, span_w, span_h) = compute_strokes_span(strokes);
    let pad = 10.0f64;
    let mut scale = 1.0f64;
    if span_h < 44.0 {
        scale = (56.0 / span_h.max(8.0)).min(2.2);
    }
    let max_inner_w = 672.0 - pad * 2.0;
    let max_inner_h = 192.0 - pad * 2.0;
    if span_w * scale > max_inner_w {
        scale = max_inner_w / span_w.max(1.0);
    }
    if span_h * scale > max_inner_h {
        scale = scale.min(max_inner_h / span_h.max(1.0));
    }

    let raw_w = (span_w * scale + pad * 2.0).ceil() as u32;
    let raw_h = (span_h * scale + pad * 2.0).ceil() as u32;
    let out_w = (((raw_w + 31) / 32) * 32).clamp(32, 672);
    let out_h = (((raw_h + 31) / 32) * 32).clamp(32, 192);

    let mut canvas = GrayImage::from_pixel(out_w, out_h, Luma([255u8]));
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
            let radius = (w0 * 0.65).clamp(1.6, 4.0);
            draw_capsule(&mut canvas, x0, y0, x1, y1, radius);
        }
    }

    gray_to_rgb(&canvas)
}

pub fn clean_latex_output(raw: &str) -> String {
    let mut s = raw
        .replace("[PAD]", "")
        .replace("[BOS]", "")
        .replace("[EOS]", "")
        .replace('\u{0120}', " ")
        .trim()
        .to_string();

    while s.contains("  ") {
        s = s.replace("  ", " ");
    }
    for (from, to) in [
        (" { ", "{"),
        ("{ ", "{"),
        (" {", "{"),
        (" }", "}"),
        (" ^ ", "^"),
        (" ^", "^"),
        ("^ ", "^"),
        (" _ ", "_"),
        (" _", "_"),
        ("_ ", "_"),
        (" ( ", "("),
        (" )", ")"),
        (" , ", ", "),
    ] {
        s = s.replace(from, to);
    }
    s.trim().to_string()
}

/// Rasterizes strokes to height `target_h`, preserving aspect ratio and right-padding to at
/// least `min_w` (e.g. 320 for PaddleOCR) and clamping at `max_w`.
pub fn rasterize_strokes_aspect(
    strokes: &[InkStroke],
    target_h: u32,
    min_w: u32,
    max_w: u32,
    pad: f64,
) -> RgbImage {
    let (min_x, min_y, span_w, span_h) = compute_strokes_span(strokes);
    let avail_h = (target_h as f64 - pad * 2.0).max(8.0);
    let scale = avail_h / span_h.max(1.0);
    let content_w = (span_w * scale + pad * 2.0).ceil() as u32;
    let out_w = content_w.clamp(min_w, max_w);
    let draw_w = content_w.min(out_w);

    let mut canvas = GrayImage::from_pixel(out_w, target_h, Luma([255u8]));
    let fit_scale = ((draw_w as f64 - pad * 2.0).max(4.0) / span_w.max(1.0)).min(scale);
    let off_x = pad;
    let off_y = (target_h as f64 - span_h * fit_scale) * 0.5;

    for s in strokes {
        let pts = &s.points;
        if pts.is_empty() {
            continue;
        }
        for i in 0..pts.len() {
            let p0 = &pts[i];
            let p1 = if i + 1 < pts.len() { &pts[i + 1] } else { p0 };
            let x0 = (p0.x - min_x) * fit_scale + off_x;
            let y0 = (p0.y - min_y) * fit_scale + off_y;
            let x1 = (p1.x - min_x) * fit_scale + off_x;
            let y1 = (p1.y - min_y) * fit_scale + off_y;
            let w0 = compute_stroke_width(s.base_width, s.tool, p0, PressureCurvePreset::Linear) * fit_scale;
            let radius = (w0 * 0.65).clamp(1.6, 5.0);
            draw_capsule(&mut canvas, x0, y0, x1, y1, radius);
        }
    }

    let mut rgb = RgbImage::new(out_w, target_h);
    for (x, y, p) in canvas.enumerate_pixels() {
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
            let radius = (w0 * 0.65).clamp(1.8, 6.0);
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
                        img.put_pixel(px as u32, py as u32, Luma([10u8]));
                    }
                }
            }
        }
    }
}

/// Pure-Rust offline geometric stroke-cluster fallback used only if ONNX model files
/// have been removed or omitted.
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

#[cfg(test)]
mod tests {
    use super::{clean_latex_output, rasterize_rapid_latex, rasterize_trocr_line, OfflineHwrEngine};
    use crate::models::{BoundingBox, InkPoint, InkStroke, LineStyle, PenToolType};

    fn sample_math_stroke() -> InkStroke {
        InkStroke {
            id: "m1".to_string(),
            tool: PenToolType::Fountain,
            color: "#111827".to_string(),
            base_width: 2.5,
            opacity: 1.0,
            line_style: LineStyle::Solid,
            points: vec![
                InkPoint { x: 10.0, y: 10.0, pressure: 0.6, tilt_x: 0.0, tilt_y: 0.0, twist: 0.0, t: 0 },
                InkPoint { x: 180.0, y: 55.0, pressure: 0.6, tilt_x: 0.0, tilt_y: 0.0, twist: 0.0, t: 10 },
            ],
            bbox: BoundingBox { x: 10.0, y: 10.0, width: 170.0, height: 45.0 },
            created_at: 1,
        }
    }

    #[test]
    fn parses_object_and_array_hf_tokenizers() {
        let obj_json = r#"{"model":{"vocab":{"<s>":0,"<pad>":1,"</s>":2,"\u0120hello":3}},"added_tokens":[{"id":4,"content":"world"}]}"#;
        let v1 = OfflineHwrEngine::parse_hf_tokenizer_json(obj_json).unwrap();
        assert_eq!(v1[3], " hello");
        assert_eq!(v1[4], "world");

        let arr_json = r#"{"model":{"vocab":[["<unk>",0],["\u2581Euler",0],["Pad",0]]},"added_tokens":[{"id":2,"content":"Pad"}]}"#;
        let v2 = OfflineHwrEngine::parse_hf_tokenizer_json(arr_json).unwrap();
        assert_eq!(v2[1], " Euler");
        assert_eq!(v2[2], "Pad");
    }

    #[test]
    fn resolves_both_indexed_and_raw_paddle_dicts() {
        // Case 1: dict already includes blank '#' at index 0 and trailing ' ' (classes == lines.len())
        let preindexed = OfflineHwrEngine::parse_paddle_dict_lines("#\n0\nA\n \n");
        assert_eq!(preindexed.len(), 4);
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&preindexed, 0, 4), None);
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&preindexed, 1, 4), Some("0"));
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&preindexed, 2, 4), Some("A"));
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&preindexed, 3, 4), Some(" "));

        // Case 2: raw PaddleOCR dict without blank or space (classes == lines.len() + 2)
        let raw = OfflineHwrEngine::parse_paddle_dict_lines("0\nA\n");
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&raw, 0, 4), None);
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&raw, 1, 4), Some("0"));
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&raw, 2, 4), Some("A"));
        assert_eq!(OfflineHwrEngine::resolve_paddle_token(&raw, 3, 4), Some(" "));
    }

    #[test]
    fn rasterizes_trocr_384_and_rapid_latex_multiples_of_32() {
        let strokes = vec![sample_math_stroke()];
        let trocr_img = rasterize_trocr_line(&strokes);
        assert_eq!(trocr_img.dimensions(), (384, 384));

        let latex_img = rasterize_rapid_latex(&strokes);
        let (lw, lh) = latex_img.dimensions();
        assert_eq!(lw % 32, 0);
        assert_eq!(lh % 32, 0);
        assert!((32..=672).contains(&lw));
        assert!((32..=192).contains(&lh));
    }

    #[test]
    fn cleans_rapid_latex_output_tokens() {
        let raw = "[BOS]\\frac { x ^ 2 + 1 } { 2 } [EOS]";
        assert_eq!(clean_latex_output(raw), r"\frac{x^2 + 1}{2}");
    }
}
