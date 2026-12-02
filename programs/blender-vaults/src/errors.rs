//! Program error codes for `blender_vaults` (`6000..=6021`, matching `docs/architecture.md` §5.3).

use anchor_lang::prelude::*;
use blender_math::MathError;

#[error_code]
pub enum VaultError {
    #[msg("Unauthorized caller")]
    Unauthorized = 6000,
    #[msg("Deposits are currently paused")]
    DepositsPaused = 6001,
    #[msg("Amount must be greater than zero")]
    ZeroAmount = 6002,
    #[msg("Minted or burned shares must be greater than zero")]
    ZeroShares = 6003,
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded = 6004,
    #[msg("Oracle price is stale")]
    StaleOracle = 6005,
    #[msg("Oracle confidence interval too wide")]
    WideOracleConfidence = 6006,
    #[msg("Mark price deviates too far from oracle")]
    MarkPriceDeviation = 6007,
    #[msg("Rebalance cooldown interval not elapsed")]
    RebalanceCooldown = 6008,
    #[msg("No rebalance trigger condition is active")]
    NoRebalanceNeeded = 6009,
    #[msg("Post-rebalance NAV loss exceeds hard slippage ceiling")]
    RebalanceSlippageExceeded = 6010,
    #[msg("Post-rebalance net delta exceeds target tolerance")]
    PostRebalanceDeltaTooHigh = 6011,
    #[msg("Post-rebalance margin ratio below safe floor")]
    PostRebalanceMarginTooLow = 6012,
    #[msg("Parameter exceeds immutable hard protocol ceiling")]
    HardCeilingExceeded = 6013,
    #[msg("Invalid strategy or risk configuration")]
    InvalidStrategyConfig = 6014,
    #[msg("Vault is insolvent")]
    InsolventVault = 6015,
    #[msg("Binary hedge allocation exceeds budget cap")]
    HedgeBudgetExceeded = 6016,
    #[msg("Reentrancy detected")]
    ReentrancyDetected = 6017,
    #[msg("Invalid or unbound venue program or account")]
    InvalidVenueProgram = 6018,
    #[msg("Invalid or unsupported token program")]
    InvalidTokenProgram = 6019,
    #[msg("Aliased source and destination accounts")]
    AliasedAccounts = 6020,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow = 6021,
}

#[inline]
pub fn map_math_err(_: MathError) -> Error {
    VaultError::MathOverflow.into()
}
