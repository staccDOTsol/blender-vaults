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
