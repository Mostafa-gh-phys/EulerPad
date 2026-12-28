use crate::models::{
    BoundingBox, InkPoint, InkStroke, MeasurementUnit, PenToolType, PressureCurvePreset,
};

const PX_PER_INCH: f64 = 96.0;
const MM_PER_INCH: f64 = 25.4;
const PT_PER_INCH: f64 = 72.0;

pub fn px_to_unit(px: f64, unit: MeasurementUnit) -> f64 {
    match unit {
        MeasurementUnit::Px => px,
        MeasurementUnit::Mm => (px * MM_PER_INCH) / PX_PER_INCH,
        MeasurementUnit::Cm => (px * (MM_PER_INCH / 10.0)) / PX_PER_INCH,
        MeasurementUnit::Pt => (px * PT_PER_INCH) / PX_PER_INCH,
    }
}

pub fn unit_to_px(value: f64, unit: MeasurementUnit) -> f64 {
    match unit {
        MeasurementUnit::Px => value,
        MeasurementUnit::Mm => (value * PX_PER_INCH) / MM_PER_INCH,
        MeasurementUnit::Cm => (value * PX_PER_INCH) / (MM_PER_INCH / 10.0),
        MeasurementUnit::Pt => (value * PX_PER_INCH) / PT_PER_INCH,
    }
}

pub fn apply_pressure_curve(raw_pressure: f64, preset: PressureCurvePreset) -> f64 {
    let p = if raw_pressure.is_finite() {
        raw_pressure.clamp(0.02, 1.0)
    } else {
        0.5
    };
    match preset {
        PressureCurvePreset::Linear => p,
        PressureCurvePreset::Soft => p.powf(0.65),
        PressureCurvePreset::Firm => p.powf(1.55),
        PressureCurvePreset::SCurve => p * p * (3.0 - 2.0 * p),
    }
}

pub fn compute_stroke_width(
    base_width: f64,
    tool: PenToolType,
    pt: &InkPoint,
    preset: PressureCurvePreset,
) -> f64 {
    let mapped_p = apply_pressure_curve(pt.pressure, preset);
    let tilt_mag = pt.tilt_x.hypot(pt.tilt_y).min(60.0);
    let tilt_factor = 1.0 + (tilt_mag / 60.0) * 0.45;
    match tool {
        PenToolType::Ballpoint => (base_width * (0.78 + 0.35 * mapped_p)).max(0.6),
        PenToolType::Fountain => {
            (base_width * (0.35 + 1.15 * mapped_p) * (1.0 + (tilt_mag / 90.0) * 0.25)).max(0.7)
        }
        PenToolType::Pencil => (base_width * (0.55 + 0.75 * mapped_p) * tilt_factor).max(0.8),
        PenToolType::Marker => (base_width * (0.85 + 0.35 * mapped_p) * tilt_factor).max(1.5),
        PenToolType::Highlighter => (base_width * (0.92 + 0.16 * mapped_p)).max(6.0),
    }
}

pub fn stabilize_points(points: &[InkPoint], stabilization: f64) -> Vec<InkPoint> {
    if points.len() <= 2 || stabilization <= 0.01 {
        return points.to_vec();
    }
    let alpha = 1.0 - stabilization.clamp(0.0, 0.88);
    let mut out = Vec::with_capacity(points.len());
    out.push(points[0].clone());
    for i in 1..(points.len() - 1) {
        let prev = &out[i - 1];
        let curr = &points[i];
        let mut next = curr.clone();
        next.x = prev.x + alpha * (curr.x - prev.x);
        next.y = prev.y + alpha * (curr.y - prev.y);
        next.pressure = prev.pressure + alpha * (curr.pressure - prev.pressure);
        out.push(next);
    }
    out.push(points[points.len() - 1].clone());
    out
}

pub fn compute_stroke_bbox(points: &[InkPoint], padding: f64) -> BoundingBox {
    if points.is_empty() {
        return BoundingBox {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
        };
    }
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for pt in points {
        min_x = min_x.min(pt.x);
        min_y = min_y.min(pt.y);
        max_x = max_x.max(pt.x);
        max_y = max_y.max(pt.y);
    }
    BoundingBox {
        x: min_x - padding,
        y: min_y - padding,
        width: (max_x - min_x + padding * 2.0).max(1.0),
        height: (max_y - min_y + padding * 2.0).max(1.0),
    }
}

pub fn hit_test_stroke(stroke: &InkStroke, x: f64, y: f64, radius: f64) -> bool {
    let b = &stroke.bbox;
    if x < b.x - radius || x > b.x + b.width + radius || y < b.y - radius || y > b.y + b.height + radius {
        return false;
    }
    let pts = &stroke.points;
    if pts.is_empty() {
        return false;
    }
    if pts.len() == 1 {
        return (pts[0].x - x).hypot(pts[0].y - y) <= radius + stroke.base_width;
    }
    let thresh = radius + stroke.base_width * 0.6;
    for i in 0..(pts.len() - 1) {
        let a = &pts[i];
        let c = &pts[i + 1];
        let dx = c.x - a.x;
        let dy = c.y - a.y;
        let len_sq = dx * dx + dy * dy;
        let t = if len_sq == 0.0 {
            0.0
        } else {
            (((x - a.x) * dx + (y - a.y) * dy) / len_sq).clamp(0.0, 1.0)
        };
        let px = a.x + t * dx;
        let py = a.y + t * dy;
        if (x - px).hypot(y - py) <= thresh {
            return true;
        }
    }
    false
}

pub fn is_point_in_polygon(x: f64, y: f64, polygon: &[(f64, f64)]) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = polygon.len() - 1;
    for i in 0..polygon.len() {
        let (xi, yi) = polygon[i];
        let (xj, yj) = polygon[j];
        let intersect = ((yi > y) != (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}
