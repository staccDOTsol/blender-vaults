//! Anchor v2 events for `blender_vaults`.
//! Every address field uses qualified `anchor_lang::prelude::Address` for automatic
//! `emit!` stack-buffer sizing in `anchor-lang = "=2.0.0-rc.4"`.

use anchor_lang::prelude::*;

#[event]
#[derive(Clone, Copy)]
pub struct ShortPoolCreatedEvent {
    pub short_pool: anchor_lang::prelude::Address,
    pub short_share_mint: anchor_lang::prelude::Address,
    pub venue_market: anchor_lang::prelude::Address,
    pub pool_id: u64,
    pub target_leverage_bps: u32,
    pub hard_max_leverage_bps: u32,
}

#[event]
#[derive(Clone, Copy)]
pub struct ShortReceiptMintedEvent {
    pub short_pool: anchor_lang::prelude::Address,
    pub depositor: anchor_lang::prelude::Address,
    pub quote_in: u64,
    pub shares_minted: u64,
    pub nav_after: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct ShortReceiptBurnedEvent {
    pub short_pool: anchor_lang::prelude::Address,
    pub withdrawer: anchor_lang::prelude::Address,
    pub shares_burned: u64,
    pub quote_out: u64,
    pub nav_after: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct ShortPoolRebalancedEvent {
    pub short_pool: anchor_lang::prelude::Address,
    pub keeper: anchor_lang::prelude::Address,
    pub nav_before: u64,
    pub nav_after: u64,
    pub margin_ratio_bps: u32,
    pub keeper_bounty_quote: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct VaultCreatedEvent {
    pub vault: anchor_lang::prelude::Address,
    pub share_mint: anchor_lang::prelude::Address,
    pub venue_market: anchor_lang::prelude::Address,
    pub vault_id: u64,
    pub strategy_kind: u8,
    pub amm_mode: u8,
    pub target_leverage_bps: u32,
    pub hard_max_leverage_bps: u32,
}

#[event]
#[derive(Clone, Copy)]
pub struct VaultDepositedEvent {
    pub vault: anchor_lang::prelude::Address,
    pub depositor: anchor_lang::prelude::Address,
    pub quote_in: u64,
    pub shares_minted: u64,
    pub nav_after: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct VaultWithdrawnEvent {
    pub vault: anchor_lang::prelude::Address,
    pub withdrawer: anchor_lang::prelude::Address,
    pub shares_burned: u64,
    pub quote_out: u64,
    pub fee_quote: u64,
    pub nav_after: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct VaultRebalancedEvent {
    pub vault: anchor_lang::prelude::Address,
    pub keeper: anchor_lang::prelude::Address,
    pub nav_before: u64,
    pub nav_after: u64,
    pub wb_bps: u16,
    pub f_lp_bps: u16,
    pub f_perp_bps: u16,
    pub net_delta_bps: u16,
    pub margin_ratio_bps: u32,
    pub keeper_bounty_quote: u64,
    pub is_derisked: u8,
}

#[event]
#[derive(Clone, Copy)]
pub struct BinaryHedgeAcquiredEvent {
    pub vault: anchor_lang::prelude::Address,
    pub binary_market: anchor_lang::prelude::Address,
    pub collateral_spent: u64,
    pub hedge_tokens_received: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct BinaryHedgeRedeemedEvent {
    pub vault: anchor_lang::prelude::Address,
    pub binary_market: anchor_lang::prelude::Address,
    pub hedge_tokens_burned: u64,
    pub collateral_received: u64,
}

#[event]
#[derive(Clone, Copy)]
pub struct FeesHarvestedEvent {
    pub vault: anchor_lang::prelude::Address,
    pub fee_recipient: anchor_lang::prelude::Address,
    pub mgmt_fee_quote: u64,
    pub perf_fee_quote: u64,
    pub fee_shares_minted: u64,
}
