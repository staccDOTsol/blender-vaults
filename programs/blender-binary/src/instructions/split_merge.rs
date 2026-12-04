use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{
    can_merge_undecided_at_slot, can_mint_at_slot, check_pm_amm_solvency,
    merge_collateral_released, split_collateral_required,
};

use crate::errors::{map_math_err, BinaryError};
use crate::events::{BinaryMergedEvent, BinarySplitEvent};
use crate::state::{BinaryMarket, PREDICATE_WORLD_BACKED};
use crate::token_util::{burn_direct, mint_to_signed, transfer_in_delta, transfer_out_signed};

#[derive(Accounts)]
pub struct SplitMergeAccounts {
    pub user: Signer,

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
    pub user_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub user_pass_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub user_fail_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

fn validate_user_accounts(ctx: &Context<SplitMergeAccounts>, require_outcome_owner: bool) -> Result<()> {
    // World-backed markets hold World YES/NO, not collateral: use the `*_world` instructions.
    require!(
        ctx.accounts.binary_market.predicate_kind != PREDICATE_WORLD_BACKED,
        BinaryError::WrongPredicateKind
    );
    let tp = ctx.accounts.token_program.address();
    require!(
        anchor_lang::address_eq(
            ctx.accounts.user_collateral_account.mint(),
            ctx.accounts.collateral_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.user_collateral_account.owner(),
            ctx.accounts.user.address()
        ) && ctx.accounts.user_collateral_account.account().owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.user_pass_account.mint(),
            ctx.accounts.pass_mint.address()
        ) && ctx.accounts.user_pass_account.account().owned_by(tp),
        BinaryError::WrongWinningMint
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.user_fail_account.mint(),
            ctx.accounts.fail_mint.address()
        ) && ctx.accounts.user_fail_account.account().owned_by(tp),
        BinaryError::WrongWinningMint
    );
    if require_outcome_owner {
        require!(
            anchor_lang::address_eq(
                ctx.accounts.user_pass_account.owner(),
                ctx.accounts.user.address()
            ) && anchor_lang::address_eq(
                ctx.accounts.user_fail_account.owner(),
                ctx.accounts.user.address()
            ),
            BinaryError::UnauthorizedDecider
        );
    }
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.user_pass_account.address(),
            ctx.accounts.user_fail_account.address()
        ) && !anchor_lang::address_eq(
            ctx.accounts.user_pass_account.address(),
            &ctx.accounts.binary_market.amm_pass_vault
        ) && !anchor_lang::address_eq(
            ctx.accounts.user_fail_account.address(),
            &ctx.accounts.binary_market.amm_fail_vault
        ),
        BinaryError::AliasedAccounts
    );
    Ok(())
}

/// Modernized SPL `binary-oracle-pair::Deposit` (`split_mint`).
/// Enforces strict `clock.slot < mint_end_slot` (closing `slot == mint_end_slot` frontrun race)
/// and Token-2022 TransferFee pre/post delta accounting.
pub fn handle_split_mint(ctx: &mut Context<SplitMergeAccounts>, pairs: u64) -> Result<()> {
    validate_user_accounts(ctx, false)?;
    require!(pairs > 0, BinaryError::ZeroAmount);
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
    let required_coll = split_collateral_required(pairs, unit_coll).map_err(map_math_err)?;

    let actual_in = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_collateral_account,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.collateral_escrow,
        ctx.accounts.user.to_cpi_handle(),
        required_coll,
    )?;

    // TransferFee-safe pairs: only mint complete sets backed 1:1 by actual received collateral.
    let actual_pairs = actual_in / unit_coll;
    require!(actual_pairs > 0, BinaryError::ZeroAmount);

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.pass_mint,
        &mut ctx.accounts.user_pass_account,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        actual_pairs,
    )?;
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.fail_mint,
        &mut ctx.accounts.user_fail_account,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        actual_pairs,
    )?;

    let new_circ = ctx
        .accounts
        .binary_market
        .circulation
        .checked_add(actual_pairs)
        .ok_or(BinaryError::MathOverflow)?;
    ctx.accounts.binary_market.circulation = new_circ;

    check_pm_amm_solvency(
        ctx.accounts.collateral_escrow.amount(),
        new_circ,
        new_circ,
        unit_coll,
    )
    .map_err(map_math_err)?;

    let market_addr = *ctx.accounts.binary_market.address();
    let user_addr = *ctx.accounts.user.address();
    ctx.accounts.binary_market.release_lock();

    emit!(BinarySplitEvent {
        binary_market: market_addr,
        user: user_addr,
        pairs_minted: actual_pairs,
        collateral_locked: actual_in,
        circulation: new_circ,
    });

    Ok(())
}

/// Modernized SPL `binary-oracle-pair::Withdraw(Undecided)` (`merge_burn`).
/// Strictly burns EXACT `pairs` PASS AND EXACT `pairs` FAIL (closing the upstream SPL
/// asymmetric `min(amt, pass, fail)` drain bug!).
pub fn handle_merge_burn(ctx: &mut Context<SplitMergeAccounts>, pairs: u64) -> Result<()> {
    validate_user_accounts(ctx, true)?;
    require!(pairs > 0, BinaryError::ZeroAmount);
    ctx.accounts.binary_market.acquire_lock()?;

    let clock = Clock::get()?;
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    require!(
        can_merge_undecided_at_slot(
            clock.slot,
            ctx.accounts.binary_market.mint_end_slot,
            ctx.accounts.binary_market.decide_end_slot,
        ),
        BinaryError::DecideWindowClosed
    );

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    let collateral_out = merge_collateral_released(
        pairs,
        ctx.accounts.user_pass_account.amount(),
        ctx.accounts.user_fail_account.amount(),
        unit_coll,
    )
    .map_err(map_math_err)?;

    let new_circ = ctx
        .accounts
        .binary_market
        .circulation
        .checked_sub(pairs)
        .ok_or(BinaryError::InsufficientPairBalance)?;

    // Strictly symmetric burn of BOTH PASS and FAIL signed directly by user.
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_pass_account,
        &mut ctx.accounts.pass_mint,
        ctx.accounts.user.to_cpi_handle(),
        pairs,
    )?;
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_fail_account,
        &mut ctx.accounts.fail_mint,
        ctx.accounts.user.to_cpi_handle(),
        pairs,
    )?;

    ctx.accounts.binary_market.circulation = new_circ;

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.collateral_escrow,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.user_collateral_account,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        collateral_out,
    )?;

    let market_addr = *ctx.accounts.binary_market.address();
    let user_addr = *ctx.accounts.user.address();
    ctx.accounts.binary_market.release_lock();

    emit!(BinaryMergedEvent {
        binary_market: market_addr,
        user: user_addr,
        pairs_burned: pairs,
        collateral_released: collateral_out,
        circulation: new_circ,
    });

    Ok(())
}
