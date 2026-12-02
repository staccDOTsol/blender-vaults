//! Standalone composable Token-2022 Leveraged Perp Receipt Pools:
//! - `bSHORT-Lx` (`#[discrim = 0..3]`: `init_short_pool`, `mint_short_receipt`, `burn_short_receipt`, `crank_rebalance_short`)
//! - `bLONG-Lx`  (`#[discrim = 13..16]`: `init_long_pool`, `mint_long_receipt`, `burn_long_receipt`, `crank_rebalance_long`)
//!
//! 100% permissionless for ANY SPL Token or Token-2022 `(quote_mint, base_mint)` pair.
//! Both sides share the exact 400-byte zero-copy `LeveragedShortPool` Pod layout under
//! distinct PDA seeds (`short_pool` vs `long_pool`), and expose zero-CPI internal hooks
//! (`mint_short_receipt_internal`, `burn_short_receipt_internal`) so `BlenderVault` can
//! compose `bSHORT-Lx` natively with zero reentrancy or borrow conflicts!

#![allow(unused_variables)]

use anchor_lang::prelude::*;
use blender_math::{
    mul_div_ceil_u64, mul_div_floor_u64, perp_leverage_bps, preview_deposit, preview_redeem,
    quote_to_base_atoms_floor, BPS, HARD_MAX_KEEPER_BOUNTY_BPS, HARD_MAX_LEVERAGE_BPS,
    HARD_MAX_REBALANCE_SLIPPAGE_BPS, MIN_LEVERAGE_BPS,
};
use pinocchio::AccountView;

use crate::adapters::{
    blender_venue::{
        cpi_accrue_funding, cpi_deposit_perp_margin, cpi_init_perp_position,
        cpi_modify_perp_position, cpi_withdraw_perp_margin,
    },
    validate_venue_kind,
};
use crate::errors::{map_math_err, VaultError};
use crate::events::{
    ShortPoolCreatedEvent, ShortPoolRebalancedEvent, ShortReceiptBurnedEvent,
    ShortReceiptMintedEvent,
};
use crate::instructions::mark_short_pool_nav;
use crate::state::{
    LeveragedShortPool, PerpPositionView, VenueMarketView, LONG_MINT_SEED, LONG_POOL_SEED,
    LONG_QVAULT_SEED, SHORT_MINT_SEED, SHORT_POOL_SEED, SHORT_QVAULT_SEED, VENUE_PERP_POS_SEED,
};
use crate::token_ext::{
    create_pda_mint, create_pda_token_account, is_supported_token_program, read_mint_info,
    read_token_account, read_token_balance, token_burn, token_mint_to,
    token_transfer_checked_delta,
};

// =============================================================================
// Account Structs — Short Pool (`ix 0..3`)
// =============================================================================

#[derive(Accounts)]
#[instruction(pool_id: u64)]
#[allow(unused_variables)]
pub struct InitShortPool {
    #[account(mut)]
    pub authority: Signer,
    #[account(
        init,
        payer = authority,
        seeds = [SHORT_POOL_SEED, quote_mint.address().as_ref(), base_mint.address().as_ref(), &pool_id.to_le_bytes()],
        bump
    )]
    pub short_pool: Account<LeveragedShortPool>,
    /// CHECK: PDA Token-2022/SPL mint initialized inside handler (`freeze_authority = None`).
    #[account(mut)]
    pub short_share_mint: UncheckedAccount,
    /// CHECK: PDA quote token vault initialized inside handler.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Permissionless quote mint (SPL Token or Token-2022).
    pub quote_mint: UncheckedAccount,
    /// CHECK: Permissionless base mint (SPL Token or Token-2022).
    pub base_mint: UncheckedAccount,
    /// CHECK: Venue market account (validated against venue_program & mints).
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Venue perp position PDA initialized via CPI.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Executable venue program.
    pub venue_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for quote mint.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for receipt share mint.
    pub share_token_program: UncheckedAccount,
    pub system_program: Program<System>,
}

#[derive(Accounts)]
pub struct MintShortReceipt {
    pub depositor: Signer,
    #[account(
        mut,
        seeds = [SHORT_POOL_SEED, short_pool.quote_mint.as_ref(), short_pool.base_mint.as_ref(), &short_pool.pool_id.to_le_bytes()],
        bump = short_pool.bump
    )]
    pub short_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `short_pool.short_share_mint`.
    #[account(mut)]
    pub short_share_mint: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Depositor quote token account.
    #[account(mut)]
    pub depositor_quote_account: UncheckedAccount,
    /// CHECK: Depositor bSHORT-Lx receipt account.
    #[account(mut)]
    pub depositor_short_share_account: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `short_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp collateral vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `short_pool.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct BurnShortReceipt {
    pub withdrawer: Signer,
    #[account(
        mut,
        seeds = [SHORT_POOL_SEED, short_pool.quote_mint.as_ref(), short_pool.base_mint.as_ref(), &short_pool.pool_id.to_le_bytes()],
        bump = short_pool.bump
    )]
    pub short_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `short_pool.short_share_mint`.
    #[account(mut)]
    pub short_share_mint: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Withdrawer quote token account.
    #[account(mut)]
    pub withdrawer_quote_account: UncheckedAccount,
    /// CHECK: Withdrawer bSHORT-Lx receipt account.
    #[account(mut)]
    pub withdrawer_short_share_account: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `short_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp collateral vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `short_pool.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct CrankRebalanceShort {
    pub keeper: Signer,
    /// CHECK: Keeper quote token account receiving bounded bounty.
    #[account(mut)]
    pub keeper_quote_account: UncheckedAccount,
    #[account(
        mut,
        seeds = [SHORT_POOL_SEED, short_pool.quote_mint.as_ref(), short_pool.base_mint.as_ref(), &short_pool.pool_id.to_le_bytes()],
        bump = short_pool.bump
    )]
    pub short_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `short_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `short_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `short_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `short_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
}

// =============================================================================
// Account Structs — Long Pool (`bLONG-Lx`, `ix 13..16`, exact 400B Pod reuse)
// =============================================================================

#[derive(Accounts)]
#[instruction(pool_id: u64)]
#[allow(unused_variables)]
pub struct InitLongPool {
    #[account(mut)]
    pub authority: Signer,
    #[account(
        init,
        payer = authority,
        seeds = [LONG_POOL_SEED, quote_mint.address().as_ref(), base_mint.address().as_ref(), &pool_id.to_le_bytes()],
        bump
    )]
    pub long_pool: Account<LeveragedShortPool>,
    /// CHECK: PDA `bLONG-Lx` mint initialized inside handler.
    #[account(mut)]
    pub long_share_mint: UncheckedAccount,
    /// CHECK: PDA quote token vault initialized inside handler.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Permissionless quote mint.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Permissionless base mint.
    pub base_mint: UncheckedAccount,
    /// CHECK: Venue market account.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Venue perp position PDA.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Executable venue program.
    pub venue_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for quote mint.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for share mint.
    pub share_token_program: UncheckedAccount,
    pub system_program: Program<System>,
}

#[derive(Accounts)]
pub struct MintLongReceipt {
    pub depositor: Signer,
    #[account(
        mut,
        seeds = [LONG_POOL_SEED, long_pool.quote_mint.as_ref(), long_pool.base_mint.as_ref(), &long_pool.pool_id.to_le_bytes()],
        bump = long_pool.bump
    )]
    pub long_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `long_pool.short_share_mint`.
    #[account(mut)]
    pub long_share_mint: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Depositor quote token account.
    #[account(mut)]
    pub depositor_quote_account: UncheckedAccount,
    /// CHECK: Depositor bLONG-Lx receipt account.
    #[account(mut)]
    pub depositor_long_share_account: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `long_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `long_pool.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct BurnLongReceipt {
    pub withdrawer: Signer,
    #[account(
        mut,
        seeds = [LONG_POOL_SEED, long_pool.quote_mint.as_ref(), long_pool.base_mint.as_ref(), &long_pool.pool_id.to_le_bytes()],
        bump = long_pool.bump
    )]
    pub long_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `long_pool.short_share_mint`.
    #[account(mut)]
    pub long_share_mint: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Withdrawer quote token account.
    #[account(mut)]
    pub withdrawer_quote_account: UncheckedAccount,
    /// CHECK: Withdrawer bLONG-Lx receipt account.
    #[account(mut)]
    pub withdrawer_long_share_account: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `long_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `long_pool.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct CrankRebalanceLong {
    pub keeper: Signer,
    /// CHECK: Keeper quote token account.
    #[account(mut)]
    pub keeper_quote_account: UncheckedAccount,
    #[account(
        mut,
        seeds = [LONG_POOL_SEED, long_pool.quote_mint.as_ref(), long_pool.base_mint.as_ref(), &long_pool.pool_id.to_le_bytes()],
        bump = long_pool.bump
    )]
    pub long_pool: Account<LeveragedShortPool>,
    /// CHECK: Bound to `long_pool.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `long_pool.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `long_pool.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `long_pool.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
}

// =============================================================================
// Shared Core Bidirectional Pool Logic (`is_long = false` -> bSHORT-Lx, `true` -> bLONG-Lx)
// =============================================================================

#[allow(clippy::too_many_arguments)]
fn init_leveraged_pool_core(
    pool: &mut Account<LeveragedShortPool>,
    pool_bump: u8,
    authority: &AccountView,
    share_mint: &AccountView,
    quote_vault: &AccountView,
    quote_mint: &AccountView,
    base_mint: &AccountView,
    venue_market: &AccountView,
    perp_position: &AccountView,
    venue_program: &AccountView,
    quote_token_program: &AccountView,
    share_token_program: &AccountView,
    system_program: &AccountView,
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
    is_long: bool,
) -> Result<()> {
    validate_venue_kind(venue_kind)?;
    require!(
        venue_program.executable(),
        VaultError::InvalidVenueProgram
    );
    require!(
        is_supported_token_program(quote_token_program.address())
            && is_supported_token_program(share_token_program.address()),
        VaultError::InvalidTokenProgram
    );
    require!(
        (MIN_LEVERAGE_BPS..=HARD_MAX_LEVERAGE_BPS).contains(&hard_max_leverage_bps),
        VaultError::HardCeilingExceeded
    );
    require!(
        target_leverage_bps >= MIN_LEVERAGE_BPS && target_leverage_bps <= hard_max_leverage_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        hard_max_slippage_bps <= HARD_MAX_REBALANCE_SLIPPAGE_BPS,
        VaultError::HardCeilingExceeded
    );
    require!(
        hard_max_keeper_bounty_bps <= HARD_MAX_KEEPER_BOUNTY_BPS
            && keeper_bounty_bps <= hard_max_keeper_bounty_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        rebalance_drift_bps > 0 && max_oracle_staleness_secs > 0,
        VaultError::InvalidStrategyConfig
    );

    // Permissionless any-mint decimals inspection
    let q_info = read_mint_info(quote_mint, quote_token_program.address())?;
    let vm = VenueMarketView::load(venue_market, venue_program.address())?;
    require!(
        anchor_lang::address_eq(&vm.quote_mint, quote_mint.address())
            && anchor_lang::address_eq(&vm.base_mint, base_mint.address()),
        VaultError::InvalidVenueProgram
    );

    let pool_key = *pool.account().address();
    let (pool_seed, mint_seed, qvault_seed) = if is_long {
        (LONG_POOL_SEED, LONG_MINT_SEED, LONG_QVAULT_SEED)
    } else {
        (SHORT_POOL_SEED, SHORT_MINT_SEED, SHORT_QVAULT_SEED)
    };

    let (expected_mint, mint_bump) =
        Address::find_program_address(&[mint_seed, pool_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(share_mint.address(), &expected_mint),
        VaultError::InvalidTokenProgram
    );
    let (expected_qvault, qvault_bump) =
        Address::find_program_address(&[qvault_seed, pool_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(quote_vault.address(), &expected_qvault),
        VaultError::InvalidTokenProgram
    );
    let (expected_perp_pos, _) = Address::find_program_address(
        &[
            VENUE_PERP_POS_SEED,
            venue_market.address().as_ref(),
            pool_key.as_ref(),
        ],
        venue_program.address(),
    );
    require!(
        anchor_lang::address_eq(perp_position.address(), &expected_perp_pos),
        VaultError::InvalidVenueProgram
    );

    let share_decimals = q_info.decimals.saturating_add(3).min(9);

    let mint_bump_arr = [mint_bump];
    let mint_seeds: &[&[u8]] = &[mint_seed, pool_key.as_ref(), &mint_bump_arr];
    create_pda_mint(
        authority,
        share_mint,
        share_token_program.address(),
        &pool_key,
        share_decimals,
        mint_seeds,
    )?;

    let qv_bump_arr = [qvault_bump];
    let qv_seeds: &[&[u8]] = &[qvault_seed, pool_key.as_ref(), &qv_bump_arr];
    create_pda_token_account(
        authority,
        quote_vault,
        quote_mint,
        quote_token_program.address(),
        &pool_key,
        qv_seeds,
    )?;

    // Initialize pool's PerpPosition PDA on blender_venue via borrow-safe CPI
    let pool_id_le = pool_id.to_le_bytes();
    let pool_bump_arr = [pool_bump];
    let pool_seeds: &[&[u8]] = &[
        pool_seed,
        quote_mint.address().as_ref(),
        base_mint.address().as_ref(),
        &pool_id_le,
        &pool_bump_arr,
    ];
    let pool_signers = [pool_seeds];
    cpi_init_perp_position(
        venue_program.address(),
        authority,
        pool.to_cpi_handle(),
        venue_market,
        perp_position,
        system_program,
        &pool_signers,
    )?;

    pool.authority = *authority.address();
    pool.venue_program = *venue_program.address();
    pool.venue_market = *venue_market.address();
    pool.perp_position = *perp_position.address();
    pool.quote_mint = *quote_mint.address();
    pool.base_mint = *base_mint.address();
    pool.short_share_mint = expected_mint;
    pool.quote_vault = expected_qvault;
    pool.quote_token_program = *quote_token_program.address();
    pool.share_token_program = *share_token_program.address();
    pool.pool_id = pool_id;
    pool.total_shares = 0;
    pool.last_nav_quote = 0;
    pool.last_rebalance_ts = 0;
    pool.cumulative_rebalances = 0;
    pool.target_leverage_bps = target_leverage_bps;
    pool.hard_max_leverage_bps = hard_max_leverage_bps;
    pool.rebalance_drift_bps = rebalance_drift_bps;
    pool.min_rebalance_interval_secs = min_rebalance_interval_secs;
    pool.max_oracle_staleness_secs = max_oracle_staleness_secs;
    pool.last_margin_ratio_bps = u32::MAX;
    pool.hard_max_slippage_bps = hard_max_slippage_bps;
    pool.hard_max_keeper_bounty_bps = hard_max_keeper_bounty_bps;
    pool.keeper_bounty_bps = keeper_bounty_bps;
    pool.max_oracle_conf_bps = max_oracle_conf_bps;
    pool.venue_kind = venue_kind;
    pool.quote_decimals = q_info.decimals;
    pool.base_decimals = vm.base_decimals;
    pool.share_decimals = share_decimals;
    pool.reentrancy_lock = 0;
    pool.deposits_paused = 0;
    pool.bump = pool_bump;
    pool.mint_bump = mint_bump;

    emit!(ShortPoolCreatedEvent {
        short_pool: pool_key,
        short_share_mint: expected_mint,
        venue_market: *venue_market.address(),
        pool_id,
        target_leverage_bps,
        hard_max_leverage_bps,
    });

    Ok(())
}

/// Computes target signed perp base size (`-L * nav / P` for short, `+L * nav / P` for long).
#[inline]
fn compute_target_perp_base(
    nav_quote: u64,
    target_leverage_bps: u32,
    mark_price_q64: u128,
    is_long: bool,
) -> Result<i64> {
    if nav_quote == 0 {
        return Ok(0);
    }
    let target_notional =
        mul_div_floor_u64(nav_quote, u64::from(target_leverage_bps), BPS).map_err(map_math_err)?;
    let abs_base = quote_to_base_atoms_floor(target_notional, mark_price_q64).map_err(map_math_err)?;
    let signed = i64::try_from(abs_base).map_err(|_| VaultError::MathOverflow)?;
    if is_long {
        Ok(signed)
    } else {
        signed
            .checked_neg()
            .ok_or_else(|| VaultError::MathOverflow.into())
    }
}

/// Core borrow-safe mint logic usable both by `mint_short_receipt` / `mint_long_receipt`
/// and directly by `BlenderVault` (`crank_rebalance`) without self-CPI!
#[allow(clippy::too_many_arguments)]
pub fn mint_leveraged_receipt_raw<'a>(
    pool_state: &mut LeveragedShortPool,
    pool_handle: CpiHandle<'a>,
    pool_addr: &Address,
    depositor_handle: CpiHandle<'a>,
    depositor_addr: &Address,
    depositor_signer_seeds: &[&[&[u8]]],
    share_mint: &AccountView,
    quote_vault: &AccountView,
    quote_mint: &AccountView,
    depositor_quote_account: &AccountView,
    depositor_share_account: &AccountView,
    venue_market: &AccountView,
    perp_position: &AccountView,
    venue_perp_vault: &AccountView,
    venue_program: &AccountView,
    quote_token_program: &AccountView,
    share_token_program: &AccountView,
    quote_in: u64,
    min_shares_out: u64,
    is_long: bool,
    accrue_funding: bool,
) -> Result<(u64, u64)> {
    require!(pool_state.reentrancy_lock == 0, VaultError::ReentrancyDetected);
    require!(pool_state.deposits_paused == 0, VaultError::DepositsPaused);
    require!(quote_in > 0, VaultError::ZeroAmount);
    require!(
        anchor_lang::address_eq(share_mint.address(), &pool_state.short_share_mint)
            && anchor_lang::address_eq(quote_vault.address(), &pool_state.quote_vault)
            && anchor_lang::address_eq(quote_mint.address(), &pool_state.quote_mint)
            && anchor_lang::address_eq(venue_market.address(), &pool_state.venue_market)
            && anchor_lang::address_eq(perp_position.address(), &pool_state.perp_position)
            && anchor_lang::address_eq(venue_program.address(), &pool_state.venue_program)
            && anchor_lang::address_eq(quote_token_program.address(), &pool_state.quote_token_program)
            && anchor_lang::address_eq(share_token_program.address(), &pool_state.share_token_program),
        VaultError::InvalidVenueProgram
    );

    pool_state.reentrancy_lock = 1;

    let clock = Clock::get()?;
    let vm_pre = VenueMarketView::load(venue_market, venue_program.address())?;
    vm_pre.validate_oracle(
        clock.unix_timestamp,
        pool_state.max_oracle_staleness_secs,
        pool_state.max_oracle_conf_bps,
        None,
    )?;
    require!(
        anchor_lang::address_eq(venue_perp_vault.address(), &vm_pre.perp_vault),
        VaultError::InvalidVenueProgram
    );

    let vm = if accrue_funding {
        cpi_accrue_funding(venue_program.address(), venue_market)?;
        VenueMarketView::load(venue_market, venue_program.address())?
    } else {
        vm_pre
    };
    let pp_before = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        pool_addr,
    )?;
    let (nav_before, _, _, _, _, _) =
        mark_short_pool_nav(pool_state, quote_vault, &vm, pp_before, clock.unix_timestamp)?;

    // Transfer quote into pool quote_vault using exact pre/post delta (Token-2022 TransferFee safe!)
    let actual_in = token_transfer_checked_delta(
        quote_token_program.address(),
        depositor_quote_account,
        quote_mint,
        quote_vault,
        depositor_handle,
        quote_in,
        pool_state.quote_decimals,
        depositor_signer_seeds,
    )?;
    require!(actual_in > 0, VaultError::ZeroAmount);

    let shares_out =
        preview_deposit(actual_in, nav_before, pool_state.total_shares).map_err(map_math_err)?;
    require!(shares_out > 0, VaultError::ZeroShares);
    require!(shares_out >= min_shares_out, VaultError::SlippageExceeded);

    let pool_seed = if is_long { LONG_POOL_SEED } else { SHORT_POOL_SEED };
    let pool_id_le = pool_state.pool_id.to_le_bytes();
    let pool_bump_arr = [pool_state.bump];
    let pool_seeds: &[&[u8]] = &[
        pool_seed,
        pool_state.quote_mint.as_ref(),
        pool_state.base_mint.as_ref(),
        &pool_id_le,
        &pool_bump_arr,
    ];
    let pool_signers = [pool_seeds];

    // Deposit received quote into perp margin & adjust perp position to target leverage
    cpi_deposit_perp_margin(
        venue_program.address(),
        pool_handle,
        venue_market,
        perp_position,
        venue_perp_vault,
        quote_vault,
        quote_mint,
        quote_token_program,
        actual_in,
        &pool_signers,
    )?;

    let pp_mid = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        pool_addr,
    )?;
    let (nav_mid, _, cur_base, _, _, mark_q64) =
        mark_short_pool_nav(pool_state, quote_vault, &vm, pp_mid, clock.unix_timestamp)?;
    let target_base =
        compute_target_perp_base(nav_mid, pool_state.target_leverage_bps, mark_q64, is_long)?;
    let delta_base = target_base
        .checked_sub(cur_base)
        .ok_or(VaultError::MathOverflow)?;
    if delta_base != 0 {
        cpi_modify_perp_position(
            venue_program.address(),
            pool_handle,
            venue_market,
            perp_position,
            delta_base,
            pool_state.hard_max_slippage_bps,
            &pool_signers,
        )?;
    }

    // Mint bSHORT-Lx / bLONG-Lx shares to depositor
    token_mint_to(
        share_token_program.address(),
        share_mint,
        depositor_share_account,
        pool_handle,
        shares_out,
        &pool_signers,
    )?;

    let pp_after = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        pool_addr,
    )?;
    let (nav_after, _, _, mr_after, _, _) =
        mark_short_pool_nav(pool_state, quote_vault, &vm, pp_after, clock.unix_timestamp)?;

    pool_state.total_shares = pool_state
        .total_shares
        .checked_add(shares_out)
        .ok_or(VaultError::MathOverflow)?;
    pool_state.last_nav_quote = nav_after;
    pool_state.last_margin_ratio_bps = mr_after;
    pool_state.reentrancy_lock = 0;

    emit!(ShortReceiptMintedEvent {
        short_pool: *pool_addr,
        depositor: *depositor_addr,
        quote_in: actual_in,
        shares_minted: shares_out,
        nav_after,
    });

    Ok((shares_out, nav_after))
}

/// Core borrow-safe burn & atomic pro-rata unwind logic (NEVER pausable!).
#[allow(clippy::too_many_arguments)]
pub fn burn_leveraged_receipt_raw<'a>(
    pool_state: &mut LeveragedShortPool,
    pool_handle: CpiHandle<'a>,
    pool_addr: &Address,
    withdrawer_handle: CpiHandle<'a>,
    withdrawer_addr: &Address,
    withdrawer_signer_seeds: &[&[&[u8]]],
    share_mint: &AccountView,
    quote_vault: &AccountView,
    quote_mint: &AccountView,
    withdrawer_quote_account: &AccountView,
    withdrawer_share_account: &AccountView,
    venue_market: &AccountView,
    perp_position: &AccountView,
    venue_perp_vault: &AccountView,
    venue_program: &AccountView,
    quote_token_program: &AccountView,
    share_token_program: &AccountView,
    shares_in: u64,
    min_quote_out: u64,
    is_long: bool,
    accrue_funding: bool,
) -> Result<(u64, u64)> {
    // Withdrawals/burns are NEVER pausable!
    require!(pool_state.reentrancy_lock == 0, VaultError::ReentrancyDetected);
    require!(shares_in > 0, VaultError::ZeroAmount);
    require!(shares_in <= pool_state.total_shares, VaultError::ZeroShares);
    require!(
        anchor_lang::address_eq(share_mint.address(), &pool_state.short_share_mint)
            && anchor_lang::address_eq(quote_vault.address(), &pool_state.quote_vault)
            && anchor_lang::address_eq(quote_mint.address(), &pool_state.quote_mint)
            && anchor_lang::address_eq(venue_market.address(), &pool_state.venue_market)
            && anchor_lang::address_eq(perp_position.address(), &pool_state.perp_position)
            && anchor_lang::address_eq(venue_program.address(), &pool_state.venue_program)
            && anchor_lang::address_eq(quote_token_program.address(), &pool_state.quote_token_program)
            && anchor_lang::address_eq(share_token_program.address(), &pool_state.share_token_program),
        VaultError::InvalidVenueProgram
    );

    let holder_acct = read_token_account(
        withdrawer_share_account,
        share_token_program.address(),
        &pool_state.short_share_mint,
        Some(withdrawer_addr),
    )?;
    require!(holder_acct.amount >= shares_in, VaultError::ZeroShares);

    pool_state.reentrancy_lock = 1;

    let clock = Clock::get()?;
    let vm_pre = VenueMarketView::load(venue_market, venue_program.address())?;
    vm_pre.validate_oracle(
        clock.unix_timestamp,
        pool_state.max_oracle_staleness_secs,
        pool_state.max_oracle_conf_bps,
        None,
    )?;
    require!(
        anchor_lang::address_eq(venue_perp_vault.address(), &vm_pre.perp_vault),
        VaultError::InvalidVenueProgram
    );

    let vm = if accrue_funding {
        cpi_accrue_funding(venue_program.address(), venue_market)?;
        VenueMarketView::load(venue_market, venue_program.address())?
    } else {
        vm_pre
    };
    let pp_before = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        pool_addr,
    )?;
    let (nav_before, _, cur_base, _, _, _) =
        mark_short_pool_nav(pool_state, quote_vault, &vm, pp_before, clock.unix_timestamp)?;
    require!(nav_before > 0, VaultError::InsolventVault);

    let target_quote =
        preview_redeem(shares_in, nav_before, pool_state.total_shares).map_err(map_math_err)?;

    let pool_seed = if is_long { LONG_POOL_SEED } else { SHORT_POOL_SEED };
    let pool_id_le = pool_state.pool_id.to_le_bytes();
    let pool_bump_arr = [pool_state.bump];
    let pool_seeds: &[&[u8]] = &[
        pool_seed,
        pool_state.quote_mint.as_ref(),
        pool_state.base_mint.as_ref(),
        &pool_id_le,
        &pool_bump_arr,
    ];
    let pool_signers = [pool_seeds];

    // Atomic pro-rata unwind of perp base position
    if cur_base != 0 {
        let close_base_i128 = if shares_in == pool_state.total_shares {
            -(cur_base as i128)
        } else {
            -((cur_base as i128)
                .checked_mul(shares_in as i128)
                .ok_or(VaultError::MathOverflow)?
                / (pool_state.total_shares as i128))
        };
        let delta_base = i64::try_from(close_base_i128).map_err(|_| VaultError::MathOverflow)?;
        if delta_base != 0 {
            cpi_modify_perp_position(
                venue_program.address(),
                pool_handle,
                venue_market,
                perp_position,
                delta_base,
                pool_state.hard_max_slippage_bps,
                &pool_signers,
            )?;
        }
    }

    // Withdraw needed margin from venue perp vault into quote_vault
    let idle_now = read_token_balance(quote_vault)?;
    if idle_now < target_quote {
        let shortfall = target_quote.saturating_sub(idle_now);
        let pp_mid = PerpPositionView::load_optional(
            perp_position,
            venue_program.address(),
            venue_market.address(),
            pool_addr,
        )?;
        let (_, perp_eq_mid, _, _, _, _) =
            mark_short_pool_nav(pool_state, quote_vault, &vm, pp_mid, clock.unix_timestamp)?;
        let to_withdraw = shortfall.min(perp_eq_mid);
        if to_withdraw > 0 {
            cpi_withdraw_perp_margin(
                venue_program.address(),
                pool_handle,
                venue_market,
                perp_position,
                venue_perp_vault,
                quote_vault,
                quote_mint,
                quote_token_program,
                to_withdraw,
                &pool_signers,
            )?;
        }
    }

    let available_quote = read_token_balance(quote_vault)?;
    let quote_to_send = target_quote.min(available_quote);
    require!(quote_to_send >= min_quote_out, VaultError::SlippageExceeded);

    // Burn holder shares
    token_burn(
        share_token_program.address(),
        withdrawer_share_account,
        share_mint,
        withdrawer_handle,
        shares_in,
        withdrawer_signer_seeds,
    )?;

    // Transfer quote out (delta-verified)
    let actual_out = token_transfer_checked_delta(
        quote_token_program.address(),
        quote_vault,
        quote_mint,
        withdrawer_quote_account,
        pool_handle,
        quote_to_send,
        pool_state.quote_decimals,
        &pool_signers,
    )?;
    require!(actual_out >= min_quote_out, VaultError::SlippageExceeded);

    let pp_after = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        pool_addr,
    )?;
    let (nav_after, _, _, mr_after, _, _) =
        mark_short_pool_nav(pool_state, quote_vault, &vm, pp_after, clock.unix_timestamp)?;

    pool_state.total_shares = pool_state
        .total_shares
        .checked_sub(shares_in)
        .ok_or(VaultError::MathOverflow)?;
    pool_state.last_nav_quote = nav_after;
    pool_state.last_margin_ratio_bps = mr_after;
    pool_state.reentrancy_lock = 0;

    emit!(ShortReceiptBurnedEvent {
        short_pool: *pool_addr,
        withdrawer: *withdrawer_addr,
        shares_burned: shares_in,
        quote_out: actual_out,
        nav_after,
    });

    Ok((actual_out, nav_after))
}

#[allow(clippy::too_many_arguments)]
fn crank_rebalance_pool_core(
    pool: &mut Account<LeveragedShortPool>,
    keeper: &AccountView,
    keeper_quote_account: &AccountView,
    quote_vault: &AccountView,
    quote_mint: &AccountView,
    venue_market: &AccountView,
    perp_position: &AccountView,
    venue_perp_vault: &AccountView,
    venue_program: &AccountView,
    quote_token_program: &AccountView,
    is_long: bool,
) -> Result<()> {
    require!(pool.reentrancy_lock == 0, VaultError::ReentrancyDetected);
    require!(
        anchor_lang::address_eq(quote_vault.address(), &pool.quote_vault)
            && anchor_lang::address_eq(quote_mint.address(), &pool.quote_mint)
            && anchor_lang::address_eq(venue_market.address(), &pool.venue_market)
            && anchor_lang::address_eq(perp_position.address(), &pool.perp_position)
            && anchor_lang::address_eq(venue_program.address(), &pool.venue_program)
            && anchor_lang::address_eq(quote_token_program.address(), &pool.quote_token_program),
        VaultError::InvalidVenueProgram
    );

    pool.reentrancy_lock = 1;
    let pool_key = *pool.account().address();
    let pool_handle = pool.to_cpi_handle();

    let clock = Clock::get()?;
    let vm_pre = VenueMarketView::load(venue_market, venue_program.address())?;
    vm_pre.validate_oracle(
        clock.unix_timestamp,
        pool.max_oracle_staleness_secs,
        pool.max_oracle_conf_bps,
        None,
    )?;
    require!(
        anchor_lang::address_eq(venue_perp_vault.address(), &vm_pre.perp_vault),
        VaultError::InvalidVenueProgram
    );

    cpi_accrue_funding(venue_program.address(), venue_market)?;
    let vm = VenueMarketView::load(venue_market, venue_program.address())?;
    let pp_before = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        &pool_key,
    )?;
    let (nav_before, _, cur_base, mr_before, lev_before, mark_q64) =
        mark_short_pool_nav(pool, quote_vault, &vm, pp_before, clock.unix_timestamp)?;
    require!(nav_before > 0, VaultError::InsolventVault);

    let emergency = mr_before < u32::from(vm.init_margin_bps);
    if pool.last_rebalance_ts > 0 && !emergency {
        let elapsed = clock.unix_timestamp.saturating_sub(pool.last_rebalance_ts);
        require!(
            elapsed >= i64::from(pool.min_rebalance_interval_secs),
            VaultError::RebalanceCooldown
        );
    }

    let lev_drift = lev_before.abs_diff(pool.target_leverage_bps);
    let idle_before = read_token_balance(quote_vault)?;
    require!(
        emergency || lev_drift > pool.rebalance_drift_bps || idle_before > 0,
        VaultError::NoRebalanceNeeded
    );

    let pool_seed = if is_long { LONG_POOL_SEED } else { SHORT_POOL_SEED };
    let pool_id_le = pool.pool_id.to_le_bytes();
    let pool_bump_arr = [pool.bump];
    let pool_seeds: &[&[u8]] = &[
        pool_seed,
        pool.quote_mint.as_ref(),
        pool.base_mint.as_ref(),
        &pool_id_le,
        &pool_bump_arr,
    ];
    let pool_signers = [pool_seeds];

    // Sweep any idle quote into perp margin first
    if idle_before > 0 {
        cpi_deposit_perp_margin(
            venue_program.address(),
            pool_handle,
            venue_market,
            perp_position,
            venue_perp_vault,
            quote_vault,
            quote_mint,
            quote_token_program,
            idle_before,
            &pool_signers,
        )?;
    }

    let target_base =
        compute_target_perp_base(nav_before, pool.target_leverage_bps, mark_q64, is_long)?;
    let delta_base = target_base
        .checked_sub(cur_base)
        .ok_or(VaultError::MathOverflow)?;
    if delta_base != 0 {
        cpi_modify_perp_position(
            venue_program.address(),
            pool_handle,
            venue_market,
            perp_position,
            delta_base,
            pool.hard_max_slippage_bps,
            &pool_signers,
        )?;
    }

    let pp_after = PerpPositionView::load_optional(
        perp_position,
        venue_program.address(),
        venue_market.address(),
        &pool_key,
    )?;
    let (nav_after, perp_eq_after, base_after, mr_after, _, _) =
        mark_short_pool_nav(pool, quote_vault, &vm, pp_after, clock.unix_timestamp)?;

    // Enforce immutable NAV slippage ceiling & maintenance margin
    let max_loss =
        mul_div_ceil_u64(nav_before, u64::from(pool.hard_max_slippage_bps), BPS).map_err(map_math_err)?;
    require!(
        nav_after >= nav_before.saturating_sub(max_loss),
        VaultError::RebalanceSlippageExceeded
    );
    require!(
        mr_after >= u32::from(vm.maint_margin_bps),
        VaultError::PostRebalanceMarginTooLow
    );

    // Bounded permissionless keeper bounty (strictly <= hard_max_keeper_bounty_bps <= 25 bps)
    let eff_bounty_bps = pool.keeper_bounty_bps.min(pool.hard_max_keeper_bounty_bps);
    let mut paid_bounty = 0u64;
    if eff_bounty_bps > 0
        && !anchor_lang::address_eq(keeper_quote_account.address(), quote_vault.address())
    {
        let desired =
            mul_div_floor_u64(nav_after, u64::from(eff_bounty_bps), BPS).map_err(map_math_err)?;
        let avail_idle = read_token_balance(quote_vault)?;
        let pay = if avail_idle >= desired {
            desired
        } else {
            // Pull bounded bounty from free margin if healthy
            let post_lev = perp_leverage_bps(
                perp_eq_after.saturating_sub(desired),
                base_after,
                mark_q64,
            )
            .unwrap_or(u32::MAX);
            if desired > avail_idle && post_lev <= pool.hard_max_leverage_bps && perp_eq_after > desired {
                let pull = desired.saturating_sub(avail_idle);
                let _ = cpi_withdraw_perp_margin(
                    venue_program.address(),
                    pool_handle,
                    venue_market,
                    perp_position,
                    venue_perp_vault,
                    quote_vault,
                    quote_mint,
                    quote_token_program,
                    pull,
                    &pool_signers,
                );
            }
            read_token_balance(quote_vault)?.min(desired)
        };
        if pay > 0 {
            paid_bounty = token_transfer_checked_delta(
                quote_token_program.address(),
                quote_vault,
                quote_mint,
                keeper_quote_account,
                pool_handle,
                pay,
                pool.quote_decimals,
                &pool_signers,
            )?;
        }
    }

    let final_nav = nav_after.saturating_sub(paid_bounty);
    pool.last_nav_quote = final_nav;
    pool.last_rebalance_ts = clock.unix_timestamp;
    pool.cumulative_rebalances = pool.cumulative_rebalances.saturating_add(1);
    pool.last_margin_ratio_bps = mr_after;
    pool.reentrancy_lock = 0;

    emit!(ShortPoolRebalancedEvent {
        short_pool: pool_key,
        keeper: *keeper.address(),
        nav_before,
        nav_after: final_nav,
        margin_ratio_bps: mr_after,
        keeper_bounty_quote: paid_bounty,
    });

    Ok(())
}

// =============================================================================
// Public Anchor Handlers (`ix 0..3` Short + `ix 13..16` Long)
// =============================================================================

#[allow(clippy::too_many_arguments)]
pub fn handle_init_short_pool(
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
    init_leveraged_pool_core(
        &mut ctx.accounts.short_pool,
        ctx.bumps.short_pool,
        ctx.accounts.authority.account(),
        ctx.accounts.short_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.base_mint.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        ctx.accounts.system_program.account(),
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
        false,
    )
}

pub fn handle_mint_short_receipt(
    ctx: &mut Context<MintShortReceipt>,
    quote_in: u64,
    min_shares_out: u64,
) -> Result<()> {
    let pool_addr = *ctx.accounts.short_pool.account().address();
    let mut pool_copy = *ctx.accounts.short_pool;
    let pool_handle = ctx.accounts.short_pool.to_cpi_handle();
    let depositor_addr = *ctx.accounts.depositor.address();
    let dep_view = *ctx.accounts.depositor.account();
    let dep_handle = CpiHandle::readonly(&dep_view);
    let _ = mint_leveraged_receipt_raw(
        &mut pool_copy,
        pool_handle,
        &pool_addr,
        dep_handle,
        &depositor_addr,
        &[],
        ctx.accounts.short_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.depositor_quote_account.account(),
        ctx.accounts.depositor_short_share_account.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        quote_in,
        min_shares_out,
        false,
        true,
    )?;
    *ctx.accounts.short_pool = pool_copy;
    Ok(())
}

pub fn handle_burn_short_receipt(
    ctx: &mut Context<BurnShortReceipt>,
    shares_in: u64,
    min_quote_out: u64,
) -> Result<()> {
    let pool_addr = *ctx.accounts.short_pool.account().address();
    let mut pool_copy = *ctx.accounts.short_pool;
    let pool_handle = ctx.accounts.short_pool.to_cpi_handle();
    let w_addr = *ctx.accounts.withdrawer.address();
    let w_view = *ctx.accounts.withdrawer.account();
    let w_handle = CpiHandle::readonly(&w_view);
    let _ = burn_leveraged_receipt_raw(
        &mut pool_copy,
        pool_handle,
        &pool_addr,
        w_handle,
        &w_addr,
        &[],
        ctx.accounts.short_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.withdrawer_quote_account.account(),
        ctx.accounts.withdrawer_short_share_account.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        shares_in,
        min_quote_out,
        false,
        true,
    )?;
    *ctx.accounts.short_pool = pool_copy;
    Ok(())
}

pub fn handle_crank_rebalance_short(ctx: &mut Context<CrankRebalanceShort>) -> Result<()> {
    crank_rebalance_pool_core(
        &mut ctx.accounts.short_pool,
        ctx.accounts.keeper.account(),
        ctx.accounts.keeper_quote_account.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        false,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn handle_init_long_pool(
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
    init_leveraged_pool_core(
        &mut ctx.accounts.long_pool,
        ctx.bumps.long_pool,
        ctx.accounts.authority.account(),
        ctx.accounts.long_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.base_mint.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        ctx.accounts.system_program.account(),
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
        true,
    )
}

pub fn handle_mint_long_receipt(
    ctx: &mut Context<MintLongReceipt>,
    quote_in: u64,
    min_shares_out: u64,
) -> Result<()> {
    let pool_addr = *ctx.accounts.long_pool.account().address();
    let mut pool_copy = *ctx.accounts.long_pool;
    let pool_handle = ctx.accounts.long_pool.to_cpi_handle();
    let depositor_addr = *ctx.accounts.depositor.address();
    let dep_view = *ctx.accounts.depositor.account();
    let dep_handle = CpiHandle::readonly(&dep_view);
    let _ = mint_leveraged_receipt_raw(
        &mut pool_copy,
        pool_handle,
        &pool_addr,
        dep_handle,
        &depositor_addr,
        &[],
        ctx.accounts.long_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.depositor_quote_account.account(),
        ctx.accounts.depositor_long_share_account.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        quote_in,
        min_shares_out,
        true,
        true,
    )?;
    *ctx.accounts.long_pool = pool_copy;
    Ok(())
}

pub fn handle_burn_long_receipt(
    ctx: &mut Context<BurnLongReceipt>,
    shares_in: u64,
    min_quote_out: u64,
) -> Result<()> {
    let pool_addr = *ctx.accounts.long_pool.account().address();
    let mut pool_copy = *ctx.accounts.long_pool;
    let pool_handle = ctx.accounts.long_pool.to_cpi_handle();
    let w_addr = *ctx.accounts.withdrawer.address();
    let w_view = *ctx.accounts.withdrawer.account();
    let w_handle = CpiHandle::readonly(&w_view);
    let _ = burn_leveraged_receipt_raw(
        &mut pool_copy,
        pool_handle,
        &pool_addr,
        w_handle,
        &w_addr,
        &[],
        ctx.accounts.long_share_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.withdrawer_quote_account.account(),
        ctx.accounts.withdrawer_long_share_account.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        shares_in,
        min_quote_out,
        true,
        true,
    )?;
    *ctx.accounts.long_pool = pool_copy;
    Ok(())
}

pub fn handle_crank_rebalance_long(ctx: &mut Context<CrankRebalanceLong>) -> Result<()> {
    crank_rebalance_pool_core(
        &mut ctx.accounts.long_pool,
        ctx.accounts.keeper.account(),
        ctx.accounts.keeper_quote_account.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        true,
    )
}
