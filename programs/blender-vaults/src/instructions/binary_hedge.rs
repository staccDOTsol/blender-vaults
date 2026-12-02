//! Binary hedge composition instructions (`#[discrim = 8..9]`):
//! - `buy_binary_hedge(collateral_amount, min_hedge_tokens_out)` — acquires `FUNDING_NEG` or `OUT_OF_RANGE`
//!   conditional outcome tokens via live CPI to `blender_binary::buy_outcome_amm` (`buy_pass = false`),
//!   strictly bounded by `vault.hedge_budget_bps <= vault.hard_max_hedge_budget_bps`.
//! - `redeem_binary_hedge()` — permissionless CPI to `blender_binary::redeem_settled`, compounding
//!   winning hedge payout directly into `vault.quote_vault` for all `bVAULT` holders!

use anchor_lang::prelude::*;
use blender_math::{mul_div_floor_u64, BPS};

use crate::adapters::blender_binary::{cpi_buy_outcome_amm, cpi_redeem_settled};
use crate::errors::{map_math_err, VaultError};
use crate::events::{BinaryHedgeAcquiredEvent, BinaryHedgeRedeemedEvent};
use crate::state::{
    BinaryMarketView, BlenderVault, BINARY_DECISION_FAIL, BINARY_DECISION_PASS, VAULT_HEDGE_SEED,
    VAULT_SEED,
};
use crate::token_ext::{create_pda_token_account, read_token_balance};

#[derive(Accounts)]
pub struct BuyBinaryHedge {
    pub caller: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.hedge_token_vault`.
    #[account(mut)]
    pub hedge_token_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.active_hedge_market` (or first-time bound if `Address::default()`).
    #[account(mut)]
    pub binary_market: UncheckedAccount,
    /// CHECK: Bound to `binary_market.collateral_escrow`.
    #[account(mut)]
    pub binary_collateral_escrow: UncheckedAccount,
    /// CHECK: Bound to `binary_market.pass_mint`.
    #[account(mut)]
    pub binary_pass_mint: UncheckedAccount,
    /// CHECK: Bound to `binary_market.fail_mint`.
    #[account(mut)]
    pub binary_fail_mint: UncheckedAccount,
    /// CHECK: Bound to `binary_market.amm_pass_vault`.
    #[account(mut)]
    pub binary_amm_pass_vault: UncheckedAccount,
    /// CHECK: Bound to `binary_market.amm_fail_vault`.
    #[account(mut)]
    pub binary_amm_fail_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.binary_program`.
    pub binary_program: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct RedeemBinaryHedge {
    pub caller: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.hedge_token_vault`.
    #[account(mut)]
    pub hedge_token_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.active_hedge_market`.
    #[account(mut)]
    pub binary_market: UncheckedAccount,
    /// CHECK: Bound to `binary_market.collateral_escrow`.
    #[account(mut)]
    pub binary_collateral_escrow: UncheckedAccount,
    /// CHECK: Winning outcome mint (`pass_mint` or `fail_mint`).
    #[account(mut)]
    pub binary_winning_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.binary_program`.
    pub binary_program: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
}

pub fn handle_buy_binary_hedge(
    ctx: &mut Context<BuyBinaryHedge>,
    collateral_amount: u64,
    min_hedge_tokens_out: u64,
) -> Result<()> {
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(collateral_amount > 0, VaultError::ZeroAmount);
    require!(
        anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &ctx.accounts.vault.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_mint.address(), &ctx.accounts.vault.quote_mint)
            && anchor_lang::address_eq(ctx.accounts.binary_program.address(), &ctx.accounts.vault.binary_program)
            && anchor_lang::address_eq(ctx.accounts.quote_token_program.address(), &ctx.accounts.vault.quote_token_program)
            && ctx.accounts.binary_program.executable(),
        VaultError::InvalidVenueProgram
    );

    // Verify or bind `active_hedge_market` and `hedge_token_vault`
    let vault_key = *ctx.accounts.vault.account().address();
    let market_key = *ctx.accounts.binary_market.address();
    if ctx.accounts.vault.active_hedge_market != Address::default() {
        require!(
            anchor_lang::address_eq(&market_key, &ctx.accounts.vault.active_hedge_market),
            VaultError::InvalidVenueProgram
        );
    }
    let (expected_hv, hv_bump) = Address::find_program_address(
        &[VAULT_HEDGE_SEED, vault_key.as_ref(), market_key.as_ref()],
        &crate::ID,
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.hedge_token_vault.address(), &expected_hv),
        VaultError::InvalidVenueProgram
    );

    let bm = BinaryMarketView::load(
        ctx.accounts.binary_market.account(),
        ctx.accounts.binary_program.address(),
    )?;
    require!(
        bm.settled == 0
            && anchor_lang::address_eq(&bm.collateral_mint, ctx.accounts.quote_mint.address())
            && anchor_lang::address_eq(&bm.collateral_escrow, ctx.accounts.binary_collateral_escrow.address())
            && anchor_lang::address_eq(&bm.pass_mint, ctx.accounts.binary_pass_mint.address())
            && anchor_lang::address_eq(&bm.fail_mint, ctx.accounts.binary_fail_mint.address())
            && anchor_lang::address_eq(&bm.amm_pass_vault, ctx.accounts.binary_amm_pass_vault.address())
            && anchor_lang::address_eq(&bm.amm_fail_vault, ctx.accounts.binary_amm_fail_vault.address())
            && anchor_lang::address_eq(&bm.token_program, ctx.accounts.quote_token_program.address()),
        VaultError::InvalidVenueProgram
    );

    // Enforce bounded binary hedge budget against NAV (`<= hedge_budget_bps <= hard_max_hedge_budget_bps`)
    let idle_quote = read_token_balance(ctx.accounts.quote_vault.account())?;
    let ref_nav = ctx.accounts.vault.last_nav_quote.max(idle_quote);
    require!(ref_nav > 0, VaultError::InsolventVault);
    let eff_budget_bps = ctx
        .accounts
        .vault
        .hedge_budget_bps
        .min(ctx.accounts.vault.hard_max_hedge_budget_bps);
    let max_budget =
        mul_div_floor_u64(ref_nav, u64::from(eff_budget_bps), BPS).map_err(map_math_err)?;
    require!(
        collateral_amount <= max_budget && collateral_amount <= idle_quote,
        VaultError::HedgeBudgetExceeded
    );

    // Lazy-init `hedge_token_vault` for `binary_fail_mint` if empty and caller is writable
    if ctx.accounts.hedge_token_vault.data_len() == 0 {
        require!(
            ctx.accounts.caller.account().is_writable(),
            VaultError::InvalidTokenProgram
        );
        let hv_bump_arr = [hv_bump];
        let hv_seeds: &[&[u8]] = &[
            VAULT_HEDGE_SEED,
            vault_key.as_ref(),
            market_key.as_ref(),
            &hv_bump_arr,
        ];
        create_pda_token_account(
            ctx.accounts.caller.account(),
            ctx.accounts.hedge_token_vault.account(),
            ctx.accounts.binary_fail_mint.account(),
            ctx.accounts.quote_token_program.address(),
            &vault_key,
            hv_seeds,
        )?;
    }

    ctx.accounts.vault.reentrancy_lock = 1;
    let hedge_before = read_token_balance(ctx.accounts.hedge_token_vault.account())?;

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

    // Acquire FAIL side (`FUNDING_NEG` for CashAndCarry / `OUT_OF_RANGE` for DeltaNeutralLp)
    cpi_buy_outcome_amm(
        ctx.accounts.binary_program.address(),
        ctx.accounts.vault.to_cpi_handle(),
        ctx.accounts.binary_market.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.binary_collateral_escrow.account(),
        ctx.accounts.binary_pass_mint.account(),
        ctx.accounts.binary_fail_mint.account(),
        ctx.accounts.binary_amm_pass_vault.account(),
        ctx.accounts.binary_amm_fail_vault.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.hedge_token_vault.account(),
        ctx.accounts.quote_token_program.account(),
        collateral_amount,
        false, // buy_pass = false => buy FUNDING_NEG / OUT_OF_RANGE shield!
        min_hedge_tokens_out,
        &vault_signers,
    )?;

    let hedge_after = read_token_balance(ctx.accounts.hedge_token_vault.account())?;
    let received = hedge_after
        .checked_sub(hedge_before)
        .ok_or(VaultError::MathOverflow)?;
    require!(received >= min_hedge_tokens_out, VaultError::SlippageExceeded);

    ctx.accounts.vault.active_hedge_market = market_key;
    ctx.accounts.vault.hedge_token_vault = expected_hv;
    ctx.accounts.vault.reentrancy_lock = 0;

    emit!(BinaryHedgeAcquiredEvent {
        vault: vault_key,
        binary_market: market_key,
        collateral_spent: collateral_amount,
        hedge_tokens_received: received,
    });

    Ok(())
}

pub fn handle_redeem_binary_hedge(ctx: &mut Context<RedeemBinaryHedge>) -> Result<()> {
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &ctx.accounts.vault.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_mint.address(), &ctx.accounts.vault.quote_mint)
            && anchor_lang::address_eq(ctx.accounts.hedge_token_vault.address(), &ctx.accounts.vault.hedge_token_vault)
            && anchor_lang::address_eq(ctx.accounts.binary_market.address(), &ctx.accounts.vault.active_hedge_market)
            && anchor_lang::address_eq(ctx.accounts.binary_program.address(), &ctx.accounts.vault.binary_program)
            && anchor_lang::address_eq(ctx.accounts.quote_token_program.address(), &ctx.accounts.vault.quote_token_program),
        VaultError::InvalidVenueProgram
    );

    let bm = BinaryMarketView::load(
        ctx.accounts.binary_market.account(),
        ctx.accounts.binary_program.address(),
    )?;
    require!(
        bm.settled != 0
            && anchor_lang::address_eq(&bm.collateral_escrow, ctx.accounts.binary_collateral_escrow.address()),
        VaultError::InvalidVenueProgram
    );

    let expected_win_mint = match bm.decision {
        BINARY_DECISION_PASS => bm.pass_mint,
        BINARY_DECISION_FAIL => bm.fail_mint,
        _ => return Err(VaultError::InvalidVenueProgram.into()),
    };
    require!(
        anchor_lang::address_eq(ctx.accounts.binary_winning_mint.address(), &expected_win_mint),
        VaultError::InvalidVenueProgram
    );

    let hedge_bal = read_token_balance(ctx.accounts.hedge_token_vault.account())?;
    require!(hedge_bal > 0, VaultError::ZeroAmount);

    ctx.accounts.vault.reentrancy_lock = 1;
    let vault_key = *ctx.accounts.vault.account().address();
    let quote_before = read_token_balance(ctx.accounts.quote_vault.account())?;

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

    cpi_redeem_settled(
        ctx.accounts.binary_program.address(),
        ctx.accounts.vault.to_cpi_handle(),
        ctx.accounts.binary_market.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.binary_collateral_escrow.account(),
        ctx.accounts.binary_winning_mint.account(),
        ctx.accounts.hedge_token_vault.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_token_program.account(),
        hedge_bal,
        &vault_signers,
    )?;

    let quote_after = read_token_balance(ctx.accounts.quote_vault.account())?;
    let collateral_received = quote_after
        .checked_sub(quote_before)
        .ok_or(VaultError::MathOverflow)?;

    ctx.accounts.vault.last_nav_quote = ctx
        .accounts
        .vault
        .last_nav_quote
        .saturating_add(collateral_received);
    ctx.accounts.vault.cumulative_yield_quote = ctx
        .accounts
        .vault
        .cumulative_yield_quote
        .saturating_add(i64::try_from(collateral_received).unwrap_or(i64::MAX));
    ctx.accounts.vault.reentrancy_lock = 0;

    emit!(BinaryHedgeRedeemedEvent {
        vault: vault_key,
        binary_market: *ctx.accounts.binary_market.address(),
        hedge_tokens_burned: hedge_bal,
        collateral_received,
    });

    Ok(())
}
