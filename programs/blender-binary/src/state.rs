use anchor_lang::prelude::*;

use crate::errors::BinaryError;

pub const PREDICATE_FUNDING_REGIME: u8 = 0;
pub const PREDICATE_PRICE_RANGE_BOUND: u8 = 1;
pub const PREDICATE_PRICE_ABOVE: u8 = 2;
pub const PREDICATE_AUTHORITY_DECIDER: u8 = 3;
/// b2: settle from a World `prediCt` `Market` account (`oracle_account`); scalar payout.
pub const PREDICATE_WORLD_MARKET: u8 = 4;
/// b4: PASS/FAIL backed 1:1 by World YES/NO held in the market PDA's ATAs; settles by
/// redeeming them (`settle_world`). Created only by `init_world_market`.
pub const PREDICATE_WORLD_BACKED: u8 = 5;

pub const DECISION_UNDECIDED: u8 = 0;
pub const DECISION_PASS: u8 = 1;
pub const DECISION_FAIL: u8 = 2;
/// Scalar outcome: PASS pays `payout_pass_bps`, FAIL pays `10000 - payout_pass_bps` per unit.
pub const DECISION_SPLIT: u8 = 3;

/// Void payout (both sides half), used after `decide_end_slot` with no decision.
pub const VOID_PAYOUT_BPS: u16 = 5_000;
/// `extend_decide_window`: at most this many extensions per market...
pub const MAX_DECIDE_EXTENSIONS: u8 = 3;
/// ...each at most this many slots (about two days at 400 ms) unless the ext says otherwise.
pub const DEFAULT_MAX_EXTENSION_SLOTS: u64 = 432_000;

/// `BinaryMarket::_pad[2]` flags.
pub const FLAG_HAS_EXT: u8 = 1;

pub const EXT_SEED: &[u8] = b"binary_ext";
pub const LP_MINT_SEED: &[u8] = b"binary_lp";
pub const ORDER_SEED: &[u8] = b"binary_order";

pub const WORLD_KIND_NONE: u8 = 0;
pub const WORLD_KIND_STANDALONE: u8 = 1;
pub const WORLD_KIND_GROUP_MEMBER: u8 = 2;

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

    // `_pad` layout (all zero on markets created before v2): [0..2] payout_pass_bps (u16 LE),
    // [2] flags, [3] decide-window extensions used, [4] spare.

    #[inline]
    pub fn payout_pass_bps(&self) -> u16 {
        u16::from_le_bytes([self._pad[0], self._pad[1]])
    }

    #[inline]
    pub fn set_payout_pass_bps(&mut self, bps: u16) {
        let b = bps.to_le_bytes();
        self._pad[0] = b[0];
        self._pad[1] = b[1];
    }

    #[inline]
    pub fn has_ext(&self) -> bool {
        self._pad[2] & FLAG_HAS_EXT != 0
    }

    #[inline]
    pub fn set_has_ext(&mut self) {
        self._pad[2] |= FLAG_HAS_EXT;
    }

    #[inline]
    pub fn extensions_used(&self) -> u8 {
        self._pad[3]
    }

    #[inline]
    pub fn set_extensions_used(&mut self, n: u8) {
        self._pad[3] = n;
    }

    /// Records a final payout: `10000` is PASS, `0` is FAIL, anything else SPLIT.
    #[inline]
    pub fn record_payout(&mut self, pass_bps: u16) {
        self.decision = match pass_bps {
            10_000 => DECISION_PASS,
            0 => DECISION_FAIL,
            _ => DECISION_SPLIT,
        };
        self.set_payout_pass_bps(pass_bps);
        self.settled = 1;
    }

    /// Payout in bps per unit for the PASS (`is_pass`) or FAIL side once settled.
    #[inline]
    pub fn side_payout_bps(&self, is_pass: bool) -> Option<u16> {
        let pass_bps = match self.decision {
            DECISION_PASS => 10_000,
            DECISION_FAIL => 0,
            DECISION_SPLIT => self.payout_pass_bps(),
            _ => return None,
        };
        if self.settled == 0 || pass_bps > 10_000 {
            return None;
        }
        Some(if is_pass { pass_bps } else { 10_000 - pass_bps })
    }
}

/// Companion account for v2 markets (LP shares, `L(t)` scaling, speed bump, World link).
/// PDA `["binary_ext", market]`. Markets with an ext trade only through the v2 instructions.
#[account]
pub struct MarketExt {
    pub market: Address,
    pub lp_mint: Address,
    /// May trade without the speed bump or cap, and cancel pending taker orders.
    pub quoter: Address,
    /// Owner of the token accounts that `sweep_fees` pays.
    pub fee_recipient: Address,
    pub world_market: Address,
    pub world_group: Address,
    pub world_vault: Address,
    pub world_yes_mint: Address,
    pub world_no_mint: Address,
    /// Market PDA's associated token accounts for World YES and NO.
    pub yes_escrow: Address,
    pub no_escrow: Address,
    /// Base of the decay schedule (scaled with deposits and withdrawals).
    pub l0: u64,
    /// Seconds from seeding to `expiry_ts`.
    pub decay_span_secs: u64,
    pub protocol_fee_pass: u64,
    pub protocol_fee_fail: u64,
    /// Committed taker input waiting in the vaults (not LP-owned).
    pub pending_pass: u64,
    pub pending_fail: u64,
    /// Max taker input per slot (0 = off).
    pub taker_cap_per_slot: u64,
    pub cap_slot: u64,
    pub cap_used: u64,
    /// Cumulative LP fee tokens (reporting only; the tokens sit in the vaults).
    pub lp_fees_pass: u64,
    pub lp_fees_fail: u64,
    /// World-backed markets: `settle_world` is the only settlement path before this slot
    /// (expected World resolution + bounded grace); from it on the decider / void fallback
    /// opens without reading the World `Market`. 0 for markets without a World link.
    pub world_fallback_slot: u64,
    /// Speed bump `d` in slots (0 = off).
    pub bump_slots: u16,
    /// Slots after `exec_slot` during which a committed order may execute.
    pub order_ttl_slots: u16,
    pub protocol_fee_share_bps: u16,
    pub world_kind: u8,
    pub bump: u8,
    pub lp_mint_bump: u8,
    pub _pad: [u8; 7],
}

const _: () = {
    assert!(core::mem::size_of::<MarketExt>() == 464);
    assert!(core::mem::align_of::<MarketExt>() <= 8);
};

/// A committed taker swap under the speed bump. PDA `["binary_order", market, taker, nonce]`.
#[account]
pub struct PendingOrder {
    pub market: Address,
    pub taker: Address,
    /// Taker's input token account (refunds go here).
    pub source: Address,
    /// Token account that receives the output.
    pub dest: Address,
    pub nonce: u64,
    pub amount_in: u64,
    pub min_out: u64,
    pub commit_slot: u64,
    pub exec_slot: u64,
    pub expire_slot: u64,
    pub pass_in: u8,
    pub bump: u8,
    pub _pad: [u8; 6],
}

const _: () = {
    assert!(core::mem::size_of::<PendingOrder>() == 184);
};

/// SUREBET lock record (`instructions/lock.rs`): per-user cursor PDA `["lock", user]`.
pub const LOCK_SEED: &[u8] = b"lock";
pub const LOCK_KIND_ATOMIC: u8 = 0;
pub const LOCK_KIND_RACE: u8 = 1;
/// USDC (SPL Token), one of the two lock base mints; the other is World's CASH (Token-2022).
pub const USDC_MINT: Address =
    anchor_lang::address!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
pub const SPL_TOKEN_PROGRAM_ID: Address =
    anchor_lang::address!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

/// Written by `begin_lock`, consumed and cleared by `record_lock` in the same transaction.
/// Created on the user's first `begin_lock` (the user pays the rent) and reused afterwards.
#[account]
pub struct LockCursor {
    pub user: Address,
    /// The user's canonical ATA of `base_mint`, validated by `begin_lock`.
    pub base_ata: Address,
    pub base_mint: Address,
    pub opportunity: [u8; 32],
    /// `base_ata` balance when `begin_lock` ran.
    pub pre_balance: u64,
    pub notional: u64,
    /// `LOCK_KIND_ATOMIC` or `LOCK_KIND_RACE`.
    pub kind: u8,
    /// 1 from `begin_lock` until `record_lock` clears it.
    pub active: u8,
    pub bump: u8,
    pub _pad: [u8; 5],
}

const _: () = {
    assert!(core::mem::size_of::<LockCursor>() == 152);
    assert!(core::mem::align_of::<LockCursor>() <= 8);
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct MarketExtParams {
    pub quoter: Address,
    pub fee_recipient: Address,
    pub bump_slots: u16,
    pub order_ttl_slots: u16,
    pub taker_cap_per_slot: u64,
    pub protocol_fee_share_bps: u16,
}

/// Reads a `MarketExt` passed as a raw account (remaining accounts of the settlement
/// instructions): owner = this program, `MarketExt` discriminator, `ext.market == market`.
pub fn read_market_ext(view: &AccountView, market: &Address) -> Result<MarketExt> {
    require!(view.owned_by(&crate::ID), BinaryError::ExtRequired);
    let data = view.try_borrow()?;
    let disc = <MarketExt as anchor_lang::Discriminator>::DISCRIMINATOR;
    let size = core::mem::size_of::<MarketExt>();
    require!(
        data.len() >= disc.len() + size && &data[..disc.len()] == disc,
        BinaryError::ExtRequired
    );
    let ext: MarketExt = bytemuck::pod_read_unaligned(&data[disc.len()..disc.len() + size]);
    require!(
        anchor_lang::address_eq(&ext.market, market),
        BinaryError::ExtRequired
    );
    Ok(ext)
}
