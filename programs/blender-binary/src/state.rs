use anchor_lang::prelude::*;

use crate::errors::BinaryError;

pub const PREDICATE_FUNDING_REGIME: u8 = 0;
pub const PREDICATE_PRICE_RANGE_BOUND: u8 = 1;
pub const PREDICATE_PRICE_ABOVE: u8 = 2;
pub const PREDICATE_AUTHORITY_DECIDER: u8 = 3;

pub const DECISION_UNDECIDED: u8 = 0;
pub const DECISION_PASS: u8 = 1;
pub const DECISION_FAIL: u8 = 2;

pub const AMM_CURVE_NONE: u8 = 0;
pub const AMM_CURVE_CPMM: u8 = 1;
pub const AMM_CURVE_GAUSSIAN_PM_AMM: u8 = 2;

/// Unified Token-2022 Binary Oracle Pair + Binary Option + Paradigm Gaussian `pm-AMM` market state.
/// Exact frozen payload size: 496 bytes (504 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct BinaryMarket {
    pub creator: Address,
    pub decider: Address,
    pub oracle_account: Address,
    pub collateral_mint: Address,
    pub collateral_escrow: Address,
    pub pass_mint: Address,
    pub fail_mint: Address,
    pub amm_pass_vault: Address,
    pub amm_fail_vault: Address,
    pub token_program: Address,
    pub external_pm_amm_pool: Address,
    pub market_id: u64,
    pub unit_collateral: u64,
    pub circulation: u64,
    pub mint_end_slot: u64,
    pub decide_end_slot: u64,
    pub expiry_ts: i64,
    pub initial_expiry_span_secs: u64,
    pub threshold_i64: i64,
    pub upper_bound_u64: u64,
    pub amm_pass_reserve: u64,
    pub amm_fail_reserve: u64,
    pub amm_liquidity_l: u64,
    pub total_volume_quote: u64,
    pub total_fees_quote: u64,
    pub snapshot_cum_funding_le: [u8; 16],
    pub amm_fee_bps: u16,
    pub predicate_kind: u8,
    pub decision: u8,
    pub amm_curve: u8,
    pub collateral_decimals: u8,
    pub settled: u8,
    pub reentrancy_lock: u8,
    pub bump: u8,
    pub pass_mint_bump: u8,
    pub fail_mint_bump: u8,
    pub _pad: [u8; 5],
}

// Compile-time cross-architecture layout & alignment invariants (SBF + ARM64 host).
const _: () = {
    assert!(core::mem::size_of::<BinaryMarket>() == 496);
    assert!(core::mem::align_of::<BinaryMarket>() <= 8);
};

impl BinaryMarket {
    #[inline]
    pub fn snapshot_cum_funding(&self) -> i128 {
        i128::from_le_bytes(self.snapshot_cum_funding_le)
    }

    #[inline]
    pub fn set_snapshot_cum_funding(&mut self, v: i128) {
        self.snapshot_cum_funding_le = v.to_le_bytes();
    }

    #[inline]
    pub fn acquire_lock(&mut self) -> Result<()> {
        require!(self.reentrancy_lock == 0, BinaryError::ReentrancyDetected);
        self.reentrancy_lock = 1;
        Ok(())
    }

    #[inline]
    pub fn release_lock(&mut self) {
        self.reentrancy_lock = 0;
    }

    #[inline]
    pub fn is_settled(&self) -> bool {
        self.settled != 0 || self.decision != DECISION_UNDECIDED
    }
}
