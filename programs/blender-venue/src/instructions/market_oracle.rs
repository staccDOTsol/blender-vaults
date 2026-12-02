use anchor_lang::prelude::*;
use anchor_spl::token;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{isqrt_u128, price_e6_to_sqrt_x64, MIN_MAINT_MARGIN_BPS};

use crate::errors::{map_math_err, VenueError};
use crate::events::VenueOracleUpdatedEvent;
use crate::state::{VenueMarket, AMM_KIND_CLMM};
use crate::token_util::transfer_in_delta;

#[derive(Accounts)]
pub struct InitVenueMarket {
    #[account(mut)]
    pub authority: Signer,

    #[account(
        init,
        payer = authority,
        seeds = [b"venue_market", base_mint.address().as_ref(), quote_mint.address().as_ref()],
        bump
    )]
    pub venue_market: Account<VenueMarket>,

    pub base_mint: InterfaceAccount<Mint>,
    pub quote_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = authority,
        token::mint = base_mint,
        token::authority = venue_market,
        token::token_program = base_token_program,
        seeds = [b"venue_base_vault", venue_market.address().as_ref()],
        bump
    )]
    pub base_vault: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = authority,
        token::mint = quote_mint,
        token::authority = venue_market,
        token::token_program = quote_token_program,
        seeds = [b"venue_quote_vault", venue_market.address().as_ref()],
        bump
    )]
    pub quote_vault: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = authority,
        token::mint = quote_mint,
        token::authority = venue_market,
        token::token_program = quote_token_program,
        seeds = [b"venue_perp_vault", venue_market.address().as_ref()],
        bump
    )]
    pub perp_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub authority_base_ata: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub authority_quote_ata: InterfaceAccount<TokenAccount>,

    pub oracle_feed: UncheckedAccount,
    pub base_token_program: Interface<TokenInterface>,
    pub quote_token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_init_venue_market(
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
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.base_mint.address(),
            ctx.accounts.quote_mint.address()
        ),
        VenueError::AliasedAccounts
    );
    require!(
        ctx.accounts
            .base_mint
            .account()
            .owned_by(ctx.accounts.base_token_program.address()),
        VenueError::InvalidMarginConfig
    );
    require!(
        ctx.accounts
            .quote_mint
            .account()
            .owned_by(ctx.accounts.quote_token_program.address()),
        VenueError::InvalidMarginConfig
    );
    require!(
        oracle_price_e6 > 0 && mark_price_e6 > 0,
        VenueError::InvalidPrice
    );
    require!(
        maint_margin_bps >= MIN_MAINT_MARGIN_BPS
            && init_margin_bps > maint_margin_bps
            && init_margin_bps <= 10_000,
        VenueError::InvalidMarginConfig
    );
    require!(
        perp_taker_fee_bps <= 500 && amm_fee_bps <= 500 && amm_kind <= AMM_KIND_CLMM,
        VenueError::InvalidMarginConfig
    );

    // Validate authority token accounts match mints and owner.
    require!(
        anchor_lang::address_eq(
            ctx.accounts.authority_base_ata.mint(),
            ctx.accounts.base_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.authority_base_ata.owner(),
            ctx.accounts.authority.address()
        ),
        VenueError::Unauthorized
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.authority_quote_ata.mint(),
            ctx.accounts.quote_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.authority_quote_ata.owner(),
            ctx.accounts.authority.address()
        ),
        VenueError::Unauthorized
    );

    let base_decimals = ctx.accounts.base_mint.decimals();
    let quote_decimals = ctx.accounts.quote_mint.decimals();
    let sqrt_price_x64 =
        price_e6_to_sqrt_x64(oracle_price_e6, base_decimals, quote_decimals)
            .map_err(map_math_err)?;

    let actual_base = transfer_in_delta(
        &ctx.accounts.base_token_program,
        &mut ctx.accounts.authority_base_ata,
        &ctx.accounts.base_mint,
        &mut ctx.accounts.base_vault,
        ctx.accounts.authority.to_cpi_handle(),
        initial_base_deposit,
    )?;

    let actual_quote = transfer_in_delta(
        &ctx.accounts.quote_token_program,
        &mut ctx.accounts.authority_quote_ata,
        &ctx.accounts.quote_mint,
        &mut ctx.accounts.quote_vault,
        ctx.accounts.authority.to_cpi_handle(),
        initial_quote_deposit,
    )?;

    let initial_liquidity = if actual_base > 0 && actual_quote > 0 {
        let prod = (actual_base as u128)
            .checked_mul(actual_quote as u128)
            .ok_or(VenueError::MathOverflow)?;
        isqrt_u128(prod)
    } else {
        0u128
    };

    let now_ts = Clock::get()?.unix_timestamp;
    let authority_addr = *ctx.accounts.authority.address();
    let base_mint_addr = *ctx.accounts.base_mint.address();
    let quote_mint_addr = *ctx.accounts.quote_mint.address();
    let base_vault_addr = *ctx.accounts.base_vault.address();
    let quote_vault_addr = *ctx.accounts.quote_vault.address();
    let perp_vault_addr = *ctx.accounts.perp_vault.address();
    let base_tp_addr = *ctx.accounts.base_token_program.address();
    let quote_tp_addr = *ctx.accounts.quote_token_program.address();
    let oracle_feed_addr = *ctx.accounts.oracle_feed.address();
    let market_bump = ctx.bumps.venue_market;
    let market_addr = *ctx.accounts.venue_market.address();

    let market = &mut ctx.accounts.venue_market;
    market.authority = authority_addr;
    market.base_mint = base_mint_addr;
    market.quote_mint = quote_mint_addr;
    market.base_vault = base_vault_addr;
    market.quote_vault = quote_vault_addr;
    market.perp_vault = perp_vault_addr;
    market.base_token_program = base_tp_addr;
    market.quote_token_program = quote_tp_addr;
    market.oracle_feed = oracle_feed_addr;
    market.oracle_price_e6 = oracle_price_e6;
    market.mark_price_e6 = mark_price_e6;
    market.last_oracle_ts = now_ts;
    market.last_funding_ts = now_ts;
    market.funding_rate_bps_per_day = funding_rate_bps_per_day;
    market.long_oi_base = 0;
    market.short_oi_base = 0;
    market.amm_base_reserve = actual_base;
    market.amm_quote_reserve = actual_quote;
    market.set_sqrt_price_x64(sqrt_price_x64);
    market.set_cum_funding_q64(0);
    market.set_amm_liquidity(initial_liquidity);
    market.set_fee_growth_base_q64(0);
    market.set_fee_growth_quote_q64(0);
    market.oracle_conf_bps = 0;
    market.maint_margin_bps = maint_margin_bps;
    market.init_margin_bps = init_margin_bps;
    market.perp_taker_fee_bps = perp_taker_fee_bps;
    market.amm_fee_bps = amm_fee_bps;
    market.amm_kind = amm_kind;
    market.base_decimals = base_decimals;
    market.quote_decimals = quote_decimals;
    market.bump = market_bump;
    market._pad = [0u8; 2];

    emit!(VenueOracleUpdatedEvent {
        venue_market: market_addr,
        oracle_price_e6,
        mark_price_e6,
        funding_rate_bps_per_day,
        oracle_conf_bps: 0,
        timestamp: now_ts,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateOracleAndFunding {
    pub authority: Signer,

    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,
}

pub fn handle_update_oracle_and_funding(
    ctx: &mut Context<UpdateOracleAndFunding>,
    oracle_price_e6: u64,
    conf_bps: u16,
    mark_price_e6: u64,
    funding_rate_bps_per_day: i64,
) -> Result<()> {
    require!(
        anchor_lang::address_eq(
            ctx.accounts.authority.address(),
            &ctx.accounts.venue_market.authority
        ),
        VenueError::Unauthorized
    );
    require!(
        oracle_price_e6 > 0 && mark_price_e6 > 0,
        VenueError::InvalidPrice
    );

    let now_ts = Clock::get()?.unix_timestamp;
    let market_addr = *ctx.accounts.venue_market.address();
    let market = &mut ctx.accounts.venue_market;
    market.accrue_funding_to(now_ts)?;

    let sqrt_price_x64 =
        price_e6_to_sqrt_x64(oracle_price_e6, market.base_decimals, market.quote_decimals)
            .map_err(map_math_err)?;

    market.oracle_price_e6 = oracle_price_e6;
    market.oracle_conf_bps = conf_bps;
    market.mark_price_e6 = mark_price_e6;
    market.funding_rate_bps_per_day = funding_rate_bps_per_day;
    market.last_oracle_ts = now_ts;
    market.last_funding_ts = now_ts;
    market.set_sqrt_price_x64(sqrt_price_x64);

    emit!(VenueOracleUpdatedEvent {
        venue_market: market_addr,
        oracle_price_e6,
        mark_price_e6,
        funding_rate_bps_per_day,
        oracle_conf_bps: conf_bps,
        timestamp: now_ts,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct AccrueFunding {
    #[account(
        mut,
        seeds = [b"venue_market", venue_market.base_mint.as_ref(), venue_market.quote_mint.as_ref()],
        bump = venue_market.bump
    )]
    pub venue_market: Account<VenueMarket>,
}

pub fn handle_accrue_funding(ctx: &mut Context<AccrueFunding>) -> Result<()> {
    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_market.accrue_funding_to(now_ts)
}
