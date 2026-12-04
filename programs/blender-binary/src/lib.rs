#![cfg_attr(not(feature = "idl-build"), no_std)]

use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod oracle;
pub mod predict_adapter;
pub mod state;
pub mod token_util;
pub mod world_cpi;

pub use errors::*;
pub use events::*;
pub use instructions::*;
pub use oracle::*;
pub use predict_adapter::*;
pub use state::*;

declare_id!("55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen");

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

    // ---- settlement: scalar, void, guarded window extension (design doc item 5) ----

    #[discrim = 11]
    pub fn decide_authority_split(
        ctx: &mut Context<DecideAuthoritySplit>,
        payout_pass_bps: u16,
    ) -> Result<()> {
        handle_decide_authority_split(ctx, payout_pass_bps)
    }

    #[discrim = 12]
    pub fn void_market(ctx: &mut Context<VoidMarket>) -> Result<()> {
        handle_void_market(ctx)
    }

    #[discrim = 13]
    pub fn extend_decide_window(
        ctx: &mut Context<ExtendDecideWindow>,
        new_decide_end_slot: u64,
    ) -> Result<()> {
        handle_extend_decide_window(ctx, new_decide_end_slot)
    }

    // ---- v2 AMM: LP shares, L(t) scaling, swaps, speed bump (items 2, 3, 4, in-play) ----

    #[discrim = 14]
    pub fn init_market_ext(ctx: &mut Context<InitMarketExt>, params: MarketExtParams) -> Result<()> {
        handle_init_market_ext(ctx, params)
    }

    #[discrim = 15]
    pub fn update_market_ext(
        ctx: &mut Context<UpdateMarketExt>,
        params: MarketExtParams,
    ) -> Result<()> {
        handle_update_market_ext(ctx, params)
    }

    #[discrim = 16]
    pub fn seed_amm_v2(
        ctx: &mut Context<LiquidityV2>,
        pairs: u64,
        initial_prob_pass_bps: u16,
    ) -> Result<()> {
        handle_seed_amm_v2(ctx, pairs, initial_prob_pass_bps)
    }

    #[discrim = 17]
    pub fn deposit_liquidity(
        ctx: &mut Context<LiquidityV2>,
        max_pass: u64,
        max_fail: u64,
        min_shares: u64,
    ) -> Result<()> {
        handle_deposit_liquidity(ctx, max_pass, max_fail, min_shares)
    }

    #[discrim = 18]
    pub fn withdraw_liquidity(
        ctx: &mut Context<LiquidityV2>,
        shares: u64,
        min_pass: u64,
        min_fail: u64,
    ) -> Result<()> {
        handle_withdraw_liquidity(ctx, shares, min_pass, min_fail)
    }

    #[discrim = 19]
    pub fn sync_liquidity(ctx: &mut Context<SyncLiquidity>) -> Result<()> {
        handle_sync_liquidity(ctx)
    }

    #[discrim = 20]
    pub fn sweep_fees(ctx: &mut Context<SweepFees>) -> Result<()> {
        handle_sweep_fees(ctx)
    }

    #[discrim = 21]
    pub fn swap_v2(
        ctx: &mut Context<SwapV2>,
        amount_in: u64,
        pass_in: bool,
        min_out: u64,
    ) -> Result<()> {
        handle_swap_v2(ctx, amount_in, pass_in, min_out)
    }

    #[discrim = 22]
    pub fn commit_swap(
        ctx: &mut Context<CommitSwap>,
        nonce: u64,
        amount_in: u64,
        pass_in: bool,
        min_out: u64,
    ) -> Result<()> {
        handle_commit_swap(ctx, nonce, amount_in, pass_in, min_out)
    }

    #[discrim = 23]
    pub fn execute_swap(ctx: &mut Context<SettleOrder>) -> Result<()> {
        handle_execute_swap(ctx)
    }

    #[discrim = 24]
    pub fn cancel_swap(ctx: &mut Context<SettleOrder>) -> Result<()> {
        handle_cancel_swap(ctx)
    }

    // ---- World-backed vault (b4, design doc item 6) ----

    #[discrim = 25]
    pub fn init_world_market(
        ctx: &mut Context<InitWorldMarket>,
        params: InitWorldMarketParams,
    ) -> Result<()> {
        handle_init_world_market(ctx, params)
    }

    #[discrim = 26]
    pub fn init_world_settings(ctx: &mut Context<InitWorldSettings>) -> Result<()> {
        handle_init_world_settings(ctx)
    }

    #[discrim = 27]
    pub fn split_mint_world(ctx: &mut Context<WorldSets>, pairs: u64) -> Result<()> {
        handle_split_mint_world(ctx, pairs)
    }

    #[discrim = 28]
    pub fn merge_burn_world(ctx: &mut Context<WorldSets>, pairs: u64) -> Result<()> {
        handle_merge_burn_world(ctx, pairs)
    }

    #[discrim = 29]
    pub fn wrap_world(ctx: &mut Context<WrapWorld>, amount: u64, is_yes: bool) -> Result<()> {
        handle_wrap_world(ctx, amount, is_yes)
    }

    #[discrim = 30]
    pub fn unwrap_world(ctx: &mut Context<WrapWorld>, amount: u64, is_yes: bool) -> Result<()> {
        handle_unwrap_world(ctx, amount, is_yes)
    }

    #[discrim = 31]
    pub fn settle_world(ctx: &mut Context<WorldSets>) -> Result<()> {
        handle_settle_world(ctx)
    }

    // ---- SUREBET lock record for the leaderboard (instructions/lock.rs) ----

    #[discrim = 32]
    pub fn begin_lock(
        ctx: &mut Context<BeginLock>,
        opportunity: [u8; 32],
        notional: u64,
        kind: u8,
    ) -> Result<()> {
        handle_begin_lock(ctx, opportunity, notional, kind)
    }

    #[discrim = 33]
    pub fn record_lock(ctx: &mut Context<RecordLock>) -> Result<()> {
        handle_record_lock(ctx)
    }
}
