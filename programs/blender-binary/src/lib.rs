#![cfg_attr(not(feature = "idl-build"), no_std)]

use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod oracle;
pub mod predict_adapter;
pub mod state;
pub mod token_util;

pub use errors::*;
pub use events::*;
pub use instructions::*;
pub use oracle::*;
pub use predict_adapter::*;
pub use state::*;

declare_id!("B4st1ZkyyT3M8Zzrk3txBuVUgbxR8qn7Gx6oQgFHDMWK");

#[program]
pub mod blender_binary {
    use super::*;

    #[discrim = 0]
    #[allow(clippy::too_many_arguments)]
    pub fn init_binary_market(
        ctx: &mut Context<InitBinaryMarket>,
        market_id: u64,
        predicate_kind: u8,
        amm_curve: u8,
        unit_collateral: u64,
        mint_end_slot: u64,
        decide_end_slot: u64,
        expiry_ts: i64,
        threshold_i64: i64,
        upper_bound_u64: u64,
        amm_fee_bps: u16,
        external_pm_amm_pool: Address,
    ) -> Result<()> {
        handle_init_binary_market(
            ctx,
            market_id,
            predicate_kind,
            amm_curve,
            unit_collateral,
            mint_end_slot,
            decide_end_slot,
            expiry_ts,
            threshold_i64,
            upper_bound_u64,
            amm_fee_bps,
            external_pm_amm_pool,
        )
    }

    #[discrim = 1]
    pub fn split_mint(ctx: &mut Context<SplitMergeAccounts>, pairs: u64) -> Result<()> {
        handle_split_mint(ctx, pairs)
    }

    #[discrim = 2]
    pub fn merge_burn(ctx: &mut Context<SplitMergeAccounts>, pairs: u64) -> Result<()> {
        handle_merge_burn(ctx, pairs)
    }

    #[discrim = 3]
    pub fn trade_binary(
        ctx: &mut Context<TradeBinary>,
        size: u64,
        buy_price: u64,
        sell_price: u64,
    ) -> Result<()> {
        handle_trade_binary(ctx, size, buy_price, sell_price)
    }

    #[discrim = 4]
    pub fn seed_binary_amm(
        ctx: &mut Context<SeedBinaryAmm>,
        collateral_amount: u64,
        initial_prob_pass_bps: u16,
    ) -> Result<()> {
        handle_seed_binary_amm(ctx, collateral_amount, initial_prob_pass_bps)
    }

    #[discrim = 5]
    pub fn buy_outcome_amm(
        ctx: &mut Context<BinaryAmmTradeAccounts>,
        collateral_in: u64,
        buy_pass: bool,
        min_outcome_out: u64,
    ) -> Result<()> {
        handle_buy_outcome_amm(ctx, collateral_in, buy_pass, min_outcome_out)
    }

    #[discrim = 6]
    pub fn sell_outcome_amm(
        ctx: &mut Context<BinaryAmmTradeAccounts>,
        outcome_in: u64,
        sell_pass: bool,
        min_collateral_out: u64,
    ) -> Result<()> {
        handle_sell_outcome_amm(ctx, outcome_in, sell_pass, min_collateral_out)
    }

    #[discrim = 7]
    pub fn settle_from_oracle(ctx: &mut Context<SettleFromOracle>) -> Result<()> {
        handle_settle_from_oracle(ctx)
    }

    #[discrim = 8]
    pub fn decide_authority(ctx: &mut Context<DecideAuthority>, pass: bool) -> Result<()> {
        handle_decide_authority(ctx, pass)
    }

    #[discrim = 9]
    pub fn redeem_settled(ctx: &mut Context<RedeemSettled>, amount: u64) -> Result<()> {
        handle_redeem_settled(ctx, amount)
    }

    #[discrim = 10]
    pub fn route_predict_pm_amm(
        ctx: &mut Context<RoutePredictPmAmm>,
        amount_in: u64,
        buy_yes: bool,
        min_out: u64,
    ) -> Result<()> {
        handle_route_predict_pm_amm(ctx, amount_in, buy_yes, min_out)
    }
}
