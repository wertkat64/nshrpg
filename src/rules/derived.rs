use crate::rules::constants::{
    CH_PER_ESTAMINA_HALF, CH_PER_SM_HALF, EQUIPMENT_SLOTS_BASE, HALF_POINT_MULTIPLIER,
    ONE_HANDED_SEALS_SM_HALF, PER_THRESHOLDS, REF_THRESHOLDS, RES_THRESHOLDS, SPEED_BASE, VIT_BASE,
    VIT_PER_FUE_HALF,
};
use crate::rules::types::{DerivedAttributes, SpecialEffects, StatsHalfMap};

fn lookup_threshold(table: &[(i32, u8)], stat_half: i32) -> u8 {
    table
        .iter()
        .find(|(min_half, _)| stat_half >= *min_half)
        .map(|(_, val)| *val)
        .unwrap_or_else(|| table[table.len() - 1].1)
}

fn whole_points(stat_half: i32) -> i32 {
    stat_half.div_euclid(HALF_POINT_MULTIPLIER)
}

pub fn calculate_derived_attributes(stats_half: &StatsHalfMap) -> DerivedAttributes {
    DerivedAttributes {
        vit: VIT_BASE + stats_half.FUE * VIT_PER_FUE_HALF,
        ch: stats_half.ESTAMINA * CH_PER_ESTAMINA_HALF + stats_half.SM * CH_PER_SM_HALF,
        speed: SPEED_BASE + whole_points(stats_half.AGI),
        res_percent: lookup_threshold(RES_THRESHOLDS, stats_half.FUE),
        ref_val: lookup_threshold(REF_THRESHOLDS, stats_half.AGI),
        per_val: lookup_threshold(PER_THRESHOLDS, stats_half.INT),
    }
}

pub fn calculate_special_effects(stats_half: &StatsHalfMap) -> SpecialEffects {
    SpecialEffects {
        supplementary_items: whole_points(stats_half.INT),
        equipment_slots: EQUIPMENT_SLOTS_BASE + whole_points(stats_half.FUE),
        one_handed_seals: stats_half.SM == ONE_HANDED_SEALS_SM_HALF,
    }
}
