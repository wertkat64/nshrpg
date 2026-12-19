use crate::rules::constants::{MAX_TOTAL_HALF, MIN_STAT_HALF, MIN_TOTAL_HALF, STAT_KEYS};
use crate::rules::derived::{calculate_derived_attributes, calculate_special_effects};
use crate::rules::half_points::{
    clamp_half_points, from_half_points, is_valid_stat_value, to_half_points,
};
use crate::rules::rank::{count_high_stats, resolve_rank, validate_rank_restrictions};
use crate::rules::types::{CalculationResult, StatsHalfMap, StatsMap, ValidationIssue};

pub fn calculate_character_stats(stats: StatsMap) -> CalculationResult {
    let mut stat_issues = Vec::new();
    let mut stats_half = StatsHalfMap::default();

    for key in STAT_KEYS {
        let value = stats.get(key);
        if is_valid_stat_value(value) {
            stats_half.set(key, to_half_points(value));
        } else {
            stat_issues.push(ValidationIssue::StatInvalid { stat_key: key });
            let safe_half = if value.is_finite() {
                clamp_half_points(to_half_points(value))
            } else {
                MIN_STAT_HALF
            };
            stats_half.set(key, safe_half);
        }
    }

    let total_half: i32 = STAT_KEYS.iter().map(|k| stats_half.get(*k)).sum();
    let total = from_half_points(total_half);
    let mut issues = stat_issues;
    issues.extend(validate_rank_restrictions(&stats_half, total_half));

    CalculationResult {
        stats,
        total,
        total_half,
        points_to_min: from_half_points((MIN_TOTAL_HALF - total_half).max(0)),
        points_over_max: from_half_points((total_half - MAX_TOTAL_HALF).max(0)),
        rank: resolve_rank(total_half),
        high_stat_counts: count_high_stats(&stats_half),
        is_valid: issues.is_empty(),
        issues,
        derived: calculate_derived_attributes(&stats_half),
        special_effects: calculate_special_effects(&stats_half),
    }
}
