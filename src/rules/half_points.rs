use crate::rules::constants::{HALF_POINT_MULTIPLIER, MAX_STAT_HALF, MIN_STAT_HALF};

/// True iff value is a finite multiple of 0.5 within [0.5, 5.0].
pub fn is_valid_stat_value(value: f64) -> bool {
    if !value.is_finite() {
        return false;
    }
    let half = value * (HALF_POINT_MULTIPLIER as f64);
    (half.fract() == 0.0) && (half as i32) >= MIN_STAT_HALF && (half as i32) <= MAX_STAT_HALF
}

pub fn to_half_points(value: f64) -> i32 {
    (value * (HALF_POINT_MULTIPLIER as f64)).round() as i32
}

pub fn from_half_points(half_points: i32) -> f64 {
    (half_points as f64) / (HALF_POINT_MULTIPLIER as f64)
}

pub fn clamp_half_points(half_points: i32) -> i32 {
    half_points.clamp(MIN_STAT_HALF, MAX_STAT_HALF)
}

/// Safe UI stepper: always returns a valid stat value with zero float drift.
pub fn step_stat_value(current: f64, delta_half_steps: i32) -> f64 {
    let current_half = if current.is_finite() {
        to_half_points(current)
    } else {
        MIN_STAT_HALF
    };
    from_half_points(clamp_half_points(current_half + delta_half_steps))
}

/// Always one decimal: "0.5", "3.0", "5.0".
pub fn format_stat_value(value: f64) -> String {
    format!("{value:.1}")
}

/// Compact: "15", "20", "15.5", "35.5".
pub fn format_total_points(total: f64) -> String {
    if total.fract() == 0.0 {
        format!("{}", total as i64)
    } else {
        format!("{total:.1}")
    }
}
