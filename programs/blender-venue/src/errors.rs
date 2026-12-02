use anchor_lang::prelude::*;

#[error_code(offset = 6200)]
pub enum VenueError {
    #[msg("Unauthorized caller")]
    Unauthorized,
    #[msg("Invalid oracle or mark price")]
    InvalidPrice,
    #[msg("Invalid margin or fee configuration")]
    InvalidMarginConfig,
    #[msg("Insufficient perp margin for operation")]
    InsufficientMargin,
    #[msg("Perp position is healthy and cannot be liquidated")]
    PositionHealthy,
    #[msg("Slippage limit exceeded")]
    SlippageExceeded,
    #[msg("Invalid CLMM price range")]
    InvalidRange,
    #[msg("LP liquidity must be zero before recentering range")]
    LiquidityNonZero,
    #[msg("Insufficient pool or position liquidity")]
    InsufficientLiquidity,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
    #[msg("Amount must be strictly positive")]
    ZeroAmount,
    #[msg("Source and destination accounts cannot alias")]
    AliasedAccounts,
    #[msg("Invalid lending bank rate or utilization configuration")]
    InvalidBankConfig,
    #[msg("Lending bank utilization cap exceeded")]
    UtilizationExceeded,
    #[msg("Insufficient lending bank balance or shares")]
    InsufficientBankBalance,
    #[msg("Insufficient cross-bank collateral for borrow")]
    InsufficientCollateral,
}

#[inline]
pub fn map_math_err(err: blender_math::MathError) -> Error {
    match err {
        blender_math::MathError::InvalidRange => VenueError::InvalidRange.into(),
        blender_math::MathError::InsufficientLiquidity => VenueError::InsufficientLiquidity.into(),
        blender_math::MathError::InvalidInput => VenueError::ZeroAmount.into(),
        _ => VenueError::MathOverflow.into(),
    }
}
