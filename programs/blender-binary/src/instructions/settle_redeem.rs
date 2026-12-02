use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::can_decide_at_slot;

use crate::errors::BinaryError;
use crate::events::{BinaryRedeemedEvent, BinarySettledEvent};
use crate::oracle::evaluate_oracle_predicate;
use crate::state::{
    BinaryMarket, DECISION_FAIL, DECISION_PASS, PREDICATE_AUTHORITY_DECIDER,
};
use crate::token_util::{burn_direct, transfer_out_signed};

#[derive(Accounts)]
pub struct SettleFromOracle {
    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    pub oracle_account: UncheckedAccount,
}

/// Permissionless deterministic oracle settlement (`FundingRegime`, `PriceRangeBound`, `PriceAbove`).
/// Strictly disjoint from mint window (`mint_end_slot <= clock.slot <= decide_end_slot`)
/// and requires `clock.unix_timestamp >= expiry_ts`.
pub fn handle_settle_from_oracle(ctx: &mut Context<SettleFromOracle>) -> Result<()> {
    ctx.accounts.binary_market.acquire_lock()?;

    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    require!(
        ctx.accounts.binary_market.predicate_kind < PREDICATE_AUTHORITY_DECIDER,
        BinaryError::InvalidPredicate
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.oracle_account.address(),
            &ctx.accounts.binary_market.oracle_account
        ),
        BinaryError::OracleNotReady
    );

    let clock = Clock::get()?;
    require!(
        can_decide_at_slot(
            clock.slot,
            ctx.accounts.binary_market.mint_end_slot,
            ctx.accounts.binary_market.decide_end_slot,
        ),
        BinaryError::DecideWindowClosed
    );
    require!(
        clock.unix_timestamp >= ctx.accounts.binary_market.expiry_ts,
        BinaryError::OracleNotReady
    );

    let pass = evaluate_oracle_predicate(
        &ctx.accounts.binary_market,
        ctx.accounts.oracle_account.account(),
    )?;
    let decision = if pass { DECISION_PASS } else { DECISION_FAIL };

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.decision = decision;
    mkt.settled = 1;
    mkt.release_lock();

    emit!(BinarySettledEvent {
        binary_market: market_addr,
        decision,
        slot: clock.slot,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct DecideAuthority {
    pub decider: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,
}

/// Authority settlement for `predicate_kind == 3` inside `[mint_end_slot, decide_end_slot]`.
pub fn handle_decide_authority(ctx: &mut Context<DecideAuthority>, pass: bool) -> Result<()> {
    ctx.accounts.binary_market.acquire_lock()?;

    require!(
        ctx.accounts.binary_market.predicate_kind == PREDICATE_AUTHORITY_DECIDER,
        BinaryError::InvalidPredicate
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.decider.address(),
            &ctx.accounts.binary_market.decider
        ),
        BinaryError::UnauthorizedDecider
    );
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );

    let clock = Clock::get()?;
    require!(
        can_decide_at_slot(
            clock.slot,
            ctx.accounts.binary_market.mint_end_slot,
            ctx.accounts.binary_market.decide_end_slot,
        ),
        BinaryError::DecideWindowClosed
    );

    let decision = if pass { DECISION_PASS } else { DECISION_FAIL };
    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.decision = decision;
    mkt.settled = 1;
    mkt.release_lock();

    emit!(BinarySettledEvent {
        binary_market: market_addr,
        decision,
        slot: clock.slot,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct RedeemSettled {
    pub holder: Signer,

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

    #[account(mut)]
    pub winning_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub holder_winning_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub holder_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

/// Holder-signed (or Vault-PDA CPI-signed) redemption of winning outcome tokens.
/// Requires ZERO `spl_approve` delegation — 100% composable after secondary transfers or DEX swaps!
pub fn handle_redeem_settled(ctx: &mut Context<RedeemSettled>, amount: u64) -> Result<()> {
    require!(amount > 0, BinaryError::ZeroAmount);
    ctx.accounts.binary_market.acquire_lock()?;

    let decision = ctx.accounts.binary_market.decision;
    require!(
        ctx.accounts.binary_market.settled != 0
            && (decision == DECISION_PASS || decision == DECISION_FAIL),
        BinaryError::NotSettled
    );

    let expected_winning_mint = if decision == DECISION_PASS {
        ctx.accounts.binary_market.pass_mint
    } else {
        ctx.accounts.binary_market.fail_mint
    };
    require!(
        anchor_lang::address_eq(ctx.accounts.winning_mint.address(), &expected_winning_mint),
        BinaryError::WrongWinningMint
    );

    let tp = ctx.accounts.token_program.address();
    let holder_addr = *ctx.accounts.holder.address();
    require!(
        anchor_lang::address_eq(
            ctx.accounts.holder_winning_account.mint(),
            &expected_winning_mint
        ) && anchor_lang::address_eq(ctx.accounts.holder_winning_account.owner(), &holder_addr)
            && ctx.accounts.holder_winning_account.account().owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.mint(),
            ctx.accounts.collateral_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.owner(),
            &holder_addr
        ) && ctx
            .accounts
            .holder_collateral_account
            .account()
            .owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.address(),
            ctx.accounts.collateral_escrow.address()
        ),
        BinaryError::AliasedAccounts
    );
    require!(
        ctx.accounts.holder_winning_account.amount() >= amount,
        BinaryError::InsufficientPairBalance
    );

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    let payout_u128 = (amount as u128)
        .checked_mul(unit_coll as u128)
        .ok_or(BinaryError::MathOverflow)?;
    let payout = u64::try_from(payout_u128).map_err(|_| BinaryError::MathOverflow)?;
    require!(
        ctx.accounts.collateral_escrow.amount() >= payout,
        BinaryError::MathOverflow
    );

    let new_circ = ctx
        .accounts
        .binary_market
        .circulation
        .checked_sub(amount)
        .ok_or(BinaryError::MathOverflow)?;

    // Burn directly signed by holder / Vault PDA.
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.holder_winning_account,
        &mut ctx.accounts.winning_mint,
        ctx.accounts.holder.to_cpi_handle(),
        amount,
    )?;

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.collateral_escrow,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.holder_collateral_account,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        payout,
    )?;

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = new_circ;
    mkt.release_lock();

    emit!(BinaryRedeemedEvent {
        binary_market: market_addr,
        holder: holder_addr,
        amount_burned: amount,
        payout_collateral: payout,
        remaining_circulation: new_circ,
    });

    Ok(())
}
