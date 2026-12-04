use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{
    can_mint_at_slot, check_pm_amm_solvency, cpmm_buy_outcome, cpmm_sell_outcome,
    dynamic_pm_amm_liquidity, gaussian_pm_amm_buy_outcome, gaussian_pm_amm_sell_outcome,
    gaussian_seed_reserves, grow_pro_rata, mul_div_floor_u64, BPS,
};

use crate::errors::{map_math_err, BinaryError};
use crate::events::BinaryAmmSwapEvent;
use crate::state::{
    BinaryMarket, AMM_CURVE_CPMM, AMM_CURVE_GAUSSIAN_PM_AMM, AMM_CURVE_NONE,
    PREDICATE_WORLD_BACKED,
};
use crate::token_util::{
    burn_signed, mint_to_signed, transfer_in_delta, transfer_out_signed,
};

#[derive(Accounts)]
pub struct SeedBinaryAmm {
    pub provider: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(address = binary_market.collateral_mint)]
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.collateral_escrow)]
    pub collateral_escrow: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub provider_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

pub fn handle_seed_binary_amm(
    ctx: &mut Context<SeedBinaryAmm>,
    collateral_amount: u64,
    initial_prob_pass_bps: u16,
) -> Result<()> {
    let tp = ctx.accounts.token_program.address();
    require!(
        anchor_lang::address_eq(
            ctx.accounts.provider_collateral_account.mint(),
            ctx.accounts.collateral_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.provider_collateral_account.owner(),
            ctx.accounts.provider.address()
        ) && ctx
            .accounts
            .provider_collateral_account
            .account()
            .owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        (500..=9_500).contains(&initial_prob_pass_bps),
        BinaryError::InvalidPredicate
    );

    require!(
        !ctx.accounts.binary_market.has_ext(),
        BinaryError::ExtMarketUseV2
    );
    require!(
        ctx.accounts.binary_market.predicate_kind != PREDICATE_WORLD_BACKED,
        BinaryError::WrongPredicateKind
    );
    ctx.accounts.binary_market.acquire_lock()?;

    let clock = Clock::get()?;
    require!(
        ctx.accounts.binary_market.amm_curve != AMM_CURVE_NONE,
        BinaryError::AmmNotSeeded
    );
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    require!(
        can_mint_at_slot(clock.slot, ctx.accounts.binary_market.mint_end_slot),
        BinaryError::MintWindowClosed
    );

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    require!(collateral_amount >= unit_coll, BinaryError::ZeroAmount);

    let actual_in = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.provider_collateral_account,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.collateral_escrow,
        ctx.accounts.provider.to_cpi_handle(),
        collateral_amount,
    )?;

    let pairs = actual_in / unit_coll;
    require!(pairs >= 2, BinaryError::ZeroAmount);

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.pass_mint,
        &mut ctx.accounts.amm_pass_vault,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        pairs,
    )?;
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.fail_mint,
        &mut ctx.accounts.amm_fail_vault,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        pairs,
    )?;

    // Active reserves (always <= the vault balances just minted).
    // * Empty pool, Gaussian curve: exact-price seed `y - x = L * Phi^-1(p)` (design doc
    //   build item 2; the CPMM ratio used before opened a requested 0.62 at 0.651).
    // * Empty pool, CPMM: the CPMM ratio, which is exact for that curve.
    // * Non-empty pool: pro-rata top-up at the current price; `initial_prob_pass_bps` is
    //   ignored so a later provider cannot move the price by seeding.
    let (r_pass0, r_fail0, l_cur) = (
        ctx.accounts.binary_market.amm_pass_reserve,
        ctx.accounts.binary_market.amm_fail_reserve,
        ctx.accounts.binary_market.amm_liquidity_l,
    );
    let pool_empty = r_pass0 == 0 && r_fail0 == 0;
    let (add_pass, add_fail, add_l) = if pool_empty
        && ctx.accounts.binary_market.amm_curve == AMM_CURVE_GAUSSIAN_PM_AMM
    {
        let seed = gaussian_seed_reserves(pairs, initial_prob_pass_bps).map_err(map_math_err)?;
        (seed.r_pass, seed.r_fail, seed.liquidity_l)
    } else if pool_empty {
        if initial_prob_pass_bps == 5_000 {
            (pairs, pairs, pairs)
        } else if initial_prob_pass_bps > 5_000 {
            let p = initial_prob_pass_bps as u64;
            let q = BPS - p;
            let r_pass = mul_div_floor_u64(pairs, q, p)
                .map_err(map_math_err)?
                .max(1)
                .min(pairs);
            (r_pass, pairs, pairs)
        } else {
            let p = initial_prob_pass_bps as u64;
            let q = BPS - p;
            let r_fail = mul_div_floor_u64(pairs, p, q)
                .map_err(map_math_err)?
                .max(1)
                .min(pairs);
            (pairs, r_fail, pairs)
        }
    } else {
        // Scale (x, y, L) by g = pairs / max(x, y): both added legs stay <= `pairs`.
        let den = r_pass0.max(r_fail0);
        let new_pass = grow_pro_rata(r_pass0, pairs, den).map_err(map_math_err)?;
        let new_fail = grow_pro_rata(r_fail0, pairs, den).map_err(map_math_err)?;
        let new_l = grow_pro_rata(l_cur, pairs, den).map_err(map_math_err)?;
        (new_pass - r_pass0, new_fail - r_fail0, new_l - l_cur)
    };

    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = mkt
        .circulation
        .checked_add(pairs)
        .ok_or(BinaryError::MathOverflow)?;
    mkt.amm_pass_reserve = mkt
        .amm_pass_reserve
        .checked_add(add_pass)
        .ok_or(BinaryError::MathOverflow)?;
    mkt.amm_fail_reserve = mkt
        .amm_fail_reserve
        .checked_add(add_fail)
        .ok_or(BinaryError::MathOverflow)?;
    mkt.amm_liquidity_l = mkt
        .amm_liquidity_l
        .checked_add(add_l)
        .ok_or(BinaryError::MathOverflow)?;

    check_pm_amm_solvency(
        ctx.accounts.collateral_escrow.amount(),
        mkt.circulation,
        mkt.circulation,
        unit_coll,
    )
    .map_err(map_math_err)?;

    mkt.release_lock();
    Ok(())
}

#[derive(Accounts)]
pub struct BinaryAmmTradeAccounts {
    pub trader: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(address = binary_market.collateral_mint)]
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.collateral_escrow)]
    pub collateral_escrow: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.amm_pass_vault)]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.amm_fail_vault)]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub trader_outcome_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

fn validate_amm_trader_accounts(
    ctx: &Context<BinaryAmmTradeAccounts>,
    is_pass: bool,
    require_outcome_owner: bool,
) -> Result<()> {
    let tp = ctx.accounts.token_program.address();
    let expected_outcome_mint = if is_pass {
        ctx.accounts.pass_mint.address()
    } else {
        ctx.accounts.fail_mint.address()
    };

    require!(
        anchor_lang::address_eq(
            ctx.accounts.trader_collateral_account.mint(),
            ctx.accounts.collateral_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.trader_collateral_account.owner(),
            ctx.accounts.trader.address()
        ) && ctx
            .accounts
            .trader_collateral_account
            .account()
            .owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.trader_outcome_account.mint(),
            expected_outcome_mint
        ) && ctx
            .accounts
            .trader_outcome_account
            .account()
            .owned_by(tp),
        BinaryError::WrongWinningMint
    );
    if require_outcome_owner {
        require!(
            anchor_lang::address_eq(
                ctx.accounts.trader_outcome_account.owner(),
                ctx.accounts.trader.address()
            ),
            BinaryError::UnauthorizedDecider
        );
    }
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.trader_collateral_account.address(),
            ctx.accounts.collateral_escrow.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.trader_outcome_account.address(),
            ctx.accounts.amm_pass_vault.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.trader_outcome_account.address(),
            ctx.accounts.amm_fail_vault.address()
        ),
        BinaryError::AliasedAccounts
    );
    Ok(())
}

/// 1-tx atomic Split+Swap outcome purchase against CPMM (`amm_curve = 1`) or
/// Paradigm Gaussian `pm-AMM` with time-decaying dynamic `L(t)` (`amm_curve = 2`).
pub fn handle_buy_outcome_amm(
    ctx: &mut Context<BinaryAmmTradeAccounts>,
    collateral_in: u64,
    buy_pass: bool,
    min_outcome_out: u64,
) -> Result<()> {
    validate_amm_trader_accounts(ctx, buy_pass, false)?;
    require!(
        !ctx.accounts.binary_market.has_ext(),
        BinaryError::ExtMarketUseV2
    );
    ctx.accounts.binary_market.acquire_lock()?;

    let clock = Clock::get()?;
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    require!(
        can_mint_at_slot(clock.slot, ctx.accounts.binary_market.mint_end_slot),
        BinaryError::MintWindowClosed
    );

    let curve = ctx.accounts.binary_market.amm_curve;
    let r_pass = ctx.accounts.binary_market.amm_pass_reserve;
    let r_fail = ctx.accounts.binary_market.amm_fail_reserve;
    require!(
        curve != AMM_CURVE_NONE && r_pass > 0 && r_fail > 0,
        BinaryError::AmmNotSeeded
    );

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    require!(collateral_in >= unit_coll, BinaryError::ZeroAmount);

    let actual_in = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.trader_collateral_account,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.collateral_escrow,
        ctx.accounts.trader.to_cpi_handle(),
        collateral_in,
    )?;

    let (r_target, r_other) = if buy_pass {
        (r_pass, r_fail)
    } else {
        (r_fail, r_pass)
    };
    let fee_bps = ctx.accounts.binary_market.amm_fee_bps;

    let quote = match curve {
        AMM_CURVE_CPMM => {
            cpmm_buy_outcome(actual_in, unit_coll, r_target, r_other, fee_bps)
                .map_err(map_math_err)?
        }
        AMM_CURVE_GAUSSIAN_PM_AMM => {
            let l0 = ctx.accounts.binary_market.amm_liquidity_l;
            require!(l0 > 0, BinaryError::AmmNotSeeded);
            let rem_secs = if ctx.accounts.binary_market.expiry_ts > clock.unix_timestamp {
                (ctx.accounts.binary_market.expiry_ts - clock.unix_timestamp) as u64
            } else {
                1u64
            };
            let l_t = dynamic_pm_amm_liquidity(
                l0,
                rem_secs,
                ctx.accounts.binary_market.initial_expiry_span_secs,
                (l0 / 10).max(1),
            )
            .map_err(map_math_err)?;
            gaussian_pm_amm_buy_outcome(actual_in, unit_coll, r_target, r_other, l_t, fee_bps)
                .map_err(map_math_err)?
        }
        _ => return Err(BinaryError::AmmNotSeeded.into()),
    };

    require!(
        quote.total_outcome_out >= min_outcome_out,
        BinaryError::SlippageExceeded
    );

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    // Atomic Split+Swap:
    // 1. Mint `pairs_minted` target directly to trader
    // 2. Mint `pairs_minted` opposite side into AMM opposite vault
    // 3. Transfer `swap_out` target from AMM target vault to trader
    if buy_pass {
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.pass_mint,
            &mut ctx.accounts.trader_outcome_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_minted,
        )?;
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.fail_mint,
            &mut ctx.accounts.amm_fail_vault,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_minted,
        )?;
        if quote.swap_out > 0 {
            transfer_out_signed(
                &ctx.accounts.token_program,
                &mut ctx.accounts.amm_pass_vault,
                &ctx.accounts.pass_mint,
                &mut ctx.accounts.trader_outcome_account,
                ctx.accounts.binary_market.to_cpi_handle(),
                &signer_seeds,
                quote.swap_out,
            )?;
        }
    } else {
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.fail_mint,
            &mut ctx.accounts.trader_outcome_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_minted,
        )?;
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.pass_mint,
            &mut ctx.accounts.amm_pass_vault,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_minted,
        )?;
        if quote.swap_out > 0 {
            transfer_out_signed(
                &ctx.accounts.token_program,
                &mut ctx.accounts.amm_fail_vault,
                &ctx.accounts.fail_mint,
                &mut ctx.accounts.trader_outcome_account,
                ctx.accounts.binary_market.to_cpi_handle(),
                &signer_seeds,
                quote.swap_out,
            )?;
        }
    }

    let (new_pass_res, new_fail_res) = if buy_pass {
        (quote.new_r_target, quote.new_r_other)
    } else {
        (quote.new_r_other, quote.new_r_target)
    };
    let fee_quote = (quote.fee_tokens as u128)
        .saturating_mul(unit_coll as u128)
        .min(u64::MAX as u128) as u64;

    let market_addr = *ctx.accounts.binary_market.address();
    let trader_addr = *ctx.accounts.trader.address();
    let new_circ = ctx
        .accounts
        .binary_market
        .circulation
        .checked_add(quote.pairs_minted)
        .ok_or(BinaryError::MathOverflow)?;

    check_pm_amm_solvency(
        ctx.accounts.collateral_escrow.amount(),
        new_circ,
        new_circ,
        unit_coll,
    )
    .map_err(map_math_err)?;

    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = new_circ;
    mkt.amm_pass_reserve = new_pass_res;
    mkt.amm_fail_reserve = new_fail_res;
    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(actual_in);
    mkt.total_fees_quote = mkt.total_fees_quote.saturating_add(fee_quote);
    mkt.release_lock();

    emit!(BinaryAmmSwapEvent {
        binary_market: market_addr,
        trader: trader_addr,
        is_buy: 1,
        is_pass: u8::from(buy_pass),
        amount_in: actual_in,
        amount_out: quote.total_outcome_out,
        amm_pass_reserve: new_pass_res,
        amm_fail_reserve: new_fail_res,
    });

    Ok(())
}

/// 1-tx atomic outcome sell against CPMM or Paradigm Gaussian `pm-AMM` (merges complete pairs
/// internally and releases collateral >= `min_collateral_out`).
pub fn handle_sell_outcome_amm(
    ctx: &mut Context<BinaryAmmTradeAccounts>,
    outcome_in: u64,
    sell_pass: bool,
    min_collateral_out: u64,
) -> Result<()> {
    validate_amm_trader_accounts(ctx, sell_pass, true)?;
    require!(outcome_in > 0, BinaryError::ZeroAmount);
    require!(
        !ctx.accounts.binary_market.has_ext(),
        BinaryError::ExtMarketUseV2
    );
    ctx.accounts.binary_market.acquire_lock()?;

    let clock = Clock::get()?;
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    require!(
        can_mint_at_slot(clock.slot, ctx.accounts.binary_market.mint_end_slot),
        BinaryError::MintWindowClosed
    );

    let curve = ctx.accounts.binary_market.amm_curve;
    let r_pass = ctx.accounts.binary_market.amm_pass_reserve;
    let r_fail = ctx.accounts.binary_market.amm_fail_reserve;
    require!(
        curve != AMM_CURVE_NONE && r_pass > 0 && r_fail > 0,
        BinaryError::AmmNotSeeded
    );

    let actual_in = if sell_pass {
        transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.trader_outcome_account,
            &ctx.accounts.pass_mint,
            &mut ctx.accounts.amm_pass_vault,
            ctx.accounts.trader.to_cpi_handle(),
            outcome_in,
        )?
    } else {
        transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.trader_outcome_account,
            &ctx.accounts.fail_mint,
            &mut ctx.accounts.amm_fail_vault,
            ctx.accounts.trader.to_cpi_handle(),
            outcome_in,
        )?
    };
    require!(actual_in > 0, BinaryError::ZeroAmount);

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    let fee_bps = ctx.accounts.binary_market.amm_fee_bps;
    let (r_in, r_other) = if sell_pass {
        (r_pass, r_fail)
    } else {
        (r_fail, r_pass)
    };

    let quote = match curve {
        AMM_CURVE_CPMM => {
            cpmm_sell_outcome(actual_in, unit_coll, r_in, r_other, fee_bps)
                .map_err(map_math_err)?
        }
        AMM_CURVE_GAUSSIAN_PM_AMM => {
            let l0 = ctx.accounts.binary_market.amm_liquidity_l;
            require!(l0 > 0, BinaryError::AmmNotSeeded);
            let rem_secs = if ctx.accounts.binary_market.expiry_ts > clock.unix_timestamp {
                (ctx.accounts.binary_market.expiry_ts - clock.unix_timestamp) as u64
            } else {
                1u64
            };
            let l_t = dynamic_pm_amm_liquidity(
                l0,
                rem_secs,
                ctx.accounts.binary_market.initial_expiry_span_secs,
                (l0 / 10).max(1),
            )
            .map_err(map_math_err)?;
            gaussian_pm_amm_sell_outcome(actual_in, unit_coll, r_in, r_other, l_t, fee_bps)
                .map_err(map_math_err)?
        }
        _ => return Err(BinaryError::AmmNotSeeded.into()),
    };

    require!(
        quote.collateral_out >= min_collateral_out,
        BinaryError::SlippageExceeded
    );

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    if quote.pairs_merged > 0 {
        burn_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_pass_vault,
            &mut ctx.accounts.pass_mint,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_merged,
        )?;
        burn_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.amm_fail_vault,
            &mut ctx.accounts.fail_mint,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.pairs_merged,
        )?;
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.collateral_escrow,
            &ctx.accounts.collateral_mint,
            &mut ctx.accounts.trader_collateral_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            quote.collateral_out,
        )?;
    }

    ctx.accounts.collateral_escrow.revalidate_after_cpi()?;
    let new_circ = ctx
        .accounts
        .binary_market
        .circulation
        .checked_sub(quote.pairs_merged)
        .ok_or(BinaryError::MathOverflow)?;
    check_pm_amm_solvency(
        ctx.accounts.collateral_escrow.amount(),
        new_circ,
        new_circ,
        unit_coll,
    )
    .map_err(map_math_err)?;

    let (new_pass_res, new_fail_res) = if sell_pass {
        (quote.new_r_in, quote.new_r_other)
    } else {
        (quote.new_r_other, quote.new_r_in)
    };
    let fee_quote = (quote.fee_tokens as u128)
        .saturating_mul(unit_coll as u128)
        .min(u64::MAX as u128) as u64;

    let market_addr = *ctx.accounts.binary_market.address();
    let trader_addr = *ctx.accounts.trader.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = new_circ;
    mkt.amm_pass_reserve = new_pass_res;
    mkt.amm_fail_reserve = new_fail_res;
    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(quote.collateral_out);
    mkt.total_fees_quote = mkt.total_fees_quote.saturating_add(fee_quote);
    mkt.release_lock();

    emit!(BinaryAmmSwapEvent {
        binary_market: market_addr,
        trader: trader_addr,
        is_buy: 0,
        is_pass: u8::from(sell_pass),
        amount_in: actual_in,
        amount_out: quote.collateral_out,
        amm_pass_reserve: new_pass_res,
        amm_fail_reserve: new_fail_res,
    });

    Ok(())
}
