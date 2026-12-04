use anchor_lang::prelude::*;

#[event]
pub struct BinaryMarketCreatedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub creator: anchor_lang::prelude::Address,
    pub collateral_mint: anchor_lang::prelude::Address,
    pub pass_mint: anchor_lang::prelude::Address,
    pub fail_mint: anchor_lang::prelude::Address,
    pub market_id: u64,
    pub unit_collateral: u64,
    pub predicate_kind: u8,
    pub amm_curve: u8,
}

#[event]
pub struct BinarySplitEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub user: anchor_lang::prelude::Address,
    pub pairs_minted: u64,
    pub collateral_locked: u64,
    pub circulation: u64,
}

#[event]
pub struct BinaryMergedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub user: anchor_lang::prelude::Address,
    pub pairs_burned: u64,
    pub collateral_released: u64,
    pub circulation: u64,
}

#[event]
pub struct BinaryTradedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub buyer: anchor_lang::prelude::Address,
    pub seller: anchor_lang::prelude::Address,
    pub size: u64,
    pub buy_price: u64,
    pub sell_price: u64,
    pub new_circulation: u64,
}

#[event]
pub struct BinaryAmmSwapEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub trader: anchor_lang::prelude::Address,
    pub is_buy: u8,
    pub is_pass: u8,
    pub amount_in: u64,
    pub amount_out: u64,
    pub amm_pass_reserve: u64,
    pub amm_fail_reserve: u64,
}

#[event]
pub struct BinarySettledEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub decision: u8,
    pub slot: u64,
    pub timestamp: i64,
}

#[event]
pub struct BinaryRedeemedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub holder: anchor_lang::prelude::Address,
    pub amount_burned: u64,
    pub payout_collateral: u64,
    pub remaining_circulation: u64,
}

#[event]
pub struct BinaryPayoutRecordedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub decision: u8,
    pub payout_pass_bps: u16,
    pub source: u8,
    pub slot: u64,
}

#[event]
pub struct DecideWindowExtendedEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub old_decide_end_slot: u64,
    pub new_decide_end_slot: u64,
    pub extensions_used: u8,
}

#[event]
pub struct LiquidityEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub owner: anchor_lang::prelude::Address,
    pub is_deposit: u8,
    pub shares: u64,
    pub pass_amount: u64,
    pub fail_amount: u64,
    pub r_pass: u64,
    pub r_fail: u64,
    pub liquidity_l: u64,
}

#[event]
pub struct SwapV2Event {
    pub binary_market: anchor_lang::prelude::Address,
    pub trader: anchor_lang::prelude::Address,
    pub pass_in: u8,
    pub amount_in: u64,
    pub amount_out: u64,
    pub fee_tokens: u64,
    pub r_pass: u64,
    pub r_fail: u64,
    pub liquidity_l: u64,
    pub order_nonce: u64,
}

#[event]
pub struct OrderEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub taker: anchor_lang::prelude::Address,
    pub nonce: u64,
    /// 0 committed, 1 executed, 2 cancelled or refunded
    pub status: u8,
    pub amount_in: u64,
    pub exec_slot: u64,
}

/// SUREBET lock record, logged by `record_lock` inside this program's own invocation.
/// Wire layout (Borsh, 121 bytes with the discriminator), fixed by the web indexer:
/// `sha256("event:LockEvent")[0..8] | user | opportunity | base_mint | notional u64 |
/// profit u64 | kind u8`. `profit` is measured by the program (ATA balance after minus before).
#[event]
pub struct LockEvent {
    pub user: anchor_lang::prelude::Address,
    pub opportunity: [u8; 32],
    pub base_mint: anchor_lang::prelude::Address,
    pub notional: u64,
    pub profit: u64,
    /// 0 ATOMIC, 1 RACE
    pub kind: u8,
}

#[event]
pub struct WorldVaultEvent {
    pub binary_market: anchor_lang::prelude::Address,
    pub user: anchor_lang::prelude::Address,
    /// 0 split, 1 merge, 2 wrap, 3 unwrap
    pub op: u8,
    pub is_yes: u8,
    pub amount: u64,
    pub world_raw: u64,
}
