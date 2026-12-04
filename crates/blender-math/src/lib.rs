#![no_std]
#![allow(clippy::manual_is_multiple_of)]

//! Pure `#![no_std]`, zero-dependency fixed-point quantitative math kernel for BlenderVaults.
//!
//! Designed to match `formal/BlenderFormal/*.lean` bit-for-bit across all integer operations:
//! - 256-bit checked arithmetic, `mul_div_floor`, `mul_div_ceil`, `isqrt`
//! - ERC-4626 virtual-shares vault accounting (`VIRTUAL_ASSETS = 1`, `VIRTUAL_SHARES = 1000`)
//! - Unified WAD (`10^9`) & BPS (`10^4`) delta-neutral LP x Leveraged Short & Cash-and-Carry splits
//! - Factored unsigned Q64.64 CLMM/CPMM base weight, liquidity, reserves, and envelope delta
//! - Signed perp unrealized PnL, cumulative funding accrual, margin ratio, and net vault delta
//! - Fixed 4-quadrant SPL binary-option netting and complete-set pair conservation
//! - Solvent split+swap CPMM and Paradigm Gaussian `pm-AMM` binary outcome pricing
//! - `world`: World (`prediCt`) layouts, discriminators and CPI rosters shared with the tests

pub mod binary;
pub mod clmm;
pub mod delta_neutral;
pub mod perp;
pub mod pm_amm;
pub mod pm_amm_v2;
pub mod shares;
pub mod u256;
pub mod world;

/// Basis points denominator (`1 bps = 0.01%`, `100% = 10_000`).
pub const BPS: u64 = 10_000;
pub const BPS_U128: u128 = 10_000;

/// High-precision capital allocation scale (`10^9`, guarantees `< 1 bps` net-delta error up to 100x).
pub const SPLIT_SCALE: u64 = 1_000_000_000;
pub const WAD: u64 = SPLIT_SCALE;
pub const WAD_U128: u128 = 1_000_000_000;

/// Q64.64 fixed-point unity (`2^64`).
pub const Q64_ONE: u128 = 1u128 << 64;

/// Human oracle price precision (`1e6`, e.g., `$150.00 = 150_000_000`).
pub const PRICE_PRECISION: u64 = 1_000_000;

/// ERC-4626 virtual asset offset (unconditional redeem solvency + universal zero-profit anti-inflation).
pub const VIRTUAL_ASSETS: u64 = 1;

/// ERC-4626 virtual share offset (`10^3`).
pub const VIRTUAL_SHARES: u64 = 1_000;

/// Immutable protocol risk ceilings (enforced on-chain and proved invariant in Lean 4 T27).
pub const MIN_LEVERAGE_BPS: u32 = 10_000;
pub const HARD_MAX_LEVERAGE_BPS: u32 = 200_000;
pub const HARD_MAX_REBALANCE_SLIPPAGE_BPS: u16 = 50;
pub const HARD_MAX_KEEPER_BOUNTY_BPS: u16 = 25;
pub const HARD_MAX_HEDGE_BUDGET_BPS: u16 = 1_000;
pub const HARD_MAX_WITHDRAW_FEE_BPS: u16 = 100;
pub const HARD_MAX_PERF_FEE_BPS: u16 = 2_000;
pub const HARD_MAX_MGMT_FEE_BPS: u16 = 500;
pub const MIN_MAINT_MARGIN_BPS: u16 = 500;

/// Exact time denominators for funding and annualized management fees.
pub const SECONDS_PER_DAY: u64 = 86_400;
pub const SECONDS_PER_YEAR: u64 = 31_536_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    DivisionByZero,
    Overflow,
    Underflow,
    InvalidInput,
    InvalidRange,
    InvalidPriceSum,
    InsufficientLiquidity,
    InsufficientBalance,
    SolvencyViolation,
}

pub type MathResult<T> = core::result::Result<T, MathError>;

pub use binary::*;
pub use clmm::*;
pub use delta_neutral::*;
pub use perp::*;
pub use pm_amm::*;
pub use pm_amm_v2::*;
pub use shares::*;
pub use u256::*;
