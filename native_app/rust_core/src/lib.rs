pub mod ffi;
pub mod hwr_onnx;
pub mod ink_engine;
pub mod math_eval;
pub mod models;
pub mod storage;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ink_engine::{
        apply_pressure_curve, compute_stroke_bbox, hit_test_stroke, px_to_unit, stabilize_points,
        unit_to_px,
    };
    use crate::math_eval::{eval_math_expression, sample_cartesian};
    use crate::models::{
        InkPoint, InkStroke, LineStyle, MeasurementUnit, PaperConfig, PenToolType,
        PressureCurvePreset, StylusSettings, ThemeId,
    };
    use crate::storage::LocalStore;

    fn pt(x: f64, y: f64, p: f64) -> InkPoint {
        InkPoint {
            x,
            y,
            pressure: p,
            tilt_x: 0.0,
            tilt_y: 0.0,
            twist: 0.0,
            t: 0,
        }
    }

    #[test]
    fn unit_conversions_roundtrip() {
        let px = 96.0;
        let mm = px_to_unit(px, MeasurementUnit::Mm);
        assert!((mm - 25.4).abs() < 1e-6);
        let cm = px_to_unit(px, MeasurementUnit::Cm);
        assert!((cm - 2.54).abs() < 1e-6);
        let pt_val = px_to_unit(px, MeasurementUnit::Pt);
        assert!((pt_val - 72.0).abs() < 1e-6);
        assert!((unit_to_px(mm, MeasurementUnit::Mm) - px).abs() < 1e-6);
    }

    #[test]
    fn math_evaluator_handles_implicit_multiplication_and_trig() {
        let val = eval_math_expression("f(x) = 2x^2 + sin(0) + cos(0)", "x", 3.0).unwrap();
        assert!((val - 19.0).abs() < 1e-9);
        let pts = sample_cartesian("x^2", -2.0, 2.0, 4).unwrap();
        assert_eq!(pts.len(), 5);
        assert!((pts[0].1 - 4.0).abs() < 1e-9);
    }

    #[test]
    fn ink_pressure_stabilize_and_hit_test() {
        let soft = apply_pressure_curve(0.5, PressureCurvePreset::Soft);
        let firm = apply_pressure_curve(0.5, PressureCurvePreset::Firm);
        assert!(soft > 0.5 && firm < 0.5);

        let pts = vec![pt(0.0, 0.0, 0.4), pt(10.0, 12.0, 0.6), pt(20.0, 0.0, 0.8)];
        let smoothed = stabilize_points(&pts, 0.5);
        assert_eq!(smoothed.len(), 3);
        assert!(smoothed[1].y < 12.0);

        let stroke = InkStroke {
            id: "s1".to_string(),
            tool: PenToolType::Fountain,
            color: "#111827".to_string(),
            base_width: 3.0,
            opacity: 1.0,
            line_style: LineStyle::Solid,
            points: vec![pt(0.0, 0.0, 0.5), pt(100.0, 0.0, 0.5)],
            bbox: compute_stroke_bbox(&[pt(0.0, 0.0, 0.5), pt(100.0, 0.0, 0.5)], 4.0),
            created_at: 1,
        };
        assert!(hit_test_stroke(&stroke, 50.0, 2.0, 4.0));
        assert!(!hit_test_stroke(&stroke, 50.0, 30.0, 4.0));
    }

    #[test]
    fn sqlite_store_persists_notebooks_and_prefs() {
        let dir = std::env::temp_dir().join("eulerpad_rust_test.sqlite");
        let _ = std::fs::remove_file(&dir);
        let store = LocalStore::open(&dir).unwrap();
        let paper = PaperConfig {
            template_id: "grid".to_string(),
            size_id: "a4".to_string(),
            orientation: "portrait".to_string(),
            width: 794.0,
            height: 1123.0,
            background_color: "#ffffff".to_string(),
            grid_color: "#cbd5e1".to_string(),
            grid_spacing: 24.0,
            grid_opacity: 0.5,
            show_margins: true,
            page_mode: "paper".to_string(),
            margin_left: 68.0,
            beamer_theme: "madrid".to_string(),
            beamer_title: String::new(),
            beamer_subtitle: String::new(),
            beamer_author: String::new(),
            beamer_running_title: String::new(),
            show_beamer_chrome: true,
        };
        let doc = models::NotebookDocument {
            id: "nb_1".to_string(),
            folder_id: None,
            title: "Quantum Mechanics".to_string(),
            tags: vec!["physics".to_string()],
            favorite: true,
            mode: "notebook".to_string(),
            paper_config: paper,
            pages: vec![],
            created_at: 100,
            updated_at: 200,
        };
        store.upsert_notebook(&doc).unwrap();
        let list = store.list_notebooks().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].title, "Quantum Mechanics");

        store
            .save_preferences(ThemeId::NightNord, &StylusSettings::default())
            .unwrap();
        let (theme, _stylus) = store.load_preferences();
        assert_eq!(theme, ThemeId::NightNord);
        let _ = std::fs::remove_file(&dir);
    }
}
