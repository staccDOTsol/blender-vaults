use anchor_lang::prelude::*;
use anchor_spl::{mint, token};
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::validate_slot_window;

use crate::errors::{map_math_err, BinaryError};
use crate::events::BinaryMarketCreatedEvent;
use crate::oracle::read_venue_cum_funding;
use crate::state::{
    BinaryMarket, AMM_CURVE_GAUSSIAN_PM_AMM, DECISION_UNDECIDED, PREDICATE_FUNDING_REGIME,
    PREDICATE_PRICE_ABOVE, PREDICATE_PRICE_RANGE_BOUND, PREDICATE_WORLD_MARKET,
};
use crate::world_cpi::require_world_open;

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct InitBinaryMarket {
    #[account(mut)]
    pub creator: Signer,

    pub decider: UncheckedAccount,
    pub oracle_account: UncheckedAccount,
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        seeds = [b"binary_market", &market_id.to_le_bytes()],
        bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        init,
        payer = creator,
        token::mint = collateral_mint,
        token::authority = binary_market,
        token::token_program = token_program,
        seeds = [b"binary_escrow", binary_market.address().as_ref()],
        bump
    )]
    pub collateral_escrow: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [b"binary_pass", binary_market.address().as_ref()],
        bump
    )]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [b"binary_fail", binary_market.address().as_ref()],
        bump
    )]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        token::mint = pass_mint,
        token::authority = binary_market,
        token::token_program = token_program,
        seeds = [b"binary_amm_pass", binary_market.address().as_ref()],
        bump
    )]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = creator,
        token::mint = fail_mint,
        token::authority = binary_market,
        token::token_program = token_program,
        seeds = [b"binary_amm_fail", binary_market.address().as_ref()],
        bump
    )]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handle_init_binary_market(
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
    require!(
        ctx.accounts
            .collateral_mint
            .account()
            .owned_by(ctx.accounts.token_program.address()),
        BinaryError::InvalidPredicate
    );
    require!(unit_collateral > 0, BinaryError::ZeroAmount);
    // Kinds 0..=4 here; kind 5 (World-backed) only through `init_world_market`.
    require!(
        predicate_kind <= PREDICATE_WORLD_MARKET,
        BinaryError::InvalidPredicate
    );
    if predicate_kind == PREDICATE_WORLD_MARKET {
        // b2 reference must be a live World market of World's operator, not resolving.
        require_world_open(ctx.accounts.oracle_account.account())?;
    }
    require!(
        amm_curve <= AMM_CURVE_GAUSSIAN_PM_AMM,
        BinaryError::InvalidPredicate
    );
    require!(amm_fee_bps <= 500, BinaryError::InvalidPredicate);

    if predicate_kind == PREDICATE_PRICE_RANGE_BOUND {
        require!(
            threshold_i64 >= 0 && (threshold_i64 as u64) < upper_bound_u64,
            BinaryError::InvalidPredicate
        );
    } else if predicate_kind == PREDICATE_PRICE_ABOVE {
        require!(threshold_i64 > 0, BinaryError::InvalidPredicate);
    }

    let clock = Clock::get()?;
    // Strict non-overlapping window: current_slot < mint_end_slot < decide_end_slot.
    // Closes upstream SPL binary-oracle-pair missing window validation bug!
    validate_slot_window(clock.slot, mint_end_slot, decide_end_slot).map_err(map_math_err)?;

    let snapshot_cum_funding = if predicate_kind == PREDICATE_FUNDING_REGIME {
        read_venue_cum_funding(ctx.accounts.oracle_account.account())?
    } else {
        0i128
    };

    let initial_expiry_span_secs = if expiry_ts > clock.unix_timestamp {
        (expiry_ts - clock.unix_timestamp) as u64
    } else {
        1u64
    };

    let market_addr = *ctx.accounts.binary_market.address();
    let creator_addr = *ctx.accounts.creator.address();
    let decider_addr = *ctx.accounts.decider.address();
    let oracle_addr = *ctx.accounts.oracle_account.address();
    let coll_mint_addr = *ctx.accounts.collateral_mint.address();
    let coll_escrow_addr = *ctx.accounts.collateral_escrow.address();
    let pass_mint_addr = *ctx.accounts.pass_mint.address();
    let fail_mint_addr = *ctx.accounts.fail_mint.address();
    let amm_pass_addr = *ctx.accounts.amm_pass_vault.address();
    let amm_fail_addr = *ctx.accounts.amm_fail_vault.address();
    let tp_addr = *ctx.accounts.token_program.address();
    let coll_decimals = ctx.accounts.collateral_mint.decimals();
    let bump = ctx.bumps.binary_market;
    let pass_mint_bump = ctx.bumps.pass_mint;
    let fail_mint_bump = ctx.bumps.fail_mint;

    let mkt = &mut ctx.accounts.binary_market;
    mkt.creator = creator_addr;
    mkt.decider = decider_addr;
    mkt.oracle_account = oracle_addr;
    mkt.collateral_mint = coll_mint_addr;
    mkt.collateral_escrow = coll_escrow_addr;
    mkt.pass_mint = pass_mint_addr;
    mkt.fail_mint = fail_mint_addr;
    mkt.amm_pass_vault = amm_pass_addr;
    mkt.amm_fail_vault = amm_fail_addr;
    mkt.token_program = tp_addr;
    mkt.external_pm_amm_pool = external_pm_amm_pool;
    mkt.market_id = market_id;
    mkt.unit_collateral = unit_collateral;
    mkt.circulation = 0;
    mkt.mint_end_slot = mint_end_slot;
    mkt.decide_end_slot = decide_end_slot;
    mkt.expiry_ts = expiry_ts;
    mkt.initial_expiry_span_secs = initial_expiry_span_secs;
    mkt.threshold_i64 = threshold_i64;
    mkt.upper_bound_u64 = upper_bound_u64;
    mkt.amm_pass_reserve = 0;
    mkt.amm_fail_reserve = 0;
    mkt.amm_liquidity_l = 0;
    mkt.total_volume_quote = 0;
    mkt.total_fees_quote = 0;
    mkt.set_snapshot_cum_funding(snapshot_cum_funding);
    mkt.amm_fee_bps = amm_fee_bps;
    mkt.predicate_kind = predicate_kind;
    mkt.decision = DECISION_UNDECIDED;
    mkt.amm_curve = amm_curve;
    mkt.collateral_decimals = coll_decimals;
    mkt.settled = 0;
    mkt.reentrancy_lock = 0;
    mkt.bump = bump;
    mkt.pass_mint_bump = pass_mint_bump;
    mkt.fail_mint_bump = fail_mint_bump;
    mkt._pad = [0u8; 5];

    emit!(BinaryMarketCreatedEvent {
        binary_market: market_addr,
        creator: creator_addr,
        collateral_mint: coll_mint_addr,
        pass_mint: pass_mint_addr,
        fail_mint: fail_mint_addr,
        market_id,
        unit_collateral,
        predicate_kind,
        amm_curve,
    });

    Ok(())
}
