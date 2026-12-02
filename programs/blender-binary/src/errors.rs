use anchor_lang::prelude::*;

#[error_code(offset = 6100)]
pub enum BinaryError {
    #[msg("Invalid slot window: require current_slot < mint_end_slot < decide_end_slot")]
    InvalidSlotWindow,
    #[msg("Mint/trade window is closed (require slot < mint_end_slot)")]
    MintWindowClosed,
    #[msg("Decision window is closed or not yet open")]
    DecideWindowClosed,
    #[msg("Binary market is already settled")]
    AlreadySettled,
    #[msg("Binary market is not settled yet")]
    NotSettled,
    #[msg("Signer is not the authorized decider")]
    UnauthorizedDecider,
    #[msg("buy_price + sell_price must equal unit_collateral")]
    InvalidPriceSum,
    #[msg("Buyer and seller cannot be the same account")]
    SelfTradeForbidden,
    #[msg("Amount must be strictly positive")]
    ZeroAmount,
    #[msg("Insufficient symmetric PASS/FAIL balance for complete-set merge")]
    InsufficientPairBalance,
    #[msg("Provided mint does not match expected winning or outcome mint")]
    WrongWinningMint,
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,
    #[msg("Binary AMM pool is disabled or not seeded")]
    AmmNotSeeded,
    #[msg("Oracle account is invalid or market has not reached expiry")]
    OracleNotReady,
    #[msg("Invalid predicate or market configuration")]
    InvalidPredicate,
    #[msg("Arithmetic overflow, underflow, or solvency violation")]
    MathOverflow,
    #[msg("Reentrancy detected on binary market")]
    ReentrancyDetected,
    #[msg("External program or pool account does not match canonical target")]
    InvalidExternalProgram,
    #[msg("Source and destination accounts cannot alias")]
    AliasedAccounts,
}

#[inline]
pub fn map_math_err(err: blender_math::MathError) -> Error {
    match err {
        blender_math::MathError::InvalidRange => BinaryError::InvalidSlotWindow.into(),
        blender_math::MathError::InvalidPriceSum => BinaryError::InvalidPriceSum.into(),
        blender_math::MathError::InsufficientBalance => BinaryError::InsufficientPairBalance.into(),
        blender_math::MathError::InsufficientLiquidity => BinaryError::AmmNotSeeded.into(),
        blender_math::MathError::InvalidInput => BinaryError::ZeroAmount.into(),
        _ => BinaryError::MathOverflow.into(),
    }
}
