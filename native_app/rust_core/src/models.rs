use serde::{Deserialize, Serialize};

fn default_barrel_action() -> String {
    "menu".to_string()
}

fn default_font_family() -> String {
    "CMU Serif".to_string()
}

fn default_font_size() -> f64 {
    18.0
}

fn default_page_mode() -> String {
    "paper".to_string()
}

fn default_margin_left() -> f64 {
    68.0
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ThemeId {
    DayPaper,
    DaySepia,
    DaySage,
    NightMidnight,
    NightNord,
    NightObsidian,
    System,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MeasurementUnit {
    Px,
    Mm,
    Cm,
    Pt,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DeviceInputMode {
    Pc,
    Tablet,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PressureCurvePreset {
    Linear,
    Soft,
    Firm,
    SCurve,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PenToolType {
    Ballpoint,
    Fountain,
    Pencil,
    Marker,
    Highlighter,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LineStyle {
    Solid,
    Dashed,
    Dotted,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ShapeKind {
    Rectangle,
    Circle,
    Ellipse,
    Triangle,
    Line,
    Arrow,
    Axes,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkPoint {
    pub x: f64,
    pub y: f64,
    pub pressure: f64,
    pub tilt_x: f64,
    pub tilt_y: f64,
    pub twist: f64,
    pub t: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoundingBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InkStroke {
    pub id: String,
    pub tool: PenToolType,
    pub color: String,
    pub base_width: f64,
    pub opacity: f64,
    pub line_style: LineStyle,
    pub points: Vec<InkPoint>,
    pub bbox: BoundingBox,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StylusSettings {
    pub pressure_curve: PressureCurvePreset,
    pub stabilization: f64,
    pub palm_rejection: bool,
    pub pen_only_mode: bool,
    pub touch_navigation: bool,
    pub hold_to_shape: bool,
    pub toolbar_position: String,
    pub unit: MeasurementUnit,
    pub device_mode: DeviceInputMode,
    #[serde(default = "default_barrel_action")]
    pub barrel_action: String,
    #[serde(default = "default_font_family")]
    pub default_font_family: String,
    #[serde(default = "default_font_size")]
    pub default_font_size: f64,
}

impl Default for StylusSettings {
    fn default() -> Self {
        Self {
            pressure_curve: PressureCurvePreset::Linear,
            stabilization: 0.35,
            palm_rejection: true,
            pen_only_mode: false,
            touch_navigation: true,
            hold_to_shape: true,
            toolbar_position: "top".to_string(),
            unit: MeasurementUnit::Px,
            device_mode: DeviceInputMode::Pc,
            barrel_action: default_barrel_action(),
            default_font_family: default_font_family(),
            default_font_size: default_font_size(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperConfig {
    pub template_id: String,
    pub size_id: String,
    pub orientation: String,
    pub width: f64,
    pub height: f64,
    pub background_color: String,
    pub grid_color: String,
    pub grid_spacing: f64,
    pub grid_opacity: f64,
    pub show_margins: bool,
    #[serde(default = "default_page_mode")]
    pub page_mode: String,
    #[serde(default = "default_margin_left")]
    pub margin_left: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum CanvasObject {
    Text {
        id: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        text: String,
        #[serde(rename = "fontSize")]
        font_size: f64,
        #[serde(default = "default_font_family", rename = "fontFamily")]
        font_family: String,
        color: String,
    },
    Latex {
        id: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        latex: String,
        #[serde(rename = "fontSize")]
        font_size: f64,
        #[serde(default = "default_font_family", rename = "fontFamily")]
        font_family: String,
        color: String,
    },
    Plot {
        id: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        title: String,
        expression: String,
        #[serde(rename = "plotMode")]
        plot_mode: String,
        #[serde(rename = "xMin")]
        x_min: f64,
        #[serde(rename = "xMax")]
        x_max: f64,
        #[serde(rename = "yMin")]
        y_min: f64,
        #[serde(rename = "yMax")]
        y_max: f64,
        color: String,
    },
    Shape {
        id: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        #[serde(rename = "shapeKind")]
        shape_kind: ShapeKind,
        #[serde(rename = "strokeColor")]
        stroke_color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookPage {
    pub id: String,
    pub index: usize,
    pub paper_config: PaperConfig,
    pub strokes: Vec<InkStroke>,
    pub objects: Vec<CanvasObject>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookDocument {
    pub id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub mode: String,
    pub paper_config: PaperConfig,
    pub pages: Vec<NotebookPage>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognitionResponse {
    pub text: String,
    pub backend: String,
    pub confidence: f32,
    pub glyph_count: usize,
    pub line_count: usize,
}
