use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{
    apply_perp_trade, base_to_quote_notional_ceil, mul_div_floor_u128, perp_equity_quote,
    perp_margin_ratio_bps, BPS_U128,
};

use crate::errors::{map_math_err, VenueError};
use crate::events::{PerpLiquidatedEvent, PerpModifiedEvent};
use crate::state::{PerpPosition, VenueMarket};
use crate::token_util::{transfer_in_delta, transfer_out_signed};

#[derive(Accounts)]
pub struct InitPerpPosition {
    #[account(mut)]
    pub payer: Signer,

    pub owner: Signer,

    #[account(
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        init,
        payer = payer,
        seeds = [b"perp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump
    )]
    pub perp_position: Account<PerpPosition>,

    pub system_program: Program<System>,
}

pub fn handle_init_perp_position(ctx: &mut Context<InitPerpPosition>) -> Result<()> {
    let market_addr = *ctx.accounts.venue_market.address();
    let owner_addr = *ctx.accounts.owner.address();
    let cum_funding = ctx.accounts.venue_market.cum_funding_q64();
    let pos_bump = ctx.bumps.perp_position;

    let pos = &mut ctx.accounts.perp_position;
    pos.venue_market = market_addr;
    pos.owner = owner_addr;
    pos.margin_quote = 0;
    pos.base_size = 0;
    pos.realized_pnl_quote = 0;
    pos.set_quote_entry(0);
    pos.set_last_cum_funding_q64(cum_funding);
    pos.bump = pos_bump;
    pos._pad = [0u8; 7];
    Ok(())
}

#[derive(Accounts)]
pub struct PerpMarginAccounts {
    pub owner: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        mut,
        seeds = [b"perp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump = perp_position.bump
    )]
    pub perp_position: Account<PerpPosition>,

    #[account(mut, address = venue_market.perp_vault)]
    pub perp_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_quote_account: InterfaceAccount<TokenAccount>,

    #[account(address = venue_market.quote_mint)]
    pub quote_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.quote_token_program)]
    pub quote_token_program: Interface<TokenInterface>,
}

pub fn handle_deposit_perp_margin(
    ctx: &mut Context<PerpMarginAccounts>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, VenueError::ZeroAmount);
    require!(
        anchor_lang::address_eq(
            ctx.accounts.owner_quote_account.mint(),
            ctx.accounts.quote_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.owner_quote_account.owner(),
            ctx.accounts.owner.address()
        ) && ctx
            .accounts
            .owner_quote_account
            .account()
            .owned_by(ctx.accounts.quote_token_program.address()),
        VenueError::Unauthorized
    );

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_market.accrue_funding_to(now_ts)?;
    ctx.accounts
        .perp_position
        .settle_funding(&ctx.accounts.venue_market)?;

    let actual_in = transfer_in_delta(
        &ctx.accounts.quote_token_program,
        &mut ctx.accounts.owner_quote_account,
        &ctx.accounts.quote_mint,
        &mut ctx.accounts.perp_vault,
        ctx.accounts.owner.to_cpi_handle(),
        amount,
    )?;
    require!(actual_in > 0, VenueError::ZeroAmount);

    let delta_i64 = i64::try_from(actual_in).map_err(|_| VenueError::MathOverflow)?;
    ctx.accounts.perp_position.margin_quote = ctx
        .accounts
        .perp_position
        .margin_quote
        .checked_add(delta_i64)
        .ok_or(VenueError::MathOverflow)?;

    Ok(())
}

pub fn handle_withdraw_perp_margin(
    ctx: &mut Context<PerpMarginAccounts>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, VenueError::ZeroAmount);
    require!(
        anchor_lang::address_eq(
            ctx.accounts.owner_quote_account.mint(),
            ctx.accounts.quote_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.owner_quote_account.owner(),
            ctx.accounts.owner.address()
        ) && ctx
            .accounts
            .owner_quote_account
            .account()
            .owned_by(ctx.accounts.quote_token_program.address()),
        VenueError::Unauthorized
    );

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_market.accrue_funding_to(now_ts)?;
    ctx.accounts
        .perp_position
        .settle_funding(&ctx.accounts.venue_market)?;

    let amt_i64 = i64::try_from(amount).map_err(|_| VenueError::MathOverflow)?;
    let new_margin = ctx
        .accounts
        .perp_position
        .margin_quote
        .checked_sub(amt_i64)
        .ok_or(VenueError::InsufficientMargin)?;

    let base_size = ctx.accounts.perp_position.base_size;
    if base_size == 0 {
        require!(new_margin >= 0, VenueError::InsufficientMargin);
    } else {
        let mark_raw = ctx.accounts.venue_market.mark_price_raw_q64()?;
        let eq = perp_equity_quote(
            new_margin,
            base_size,
            ctx.accounts.perp_position.quote_entry(),
            mark_raw,
            ctx.accounts.venue_market.cum_funding_q64(),
            ctx.accounts.perp_position.last_cum_funding_q64(),
        )
        .map_err(map_math_err)?;
        let mr_bps = perp_margin_ratio_bps(eq, base_size, mark_raw).map_err(map_math_err)?;
        require!(
            mr_bps >= ctx.accounts.venue_market.init_margin_bps as u32,
            VenueError::InsufficientMargin
        );
    }

    require!(
        ctx.accounts.perp_vault.amount() >= amount,
        VenueError::InsufficientLiquidity
    );

    ctx.accounts.perp_position.margin_quote = new_margin;

    let base_mint_bytes = ctx.accounts.venue_market.base_mint;
    let quote_mint_bytes = ctx.accounts.venue_market.quote_mint;
    let bump = [ctx.accounts.venue_market.bump];
    let seeds: [&[u8]; 4] = [
        b"venue_market",
        base_mint_bytes.as_ref(),
        quote_mint_bytes.as_ref(),
        &bump,
    ];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    transfer_out_signed(
        &ctx.accounts.quote_token_program,
        &mut ctx.accounts.perp_vault,
        &ctx.accounts.quote_mint,
        &mut ctx.accounts.owner_quote_account,
        ctx.accounts.venue_market.to_cpi_handle(),
        &signer_seeds,
        amount,
    )
}

#[derive(Accounts)]
pub struct ModifyPerpPosition {
    pub owner: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        mut,
        seeds = [b"perp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump = perp_position.bump
    )]
    pub perp_position: Account<PerpPosition>,
}

pub fn handle_modify_perp_position(
    ctx: &mut Context<ModifyPerpPosition>,
    delta_base: i64,
    max_slippage_bps: u16,
) -> Result<()> {
    require!(delta_base != 0, VenueError::ZeroAmount);

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_market.accrue_funding_to(now_ts)?;
    ctx.accounts
        .perp_position
        .settle_funding(&ctx.accounts.venue_market)?;

    // Enforce mark-vs-oracle slippage guard if requested.
    if max_slippage_bps > 0 {
        let oracle = ctx.accounts.venue_market.oracle_price_e6;
        let mark = ctx.accounts.venue_market.mark_price_e6;
        let diff = oracle.abs_diff(mark);
        let dev_bps =
            mul_div_floor_u128(diff as u128, BPS_U128, oracle as u128).map_err(map_math_err)?;
        require!(
            dev_bps <= max_slippage_bps as u128,
            VenueError::SlippageExceeded
        );
    }

    let mark_raw = ctx.accounts.venue_market.mark_price_raw_q64()?;
    let old_base = ctx.accounts.perp_position.base_size;
    let res = apply_perp_trade(
        ctx.accounts.perp_position.margin_quote,
        old_base,
        ctx.accounts.perp_position.quote_entry(),
        delta_base,
        mark_raw,
        ctx.accounts.venue_market.perp_taker_fee_bps,
    )
    .map_err(map_math_err)?;

    let is_strictly_reducing = old_base != 0
        && (old_base > 0) != (delta_base > 0)
        && res.new_base_size.unsigned_abs() < old_base.unsigned_abs()
        && (res.new_base_size == 0 || (res.new_base_size > 0) == (old_base > 0));

    if !is_strictly_reducing && res.new_base_size != 0 {
        let eq = perp_equity_quote(
            res.new_margin_quote,
            res.new_base_size,
            res.new_quote_entry,
            mark_raw,
            ctx.accounts.venue_market.cum_funding_q64(),
            ctx.accounts.perp_position.last_cum_funding_q64(),
        )
        .map_err(map_math_err)?;
        let mr_bps =
            perp_margin_ratio_bps(eq, res.new_base_size, mark_raw).map_err(map_math_err)?;
        require!(
            mr_bps >= ctx.accounts.venue_market.init_margin_bps as u32,
            VenueError::InsufficientMargin
        );
    }

    // Update market open interest.
    let market_addr = *ctx.accounts.venue_market.address();
    let owner_addr = *ctx.accounts.owner.address();
    let market = &mut ctx.accounts.venue_market;
    if old_base > 0 {
        market.long_oi_base = market.long_oi_base.saturating_sub(old_base as u64);
    } else if old_base < 0 {
        market.short_oi_base = market.short_oi_base.saturating_sub(old_base.unsigned_abs());
    }
    if res.new_base_size > 0 {
        market.long_oi_base = market
            .long_oi_base
            .checked_add(res.new_base_size as u64)
            .ok_or(VenueError::MathOverflow)?;
    } else if res.new_base_size < 0 {
        market.short_oi_base = market
            .short_oi_base
            .checked_add(res.new_base_size.unsigned_abs())
            .ok_or(VenueError::MathOverflow)?;
    }

    let pos = &mut ctx.accounts.perp_position;
    pos.margin_quote = res.new_margin_quote;
    pos.base_size = res.new_base_size;
    pos.set_quote_entry(res.new_quote_entry);
    pos.realized_pnl_quote = pos
        .realized_pnl_quote
        .checked_add(res.realized_pnl_quote)
        .ok_or(VenueError::MathOverflow)?;

    emit!(PerpModifiedEvent {
        venue_market: market_addr,
        owner: owner_addr,
        delta_base,
        new_base_size: res.new_base_size,
        new_margin_quote: res.new_margin_quote,
        realized_pnl_quote: res.realized_pnl_quote,
        fee_quote: res.fee_quote,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct LiquidatePerpPosition {
    pub liquidator: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        mut,
        seeds = [b"perp_pos", venue_market.address().as_ref(), perp_position.owner.as_ref()],
        bump = perp_position.bump
    )]
    pub perp_position: Account<PerpPosition>,

    #[account(mut, address = venue_market.perp_vault)]
    pub perp_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub liquidator_quote_account: InterfaceAccount<TokenAccount>,

    #[account(address = venue_market.quote_mint)]
    pub quote_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.quote_token_program)]
    pub quote_token_program: Interface<TokenInterface>,
}

pub fn handle_liquidate_perp_position(ctx: &mut Context<LiquidatePerpPosition>) -> Result<()> {
    require!(
        anchor_lang::address_eq(
            ctx.accounts.liquidator_quote_account.mint(),
            ctx.accounts.quote_mint.address()
        ) && ctx
            .accounts
            .liquidator_quote_account
            .account()
            .owned_by(ctx.accounts.quote_token_program.address()),
        VenueError::Unauthorized
    );

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_market.accrue_funding_to(now_ts)?;
    ctx.accounts
        .perp_position
        .settle_funding(&ctx.accounts.venue_market)?;

    let old_base = ctx.accounts.perp_position.base_size;
    require!(old_base != 0, VenueError::PositionHealthy);

    let mark_raw = ctx.accounts.venue_market.mark_price_raw_q64()?;
    let eq = perp_equity_quote(
        ctx.accounts.perp_position.margin_quote,
        old_base,
        ctx.accounts.perp_position.quote_entry(),
        mark_raw,
        ctx.accounts.venue_market.cum_funding_q64(),
        ctx.accounts.perp_position.last_cum_funding_q64(),
    )
    .map_err(map_math_err)?;
    let mr_bps = perp_margin_ratio_bps(eq, old_base, mark_raw).map_err(map_math_err)?;
    require!(
        mr_bps < ctx.accounts.venue_market.maint_margin_bps as u32,
        VenueError::PositionHealthy
    );

    let close_delta = old_base.checked_neg().ok_or(VenueError::MathOverflow)?;
    let res = apply_perp_trade(
        ctx.accounts.perp_position.margin_quote,
        old_base,
        ctx.accounts.perp_position.quote_entry(),
        close_delta,
        mark_raw,
        0,
    )
    .map_err(map_math_err)?;

    let notional =
        base_to_quote_notional_ceil(old_base.unsigned_abs(), mark_raw).map_err(map_math_err)?;
    let max_bounty =
        mul_div_floor_u128(notional as u128, 50, BPS_U128).map_err(map_math_err)? as u64;
    let rem_equity = if res.new_margin_quote > 0 {
        res.new_margin_quote as u64
    } else {
        0
    };
    let reward = (rem_equity / 10)
        .min(max_bounty)
        .min(ctx.accounts.perp_vault.amount());

    let market_addr = *ctx.accounts.venue_market.address();
    let pos_owner = ctx.accounts.perp_position.owner;
    let liquidator_addr = *ctx.accounts.liquidator.address();

    let market = &mut ctx.accounts.venue_market;
    if old_base > 0 {
        market.long_oi_base = market.long_oi_base.saturating_sub(old_base as u64);
    } else {
        market.short_oi_base = market.short_oi_base.saturating_sub(old_base.unsigned_abs());
    }

    let pos = &mut ctx.accounts.perp_position;
    pos.margin_quote = rem_equity.saturating_sub(reward) as i64;
    pos.base_size = 0;
    pos.set_quote_entry(0);
    pos.realized_pnl_quote = pos
        .realized_pnl_quote
        .checked_add(res.realized_pnl_quote)
        .ok_or(VenueError::MathOverflow)?;

    if reward > 0 {
        let base_mint_bytes = ctx.accounts.venue_market.base_mint;
        let quote_mint_bytes = ctx.accounts.venue_market.quote_mint;
        let bump = [ctx.accounts.venue_market.bump];
        let seeds: [&[u8]; 4] = [
            b"venue_market",
            base_mint_bytes.as_ref(),
            quote_mint_bytes.as_ref(),
            &bump,
        ];
        let signer_seeds: [&[&[u8]]; 1] = [&seeds];
        transfer_out_signed(
            &ctx.accounts.quote_token_program,
            &mut ctx.accounts.perp_vault,
            &ctx.accounts.quote_mint,
            &mut ctx.accounts.liquidator_quote_account,
            ctx.accounts.venue_market.to_cpi_handle(),
            &signer_seeds,
            reward,
        )?;
    }

    emit!(PerpLiquidatedEvent {
        venue_market: market_addr,
        owner: pos_owner,
        liquidator: liquidator_addr,
        closed_base_size: old_base,
        reward_quote: reward,
    });

    Ok(())
}
