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
    // ---- v2 (appended; earlier codes unchanged) ----
    #[msg("World market account is not a valid prediCt Market for this binary market")]
    WorldMarketInvalid,
    #[msg("World market is not determined yet")]
    WorldNotDetermined,
    #[msg("World market is already determined or has an indicative outcome posted")]
    WorldResolving,
    #[msg("Account does not match the linked World account")]
    WorldAccountMismatch,
    #[msg("This market needs its MarketExt for this instruction")]
    ExtRequired,
    #[msg("Market has a MarketExt: use the v2 AMM instructions")]
    ExtMarketUseV2,
    #[msg("Speed bump is active: commit the swap and execute it after the bump")]
    SpeedBumpActive,
    #[msg("Order cannot execute in this slot")]
    OrderNotExecutable,
    #[msg("Order cannot be cancelled by this signer in this slot")]
    OrderNotCancellable,
    #[msg("Per-slot taker size cap exceeded")]
    TakerCapExceeded,
    #[msg("Signer is not authorized for this market action")]
    Unauthorized,
    #[msg("Decide window extension refused")]
    WindowExtensionDenied,
    #[msg("Void is not allowed for this market now")]
    VoidNotAllowed,
    #[msg("World token backing would fall below outstanding PASS/FAIL")]
    BackingViolation,
    #[msg("Payout bps must be within 0..=10000")]
    InvalidPayout,
    #[msg("Pool must be empty for this instruction")]
    PoolNotEmpty,
    #[msg("Wrong predicate kind for this instruction")]
    WrongPredicateKind,
    #[msg("World fallback is not open: settle_world is the only path before world_fallback_slot")]
    WorldFallbackNotOpen,
    // ---- lock record (appended; earlier codes unchanged) ----
    #[msg("Lock base mint must be USDC (SPL Token) or CASH (Token-2022) with its token program")]
    LockBaseMint,
    #[msg("Lock notional must be positive and kind 0 (ATOMIC) or 1 (RACE)")]
    LockParamsInvalid,
    #[msg("record_lock must be a top-level instruction")]
    LockNotTopLevel,
    #[msg("No top-level begin_lock for this user earlier in this transaction")]
    LockNotBegun,
    #[msg("Lock cursor has no open lock")]
    LockInactive,
    #[msg("Base balance did not rise since begin_lock")]
    LockNoProfit,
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
