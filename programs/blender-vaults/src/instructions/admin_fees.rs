//! Clamped parameter updates, deposit-only pause, and permissionless fee harvesting (`#[discrim = 10..12]`):
//! - `update_vault_params(params)` — authority-only, strictly clamped to immutable `hard_max_*` ceilings;
//!   cannot modify custody vaults, share mint, or withdraw user funds (Lean T27 No-Rug!).
//! - `set_deposits_paused(paused)` — deposit-only; NEVER pauses `withdraw` or `crank_rebalance`!
//! - `harvest_fees()` — permissionless management + high-water-mark performance fee crystallization.

use anchor_lang::prelude::*;
use blender_math::{compute_vault_fees, BPS, MIN_LEVERAGE_BPS};

use crate::errors::{map_math_err, VaultError};
use crate::events::FeesHarvestedEvent;
use crate::state::{
    BlenderVault, UpdateVaultParams, AMM_MODE_CLMM, FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL,
    VAULT_SEED,
};
use crate::token_ext::{read_token_account, token_mint_to};

#[derive(Accounts)]
pub struct UpdateVaultParamsCtx {
    pub authority: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
}

#[derive(Accounts)]
pub struct SetDepositsPaused {
    pub authority: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
}

#[derive(Accounts)]
pub struct HarvestFees {
    pub caller: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.share_mint`.
    #[account(mut)]
    pub share_mint: UncheckedAccount,
    /// CHECK: Share token account owned by `vault.fee_recipient`.
    #[account(mut)]
    pub fee_recipient_share_account: UncheckedAccount,
    /// CHECK: Bound to `vault.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

pub fn handle_update_vault_params(
    ctx: &mut Context<UpdateVaultParamsCtx>,
    params: UpdateVaultParams,
) -> Result<()> {
    let v = &mut ctx.accounts.vault;
    require!(
        anchor_lang::address_eq(ctx.accounts.authority.address(), &v.authority),
        VaultError::Unauthorized
    );
    // Strict enforcement against immutable hard ceilings (Lean T27 No-Rug!)
    require!(
        params.target_leverage_bps >= MIN_LEVERAGE_BPS
            && params.target_leverage_bps <= v.hard_max_leverage_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.keeper_bounty_bps <= v.hard_max_keeper_bounty_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.hedge_budget_bps <= v.hard_max_hedge_budget_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        u64::from(params.reserve_buffer_bps) < BPS
            && params.funding_mode <= FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL
            && (v.amm_mode != AMM_MODE_CLMM || params.clmm_range_width_bps > 0),
        VaultError::InvalidStrategyConfig
    );

    v.target_leverage_bps = params.target_leverage_bps;
    v.max_leverage_drift_bps = params.max_leverage_drift_bps;
    v.reserve_buffer_bps = params.reserve_buffer_bps;
    v.max_delta_drift_bps = params.max_delta_drift_bps;
    v.target_delta_tol_bps = params.target_delta_tol_bps;
    v.idle_drift_bps = params.idle_drift_bps;
    v.clmm_range_width_bps = params.clmm_range_width_bps;
    v.keeper_bounty_bps = params.keeper_bounty_bps;
    v.hedge_budget_bps = params.hedge_budget_bps;
    v.funding_mode = params.funding_mode;
    v.funding_exit_bps_per_day = params.funding_exit_bps_per_day;
    v.funding_enter_bps_per_day = params.funding_enter_bps_per_day;

    Ok(())
}

pub fn handle_set_deposits_paused(
    ctx: &mut Context<SetDepositsPaused>,
    paused: u8,
) -> Result<()> {
    require!(
        anchor_lang::address_eq(ctx.accounts.authority.address(), &ctx.accounts.vault.authority),
        VaultError::Unauthorized
    );
    // Deposit-only flag: withdrawals & rebalance cranks remain unconditionally enabled!
    ctx.accounts.vault.deposits_paused = u8::from(paused != 0);
    Ok(())
}

pub fn handle_harvest_fees(ctx: &mut Context<HarvestFees>) -> Result<()> {
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.share_mint.address(), &ctx.accounts.vault.share_mint)
            && anchor_lang::address_eq(
                ctx.accounts.share_token_program.address(),
                &ctx.accounts.vault.share_token_program
            ),
        VaultError::InvalidTokenProgram
    );

    let fee_recip = ctx.accounts.vault.fee_recipient;
    let _ = read_token_account(
        ctx.accounts.fee_recipient_share_account.account(),
        ctx.accounts.share_token_program.address(),
        &ctx.accounts.vault.share_mint,
        Some(&fee_recip),
    )?;

    let clock = Clock::get()?;
    let dt_secs = clock
        .unix_timestamp
        .saturating_sub(ctx.accounts.vault.last_fee_ts)
        .max(0) as u64;

    let accrual = compute_vault_fees(
        ctx.accounts.vault.last_nav_quote,
        ctx.accounts.vault.total_shares,
        ctx.accounts.vault.hwm_nav_per_share_q64(),
        ctx.accounts.vault.mgmt_fee_bps,
        ctx.accounts.vault.perf_fee_bps,
        dt_secs,
    )
    .map_err(map_math_err)?;

    let vault_key = *ctx.accounts.vault.account().address();
    if accrual.fee_shares > 0 {
        let vault_id_le = ctx.accounts.vault.vault_id.to_le_bytes();
        let vault_bump_arr = [ctx.accounts.vault.bump];
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            ctx.accounts.vault.quote_mint.as_ref(),
            ctx.accounts.vault.base_mint.as_ref(),
            &vault_id_le,
            &vault_bump_arr,
        ];
        let vault_signers = [vault_seeds];

        token_mint_to(
            ctx.accounts.share_token_program.address(),
            ctx.accounts.share_mint.account(),
            ctx.accounts.fee_recipient_share_account.account(),
            ctx.accounts.vault.to_cpi_handle(),
            accrual.fee_shares,
            &vault_signers,
        )?;

        ctx.accounts.vault.total_shares = ctx
            .accounts
            .vault
            .total_shares
            .checked_add(accrual.fee_shares)
            .ok_or(VaultError::MathOverflow)?;
    }

    ctx.accounts.vault.set_hwm_nav_per_share_q64(accrual.new_hwm_q64);
    ctx.accounts.vault.last_fee_ts = clock.unix_timestamp;

    emit!(FeesHarvestedEvent {
        vault: vault_key,
        fee_recipient: fee_recip,
        mgmt_fee_quote: accrual.mgmt_fee_quote,
        perf_fee_quote: accrual.perf_fee_quote,
        fee_shares_minted: accrual.fee_shares,
    });

    Ok(())
}
