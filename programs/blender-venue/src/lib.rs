#![cfg_attr(not(feature = "idl-build"), no_std)]

use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;
pub mod token_util;

pub use errors::*;
pub use events::*;
pub use instructions::*;
pub use state::*;

declare_id!("9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7");

#[program]
pub mod blender_venue {
    use super::*;

    #[discrim = 0]
    #[allow(clippy::too_many_arguments)]
    pub fn init_venue_market(
        ctx: &mut Context<InitVenueMarket>,
        oracle_price_e6: u64,
        mark_price_e6: u64,
        funding_rate_bps_per_day: i64,
        maint_margin_bps: u16,
        init_margin_bps: u16,
        perp_taker_fee_bps: u16,
        amm_fee_bps: u16,
        amm_kind: u8,
        initial_base_deposit: u64,
        initial_quote_deposit: u64,
    ) -> Result<()> {
        handle_init_venue_market(
            ctx,
            oracle_price_e6,
            mark_price_e6,
            funding_rate_bps_per_day,
            maint_margin_bps,
            init_margin_bps,
            perp_taker_fee_bps,
            amm_fee_bps,
            amm_kind,
            initial_base_deposit,
            initial_quote_deposit,
        )
    }

    #[discrim = 1]
    pub fn update_oracle_and_funding(
        ctx: &mut Context<UpdateOracleAndFunding>,
        oracle_price_e6: u64,
        conf_bps: u16,
        mark_price_e6: u64,
        funding_rate_bps_per_day: i64,
    ) -> Result<()> {
        handle_update_oracle_and_funding(
            ctx,
            oracle_price_e6,
            conf_bps,
            mark_price_e6,
            funding_rate_bps_per_day,
        )
    }

    #[discrim = 2]
    pub fn accrue_funding(ctx: &mut Context<AccrueFunding>) -> Result<()> {
        handle_accrue_funding(ctx)
    }

    #[discrim = 3]
    pub fn init_perp_position(ctx: &mut Context<InitPerpPosition>) -> Result<()> {
        handle_init_perp_position(ctx)
    }

    #[discrim = 4]
    pub fn deposit_perp_margin(ctx: &mut Context<PerpMarginAccounts>, amount: u64) -> Result<()> {
        handle_deposit_perp_margin(ctx, amount)
    }

    #[discrim = 5]
    pub fn withdraw_perp_margin(ctx: &mut Context<PerpMarginAccounts>, amount: u64) -> Result<()> {
        handle_withdraw_perp_margin(ctx, amount)
    }

    #[discrim = 6]
    pub fn modify_perp_position(
        ctx: &mut Context<ModifyPerpPosition>,
        delta_base: i64,
        max_slippage_bps: u16,
    ) -> Result<()> {
        handle_modify_perp_position(ctx, delta_base, max_slippage_bps)
    }

    #[discrim = 7]
    pub fn spot_swap(
        ctx: &mut Context<SpotSwap>,
        amount_in: u64,
        base_to_quote: bool,
        min_amount_out: u64,
    ) -> Result<()> {
        handle_spot_swap(ctx, amount_in, base_to_quote, min_amount_out)
    }

    #[discrim = 8]
    pub fn init_lp_position(
        ctx: &mut Context<InitLpPosition>,
        sqrt_price_lower_x64: [u8; 16],
        sqrt_price_upper_x64: [u8; 16],
    ) -> Result<()> {
        handle_init_lp_position(ctx, sqrt_price_lower_x64, sqrt_price_upper_x64)
    }

    #[discrim = 9]
    pub fn add_lp_liquidity(
        ctx: &mut Context<ModifyLpLiquidity>,
        liquidity_delta: [u8; 16],
        max_base_in: u64,
        max_quote_in: u64,
    ) -> Result<()> {
        handle_add_lp_liquidity(ctx, liquidity_delta, max_base_in, max_quote_in)
    }

    #[discrim = 10]
    pub fn remove_lp_liquidity(
        ctx: &mut Context<ModifyLpLiquidity>,
        liquidity_delta: [u8; 16],
        min_base_out: u64,
        min_quote_out: u64,
    ) -> Result<()> {
        handle_remove_lp_liquidity(ctx, liquidity_delta, min_base_out, min_quote_out)
    }

    #[discrim = 11]
    pub fn recenter_lp_range(
        ctx: &mut Context<RecenterLpRange>,
        new_sqrt_lower: [u8; 16],
        new_sqrt_upper: [u8; 16],
    ) -> Result<()> {
        handle_recenter_lp_range(ctx, new_sqrt_lower, new_sqrt_upper)
    }

    #[discrim = 12]
    pub fn liquidate_perp_position(ctx: &mut Context<LiquidatePerpPosition>) -> Result<()> {
        handle_liquidate_perp_position(ctx)
    }

    #[discrim = 13]
    pub fn init_bank(
        ctx: &mut Context<InitBank>,
        base_rate_bps: u16,
        slope_rate_bps: u16,
        max_utilization_bps: u16,
        collateral_weight_bps: u16,
    ) -> Result<()> {
        handle_init_bank(
            ctx,
            base_rate_bps,
            slope_rate_bps,
            max_utilization_bps,
            collateral_weight_bps,
        )
    }

    #[discrim = 14]
    pub fn deposit_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
        handle_deposit_bank(ctx, amount)
    }

    #[discrim = 15]
    pub fn borrow_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
        handle_borrow_bank(ctx, amount)
    }

    #[discrim = 16]
    pub fn repay_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
        handle_repay_bank(ctx, amount)
    }

    #[discrim = 17]
    pub fn withdraw_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
        handle_withdraw_bank(ctx, amount)
    }

    #[discrim = 18]
    pub fn init_bank_position(ctx: &mut Context<InitBankPosition>) -> Result<()> {
        handle_init_bank_position(ctx)
    }
}
