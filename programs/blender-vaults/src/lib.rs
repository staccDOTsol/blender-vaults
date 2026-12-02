//! `blender_vaults` — Modernized Anchor v2 (`=2.0.0-rc.4` + Pinocchio `#![no_std]` zero-copy Pod)
//! tokenized delta-neutral vault & leveraged perpetual receipt protocol (`AQeDeGx8Q6q8UBNXT5KjN88DTxHUb3Ema7UxMD4KDw86`).
//!
//! 100% permissionless for any SPL Token or Token-2022 `(quote_mint, base_mint)` pair:
//! - `#[discrim = 0..3]`:   Composable Token-2022 `bSHORT-Lx` Leveraged Short Pool
//! - `#[discrim = 4..6]`:   `BlenderVault` lifecycle (`init_vault`, `deposit`, never-pausable atomic-unwind `withdraw`)
//! - `#[discrim = 7]`:      Permissionless real-time `crank_rebalance` (`CashAndCarry`, `DeltaNeutralLp` CPMM/CLMM, `ReverseCashAndCarry`, `HybridBorrowLpGamma`, `AutoFlipBidirectional`)
//! - `#[discrim = 8..9]`:   Binary conditional hedge composition (`buy_binary_hedge`, `redeem_binary_hedge`)
//! - `#[discrim = 10..12]`: Clamped risk param updates, deposit-only pause, permissionless `harvest_fees`
//! - `#[discrim = 13..16]`: Composable Token-2022 `bLONG-Lx` Leveraged Long Pool (exact 400B Pod reuse)

#![cfg_attr(not(feature = "idl-build"), no_std)]

use anchor_lang::prelude::*;

pub mod adapters;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;
pub mod token_ext;

#[allow(ambiguous_glob_reexports)]
pub use instructions::*;
pub use state::{InitVaultParams, UpdateVaultParams};

declare_id!("8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ");

#[program]
pub mod blender_vaults {
    use super::*;

    #[discrim = 0]
    #[allow(clippy::too_many_arguments)]
    pub fn init_short_pool(
        ctx: &mut Context<InitShortPool>,
        pool_id: u64,
        venue_kind: u8,
        target_leverage_bps: u32,
        hard_max_leverage_bps: u32,
        rebalance_drift_bps: u32,
        hard_max_slippage_bps: u16,
        hard_max_keeper_bounty_bps: u16,
        keeper_bounty_bps: u16,
        min_rebalance_interval_secs: u32,
        max_oracle_staleness_secs: u32,
        max_oracle_conf_bps: u16,
    ) -> Result<()> {
        instructions::short_pool::handle_init_short_pool(
            ctx,
            pool_id,
            venue_kind,
            target_leverage_bps,
            hard_max_leverage_bps,
            rebalance_drift_bps,
            hard_max_slippage_bps,
            hard_max_keeper_bounty_bps,
            keeper_bounty_bps,
            min_rebalance_interval_secs,
            max_oracle_staleness_secs,
            max_oracle_conf_bps,
        )
    }

    #[discrim = 1]
    pub fn mint_short_receipt(
        ctx: &mut Context<MintShortReceipt>,
        quote_in: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        instructions::short_pool::handle_mint_short_receipt(ctx, quote_in, min_shares_out)
    }

    #[discrim = 2]
    pub fn burn_short_receipt(
        ctx: &mut Context<BurnShortReceipt>,
        shares_in: u64,
        min_quote_out: u64,
    ) -> Result<()> {
        instructions::short_pool::handle_burn_short_receipt(ctx, shares_in, min_quote_out)
    }

    #[discrim = 3]
    pub fn crank_rebalance_short(ctx: &mut Context<CrankRebalanceShort>) -> Result<()> {
        instructions::short_pool::handle_crank_rebalance_short(ctx)
    }

    #[discrim = 4]
    pub fn init_vault(ctx: &mut Context<InitVault>, params: InitVaultParams) -> Result<()> {
        instructions::vault_lifecycle::handle_init_vault(ctx, params)
    }

    #[discrim = 5]
    pub fn deposit(
        ctx: &mut Context<Deposit>,
        quote_in: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        instructions::vault_lifecycle::handle_deposit(ctx, quote_in, min_shares_out)
    }

    #[discrim = 6]
    pub fn withdraw(
        ctx: &mut Context<Withdraw>,
        shares_in: u64,
        min_quote_out: u64,
    ) -> Result<()> {
        instructions::vault_lifecycle::handle_withdraw(ctx, shares_in, min_quote_out)
    }

    #[discrim = 7]
    pub fn crank_rebalance(ctx: &mut Context<CrankRebalance>) -> Result<()> {
        instructions::crank_rebalance::handle_crank_rebalance(ctx)
    }

    #[discrim = 8]
    pub fn buy_binary_hedge(
        ctx: &mut Context<BuyBinaryHedge>,
        collateral_amount: u64,
        min_hedge_tokens_out: u64,
    ) -> Result<()> {
        instructions::binary_hedge::handle_buy_binary_hedge(
            ctx,
            collateral_amount,
            min_hedge_tokens_out,
        )
    }

    #[discrim = 9]
    pub fn redeem_binary_hedge(ctx: &mut Context<RedeemBinaryHedge>) -> Result<()> {
        instructions::binary_hedge::handle_redeem_binary_hedge(ctx)
    }

    #[discrim = 10]
    pub fn update_vault_params(
        ctx: &mut Context<UpdateVaultParamsCtx>,
        params: crate::state::UpdateVaultParams,
    ) -> Result<()> {
        instructions::admin_fees::handle_update_vault_params(ctx, params)
    }

    #[discrim = 11]
    pub fn set_deposits_paused(ctx: &mut Context<SetDepositsPaused>, paused: u8) -> Result<()> {
        instructions::admin_fees::handle_set_deposits_paused(ctx, paused)
    }

    #[discrim = 12]
    pub fn harvest_fees(ctx: &mut Context<HarvestFees>) -> Result<()> {
        instructions::admin_fees::handle_harvest_fees(ctx)
    }

    // =========================================================================
    // Additive Bidirectional Tokenized Levered LONG (`bLONG-Lx`, ix 13..16)
    // =========================================================================

    #[discrim = 13]
    #[allow(clippy::too_many_arguments)]
    pub fn init_long_pool(
        ctx: &mut Context<InitLongPool>,
        pool_id: u64,
        venue_kind: u8,
        target_leverage_bps: u32,
        hard_max_leverage_bps: u32,
        rebalance_drift_bps: u32,
        hard_max_slippage_bps: u16,
        hard_max_keeper_bounty_bps: u16,
        keeper_bounty_bps: u16,
        min_rebalance_interval_secs: u32,
        max_oracle_staleness_secs: u32,
        max_oracle_conf_bps: u16,
    ) -> Result<()> {
        instructions::short_pool::handle_init_long_pool(
            ctx,
            pool_id,
            venue_kind,
            target_leverage_bps,
            hard_max_leverage_bps,
            rebalance_drift_bps,
            hard_max_slippage_bps,
            hard_max_keeper_bounty_bps,
            keeper_bounty_bps,
            min_rebalance_interval_secs,
            max_oracle_staleness_secs,
            max_oracle_conf_bps,
        )
    }

    #[discrim = 14]
    pub fn mint_long_receipt(
        ctx: &mut Context<MintLongReceipt>,
        quote_in: u64,
        min_shares_out: u64,
    ) -> Result<()> {
        instructions::short_pool::handle_mint_long_receipt(ctx, quote_in, min_shares_out)
    }

    #[discrim = 15]
    pub fn burn_long_receipt(
        ctx: &mut Context<BurnLongReceipt>,
        shares_in: u64,
        min_quote_out: u64,
    ) -> Result<()> {
        instructions::short_pool::handle_burn_long_receipt(ctx, shares_in, min_quote_out)
    }

    #[discrim = 16]
    pub fn crank_rebalance_long(ctx: &mut Context<CrankRebalanceLong>) -> Result<()> {
        instructions::short_pool::handle_crank_rebalance_long(ctx)
    }
}
