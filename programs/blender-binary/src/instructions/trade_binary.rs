use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{binary_option_net_4quad, can_mint_at_slot, check_pm_amm_solvency};

use crate::errors::{map_math_err, BinaryError};
use crate::events::BinaryTradedEvent;
use crate::state::{BinaryMarket, PREDICATE_WORLD_BACKED};
use crate::token_util::{burn_direct, mint_to_signed, transfer_in_delta, transfer_out_signed};

#[derive(Accounts)]
pub struct TradeBinary {
    pub buyer: Signer,
    pub seller: Signer,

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

    #[account(mut)]
    pub buyer_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub seller_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub buyer_pass_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub buyer_fail_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub seller_pass_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub seller_fail_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

/// Modernized SPL `binary-option::Trade` (`trade_binary`).
/// Fixes Case 2 unsigned underflow when `n_b < n && n_s < n && n < n_b + n_s`, uses checked `u128`
/// collateral arithmetic, and burns directly under `buyer`/`seller` signatures (ZERO `spl_approve`
/// delegate lock — 100% secondary-transfer composable!).
pub fn handle_trade_binary(
    ctx: &mut Context<TradeBinary>,
    size: u64,
    buy_price: u64,
    sell_price: u64,
) -> Result<()> {
    require!(
        ctx.accounts.binary_market.predicate_kind != PREDICATE_WORLD_BACKED,
        BinaryError::WrongPredicateKind
    );
    require!(
        !anchor_lang::address_eq(ctx.accounts.buyer.address(), ctx.accounts.seller.address()),
        BinaryError::SelfTradeForbidden
    );
    require!(
        size > 0 && buy_price > 0 && sell_price > 0,
        BinaryError::ZeroAmount
    );

    let tp = ctx.accounts.token_program.address();
    let coll_mint = ctx.accounts.collateral_mint.address();
    let pass_mint = ctx.accounts.pass_mint.address();
    let fail_mint = ctx.accounts.fail_mint.address();
    let buyer_addr = *ctx.accounts.buyer.address();
    let seller_addr = *ctx.accounts.seller.address();

    require!(
        anchor_lang::address_eq(ctx.accounts.buyer_collateral_account.mint(), coll_mint)
            && anchor_lang::address_eq(ctx.accounts.buyer_collateral_account.owner(), &buyer_addr)
            && ctx.accounts.buyer_collateral_account.account().owned_by(tp)
            && anchor_lang::address_eq(ctx.accounts.seller_collateral_account.mint(), coll_mint)
            && anchor_lang::address_eq(
                ctx.accounts.seller_collateral_account.owner(),
                &seller_addr
            )
            && ctx
                .accounts
                .seller_collateral_account
                .account()
                .owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.buyer_pass_account.mint(), pass_mint)
            && anchor_lang::address_eq(ctx.accounts.buyer_pass_account.owner(), &buyer_addr)
            && ctx.accounts.buyer_pass_account.account().owned_by(tp)
            && anchor_lang::address_eq(ctx.accounts.buyer_fail_account.mint(), fail_mint)
            && anchor_lang::address_eq(ctx.accounts.buyer_fail_account.owner(), &buyer_addr)
            && ctx.accounts.buyer_fail_account.account().owned_by(tp)
            && anchor_lang::address_eq(ctx.accounts.seller_pass_account.mint(), pass_mint)
            && anchor_lang::address_eq(ctx.accounts.seller_pass_account.owner(), &seller_addr)
            && ctx.accounts.seller_pass_account.account().owned_by(tp)
            && anchor_lang::address_eq(ctx.accounts.seller_fail_account.mint(), fail_mint)
            && anchor_lang::address_eq(ctx.accounts.seller_fail_account.owner(), &seller_addr)
            && ctx.accounts.seller_fail_account.account().owned_by(tp),
        BinaryError::WrongWinningMint
    );

    // Anti-aliasing checks across collateral & outcome token accounts.
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.buyer_collateral_account.address(),
            ctx.accounts.seller_collateral_account.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.buyer_collateral_account.address(),
            ctx.accounts.collateral_escrow.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.seller_collateral_account.address(),
            ctx.accounts.collateral_escrow.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.buyer_pass_account.address(),
            ctx.accounts.seller_pass_account.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.buyer_fail_account.address(),
            ctx.accounts.seller_fail_account.address()
        ),
        BinaryError::AliasedAccounts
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

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    require!(
        buy_price.checked_add(sell_price) == Some(unit_coll),
        BinaryError::InvalidPriceSum
    );

    let n_b = ctx.accounts.buyer_fail_account.amount();
    let n_s = ctx.accounts.seller_pass_account.amount();
    let plan = binary_option_net_4quad(
        ctx.accounts.binary_market.circulation,
        n_b,
        n_s,
        size,
        buy_price,
        sell_price,
        unit_coll,
    )
    .map_err(map_math_err)?;

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    // 1. Direct holder-signed burns (no delegate hack!).
    if plan.burn_buyer_short > 0 {
        burn_direct(
            &ctx.accounts.token_program,
            &mut ctx.accounts.buyer_fail_account,
            &mut ctx.accounts.fail_mint,
            ctx.accounts.buyer.to_cpi_handle(),
            plan.burn_buyer_short,
        )?;
    }
    if plan.burn_seller_long > 0 {
        burn_direct(
            &ctx.accounts.token_program,
            &mut ctx.accounts.seller_pass_account,
            &mut ctx.accounts.pass_mint,
            ctx.accounts.seller.to_cpi_handle(),
            plan.burn_seller_long,
        )?;
    }

    // 2. Inbound collateral transfers (TransferFee-checked for exact escrow solvency).
    if plan.buyer_to_escrow > 0 {
        let got = transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.buyer_collateral_account,
            &ctx.accounts.collateral_mint,
            &mut ctx.accounts.collateral_escrow,
            ctx.accounts.buyer.to_cpi_handle(),
            plan.buyer_to_escrow,
        )?;
        require!(got >= plan.buyer_to_escrow, BinaryError::MathOverflow);
    }
    if plan.seller_to_escrow > 0 {
        let got = transfer_in_delta(
            &ctx.accounts.token_program,
            &mut ctx.accounts.seller_collateral_account,
            &ctx.accounts.collateral_mint,
            &mut ctx.accounts.collateral_escrow,
            ctx.accounts.seller.to_cpi_handle(),
            plan.seller_to_escrow,
        )?;
        require!(got >= plan.seller_to_escrow, BinaryError::MathOverflow);
    }

    // 3. Mint newly opened LONG/SHORT positions signed by `BinaryMarket` PDA.
    if plan.mint_buyer_long > 0 {
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.pass_mint,
            &mut ctx.accounts.buyer_pass_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            plan.mint_buyer_long,
        )?;
    }
    if plan.mint_seller_short > 0 {
        mint_to_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.fail_mint,
            &mut ctx.accounts.seller_fail_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            plan.mint_seller_short,
        )?;
    }

    // 4. Outbound escrow settlements signed by `BinaryMarket` PDA.
    if plan.escrow_to_buyer > 0 {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.collateral_escrow,
            &ctx.accounts.collateral_mint,
            &mut ctx.accounts.buyer_collateral_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            plan.escrow_to_buyer,
        )?;
    }
    if plan.escrow_to_seller > 0 {
        transfer_out_signed(
            &ctx.accounts.token_program,
            &mut ctx.accounts.collateral_escrow,
            &ctx.accounts.collateral_mint,
            &mut ctx.accounts.seller_collateral_account,
            ctx.accounts.binary_market.to_cpi_handle(),
            &signer_seeds,
            plan.escrow_to_seller,
        )?;
    }

    ctx.accounts.collateral_escrow.revalidate_after_cpi()?;
    check_pm_amm_solvency(
        ctx.accounts.collateral_escrow.amount(),
        plan.new_circulation,
        plan.new_circulation,
        unit_coll,
    )
    .map_err(map_math_err)?;

    let trade_vol = (size as u128)
        .checked_mul(unit_coll as u128)
        .and_then(|v| u64::try_from(v).ok())
        .ok_or(BinaryError::MathOverflow)?;

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = plan.new_circulation;
    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(trade_vol);
    mkt.release_lock();

    emit!(BinaryTradedEvent {
        binary_market: market_addr,
        buyer: buyer_addr,
        seller: seller_addr,
        size,
        buy_price,
        sell_price,
        new_circulation: plan.new_circulation,
    });

    Ok(())
}
