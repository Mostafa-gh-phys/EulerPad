# EulerPad Native (Flutter + Rust, Zero JS/TS)

Cross-platform native desktop & tablet implementation of **EulerPad**, architected with **Flutter/Dart** for 120 Hz stylus rendering and **Rust** for ink math, SQLite storage, scientific plotting, and offline ONNX handwriting recognition (`<200 MB`).

## Directory Layout

- `rust_core/` — Pure Rust library compiled to `libeulerpad_core.so` / `eulerpad_core.dll` / `libeulerpad_core.dylib`:
  - `src/models.rs`: Shared notebook, stroke, canvas object, unit (`px`/`mm`/`cm`/`pt`), and device mode (`pc`/`tablet`) schemas.
  - `src/ink_engine.rs`: Pressure curves (`Linear`, `Soft`, `Firm`, `SCurve`), tilt width calculation, jitter stabilization, hit-testing, and unit conversion.
  - `src/math_eval.rs`: Recursive-descent scientific math parser & Cartesian/Polar curve sampler.
  - `src/storage.rs`: Bundled SQLite (WAL mode) persistence for notebooks and user settings.
  - `src/hwr_onnx.rs`: Offline `ort` (ONNX Runtime) handwriting recognizer with capsule ink rasterizer and line segmentation.
  - `src/ffi.rs`: C-ABI exports consumed directly by Flutter `dart:ffi`.
- `flutter_app/` — Pure Dart/Flutter UI (no JavaScript or TypeScript):
  - Vector-crisp zoomed ink strokes, LaTeX (`flutter_math_fork_fork`), math plot graphs, geometric shapes, and engineering ruler.
  - Separate Laptop/PC and Tablet input mode controls, 6 Day & Night themes, Stylus Calibration pad, and PDF/JSON import/export.

## Recommended Local Offline Handwriting Models (`< 200 MB` Total)

Copy the chosen ONNX files into the `onnx_models/` folder shown inside **Setting and Guide**:

| Use Case | Model | Footprint | Files Required in `onnx_models/` |
| --- | --- | --- | --- |
| Fast English Print & Notes | **PaddleOCR PP-OCRv4 Rec** | **~15 MB** | `en_PP-OCRv4_rec_infer.onnx`, `en_dict.txt` |
| Cursive & Print Handwritten Text | **TrOCR-Small Handwritten (INT8)** | **~114–178 MB** | `trocr_encoder_int8.onnx`, `trocr_decoder_int8.onnx`, `trocr_tokenizer.json` |
| Handwritten Math -> LaTeX | **RapidLaTeXOCR (`pix2tex` ONNX)** | **~90 MB** | `rapid_latex_encoder.onnx`, `rapid_latex_decoder.onnx`, `latex_tokenizer.json` |

*Pair `PaddleOCR PP-OCRv4` (~15 MB) + `RapidLaTeXOCR` (~90 MB) = ~105 MB total, or run `TrOCR-Small INT8` (~114 MB) standalone — keeping the entire embedded AI footprint strictly below **200 MB**.*

## Build Locally

```bash
# 1. Test & build Rust FFI core
cd native_app/rust_core
cargo test
cargo build --release

# 2. Generate platform runner & launch Flutter
cd ../flutter_app
flutter create --platforms=linux,windows,macos,android .
flutter pub get
flutter run -d linux   # or -d windows / -d macos / -d android
```
