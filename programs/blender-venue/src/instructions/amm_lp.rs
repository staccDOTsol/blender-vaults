use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{
    base_to_quote_notional_floor, clmm_amounts_from_liquidity, cpmm_amounts_from_liquidity,
    mul_div_ceil_u64, mul_div_floor_u128, quote_to_base_atoms_floor, BPS, Q64_ONE,
};

use crate::errors::{map_math_err, VenueError};
use crate::events::{LpModifiedEvent, SpotSwapEvent};
use crate::state::{LpPosition, VenueMarket, AMM_KIND_CPMM};
use crate::token_util::{transfer_in_delta, transfer_out_signed};

#[derive(Accounts)]
pub struct SpotSwap {
    pub trader: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(mut, address = venue_market.base_vault)]
    pub base_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = venue_market.quote_vault)]
    pub quote_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_base_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_quote_account: InterfaceAccount<TokenAccount>,

    #[account(address = venue_market.base_mint)]
    pub base_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.quote_mint)]
    pub quote_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.base_token_program)]
    pub base_token_program: Interface<TokenInterface>,

    #[account(address = venue_market.quote_token_program)]
    pub quote_token_program: Interface<TokenInterface>,
}

pub fn handle_spot_swap(
    ctx: &mut Context<SpotSwap>,
    amount_in: u64,
    base_to_quote: bool,
    min_amount_out: u64,
) -> Result<()> {
    require!(amount_in > 0, VenueError::ZeroAmount);
    require!(
        anchor_lang::address_eq(
            ctx.accounts.trader_base_account.mint(),
            ctx.accounts.base_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.trader_base_account.owner(),
            ctx.accounts.trader.address()
        ) && ctx
            .accounts
            .trader_base_account
            .account()
            .owned_by(ctx.accounts.base_token_program.address()),
        VenueError::Unauthorized
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.trader_quote_account.mint(),
            ctx.accounts.quote_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.trader_quote_account.owner(),
            ctx.accounts.trader.address()
        ) && ctx
            .accounts
            .trader_quote_account
            .account()
            .owned_by(ctx.accounts.quote_token_program.address()),
        VenueError::Unauthorized
    );

    let price_raw_q64 = ctx.accounts.venue_market.oracle_price_raw_q64()?;
    let amm_fee_bps = ctx.accounts.venue_market.amm_fee_bps;

    let actual_in = if base_to_quote {
        transfer_in_delta(
            &ctx.accounts.base_token_program,
            &mut ctx.accounts.trader_base_account,
            &ctx.accounts.base_mint,
            &mut ctx.accounts.base_vault,
            ctx.accounts.trader.to_cpi_handle(),
            amount_in,
        )?
    } else {
        transfer_in_delta(
            &ctx.accounts.quote_token_program,
            &mut ctx.accounts.trader_quote_account,
            &ctx.accounts.quote_mint,
            &mut ctx.accounts.quote_vault,
            ctx.accounts.trader.to_cpi_handle(),
            amount_in,
        )?
    };
    require!(actual_in > 0, VenueError::ZeroAmount);

    let fee_in = mul_div_ceil_u64(actual_in, amm_fee_bps as u64, BPS).map_err(map_math_err)?;
    let effective_in = actual_in
        .checked_sub(fee_in)
        .ok_or(VenueError::MathOverflow)?;

    // Oracle-anchored mid price with realistic depth-weighted impact from active reserves.
    let (ideal_out, reserve_in, available_out) = if base_to_quote {
        let ideal =
            base_to_quote_notional_floor(effective_in, price_raw_q64).map_err(map_math_err)?;
        (
            ideal,
            ctx.accounts.venue_market.amm_base_reserve,
            ctx.accounts.quote_vault.amount(),
        )
    } else {
        let ideal =
            quote_to_base_atoms_floor(effective_in, price_raw_q64).map_err(map_math_err)?;
        (
            ideal,
            ctx.accounts.venue_market.amm_quote_reserve,
            ctx.accounts.base_vault.amount(),
        )
    };

    let amount_out = if reserve_in > 0 {
        let denom = (reserve_in as u128)
            .checked_add(effective_in as u128)
            .ok_or(VenueError::MathOverflow)?;
        let impacted =
            mul_div_floor_u128(ideal_out as u128, reserve_in as u128, denom)
                .map_err(map_math_err)?;
        u64::try_from(impacted).map_err(|_| VenueError::MathOverflow)?
    } else {
        ideal_out
    };

    require!(
        amount_out > 0 && amount_out <= available_out,
        VenueError::InsufficientLiquidity
    );
    require!(amount_out >= min_amount_out, VenueError::SlippageExceeded);

    // Update reserves & LP fee growth accumulators.
    let market_addr = *ctx.accounts.venue_market.address();
    let trader_addr = *ctx.accounts.trader.address();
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

    {
        let market = &mut ctx.accounts.venue_market;
        let total_liq = market.amm_liquidity();
        if base_to_quote {
            market.amm_base_reserve = market
                .amm_base_reserve
                .checked_add(actual_in)
                .ok_or(VenueError::MathOverflow)?;
            market.amm_quote_reserve = market.amm_quote_reserve.saturating_sub(amount_out);
            if total_liq > 0 && fee_in > 0 {
                let delta_fg = mul_div_floor_u128(fee_in as u128, Q64_ONE, total_liq)
                    .map_err(map_math_err)?;
                let next_fg = market.fee_growth_base_q64().wrapping_add(delta_fg);
                market.set_fee_growth_base_q64(next_fg);
            }
        } else {
            market.amm_quote_reserve = market
                .amm_quote_reserve
                .checked_add(actual_in)
                .ok_or(VenueError::MathOverflow)?;
            market.amm_base_reserve = market.amm_base_reserve.saturating_sub(amount_out);
            if total_liq > 0 && fee_in > 0 {
                let delta_fg = mul_div_floor_u128(fee_in as u128, Q64_ONE, total_liq)
                    .map_err(map_math_err)?;
                let next_fg = market.fee_growth_quote_q64().wrapping_add(delta_fg);
                market.set_fee_growth_quote_q64(next_fg);
            }
        }
    }

    if base_to_quote {
        transfer_out_signed(
            &ctx.accounts.quote_token_program,
            &mut ctx.accounts.quote_vault,
            &ctx.accounts.quote_mint,
            &mut ctx.accounts.trader_quote_account,
            ctx.accounts.venue_market.to_cpi_handle(),
            &signer_seeds,
            amount_out,
        )?;
    } else {
        transfer_out_signed(
            &ctx.accounts.base_token_program,
            &mut ctx.accounts.base_vault,
            &ctx.accounts.base_mint,
            &mut ctx.accounts.trader_base_account,
            ctx.accounts.venue_market.to_cpi_handle(),
            &signer_seeds,
            amount_out,
        )?;
    }

    emit!(SpotSwapEvent {
        venue_market: market_addr,
        trader: trader_addr,
        base_to_quote: u8::from(base_to_quote),
        amount_in: actual_in,
        amount_out,
        fee_in,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct InitLpPosition {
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
        seeds = [b"lp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump
    )]
    pub lp_position: Account<LpPosition>,

    pub system_program: Program<System>,
}

pub fn handle_init_lp_position(
    ctx: &mut Context<InitLpPosition>,
    sqrt_price_lower_x64: [u8; 16],
    sqrt_price_upper_x64: [u8; 16],
) -> Result<()> {
    let sa = u128::from_le_bytes(sqrt_price_lower_x64);
    let sb = u128::from_le_bytes(sqrt_price_upper_x64);

    if ctx.accounts.venue_market.amm_kind == AMM_KIND_CPMM {
        require!(sa < sb, VenueError::InvalidRange);
    } else {
        require!(sa > 0 && sa < sb, VenueError::InvalidRange);
    }

    let market_addr = *ctx.accounts.venue_market.address();
    let owner_addr = *ctx.accounts.owner.address();
    let fg_base = ctx.accounts.venue_market.fee_growth_base_q64();
    let fg_quote = ctx.accounts.venue_market.fee_growth_quote_q64();
    let lp_bump = ctx.bumps.lp_position;

    let lp = &mut ctx.accounts.lp_position;
    lp.venue_market = market_addr;
    lp.owner = owner_addr;
    lp.fee_owed_base = 0;
    lp.fee_owed_quote = 0;
    lp.set_liquidity(0);
    lp.set_sqrt_price_lower_x64(sa);
    lp.set_sqrt_price_upper_x64(sb);
    lp.set_last_fee_growth_base(fg_base);
    lp.set_last_fee_growth_quote(fg_quote);
    lp.bump = lp_bump;
    lp._pad = [0u8; 7];
    Ok(())
}

#[derive(Accounts)]
pub struct ModifyLpLiquidity {
    pub owner: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        mut,
        seeds = [b"lp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump = lp_position.bump
    )]
    pub lp_position: Account<LpPosition>,

    #[account(mut, address = venue_market.base_vault)]
    pub base_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = venue_market.quote_vault)]
    pub quote_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_base_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_quote_account: InterfaceAccount<TokenAccount>,

    #[account(address = venue_market.base_mint)]
    pub base_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.quote_mint)]
    pub quote_mint: InterfaceAccount<Mint>,

    #[account(address = venue_market.base_token_program)]
    pub base_token_program: Interface<TokenInterface>,

    #[account(address = venue_market.quote_token_program)]
    pub quote_token_program: Interface<TokenInterface>,
}

fn validate_lp_owner_accounts(ctx: &Context<ModifyLpLiquidity>) -> Result<()> {
    require!(
        anchor_lang::address_eq(
            ctx.accounts.owner_base_account.mint(),
            ctx.accounts.base_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.owner_base_account.owner(),
            ctx.accounts.owner.address()
        ) && ctx
            .accounts
            .owner_base_account
            .account()
            .owned_by(ctx.accounts.base_token_program.address()),
        VenueError::Unauthorized
    );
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
    Ok(())
}

pub fn handle_add_lp_liquidity(
    ctx: &mut Context<ModifyLpLiquidity>,
    liquidity_delta: [u8; 16],
    max_base_in: u64,
    max_quote_in: u64,
) -> Result<()> {
    validate_lp_owner_accounts(ctx)?;
    let delta_l = u128::from_le_bytes(liquidity_delta);
    require!(delta_l > 0, VenueError::ZeroAmount);

    ctx.accounts
        .lp_position
        .accrue_fees(&ctx.accounts.venue_market)?;

    let sqrt_x64 = ctx.accounts.venue_market.sqrt_price_x64();
    let (base_req, quote_req) = if ctx.accounts.venue_market.amm_kind == AMM_KIND_CPMM {
        cpmm_amounts_from_liquidity(delta_l, sqrt_x64, true).map_err(map_math_err)?
    } else {
        let sa = ctx.accounts.lp_position.sqrt_price_lower_x64();
        let sb = ctx.accounts.lp_position.sqrt_price_upper_x64();
        clmm_amounts_from_liquidity(delta_l, sqrt_x64, sa, sb, true).map_err(map_math_err)?
    };

    require!(
        base_req <= max_base_in && quote_req <= max_quote_in,
        VenueError::SlippageExceeded
    );

    let actual_base = transfer_in_delta(
        &ctx.accounts.base_token_program,
        &mut ctx.accounts.owner_base_account,
        &ctx.accounts.base_mint,
        &mut ctx.accounts.base_vault,
        ctx.accounts.owner.to_cpi_handle(),
        base_req,
    )?;
    let actual_quote = transfer_in_delta(
        &ctx.accounts.quote_token_program,
        &mut ctx.accounts.owner_quote_account,
        &ctx.accounts.quote_mint,
        &mut ctx.accounts.quote_vault,
        ctx.accounts.owner.to_cpi_handle(),
        quote_req,
    )?;

    // TransferFee-safe credited liquidity: never credit more liquidity than actual received tokens.
    let mut credited_l = delta_l;
    if base_req > 0 && actual_base < base_req {
        let scaled = mul_div_floor_u128(delta_l, actual_base as u128, base_req as u128)
            .map_err(map_math_err)?;
        credited_l = credited_l.min(scaled);
    }
    if quote_req > 0 && actual_quote < quote_req {
        let scaled = mul_div_floor_u128(delta_l, actual_quote as u128, quote_req as u128)
            .map_err(map_math_err)?;
        credited_l = credited_l.min(scaled);
    }
    require!(credited_l > 0, VenueError::ZeroAmount);

    let market_addr = *ctx.accounts.venue_market.address();
    let owner_addr = *ctx.accounts.owner.address();

    let lp = &mut ctx.accounts.lp_position;
    let new_lp_liq = lp
        .liquidity()
        .checked_add(credited_l)
        .ok_or(VenueError::MathOverflow)?;
    lp.set_liquidity(new_lp_liq);

    let market = &mut ctx.accounts.venue_market;
    let new_mkt_liq = market
        .amm_liquidity()
        .checked_add(credited_l)
        .ok_or(VenueError::MathOverflow)?;
    market.set_amm_liquidity(new_mkt_liq);
    market.amm_base_reserve = market
        .amm_base_reserve
        .checked_add(actual_base)
        .ok_or(VenueError::MathOverflow)?;
    market.amm_quote_reserve = market
        .amm_quote_reserve
        .checked_add(actual_quote)
        .ok_or(VenueError::MathOverflow)?;

    emit!(LpModifiedEvent {
        venue_market: market_addr,
        owner: owner_addr,
        is_add: 1,
        base_amount: actual_base,
        quote_amount: actual_quote,
        fee_base_collected: 0,
        fee_quote_collected: 0,
    });

    Ok(())
}

pub fn handle_remove_lp_liquidity(
    ctx: &mut Context<ModifyLpLiquidity>,
    liquidity_delta: [u8; 16],
    min_base_out: u64,
    min_quote_out: u64,
) -> Result<()> {
    validate_lp_owner_accounts(ctx)?;
    let delta_l = u128::from_le_bytes(liquidity_delta);

    ctx.accounts
        .lp_position
        .accrue_fees(&ctx.accounts.venue_market)?;

    let cur_liq = ctx.accounts.lp_position.liquidity();
    require!(delta_l <= cur_liq, VenueError::InsufficientLiquidity);

    let fee_b = ctx.accounts.lp_position.fee_owed_base;
    let fee_q = ctx.accounts.lp_position.fee_owed_quote;
    require!(
        delta_l > 0 || fee_b > 0 || fee_q > 0,
        VenueError::ZeroAmount
    );

    let sqrt_x64 = ctx.accounts.venue_market.sqrt_price_x64();
    let (base_principal, quote_principal) = if delta_l == 0 {
        (0u64, 0u64)
    } else if ctx.accounts.venue_market.amm_kind == AMM_KIND_CPMM {
        cpmm_amounts_from_liquidity(delta_l, sqrt_x64, false).map_err(map_math_err)?
    } else {
        let sa = ctx.accounts.lp_position.sqrt_price_lower_x64();
        let sb = ctx.accounts.lp_position.sqrt_price_upper_x64();
        clmm_amounts_from_liquidity(delta_l, sqrt_x64, sa, sb, false).map_err(map_math_err)?
    };

    let total_base_out = base_principal
        .checked_add(fee_b)
        .ok_or(VenueError::MathOverflow)?;
    let total_quote_out = quote_principal
        .checked_add(fee_q)
        .ok_or(VenueError::MathOverflow)?;

    require!(
        total_base_out >= min_base_out && total_quote_out >= min_quote_out,
        VenueError::SlippageExceeded
    );
    require!(
        ctx.accounts.base_vault.amount() >= total_base_out
            && ctx.accounts.quote_vault.amount() >= total_quote_out,
        VenueError::InsufficientLiquidity
    );

    let market_addr = *ctx.accounts.venue_market.address();
    let owner_addr = *ctx.accounts.owner.address();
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

    {
        let lp = &mut ctx.accounts.lp_position;
        lp.set_liquidity(cur_liq.saturating_sub(delta_l));
        lp.fee_owed_base = 0;
        lp.fee_owed_quote = 0;

        let market = &mut ctx.accounts.venue_market;
        let next_liq = market.amm_liquidity().saturating_sub(delta_l);
        market.set_amm_liquidity(next_liq);
        market.amm_base_reserve = market.amm_base_reserve.saturating_sub(total_base_out);
        market.amm_quote_reserve = market.amm_quote_reserve.saturating_sub(total_quote_out);
    }

    if total_base_out > 0 {
        transfer_out_signed(
            &ctx.accounts.base_token_program,
            &mut ctx.accounts.base_vault,
            &ctx.accounts.base_mint,
            &mut ctx.accounts.owner_base_account,
            ctx.accounts.venue_market.to_cpi_handle(),
            &signer_seeds,
            total_base_out,
        )?;
    }
    if total_quote_out > 0 {
        transfer_out_signed(
            &ctx.accounts.quote_token_program,
            &mut ctx.accounts.quote_vault,
            &ctx.accounts.quote_mint,
            &mut ctx.accounts.owner_quote_account,
            ctx.accounts.venue_market.to_cpi_handle(),
            &signer_seeds,
            total_quote_out,
        )?;
    }

    emit!(LpModifiedEvent {
        venue_market: market_addr,
        owner: owner_addr,
        is_add: 0,
        base_amount: base_principal,
        quote_amount: quote_principal,
        fee_base_collected: fee_b,
        fee_quote_collected: fee_q,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct RecenterLpRange {
    pub owner: Signer,

    #[account(
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,

    #[account(
        mut,
        seeds = [b"lp_pos", venue_market.address().as_ref(), owner.address().as_ref()],
        bump = lp_position.bump
    )]
    pub lp_position: Account<LpPosition>,
}

pub fn handle_recenter_lp_range(
    ctx: &mut Context<RecenterLpRange>,
    new_sqrt_lower: [u8; 16],
    new_sqrt_upper: [u8; 16],
) -> Result<()> {
    require!(
        ctx.accounts.lp_position.liquidity() == 0,
        VenueError::LiquidityNonZero
    );
    let sa = u128::from_le_bytes(new_sqrt_lower);
    let sb = u128::from_le_bytes(new_sqrt_upper);
    require!(sa > 0 && sa < sb, VenueError::InvalidRange);

    let fg_base = ctx.accounts.venue_market.fee_growth_base_q64();
    let fg_quote = ctx.accounts.venue_market.fee_growth_quote_q64();

    let lp = &mut ctx.accounts.lp_position;
    lp.set_sqrt_price_lower_x64(sa);
    lp.set_sqrt_price_upper_x64(sb);
    lp.set_last_fee_growth_base(fg_base);
    lp.set_last_fee_growth_quote(fg_quote);

    Ok(())
}
