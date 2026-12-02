//! Zero-copy cross-arch `align <= 8` `bytemuck::Pod` state accounts for `blender_vaults`
//! (`LeveragedShortPool` = 400B payload reused for both `bSHORT-Lx` & `bLONG-Lx`,
//! `BlenderVault` = 800B payload), PDA seeds, instruction parameter structs, and
//! zero-copy cross-program decoders for `blender_venue` & `blender_binary` matching
//! `docs/architecture.md` §5 bit-for-bit with ZERO offset shifts.

use anchor_lang::prelude::*;
use pinocchio::AccountView;

use crate::errors::VaultError;

// =============================================================================
// Canonical Program IDs
// =============================================================================

pub const BLENDER_VENUE_PROGRAM_ID: Address =
    anchor_lang::address!("B4XVbbeyZD1x6WS7ZBLH68uFySYDsa94TRtJFr3UnDQw");
pub const BLENDER_BINARY_PROGRAM_ID: Address =
    anchor_lang::address!("B4st1ZkyyT3M8Zzrk3txBuVUgbxR8qn7Gx6oQgFHDMWK");
pub const TOKEN_PROGRAM_ID: Address =
    anchor_lang::address!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM_ID: Address =
    anchor_lang::address!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
pub const SYSTEM_PROGRAM_ID: Address =
    anchor_lang::address!("11111111111111111111111111111111");

// =============================================================================
// PDA Seeds (§5.3 + Additive Bidirectional `bLONG-Lx` Seeds)
// =============================================================================

pub const SHORT_POOL_SEED: &[u8] = b"short_pool";
pub const SHORT_MINT_SEED: &[u8] = b"short_mint";
pub const SHORT_QVAULT_SEED: &[u8] = b"short_qvault";

pub const LONG_POOL_SEED: &[u8] = b"long_pool";
pub const LONG_MINT_SEED: &[u8] = b"long_mint";
pub const LONG_QVAULT_SEED: &[u8] = b"long_qvault";

pub const VAULT_SEED: &[u8] = b"vault";
pub const VAULT_MINT_SEED: &[u8] = b"vault_mint";
pub const VAULT_QVAULT_SEED: &[u8] = b"vault_qvault";
pub const VAULT_BVAULT_SEED: &[u8] = b"vault_bvault";
pub const VAULT_SHORT_RCPT_SEED: &[u8] = b"vault_short_rcpt";
pub const VAULT_HEDGE_SEED: &[u8] = b"vault_hedge";

// Cross-program venue seeds (§5.1)
pub const VENUE_PERP_POS_SEED: &[u8] = b"perp_pos";
pub const VENUE_LP_POS_SEED: &[u8] = b"lp_pos";

// =============================================================================
// Strategy / Mode / Venue Enum Constants (Permissionless, Any-Base / Any-Quote)
// =============================================================================

pub const STRATEGY_CASH_AND_CARRY: u8 = 0;
pub const STRATEGY_DELTA_NEUTRAL_LP: u8 = 1;
pub const STRATEGY_REVERSE_CASH_AND_CARRY: u8 = 2;
pub const STRATEGY_HYBRID_BORROW_LP_GAMMA: u8 = 3;

pub const AMM_MODE_CPMM: u8 = 0;
pub const AMM_MODE_CLMM: u8 = 1;

pub const VENUE_KIND_BLENDER_VENUE: u8 = 0;
pub const VENUE_KIND_PHOENIX_PERP: u8 = 1;
pub const VENUE_KIND_DRIFT_V2_VELOCITY: u8 = 2;
pub const VENUE_KIND_RAYDIUM_CPMM: u8 = 3;
pub const VENUE_KIND_ORCA_WHIRLPOOL: u8 = 4;
pub const VENUE_KIND_RAYDIUM_CLMM: u8 = 5;
pub const VENUE_KIND_METEORA_DLMM: u8 = 6;
pub const VENUE_KIND_PACIFICA_PERP: u8 = 7;
pub const VENUE_KIND_BULK_PERP: u8 = 8;
pub const VENUE_KIND_DERIVERSE_PERP: u8 = 9;
pub const VENUE_KIND_GMTRADE_PERP: u8 = 10;
pub const VENUE_KIND_RANGER_SOR: u8 = 11;
pub const VENUE_KIND_JUPITER_PERPS: u8 = 12;
pub const VENUE_KIND_PERCOLATOR_SLAB: u8 = 13;
pub const VENUE_KIND_WASABI_LEVERAGE: u8 = 14;
pub const VENUE_KIND_PARCL_V3: u8 = 15;
pub const VENUE_KIND_SOLAYER_MARGIN_TRADE: u8 = 16;
pub const VENUE_KIND_DEFITUNA_FUSION: u8 = 17;
pub const VENUE_KIND_PREDICT_PM_AMM: u8 = 18;
pub const VENUE_KIND_DFLOW_KALSHI: u8 = 19;
pub const VENUE_KIND_WORLD_PREDICT: u8 = 20;

// Canonical `borrow_venue_kind` (`BlenderVault._pad[0]`, Section 7.3)
pub const BORROW_VENUE_NONE_OR_BLENDER_BANK: u8 = 0;
pub const BORROW_VENUE_MARGINFI_V2_PROJECT0: u8 = 1;
pub const BORROW_VENUE_KAMINO_LEND_V2: u8 = 2;
pub const BORROW_VENUE_JUPITER_LEND_V2: u8 = 3;
pub const BORROW_VENUE_DEFITUNA_LEND: u8 = 4;
pub const BORROW_VENUE_LOOPSCALE_ORDERBOOK: u8 = 5;
pub const BORROW_VENUE_SAVE_SOLEND: u8 = 6;
pub const BORROW_VENUE_EXPONENT_PT_LOOP: u8 = 7;
pub const BORROW_VENUE_RATEX_YIELD_MARGIN: u8 = 8;
pub const BORROW_VENUE_SANDGLASS_YIELD: u8 = 9;
pub const BORROW_VENUE_NX_FINANCE_FULCRUM: u8 = 10;
pub const BORROW_VENUE_VECTIS_DN_VAULT: u8 = 11;

// Canonical `flash_venue_kind` (`BlenderVault._pad[2]`, Section 7.4)
pub const FLASH_VENUE_NONE: u8 = 0;
pub const FLASH_VENUE_JUPITER_LEND_0BPS: u8 = 1;
pub const FLASH_VENUE_MARGINFI_P0_0BPS: u8 = 2;
pub const FLASH_VENUE_KAMINO_LEND: u8 = 3;
pub const FLASH_VENUE_SAVE_SOLEND: u8 = 4;

pub const FUNDING_MODE_ALWAYS_ACTIVE: u8 = 0;
pub const FUNDING_MODE_DERISK_ON_NEGATIVE: u8 = 1;
pub const FUNDING_MODE_BINARY_HEDGED: u8 = 2;
pub const FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL: u8 = 3;

pub const PERP_DIR_SHORT: u8 = 0;
pub const PERP_DIR_LONG: u8 = 1;
pub const PERP_DIR_FLAT: u8 = 2;

pub const BINARY_DECISION_UNDECIDED: u8 = 0;
pub const BINARY_DECISION_PASS: u8 = 1;
pub const BINARY_DECISION_FAIL: u8 = 2;

// =============================================================================
// Zero-Copy Pod State 1: LeveragedShortPool (`400 B` payload, align 8)
// Reused verbatim for both `bSHORT-Lx` (seeds `short_pool`) and `bLONG-Lx` (seeds `long_pool`).
// =============================================================================

#[account]
pub struct LeveragedShortPool {
    // 10 * 32 = 320 bytes (offset 0..320)
    pub authority: Address,
    pub venue_program: Address,
    pub venue_market: Address,
    pub perp_position: Address,
    pub quote_mint: Address,
    pub base_mint: Address,
    pub short_share_mint: Address,
    pub quote_vault: Address,
    pub quote_token_program: Address,
    pub share_token_program: Address,

    // 5 * 8 = 40 bytes (offset 320..360)
    pub pool_id: u64,
    pub total_shares: u64,
    pub last_nav_quote: u64,
    pub last_rebalance_ts: i64,
    pub cumulative_rebalances: u64,

    // 6 * 4 = 24 bytes (offset 360..384)
    pub target_leverage_bps: u32,
    pub hard_max_leverage_bps: u32,
    pub rebalance_drift_bps: u32,
    pub min_rebalance_interval_secs: u32,
    pub max_oracle_staleness_secs: u32,
    pub last_margin_ratio_bps: u32,

    // 4 * 2 = 8 bytes (offset 384..392)
    pub hard_max_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub keeper_bounty_bps: u16,
    pub max_oracle_conf_bps: u16,

    // 8 * 1 = 8 bytes (offset 392..400)
    pub venue_kind: u8,
    pub quote_decimals: u8,
    pub base_decimals: u8,
    pub share_decimals: u8,
    pub reentrancy_lock: u8,
    pub deposits_paused: u8,
    pub bump: u8,
    pub mint_bump: u8,
}

const _: () = assert!(core::mem::size_of::<LeveragedShortPool>() == 400);
const _: () = assert!(core::mem::align_of::<LeveragedShortPool>() <= 8);

// =============================================================================
// Zero-Copy Pod State 2: BlenderVault (`800 B` payload, align 8)
// =============================================================================

#[account]
pub struct BlenderVault {
    // 20 * 32 = 640 bytes (offset 0..640)
    pub authority: Address,
    pub fee_recipient: Address,
    pub venue_program: Address,
    pub venue_market: Address,
    pub spot_amm_program: Address,
    pub quote_mint: Address,
    pub base_mint: Address,
    pub share_mint: Address,
    pub quote_vault: Address,
    pub base_vault: Address,
    pub short_pool: Address,
    pub short_receipt_vault: Address,
    pub perp_position: Address,
    pub lp_position: Address,
    pub binary_program: Address,
    pub active_hedge_market: Address,
    pub hedge_token_vault: Address,
    pub quote_token_program: Address,
    pub base_token_program: Address,
    pub share_token_program: Address,

    // 7 * 8 = 56 bytes (offset 640..696)
    pub vault_id: u64,
    pub total_shares: u64,
    pub last_nav_quote: u64,
    pub last_fee_ts: i64,
    pub last_rebalance_ts: i64,
    pub cumulative_yield_quote: i64,
    pub cumulative_rebalances: u64,

    // 1 * 16 = 16 bytes (offset 696..712)
    pub hwm_nav_per_share_q64_le: [u8; 16],

    // 8 * 4 = 32 bytes (offset 712..744)
    pub hard_max_leverage_bps: u32,
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
    pub max_oracle_staleness_secs: u32,
    pub min_rebalance_interval_secs: u32,
    pub last_margin_ratio_bps: u32,

    // 19 * 2 = 38 bytes (offset 744..782)
    pub hard_max_rebalance_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub hard_max_hedge_budget_bps: u16,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub perf_fee_bps: u16,
    pub mgmt_fee_bps: u16,
    pub withdraw_fee_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub max_oracle_conf_bps: u16,
    pub max_mark_deviation_bps: u16,
    pub last_wb_bps: u16,
    pub last_f_lp_bps: u16,
    pub last_f_perp_bps: u16,
    pub last_net_delta_bps: u16,

    // 18 * 1 = 18 bytes (offset 782..800)
    pub strategy_kind: u8,
    pub amm_mode: u8,
    pub venue_kind: u8,
    pub funding_mode: u8,
    pub quote_decimals: u8,
    pub base_decimals: u8,
    pub share_decimals: u8,
    pub reentrancy_lock: u8,
    pub deposits_paused: u8,
    pub is_derisked: u8,
    pub bump: u8,
    pub share_mint_bump: u8,
    /// Zero-offset-breaking extension slots (Section 7.1 of `docs/solana-dn-leverage-map.md`):
    /// `_pad[0]`: `borrow_venue_kind` (`0..=11`)
    /// `_pad[1]`: `collateral_kind` (`0..=16`)
    /// `_pad[2]`: `flash_venue_kind` (`0..=4`)
    /// `_pad[3]`: `active_perp_direction` (`0=Short, 1=Long, 2=Flat`)
    /// `_pad[4..6]`: reserved zeros
    pub _pad: [u8; 6],
}

const _: () = assert!(core::mem::size_of::<BlenderVault>() == 800);
const _: () = assert!(core::mem::align_of::<BlenderVault>() <= 8);

impl BlenderVault {
    #[inline]
    pub fn hwm_nav_per_share_q64(&self) -> u128 {
        u128::from_le_bytes(self.hwm_nav_per_share_q64_le)
    }

    #[inline]
    pub fn set_hwm_nav_per_share_q64(&mut self, val: u128) {
        self.hwm_nav_per_share_q64_le = val.to_le_bytes();
    }

    #[inline]
    pub fn uses_short_pool(&self) -> bool {
        self.short_pool != Address::default()
    }

    #[inline]
    pub fn borrow_venue_kind(&self) -> u8 {
        self._pad[0]
    }

    #[inline]
    pub fn set_borrow_venue_kind(&mut self, kind: u8) {
        self._pad[0] = kind;
    }

    #[inline]
    pub fn collateral_kind(&self) -> u8 {
        self._pad[1]
    }

    #[inline]
    pub fn flash_venue_kind(&self) -> u8 {
        self._pad[2]
    }

    #[inline]
    pub fn set_flash_venue_kind(&mut self, kind: u8) {
        self._pad[2] = kind;
    }

    #[inline]
    pub fn active_perp_direction(&self) -> u8 {
        self._pad[3]
    }

    #[inline]
    pub fn set_active_perp_direction(&mut self, dir: u8) {
        self._pad[3] = dir;
    }
}

// =============================================================================
// Instruction Argument Structs (Exact Wire Layout Matching SDK)
// =============================================================================

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitVaultParams {
    pub vault_id: u64,
    pub strategy_kind: u8,
    pub amm_mode: u8,
    pub venue_kind: u8,
    pub funding_mode: u8,
    pub hard_max_leverage_bps: u32,
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
    pub max_oracle_staleness_secs: u32,
    pub min_rebalance_interval_secs: u32,
    pub hard_max_rebalance_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub hard_max_hedge_budget_bps: u16,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub perf_fee_bps: u16,
    pub mgmt_fee_bps: u16,
    pub withdraw_fee_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub max_oracle_conf_bps: u16,
    pub max_mark_deviation_bps: u16,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct UpdateVaultParams {
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub funding_mode: u8,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
}

// =============================================================================
// Zero-Copy Cross-Program Account Readers (`blender_venue` & `blender_binary`)
// =============================================================================

#[inline]
fn read_addr(buf: &[u8], offset: usize) -> Address {
    let mut b = [0u8; 32];
    b.copy_from_slice(&buf[offset..offset + 32]);
    Address::from(b)
}

#[inline]
fn read_u64(buf: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(buf[offset..offset + 8].try_into().unwrap())
}

#[inline]
fn read_i64(buf: &[u8], offset: usize) -> i64 {
    i64::from_le_bytes(buf[offset..offset + 8].try_into().unwrap())
}

#[inline]
fn read_u128(buf: &[u8], offset: usize) -> u128 {
    u128::from_le_bytes(buf[offset..offset + 16].try_into().unwrap())
}

#[inline]
fn read_i128(buf: &[u8], offset: usize) -> i128 {
    i128::from_le_bytes(buf[offset..offset + 16].try_into().unwrap())
}

#[inline]
fn read_u16(buf: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes(buf[offset..offset + 2].try_into().unwrap())
}

/// Decoded zero-copy snapshot of `blender_venue::VenueMarket` (`8 + 456 = 464 B`).
#[derive(Clone, Copy, Debug)]
pub struct VenueMarketView {
    pub base_mint: Address,
    pub quote_mint: Address,
    pub base_vault: Address,
    pub quote_vault: Address,
    pub perp_vault: Address,
    pub oracle_price_e6: u64,
    pub mark_price_e6: u64,
    pub last_oracle_ts: i64,
    pub last_funding_ts: i64,
    pub funding_rate_bps_per_day: i64,
    pub amm_base_reserve: u64,
    pub amm_quote_reserve: u64,
    pub sqrt_price_x64: u128,
    pub cum_funding_q64: i128,
    pub amm_liquidity: u128,
    pub oracle_conf_bps: u16,
    pub maint_margin_bps: u16,
    pub init_margin_bps: u16,
    pub perp_taker_fee_bps: u16,
    pub amm_fee_bps: u16,
    pub amm_kind: u8,
    pub base_decimals: u8,
    pub quote_decimals: u8,
}

impl VenueMarketView {
    pub const ACCOUNT_LEN: usize = 8 + 456;

    pub fn load(view: &AccountView, expected_program: &Address) -> Result<Self> {
        require!(
            view.owned_by(expected_program),
            VaultError::InvalidVenueProgram
        );
        let data = view.try_borrow()?;
        require!(data.len() >= Self::ACCOUNT_LEN, VaultError::InvalidVenueProgram);
        let p = &data[8..8 + 456];
        Ok(Self {
            base_mint: read_addr(p, 32),
            quote_mint: read_addr(p, 64),
            base_vault: read_addr(p, 96),
            quote_vault: read_addr(p, 128),
            perp_vault: read_addr(p, 160),
            oracle_price_e6: read_u64(p, 288),
            mark_price_e6: read_u64(p, 296),
            last_oracle_ts: read_i64(p, 304),
            last_funding_ts: read_i64(p, 312),
            funding_rate_bps_per_day: read_i64(p, 320),
            amm_base_reserve: read_u64(p, 344),
            amm_quote_reserve: read_u64(p, 352),
            sqrt_price_x64: read_u128(p, 360),
            cum_funding_q64: read_i128(p, 376),
            amm_liquidity: read_u128(p, 392),
            oracle_conf_bps: read_u16(p, 440),
            maint_margin_bps: read_u16(p, 442),
            init_margin_bps: read_u16(p, 444),
            perp_taker_fee_bps: read_u16(p, 446),
            amm_fee_bps: read_u16(p, 448),
            amm_kind: p[450],
            base_decimals: p[451],
            quote_decimals: p[452],
        })
    }

    pub fn validate_oracle(
        &self,
        now_ts: i64,
        max_staleness_secs: u32,
        max_conf_bps: u16,
        max_mark_dev_bps: Option<u16>,
    ) -> Result<()> {
        require!(
            self.oracle_price_e6 > 0 && self.mark_price_e6 > 0,
            VaultError::StaleOracle
        );
        let age = now_ts.saturating_sub(self.last_oracle_ts);
        require!(
            age <= i64::from(max_staleness_secs),
            VaultError::StaleOracle
        );
        require!(
            self.oracle_conf_bps <= max_conf_bps,
            VaultError::WideOracleConfidence
        );
        if let Some(max_dev) = max_mark_dev_bps {
            let diff = self.mark_price_e6.abs_diff(self.oracle_price_e6);
            let dev_bps = blender_math::mul_div_ceil_u64(
                diff,
                blender_math::BPS,
                self.oracle_price_e6,
            )
            .map_err(crate::errors::map_math_err)?;
            require!(dev_bps <= u64::from(max_dev), VaultError::MarkPriceDeviation);
        }
        Ok(())
    }

    pub fn projected_cum_funding_q64(&self, now_ts: i64) -> Result<i128> {
        let dt = now_ts.saturating_sub(self.last_funding_ts).max(0) as u64;
        if dt == 0 || self.funding_rate_bps_per_day == 0 {
            return Ok(self.cum_funding_q64);
        }
        let price_q64 = blender_math::price_e6_to_price_raw_q64(
            self.mark_price_e6,
            self.base_decimals,
            self.quote_decimals,
        )
        .map_err(crate::errors::map_math_err)?;
        let delta = blender_math::accrue_cum_funding_delta_q64(
            price_q64,
            self.funding_rate_bps_per_day,
            dt,
        )
        .map_err(crate::errors::map_math_err)?;
        self.cum_funding_q64
            .checked_add(delta)
            .ok_or_else(|| VaultError::MathOverflow.into())
    }
}

/// Decoded zero-copy snapshot of `blender_venue::PerpPosition` (`8 + 128 = 136 B`).
#[derive(Clone, Copy, Debug, Default)]
pub struct PerpPositionView {
    pub venue_market: Address,
    pub owner: Address,
    pub margin_quote: i64,
    pub base_size: i64,
    pub realized_pnl_quote: i64,
    pub quote_entry: i128,
    pub last_cum_funding_q64: i128,
}

impl PerpPositionView {
    pub const ACCOUNT_LEN: usize = 8 + 128;

    pub fn load_optional(
        view: &AccountView,
        expected_program: &Address,
        expected_market: &Address,
        expected_owner: &Address,
    ) -> Result<Option<Self>> {
        if !view.owned_by(expected_program) {
            return Ok(None);
        }
        let data = view.try_borrow()?;
        if data.len() < Self::ACCOUNT_LEN {
            return Ok(None);
        }
        let p = &data[8..8 + 128];
        let vm = read_addr(p, 0);
        let owner = read_addr(p, 32);
        require!(
            anchor_lang::address_eq(&vm, expected_market)
                && anchor_lang::address_eq(&owner, expected_owner),
            VaultError::InvalidVenueProgram
        );
        Ok(Some(Self {
            venue_market: vm,
            owner,
            margin_quote: read_i64(p, 64),
            base_size: read_i64(p, 72),
            realized_pnl_quote: read_i64(p, 80),
            quote_entry: read_i128(p, 88),
            last_cum_funding_q64: read_i128(p, 104),
        }))
    }
}

/// Decoded zero-copy snapshot of `blender_venue::LpPosition` (`8 + 168 = 176 B`).
#[derive(Clone, Copy, Debug, Default)]
pub struct LpPositionView {
    pub venue_market: Address,
    pub owner: Address,
    pub fee_owed_base: u64,
    pub fee_owed_quote: u64,
    pub liquidity: u128,
    pub sqrt_price_lower_x64: u128,
    pub sqrt_price_upper_x64: u128,
}

impl LpPositionView {
    pub const ACCOUNT_LEN: usize = 8 + 168;

    pub fn load_optional(
        view: &AccountView,
        expected_program: &Address,
        expected_market: &Address,
        expected_owner: &Address,
    ) -> Result<Option<Self>> {
        if !view.owned_by(expected_program) {
            return Ok(None);
        }
        let data = view.try_borrow()?;
        if data.len() < Self::ACCOUNT_LEN {
            return Ok(None);
        }
        let p = &data[8..8 + 168];
        let vm = read_addr(p, 0);
        let owner = read_addr(p, 32);
        require!(
            anchor_lang::address_eq(&vm, expected_market)
                && anchor_lang::address_eq(&owner, expected_owner),
            VaultError::InvalidVenueProgram
        );
        Ok(Some(Self {
            venue_market: vm,
            owner,
            fee_owed_base: read_u64(p, 64),
            fee_owed_quote: read_u64(p, 72),
            liquidity: read_u128(p, 80),
            sqrt_price_lower_x64: read_u128(p, 96),
            sqrt_price_upper_x64: read_u128(p, 112),
        }))
    }
}

/// Decoded zero-copy snapshot of `blender_binary::BinaryMarket` (`8 + 496 = 504 B`).
#[derive(Clone, Copy, Debug)]
pub struct BinaryMarketView {
    pub collateral_mint: Address,
    pub collateral_escrow: Address,
    pub pass_mint: Address,
    pub fail_mint: Address,
    pub amm_pass_vault: Address,
    pub amm_fail_vault: Address,
    pub token_program: Address,
    pub unit_collateral: u64,
    pub decision: u8,
    pub settled: u8,
}

impl BinaryMarketView {
    pub const ACCOUNT_LEN: usize = 8 + 496;

    pub fn load(view: &AccountView, expected_program: &Address) -> Result<Self> {
        require!(
            view.owned_by(expected_program),
            VaultError::InvalidVenueProgram
        );
        let data = view.try_borrow()?;
        require!(data.len() >= Self::ACCOUNT_LEN, VaultError::InvalidVenueProgram);
        let p = &data[8..8 + 496];
        Ok(Self {
            collateral_mint: read_addr(p, 96),
            collateral_escrow: read_addr(p, 128),
            pass_mint: read_addr(p, 160),
            fail_mint: read_addr(p, 192),
            amm_pass_vault: read_addr(p, 224),
            amm_fail_vault: read_addr(p, 256),
            token_program: read_addr(p, 288),
            unit_collateral: read_u64(p, 360),
            decision: p[483],
            settled: p[486],
        })
    }
}
