use anchor_lang::prelude::*;

#[event]
pub struct VenueOracleUpdatedEvent {
    pub venue_market: anchor_lang::prelude::Address,
    pub oracle_price_e6: u64,
    pub mark_price_e6: u64,
    pub funding_rate_bps_per_day: i64,
    pub oracle_conf_bps: u16,
    pub timestamp: i64,
}

#[event]
pub struct PerpModifiedEvent {
    pub venue_market: anchor_lang::prelude::Address,
    pub owner: anchor_lang::prelude::Address,
    pub delta_base: i64,
    pub new_base_size: i64,
    pub new_margin_quote: i64,
    pub realized_pnl_quote: i64,
    pub fee_quote: u64,
}

#[event]
pub struct SpotSwapEvent {
    pub venue_market: anchor_lang::prelude::Address,
    pub trader: anchor_lang::prelude::Address,
    pub base_to_quote: u8,
    pub amount_in: u64,
    pub amount_out: u64,
    pub fee_in: u64,
}

#[event]
pub struct LpModifiedEvent {
    pub venue_market: anchor_lang::prelude::Address,
    pub owner: anchor_lang::prelude::Address,
    pub is_add: u8,
    pub base_amount: u64,
    pub quote_amount: u64,
    pub fee_base_collected: u64,
    pub fee_quote_collected: u64,
}

#[event]
pub struct PerpLiquidatedEvent {
    pub venue_market: anchor_lang::prelude::Address,
    pub owner: anchor_lang::prelude::Address,
    pub liquidator: anchor_lang::prelude::Address,
    pub closed_base_size: i64,
    pub reward_quote: u64,
}

#[event]
pub struct BankUpdatedEvent {
    pub venue_bank: anchor_lang::prelude::Address,
    pub owner: anchor_lang::prelude::Address,
    pub action: u8,
    pub amount: u64,
    pub total_deposits: u64,
    pub total_borrows: u64,
}
