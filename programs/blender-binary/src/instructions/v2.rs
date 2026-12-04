//! v2 AMM for markets with a `MarketExt` (design doc build items 3 and 4, task item 6):
//! in-kind LP shares, constant-price `L(t)` scaling, PASS <-> FAIL swaps with fees outside
//! the reserves, protocol fee sweep, and optional in-play guards (speed bump with quoter
//! cancel, per-slot taker cap). Collateral enters and leaves through `split_mint` /
//! `merge_burn` (or the `*_world` instructions for World-backed markets), so the pool itself
//! only ever holds PASS and FAIL.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
#[allow(unused_imports)]
use anchor_spl::{mint, token};
use blender_math::{
    can_mint_at_slot, decayed_liquidity, gaussian_pm_amm_swap_exact_in, gaussian_seed_reserves,
    grow_pro_rata, lp_deposit_in_kind, lp_withdraw_in_kind, mul_div_floor_u64, scale_reserves,
    shrink_pro_rata, SwapQuote, BPS,
};

use crate::errors::{map_math_err, BinaryError};
use crate::events::{LiquidityEvent, OrderEvent, SwapV2Event};
use crate::state::{
    BinaryMarket, MarketExt, MarketExtParams, PendingOrder, AMM_CURVE_GAUSSIAN_PM_AMM, EXT_SEED,
    LP_MINT_SEED, ORDER_SEED, PREDICATE_WORLD_BACKED, PREDICATE_WORLD_MARKET, WORLD_KIND_NONE,
};
use crate::token_util::{burn_direct, mint_to_signed, transfer_in_delta, transfer_out_signed};
use crate::world_cpi::require_world_open;

/// Upper bound on the protocol share of swap fees (the rest stays with LPs).
pub const MAX_PROTOCOL_FEE_SHARE_BPS: u16 = 5_000;

// ------------------------------------------------------------------- helpers ----

/// Scales reserves down to `L(t)` at constant price. Released tokens stay in the vaults as
/// LP-owned inventory (withdrawable pro rata, redeemable after settlement).
pub fn sync_liquidity(mkt: &mut BinaryMarket, ext: &MarketExt, now: i64) -> Result<()> {
    let l_cur = mkt.amm_liquidity_l;
    if ext.l0 == 0 || l_cur == 0 {
        return Ok(());
    }
    let rem = if mkt.expiry_ts > now {
        (mkt.expiry_ts - now) as u64
    } else {
        1
    };
    let target = decayed_liquidity(ext.l0, rem, ext.decay_span_secs).map_err(map_math_err)?;
    if target < l_cur {
        let (x, y) = scale_reserves(mkt.amm_pass_reserve, mkt.amm_fail_reserve, l_cur, target)
            .map_err(map_math_err)?;
        mkt.amm_pass_reserve = x;
        mkt.amm_fail_reserve = y;
        mkt.amm_liquidity_l = target;
    }
    Ok(())
}

/// LP-owned inventory: vault balance minus committed taker input and protocol fees.
#[inline]
pub fn lp_inventory(vault_pass: u64, vault_fail: u64, ext: &MarketExt) -> Result<(u64, u64)> {
    let vp = vault_pass
        .checked_sub(ext.pending_pass)
        .and_then(|v| v.checked_sub(ext.protocol_fee_pass))
        .ok_or(BinaryError::MathOverflow)?;
    let vf = vault_fail
        .checked_sub(ext.pending_fail)
        .and_then(|v| v.checked_sub(ext.protocol_fee_fail))
        .ok_or(BinaryError::MathOverflow)?;
    Ok((vp, vf))
}

/// Markets that mirror a World market stop trading once World posts an indicative or final
/// value (the posted value is public, the pool would only be picked off).
#[inline]
pub fn world_trading_guard(mkt: &BinaryMarket, world_market: &AccountView) -> Result<()> {
    if mkt.predicate_kind == PREDICATE_WORLD_BACKED || mkt.predicate_kind == PREDICATE_WORLD_MARKET {
        require!(
            anchor_lang::address_eq(world_market.address(), &mkt.oracle_account),
            BinaryError::WorldAccountMismatch
        );
        require_world_open(world_market)?;
    }
    Ok(())
}

/// Per-slot taker cap (`taker_cap_per_slot == 0` disables it).
#[inline]
pub fn apply_taker_cap(ext: &mut MarketExt, slot: u64, amount_in: u64) -> Result<()> {
    if ext.taker_cap_per_slot == 0 {
        return Ok(());
    }
    if ext.cap_slot != slot {
        ext.cap_slot = slot;
        ext.cap_used = 0;
    }
    let used = ext
        .cap_used
        .checked_add(amount_in)
        .ok_or(BinaryError::MathOverflow)?;
    require!(used <= ext.taker_cap_per_slot, BinaryError::TakerCapExceeded);
    ext.cap_used = used;
    Ok(())
}

fn validate_ext_params(p: &MarketExtParams) -> Result<()> {
    require!(
        p.protocol_fee_share_bps <= MAX_PROTOCOL_FEE_SHARE_BPS,
        BinaryError::InvalidPredicate
    );
    require!(
        p.bump_slots == 0 || p.order_ttl_slots > 0,
        BinaryError::InvalidPredicate
    );
    Ok(())
}

pub(crate) fn write_ext_params(ext: &mut MarketExt, p: &MarketExtParams) {
    ext.quoter = p.quoter;
    ext.fee_recipient = p.fee_recipient;
    ext.bump_slots = p.bump_slots;
    ext.order_ttl_slots = p.order_ttl_slots;
    ext.taker_cap_per_slot = p.taker_cap_per_slot;
    ext.protocol_fee_share_bps = p.protocol_fee_share_bps;
}

/// Swap fee split: protocol share to its bucket, the rest stays as LP inventory.
fn book_fee(ext: &mut MarketExt, pass_in: bool, fee_tokens: u64) -> Result<()> {
    let protocol = mul_div_floor_u64(fee_tokens, ext.protocol_fee_share_bps as u64, BPS)
        .map_err(map_math_err)?;
    let lp = fee_tokens - protocol;
    if pass_in {
        ext.protocol_fee_pass = ext.protocol_fee_pass.saturating_add(protocol);
        ext.lp_fees_pass = ext.lp_fees_pass.saturating_add(lp);
    } else {
        ext.protocol_fee_fail = ext.protocol_fee_fail.saturating_add(protocol);
        ext.lp_fees_fail = ext.lp_fees_fail.saturating_add(lp);
    }
    Ok(())
}

fn quote_swap(mkt: &BinaryMarket, pass_in: bool, amount_in: u64) -> Result<SwapQuote> {
    require!(
        mkt.amm_curve == AMM_CURVE_GAUSSIAN_PM_AMM && mkt.amm_liquidity_l > 0,
        BinaryError::AmmNotSeeded
    );
    let (r_in, r_out) = if pass_in {
        (mkt.amm_pass_reserve, mkt.amm_fail_reserve)
    } else {
        (mkt.amm_fail_reserve, mkt.amm_pass_reserve)
    };
    gaussian_pm_amm_swap_exact_in(amount_in, r_in, r_out, mkt.amm_liquidity_l, mkt.amm_fee_bps)
        .map_err(map_math_err)
}

fn apply_swap(mkt: &mut BinaryMarket, pass_in: bool, q: &SwapQuote) {
    if pass_in {
        mkt.amm_pass_reserve = q.new_r_in;
        mkt.amm_fail_reserve = q.new_r_out;
    } else {
        mkt.amm_fail_reserve = q.new_r_in;
        mkt.amm_pass_reserve = q.new_r_out;
    }
}

#[inline]
fn require_live_v2(mkt: &BinaryMarket, slot: u64) -> Result<()> {
    require!(mkt.has_ext(), BinaryError::ExtRequired);
    require!(!mkt.is_settled(), BinaryError::AlreadySettled);
    require!(
        can_mint_at_slot(slot, mkt.mint_end_slot),
        BinaryError::MintWindowClosed
    );
    Ok(())
}

// --------------------------------------------------------------- ext lifecycle ----

#[derive(Accounts)]
pub struct InitMarketExt {
    #[account(mut)]
    pub creator: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        init,
        payer = creator,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump
    )]
    pub ext: Account<MarketExt>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [LP_MINT_SEED, binary_market.address().as_ref()],
        bump
    )]
    pub lp_mint: InterfaceAccount<Mint>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

/// Turns an unseeded Gaussian market into a v2 market (creator only). From then on the
/// legacy AMM instructions refuse it.
pub fn handle_init_market_ext(ctx: &mut Context<InitMarketExt>, params: MarketExtParams) -> Result<()> {
    validate_ext_params(&params)?;
    let mkt = &ctx.accounts.binary_market;
    require!(
        anchor_lang::address_eq(ctx.accounts.creator.address(), &mkt.creator),
        BinaryError::Unauthorized
    );
    require!(!mkt.has_ext(), BinaryError::ExtMarketUseV2);
    require!(!mkt.is_settled(), BinaryError::AlreadySettled);
    require!(
        mkt.predicate_kind != PREDICATE_WORLD_BACKED,
        BinaryError::WrongPredicateKind
    );
    require!(
        mkt.amm_curve == AMM_CURVE_GAUSSIAN_PM_AMM,
        BinaryError::InvalidPredicate
    );
    require!(
        mkt.amm_pass_reserve == 0 && mkt.amm_fail_reserve == 0 && mkt.amm_liquidity_l == 0,
        BinaryError::PoolNotEmpty
    );
    let market_addr = *ctx.accounts.binary_market.address();
    let lp_mint = *ctx.accounts.lp_mint.address();
    let (ext_bump, lp_bump) = (ctx.bumps.ext, ctx.bumps.lp_mint);
    let ext = &mut ctx.accounts.ext;
    ext.market = market_addr;
    ext.lp_mint = lp_mint;
    write_ext_params(ext, &params);
    ext.world_kind = WORLD_KIND_NONE;
    ext.bump = ext_bump;
    ext.lp_mint_bump = lp_bump;
    ctx.accounts.binary_market.set_has_ext();
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateMarketExt {
    pub creator: Signer,

    #[account(
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,
}

/// Creator updates quoter, fee recipient, speed bump, order TTL, taker cap, protocol share.
pub fn handle_update_market_ext(ctx: &mut Context<UpdateMarketExt>, params: MarketExtParams) -> Result<()> {
    validate_ext_params(&params)?;
    require!(
        anchor_lang::address_eq(ctx.accounts.creator.address(), &ctx.accounts.binary_market.creator),
        BinaryError::Unauthorized
    );
    write_ext_params(&mut ctx.accounts.ext, &params);
    Ok(())
}

// ------------------------------------------------------------------ liquidity ----

#[derive(Accounts)]
pub struct LiquidityV2 {
    pub owner: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_pass: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_fail: InterfaceAccount<TokenAccount>,

    #[account(mut, address = ext.lp_mint)]
    pub lp_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub owner_lp: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

fn validate_lp_accounts(ctx: &Context<LiquidityV2>) -> Result<()> {
    let a = &ctx.accounts;
    require!(
        anchor_lang::address_eq(a.owner_pass.mint(), a.pass_mint.address())
            && anchor_lang::address_eq(a.owner_fail.mint(), a.fail_mint.address())
            && anchor_lang::address_eq(a.owner_lp.mint(), a.lp_mint.address()),
        BinaryError::WrongWinningMint
    );
    require!(
        !anchor_lang::address_eq(a.owner_pass.address(), a.amm_pass_vault.address())
            && !anchor_lang::address_eq(a.owner_fail.address(), a.amm_fail_vault.address()),
        BinaryError::AliasedAccounts
    );
    Ok(())
}

macro_rules! market_signer {
    ($mkt:expr, $id:ident, $bump:ident, $seeds:ident, $signer:ident) => {
        let $id = $mkt.market_id.to_le_bytes();
        let $bump = [$mkt.bump];
        let $seeds: [&[u8]; 3] = [b"binary_market", $id.as_ref(), &$bump];
        let $signer: [&[&[u8]]; 1] = [&$seeds];
    };
}

/// First LP deposit, in kind: `pairs` PASS and `pairs` FAIL from the provider (split them
/// first in the same transaction), reserves at the exact target price, `pairs` LP shares.
/// Starts the `L(t)` schedule at this slot's time.
pub fn handle_seed_amm_v2(
    ctx: &mut Context<LiquidityV2>,
    pairs: u64,
    initial_prob_pass_bps: u16,
) -> Result<()> {
    validate_lp_accounts(ctx)?;
    require!(
        (500..=9_500).contains(&initial_prob_pass_bps),
        BinaryError::InvalidPredicate
    );
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    require!(
        ctx.accounts.binary_market.amm_curve == AMM_CURVE_GAUSSIAN_PM_AMM,
        BinaryError::InvalidPredicate
    );
    require!(
        ctx.accounts.lp_mint.supply() == 0
            && ctx.accounts.binary_market.amm_liquidity_l == 0
            && ctx.accounts.binary_market.amm_pass_reserve == 0
            && ctx.accounts.binary_market.amm_fail_reserve == 0,
        BinaryError::PoolNotEmpty
    );
    let seed = gaussian_seed_reserves(pairs, initial_prob_pass_bps).map_err(map_math_err)?;
    ctx.accounts.binary_market.acquire_lock()?;

    let got_p = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_pass,
        &ctx.accounts.pass_mint,
        &mut ctx.accounts.amm_pass_vault,
        ctx.accounts.owner.to_cpi_handle(),
        pairs,
    )?;
    let got_f = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_fail,
        &ctx.accounts.fail_mint,
        &mut ctx.accounts.amm_fail_vault,
        ctx.accounts.owner.to_cpi_handle(),
        pairs,
    )?;
    require!(got_p == pairs && got_f == pairs, BinaryError::MathOverflow);

    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.lp_mint,
        &mut ctx.accounts.owner_lp,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        pairs,
    )?;

    let expiry = ctx.accounts.binary_market.expiry_ts;
    let span = if expiry > clock.unix_timestamp {
        (expiry - clock.unix_timestamp) as u64
    } else {
        1
    };
    let ext = &mut ctx.accounts.ext;
    ext.l0 = seed.liquidity_l;
    ext.decay_span_secs = span;
    let market_addr = *ctx.accounts.binary_market.address();
    let owner = *ctx.accounts.owner.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.amm_pass_reserve = seed.r_pass;
    mkt.amm_fail_reserve = seed.r_fail;
    mkt.amm_liquidity_l = seed.liquidity_l;
    mkt.release_lock();
    emit!(LiquidityEvent {
        binary_market: market_addr,
        owner,
        is_deposit: 1,
        shares: pairs,
        pass_amount: pairs,
        fail_amount: pairs,
        r_pass: seed.r_pass,
        r_fail: seed.r_fail,
        liquidity_l: seed.liquidity_l,
    });
    Ok(())
}

/// Pro-rata in-kind deposit at the current price (no oracle, no dilution).
pub fn handle_deposit_liquidity(
    ctx: &mut Context<LiquidityV2>,
    max_pass: u64,
    max_fail: u64,
    min_shares: u64,
) -> Result<()> {
    validate_lp_accounts(ctx)?;
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    ctx.accounts.binary_market.acquire_lock()?;
    sync_liquidity(&mut ctx.accounts.binary_market, &ctx.accounts.ext, clock.unix_timestamp)?;

    let supply = ctx.accounts.lp_mint.supply();
    let (vp, vf) = lp_inventory(
        ctx.accounts.amm_pass_vault.amount(),
        ctx.accounts.amm_fail_vault.amount(),
        &ctx.accounts.ext,
    )?;
    let (shares, dp, df) =
        lp_deposit_in_kind(vp, vf, supply, max_pass, max_fail).map_err(map_math_err)?;
    require!(shares >= min_shares, BinaryError::SlippageExceeded);

    let got_p = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_pass,
        &ctx.accounts.pass_mint,
        &mut ctx.accounts.amm_pass_vault,
        ctx.accounts.owner.to_cpi_handle(),
        dp,
    )?;
    let got_f = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_fail,
        &ctx.accounts.fail_mint,
        &mut ctx.accounts.amm_fail_vault,
        ctx.accounts.owner.to_cpi_handle(),
        df,
    )?;
    require!(got_p == dp && got_f == df, BinaryError::MathOverflow);

    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.lp_mint,
        &mut ctx.accounts.owner_lp,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        shares,
    )?;

    let ext = &mut ctx.accounts.ext;
    ext.l0 = grow_pro_rata(ext.l0, shares, supply).map_err(map_math_err)?;
    let market_addr = *ctx.accounts.binary_market.address();
    let owner = *ctx.accounts.owner.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.amm_pass_reserve = grow_pro_rata(mkt.amm_pass_reserve, shares, supply).map_err(map_math_err)?;
    mkt.amm_fail_reserve = grow_pro_rata(mkt.amm_fail_reserve, shares, supply).map_err(map_math_err)?;
    mkt.amm_liquidity_l = grow_pro_rata(mkt.amm_liquidity_l, shares, supply).map_err(map_math_err)?;
    let (rp, rf, l) = (mkt.amm_pass_reserve, mkt.amm_fail_reserve, mkt.amm_liquidity_l);
    mkt.release_lock();
    emit!(LiquidityEvent {
        binary_market: market_addr,
        owner,
        is_deposit: 1,
        shares,
        pass_amount: dp,
        fail_amount: df,
        r_pass: rp,
        r_fail: rf,
        liquidity_l: l,
    });
    Ok(())
}

/// Pro-rata in-kind withdrawal of LP-owned PASS and FAIL (active reserves plus released
/// inventory and LP fees). Never paused; after settlement the reserves are irrelevant and the
/// LP redeems the tokens with `redeem_settled` (or `merge_burn` / `merge_burn_world` pairs).
pub fn handle_withdraw_liquidity(
    ctx: &mut Context<LiquidityV2>,
    shares: u64,
    min_pass: u64,
    min_fail: u64,
) -> Result<()> {
    validate_lp_accounts(ctx)?;
    require!(
        anchor_lang::address_eq(ctx.accounts.owner_lp.owner(), ctx.accounts.owner.address()),
        BinaryError::UnauthorizedDecider
    );
    require!(ctx.accounts.binary_market.has_ext(), BinaryError::ExtRequired);
    let clock = Clock::get()?;
    ctx.accounts.binary_market.acquire_lock()?;
    let live = !ctx.accounts.binary_market.is_settled()
        && can_mint_at_slot(clock.slot, ctx.accounts.binary_market.mint_end_slot);
    if live {
        sync_liquidity(&mut ctx.accounts.binary_market, &ctx.accounts.ext, clock.unix_timestamp)?;
    }
    let supply = ctx.accounts.lp_mint.supply();
    let (vp, vf) = lp_inventory(
        ctx.accounts.amm_pass_vault.amount(),
        ctx.accounts.amm_fail_vault.amount(),
        &ctx.accounts.ext,
    )?;
    let (out_p, out_f) = lp_withdraw_in_kind(vp, vf, supply, shares).map_err(map_math_err)?;
    require!(out_p >= min_pass && out_f >= min_fail, BinaryError::SlippageExceeded);

    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_lp,
        &mut ctx.accounts.lp_mint,
        ctx.accounts.owner.to_cpi_handle(),
        shares,
    )?;
    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.amm_pass_vault,
        &ctx.accounts.pass_mint,
        &mut ctx.accounts.owner_pass,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        out_p,
    )?;
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.amm_fail_vault,
        &ctx.accounts.fail_mint,
        &mut ctx.accounts.owner_fail,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        out_f,
    )?;

    let ext = &mut ctx.accounts.ext;
    ext.l0 = shrink_pro_rata(ext.l0, shares, supply).map_err(map_math_err)?;
    let market_addr = *ctx.accounts.binary_market.address();
    let owner = *ctx.accounts.owner.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.amm_pass_reserve = shrink_pro_rata(mkt.amm_pass_reserve, shares, supply).map_err(map_math_err)?;
    mkt.amm_fail_reserve = shrink_pro_rata(mkt.amm_fail_reserve, shares, supply).map_err(map_math_err)?;
    mkt.amm_liquidity_l = shrink_pro_rata(mkt.amm_liquidity_l, shares, supply).map_err(map_math_err)?;
    if mkt.amm_liquidity_l == 0 {
        mkt.amm_pass_reserve = 0;
        mkt.amm_fail_reserve = 0;
    }
    let (rp, rf, l) = (mkt.amm_pass_reserve, mkt.amm_fail_reserve, mkt.amm_liquidity_l);
    mkt.release_lock();
    emit!(LiquidityEvent {
        binary_market: market_addr,
        owner,
        is_deposit: 0,
        shares,
        pass_amount: out_p,
        fail_amount: out_f,
        r_pass: rp,
        r_fail: rf,
        liquidity_l: l,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SyncLiquidity {
    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,
}

/// Permissionless crank: reserves to `L(t)` at constant price.
pub fn handle_sync_liquidity(ctx: &mut Context<SyncLiquidity>) -> Result<()> {
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    ctx.accounts.binary_market.acquire_lock()?;
    sync_liquidity(&mut ctx.accounts.binary_market, &ctx.accounts.ext, clock.unix_timestamp)?;
    ctx.accounts.binary_market.release_lock();
    Ok(())
}

#[derive(Accounts)]
pub struct SweepFees {
    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub recipient_pass: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub recipient_fail: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

/// Permissionless: pays the protocol fee buckets to `ext.fee_recipient`'s token accounts.
/// LP fees never leave the pool except through `withdraw_liquidity`.
pub fn handle_sweep_fees(ctx: &mut Context<SweepFees>) -> Result<()> {
    let recipient = ctx.accounts.ext.fee_recipient;
    require!(
        anchor_lang::address_eq(ctx.accounts.recipient_pass.owner(), &recipient)
            && anchor_lang::address_eq(ctx.accounts.recipient_fail.owner(), &recipient)
            && anchor_lang::address_eq(ctx.accounts.recipient_pass.mint(), ctx.accounts.pass_mint.address())
            && anchor_lang::address_eq(ctx.accounts.recipient_fail.mint(), ctx.accounts.fail_mint.address()),
        BinaryError::Unauthorized
    );
    ctx.accounts.binary_market.acquire_lock()?;
    let (fp, ff) = (ctx.accounts.ext.protocol_fee_pass, ctx.accounts.ext.protocol_fee_fail);
    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.amm_pass_vault,
        &ctx.accounts.pass_mint,
        &mut ctx.accounts.recipient_pass,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        fp,
    )?;
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.amm_fail_vault,
        &ctx.accounts.fail_mint,
        &mut ctx.accounts.recipient_fail,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        ff,
    )?;
    ctx.accounts.ext.protocol_fee_pass = 0;
    ctx.accounts.ext.protocol_fee_fail = 0;
    ctx.accounts.binary_market.release_lock();
    Ok(())
}

// ----------------------------------------------------------------------- swaps ----

#[derive(Accounts)]
pub struct SwapV2 {
    pub trader: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_in: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_out: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,

    /// The mirrored World `Market` for kinds 4 and 5 (`binary_market.oracle_account`);
    /// any account otherwise.
    pub world_market: UncheckedAccount,
}

/// Immediate `PASS <-> FAIL` swap. With the speed bump on, only the quoter may use it (its
/// re-centering trades must land before committed taker orders execute); the per-slot cap
/// applies to everyone except the quoter.
pub fn handle_swap_v2(
    ctx: &mut Context<SwapV2>,
    amount_in: u64,
    pass_in: bool,
    min_out: u64,
) -> Result<()> {
    require!(amount_in > 0, BinaryError::ZeroAmount);
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    world_trading_guard(&ctx.accounts.binary_market, ctx.accounts.world_market.account())?;
    {
        let a = &ctx.accounts;
        let (in_mint, out_mint) = if pass_in {
            (a.pass_mint.address(), a.fail_mint.address())
        } else {
            (a.fail_mint.address(), a.pass_mint.address())
        };
        require!(
            anchor_lang::address_eq(a.trader_in.mint(), in_mint)
                && anchor_lang::address_eq(a.trader_out.mint(), out_mint),
            BinaryError::WrongWinningMint
        );
    }
    let trader = *ctx.accounts.trader.address();
    let is_quoter = anchor_lang::address_eq(&trader, &ctx.accounts.ext.quoter);
    if !is_quoter {
        require!(ctx.accounts.ext.bump_slots == 0, BinaryError::SpeedBumpActive);
        apply_taker_cap(&mut ctx.accounts.ext, clock.slot, amount_in)?;
    }
    ctx.accounts.binary_market.acquire_lock()?;
    sync_liquidity(&mut ctx.accounts.binary_market, &ctx.accounts.ext, clock.unix_timestamp)?;
    let q = quote_swap(&ctx.accounts.binary_market, pass_in, amount_in)?;
    require!(q.amount_out >= min_out && q.amount_out > 0, BinaryError::SlippageExceeded);

    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    if pass_in {
        let got = transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.trader_in,
            &ctx.accounts.pass_mint,
            &mut ctx.accounts.amm_pass_vault,
            ctx.accounts.trader.to_cpi_handle(),
            amount_in,
        )?;
        require!(got == amount_in, BinaryError::MathOverflow);
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_fail_vault,
            &ctx.accounts.fail_mint,
            &mut ctx.accounts.trader_out,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            q.amount_out,
        )?;
    } else {
        let got = transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.trader_in,
            &ctx.accounts.fail_mint,
            &mut ctx.accounts.amm_fail_vault,
            ctx.accounts.trader.to_cpi_handle(),
            amount_in,
        )?;
        require!(got == amount_in, BinaryError::MathOverflow);
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_pass_vault,
            &ctx.accounts.pass_mint,
            &mut ctx.accounts.trader_out,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            q.amount_out,
        )?;
    }
    book_fee(&mut ctx.accounts.ext, pass_in, q.fee_tokens)?;
    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    apply_swap(mkt, pass_in, &q);
    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(amount_in);
    mkt.total_fees_quote = mkt.total_fees_quote.saturating_add(q.fee_tokens);
    let (rp, rf, l) = (mkt.amm_pass_reserve, mkt.amm_fail_reserve, mkt.amm_liquidity_l);
    mkt.release_lock();
    emit!(SwapV2Event {
        binary_market: market_addr,
        trader,
        pass_in: u8::from(pass_in),
        amount_in,
        amount_out: q.amount_out,
        fee_tokens: q.fee_tokens,
        r_pass: rp,
        r_fail: rf,
        liquidity_l: l,
        order_nonce: u64::MAX,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CommitSwap {
    #[account(mut)]
    pub taker: Signer,

    #[account(
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(
        init,
        payer = taker,
        seeds = [ORDER_SEED, binary_market.address().as_ref(), taker.address().as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub order: Account<PendingOrder>,

    pub in_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub vault_in: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub taker_in: InterfaceAccount<TokenAccount>,

    pub dest: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,

    /// See `SwapV2::world_market`.
    pub world_market: UncheckedAccount,
}

/// Speed bump, step 1 (slot `s`): the taker's input moves into the vault (pending, not LP
/// inventory) and the order may execute from slot `s + d` to `s + d + ttl` at whatever the
/// pool state is then. The quoter may cancel it at any time before execution.
pub fn handle_commit_swap(
    ctx: &mut Context<CommitSwap>,
    nonce: u64,
    amount_in: u64,
    pass_in: bool,
    min_out: u64,
) -> Result<()> {
    require!(amount_in > 0, BinaryError::ZeroAmount);
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    require!(ctx.accounts.ext.bump_slots > 0, BinaryError::InvalidPredicate);
    world_trading_guard(&ctx.accounts.binary_market, ctx.accounts.world_market.account())?;
    {
        let m = &ctx.accounts.binary_market;
        let a = &ctx.accounts;
        let (in_mint, out_mint, vault) = if pass_in {
            (&m.pass_mint, &m.fail_mint, &m.amm_pass_vault)
        } else {
            (&m.fail_mint, &m.pass_mint, &m.amm_fail_vault)
        };
        require!(
            anchor_lang::address_eq(a.in_mint.address(), in_mint)
                && anchor_lang::address_eq(a.vault_in.address(), vault)
                && anchor_lang::address_eq(a.taker_in.mint(), in_mint)
                && anchor_lang::address_eq(a.dest.mint(), out_mint),
            BinaryError::WrongWinningMint
        );
    }
    let taker = *ctx.accounts.taker.address();
    if !anchor_lang::address_eq(&taker, &ctx.accounts.ext.quoter) {
        apply_taker_cap(&mut ctx.accounts.ext, clock.slot, amount_in)?;
    }
    let got = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.taker_in,
        &ctx.accounts.in_mint,
        &mut ctx.accounts.vault_in,
        ctx.accounts.taker.to_cpi_handle(),
        amount_in,
    )?;
    require!(got == amount_in, BinaryError::MathOverflow);
    let ext = &mut ctx.accounts.ext;
    if pass_in {
        ext.pending_pass = ext.pending_pass.checked_add(amount_in).ok_or(BinaryError::MathOverflow)?;
    } else {
        ext.pending_fail = ext.pending_fail.checked_add(amount_in).ok_or(BinaryError::MathOverflow)?;
    }
    let exec_slot = clock.slot + ext.bump_slots as u64;
    let expire_slot = exec_slot + ext.order_ttl_slots as u64;
    let market_addr = *ctx.accounts.binary_market.address();
    let source = *ctx.accounts.taker_in.address();
    let dest = *ctx.accounts.dest.address();
    let bump = ctx.bumps.order;
    let o = &mut ctx.accounts.order;
    o.market = market_addr;
    o.taker = taker;
    o.source = source;
    o.dest = dest;
    o.nonce = nonce;
    o.amount_in = amount_in;
    o.min_out = min_out;
    o.commit_slot = clock.slot;
    o.exec_slot = exec_slot;
    o.expire_slot = expire_slot;
    o.pass_in = u8::from(pass_in);
    o.bump = bump;
    emit!(OrderEvent {
        binary_market: market_addr,
        taker,
        nonce,
        status: 0,
        amount_in,
        exec_slot,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleOrder {
    pub actor: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        mut,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(
        mut,
        close = taker,
        seeds = [ORDER_SEED, binary_market.address().as_ref(), order.taker.as_ref(), &order.nonce.to_le_bytes()],
        bump = order.bump
    )]
    pub order: Account<PendingOrder>,

    /// CHECK: receives the order account's rent.
    #[account(mut, address = order.taker)]
    pub taker: UncheckedAccount,

    #[account(address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = order.source)]
    pub source: InterfaceAccount<TokenAccount>,

    #[account(mut, address = order.dest)]
    pub dest: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,

    /// See `SwapV2::world_market`.
    pub world_market: UncheckedAccount,
}

fn refund_order(ctx: &mut Context<SettleOrder>) -> Result<()> {
    let amount = ctx.accounts.order.amount_in;
    let pass_in = ctx.accounts.order.pass_in != 0;
    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    if pass_in {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_pass_vault,
            &ctx.accounts.pass_mint,
            &mut ctx.accounts.source,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            amount,
        )?;
        ctx.accounts.ext.pending_pass -= amount;
    } else {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_fail_vault,
            &ctx.accounts.fail_mint,
            &mut ctx.accounts.source,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            amount,
        )?;
        ctx.accounts.ext.pending_fail -= amount;
    }
    emit!(OrderEvent {
        binary_market: *ctx.accounts.binary_market.address(),
        taker: ctx.accounts.order.taker,
        nonce: ctx.accounts.order.nonce,
        status: 2,
        amount_in: amount,
        exec_slot: ctx.accounts.order.exec_slot,
    });
    Ok(())
}

/// Speed bump, step 2: anyone executes in `[exec_slot, expire_slot]` against the pool state
/// of the execution slot (after any quoter re-centering). Below `min_out` the input is
/// refunded instead. The order account closes either way.
pub fn handle_execute_swap(ctx: &mut Context<SettleOrder>) -> Result<()> {
    let clock = Clock::get()?;
    require_live_v2(&ctx.accounts.binary_market, clock.slot)?;
    world_trading_guard(&ctx.accounts.binary_market, ctx.accounts.world_market.account())?;
    let (exec_slot, expire_slot) = (ctx.accounts.order.exec_slot, ctx.accounts.order.expire_slot);
    require!(
        clock.slot >= exec_slot && clock.slot <= expire_slot,
        BinaryError::OrderNotExecutable
    );
    let pass_in = ctx.accounts.order.pass_in != 0;
    let amount_in = ctx.accounts.order.amount_in;
    ctx.accounts.binary_market.acquire_lock()?;
    sync_liquidity(&mut ctx.accounts.binary_market, &ctx.accounts.ext, clock.unix_timestamp)?;
    let q = quote_swap(&ctx.accounts.binary_market, pass_in, amount_in)?;
    if q.amount_out < ctx.accounts.order.min_out || q.amount_out == 0 {
        refund_order(ctx)?;
        ctx.accounts.binary_market.release_lock();
        return Ok(());
    }
    market_signer!(ctx.accounts.binary_market, id, bump, seeds, signer);
    if pass_in {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_fail_vault,
            &ctx.accounts.fail_mint,
            &mut ctx.accounts.dest,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            q.amount_out,
        )?;
        ctx.accounts.ext.pending_pass -= amount_in;
    } else {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_pass_vault,
            &ctx.accounts.pass_mint,
            &mut ctx.accounts.dest,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer,
            q.amount_out,
        )?;
        ctx.accounts.ext.pending_fail -= amount_in;
    }
    book_fee(&mut ctx.accounts.ext, pass_in, q.fee_tokens)?;
    let market_addr = *ctx.accounts.binary_market.address();
    let (taker, nonce) = (ctx.accounts.order.taker, ctx.accounts.order.nonce);
    let mkt = &mut ctx.accounts.binary_market;
    apply_swap(mkt, pass_in, &q);
    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(amount_in);
    mkt.total_fees_quote = mkt.total_fees_quote.saturating_add(q.fee_tokens);
    let (rp, rf, l) = (mkt.amm_pass_reserve, mkt.amm_fail_reserve, mkt.amm_liquidity_l);
    mkt.release_lock();
    emit!(SwapV2Event {
        binary_market: market_addr,
        trader: taker,
        pass_in: u8::from(pass_in),
        amount_in,
        amount_out: q.amount_out,
        fee_tokens: q.fee_tokens,
        r_pass: rp,
        r_fail: rf,
        liquidity_l: l,
        order_nonce: nonce,
    });
    emit!(OrderEvent {
        binary_market: market_addr,
        taker,
        nonce,
        status: 1,
        amount_in,
        exec_slot,
    });
    Ok(())
}

/// Refund a pending order: the quoter at any time before execution; anyone after
/// `expire_slot`, after `mint_end_slot`, after settlement, or while the mirrored World market
/// is resolving. The taker alone cannot cancel inside the window (no free option).
pub fn handle_cancel_swap(ctx: &mut Context<SettleOrder>) -> Result<()> {
    let clock = Clock::get()?;
    let mkt = &ctx.accounts.binary_market;
    let by_quoter = anchor_lang::address_eq(ctx.accounts.actor.address(), &ctx.accounts.ext.quoter);
    let mirrors_world = mkt.predicate_kind == PREDICATE_WORLD_BACKED
        || mkt.predicate_kind == PREDICATE_WORLD_MARKET;
    if mirrors_world {
        // A wrong account must not unlock cancellation.
        require!(
            anchor_lang::address_eq(ctx.accounts.world_market.address(), &mkt.oracle_account),
            BinaryError::WorldAccountMismatch
        );
    }
    let world_halted =
        mirrors_world && require_world_open(ctx.accounts.world_market.account()).is_err();
    let open_for_all = clock.slot > ctx.accounts.order.expire_slot
        || mkt.is_settled()
        || !can_mint_at_slot(clock.slot, mkt.mint_end_slot)
        || world_halted;
    require!(by_quoter || open_for_all, BinaryError::OrderNotCancellable);
    ctx.accounts.binary_market.acquire_lock()?;
    refund_order(ctx)?;
    ctx.accounts.binary_market.release_lock();
    Ok(())
}
