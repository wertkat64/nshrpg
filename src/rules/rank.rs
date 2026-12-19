use crate::rules::constants::{
    CAP_RANK_A, CAP_RANK_B_HIGH, CAP_RANK_B_LOW, CAP_UNDER_RANK_B, CapOption, MAX_TOTAL_HALF,
    MIN_TOTAL_HALF, RANK_A_MIN_HALF, RANK_B_HIGH_MIN_HALF, RANK_B_MIN_HALF, RANK_DEFINITIONS,
    RANK_S_MIN_HALF, RankDefinition, STAT_CAP_45_HALF, STAT_CAP_50_HALF, STAT_KEYS,
};
use crate::rules::half_points::{format_total_points, from_half_points};
use crate::rules::types::{
    HighStatCounts, RankCode, RankInfo, RankRuleSummaryCode, StatKey, StatsHalfMap, ValidationIssue,
};

fn find_rank_definition(total_half: i32) -> &'static RankDefinition {
    let first = &RANK_DEFINITIONS[0];
    let last = &RANK_DEFINITIONS[RANK_DEFINITIONS.len() - 1];
    if total_half < first.min_half {
        return first;
    }
    if total_half > last.max_half {
        return last;
    }
    RANK_DEFINITIONS
        .iter()
        .find(|r| total_half >= r.min_half && total_half <= r.max_half)
        .unwrap_or(last)
}

pub fn resolve_rank(total_half: i32) -> RankInfo {
    let def = find_rank_definition(total_half);
    let rule_summary_code = if def.code == RankCode::B && total_half >= RANK_B_HIGH_MIN_HALF {
        RankRuleSummaryCode::RankBHigh
    } else {
        def.rule_summary_code
    };
    RankInfo {
        code: def.code,
        min_half: def.min_half,
        max_half: def.max_half,
        min_display: from_half_points(def.min_half),
        max_display: from_half_points(def.max_half),
        promotion_at: def.promotion_at,
        promotion_marker: def.promotion_marker,
        rule_summary_code,
    }
}

pub fn count_high_stats(stats_half: &StatsHalfMap) -> HighStatCounts {
    let stats_at_45: Vec<StatKey> = STAT_KEYS
        .iter()
        .copied()
        .filter(|k| stats_half.get(*k) == STAT_CAP_45_HALF)
        .collect();
    let stats_at_50: Vec<StatKey> = STAT_KEYS
        .iter()
        .copied()
        .filter(|k| stats_half.get(*k) == STAT_CAP_50_HALF)
        .collect();
    HighStatCounts {
        at45: stats_at_45.len(),
        at50: stats_at_50.len(),
        stats_at_45,
        stats_at_50,
    }
}

fn satisfies_any(options: &[CapOption], at45: usize, at50: usize) -> bool {
    options.iter().any(|o| at45 <= o.max45 && at50 <= o.max50)
}

enum CapTier {
    UnderRankB(&'static [CapOption]),
    RankBLow(&'static [CapOption]),
    RankBHigh(&'static [CapOption]),
    RankA(&'static [CapOption]),
}

fn cap_tier_for(total_half: i32) -> Option<CapTier> {
    if total_half < RANK_B_MIN_HALF {
        Some(CapTier::UnderRankB(CAP_UNDER_RANK_B))
    } else if total_half < RANK_B_HIGH_MIN_HALF {
        Some(CapTier::RankBLow(CAP_RANK_B_LOW))
    } else if total_half < RANK_A_MIN_HALF {
        Some(CapTier::RankBHigh(CAP_RANK_B_HIGH))
    } else if total_half < RANK_S_MIN_HALF {
        Some(CapTier::RankA(CAP_RANK_A))
    } else {
        None
    }
}

pub fn validate_rank_restrictions(
    stats_half: &StatsHalfMap,
    total_half: i32,
) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    let total = from_half_points(total_half);

    if total_half < MIN_TOTAL_HALF {
        let points_to_min = from_half_points(MIN_TOTAL_HALF - total_half);
        issues.push(ValidationIssue::TotalBelowMin {
            total: format_total_points(total),
            points_to_min: format_total_points(points_to_min),
        });
    }

    if total_half > MAX_TOTAL_HALF {
        let points_over_max = from_half_points(total_half - MAX_TOTAL_HALF);
        issues.push(ValidationIssue::TotalAboveMax {
            total: format_total_points(total),
            points_over_max: format_total_points(points_over_max),
        });
    }

    if let Some(tier) = cap_tier_for(total_half) {
        let counts = count_high_stats(stats_half);
        let options = match &tier {
            CapTier::UnderRankB(o)
            | CapTier::RankBLow(o)
            | CapTier::RankBHigh(o)
            | CapTier::RankA(o) => *o,
        };
        if !satisfies_any(options, counts.at45, counts.at50) {
            let mut stat_keys = counts.stats_at_45;
            stat_keys.extend(counts.stats_at_50);
            match tier {
                CapTier::UnderRankB(_) => {
                    issues.push(ValidationIssue::CapUnderRankB { stat_keys });
                }
                CapTier::RankBLow(_) => {
                    issues.push(ValidationIssue::CapRankBLow {
                        stat_keys,
                        at45: counts.at45,
                        at50: counts.at50,
                    });
                }
                CapTier::RankBHigh(_) => {
                    issues.push(ValidationIssue::CapRankBHigh {
                        stat_keys,
                        at45: counts.at45,
                        at50: counts.at50,
                    });
                }
                CapTier::RankA(_) => {
                    issues.push(ValidationIssue::CapRankA {
                        stat_keys,
                        at45: counts.at45,
                        at50: counts.at50,
                    });
                }
            }
        }
    }

    issues
}
