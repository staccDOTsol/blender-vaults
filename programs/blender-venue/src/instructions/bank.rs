use anchor_lang::prelude::*;
use anchor_spl::token;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::{
    base_to_quote_notional_ceil, mul_div_ceil_u128, mul_div_floor_u128, BPS_U128, Q64_ONE,
};

use crate::errors::{map_math_err, VenueError};
use crate::events::BankUpdatedEvent;
use crate::state::{
    BankPosition, VenueBank, VenueMarket, BANK_ACTION_BORROW, BANK_ACTION_DEPOSIT,
    BANK_ACTION_REPAY, BANK_ACTION_WITHDRAW,
};
use crate::token_util::{transfer_in_delta, transfer_out_signed};

/// Permissionlessly initializes a lending bank for ANY SPL Token or Token-2022 mint (zero whitelist).
#[derive(Accounts)]
pub struct InitBank {
    #[account(mut)]
    pub payer: Signer,

    #[account(
        init,
        payer = payer,
        seeds = [b"venue_bank", mint.address().as_ref()],
        bump
    )]
    pub venue_bank: Account<VenueBank>,

    pub mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = payer,
        token::mint = mint,
        token::authority = venue_bank,
        token::token_program = token_program,
        seeds = [b"venue_bank_vault", venue_bank.address().as_ref()],
        bump
    )]
    pub bank_vault: InterfaceAccount<TokenAccount>,

    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

pub fn handle_init_bank(
    ctx: &mut Context<InitBank>,
    base_rate_bps: u16,
    slope_rate_bps: u16,
    max_utilization_bps: u16,
    collateral_weight_bps: u16,
) -> Result<()> {
    require!(
        ctx.accounts
            .mint
            .account()
            .owned_by(ctx.accounts.token_program.address()),
        VenueError::InvalidBankConfig
    );
    require!(
        max_utilization_bps > 0
            && max_utilization_bps <= 10_000
            && collateral_weight_bps <= 9_500
            && base_rate_bps <= 5_000
            && slope_rate_bps <= 20_000,
        VenueError::InvalidBankConfig
    );

    let now_ts = Clock::get()?.unix_timestamp;
    let creator_addr = *ctx.accounts.payer.address();
    let mint_addr = *ctx.accounts.mint.address();
    let vault_addr = *ctx.accounts.bank_vault.address();
    let tp_addr = *ctx.accounts.token_program.address();
    let decimals = ctx.accounts.mint.decimals();
    let bank_bump = ctx.bumps.venue_bank;
    let vault_bump = ctx.bumps.bank_vault;

    let bank = &mut ctx.accounts.venue_bank;
    bank.creator = creator_addr;
    bank.mint = mint_addr;
    bank.vault = vault_addr;
    bank.token_program = tp_addr;
    bank.total_deposits = 0;
    bank.total_borrows = 0;
    bank.last_accrual_ts = now_ts;
    bank.set_deposit_index_q64(Q64_ONE);
    bank.set_borrow_index_q64(Q64_ONE);
    bank.base_rate_bps = base_rate_bps;
    bank.slope_rate_bps = slope_rate_bps;
    bank.max_utilization_bps = max_utilization_bps;
    bank.collateral_weight_bps = collateral_weight_bps;
    bank.decimals = decimals;
    bank.bump = bank_bump;
    bank.vault_bump = vault_bump;
    bank._pad = [0u8; 5];

    Ok(())
}

/// Permissionlessly initializes a per-owner `BankPosition` PDA (supports EOA or Vault PDA via CPI).
#[derive(Accounts)]
pub struct InitBankPosition {
    #[account(mut)]
    pub payer: Signer,

    pub owner: Signer,

    #[account(
        seeds = [b"venue_bank", venue_bank.mint.as_ref()],
        bump = venue_bank.bump
    )]
    pub venue_bank: Account<VenueBank>,

    #[account(
        init,
        payer = payer,
        seeds = [b"bank_pos", venue_bank.address().as_ref(), owner.address().as_ref()],
        bump
    )]
    pub bank_position: Account<BankPosition>,

    pub system_program: Program<System>,
}

pub fn handle_init_bank_position(ctx: &mut Context<InitBankPosition>) -> Result<()> {
    let now_ts = Clock::get()?.unix_timestamp;
    let bank_addr = *ctx.accounts.venue_bank.address();
    let owner_addr = *ctx.accounts.owner.address();
    let d_idx = ctx.accounts.venue_bank.deposit_index_q64();
    let b_idx = ctx.accounts.venue_bank.borrow_index_q64();
    let pos_bump = ctx.bumps.bank_position;

    let pos = &mut ctx.accounts.bank_position;
    pos.venue_bank = bank_addr;
    pos.owner = owner_addr;
    pos.deposit_shares = 0;
    pos.borrow_shares = 0;
    pos.set_last_deposit_index_q64(d_idx);
    pos.set_last_borrow_index_q64(b_idx);
    pos.last_update_ts = now_ts;
    pos.bump = pos_bump;
    pos._pad = [0u8; 7];
    Ok(())
}

#[derive(Accounts)]
pub struct BankActionAccounts {
    pub owner: Signer,

    #[account(
        mut,
        seeds = [b"venue_bank", venue_bank.mint.as_ref()],
        bump = venue_bank.bump
    )]
    pub venue_bank: Account<VenueBank>,

    #[account(
        mut,
        seeds = [b"bank_pos", venue_bank.address().as_ref(), owner.address().as_ref()],
        bump = bank_position.bump
    )]
    pub bank_position: Account<BankPosition>,

    #[account(mut, address = venue_bank.vault)]
    pub bank_vault: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub owner_token_account: InterfaceAccount<TokenAccount>,

    #[account(address = venue_bank.mint)]
    pub mint: InterfaceAccount<Mint>,

    #[account(address = venue_bank.token_program)]
    pub token_program: Interface<TokenInterface>,
}

fn validate_owner_token_acc(ctx: &Context<BankActionAccounts>) -> Result<()> {
    require!(
        anchor_lang::address_eq(
            ctx.accounts.owner_token_account.mint(),
            ctx.accounts.mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.owner_token_account.owner(),
            ctx.accounts.owner.address()
        ) && ctx
            .accounts
            .owner_token_account
            .account()
            .owned_by(ctx.accounts.token_program.address()),
        VenueError::Unauthorized
    );
    Ok(())
}

/// Optional Marginfi-v2-style cross-bank collateral check when caller passes
/// `[collateral_bank, collateral_position, venue_market]` in `remaining_accounts`.
fn check_optional_cross_bank_collateral(
    owner: &Address,
    borrow_bank: &VenueBank,
    post_borrow_assets: u64,
    remaining: &[AccountView],
) -> Result<()> {
    if remaining.len() < 3 {
        return Ok(());
    }
    let coll_bank_view = &remaining[0];
    let coll_pos_view = &remaining[1];
    let market_view = &remaining[2];

    require!(
        coll_bank_view.owned_by(&crate::ID)
            && coll_pos_view.owned_by(&crate::ID)
            && market_view.owned_by(&crate::ID),
        VenueError::InsufficientCollateral
    );

    let cb_data = coll_bank_view.try_borrow()?;
    let cp_data = coll_pos_view.try_borrow()?;
    let mk_data = market_view.try_borrow()?;

    require!(
        cb_data.len() >= 8 + core::mem::size_of::<VenueBank>()
            && cp_data.len() >= 8 + core::mem::size_of::<BankPosition>()
            && mk_data.len() >= 8 + core::mem::size_of::<VenueMarket>(),
        VenueError::InsufficientCollateral
    );
    require!(
        &cb_data[..8] == <VenueBank as Discriminator>::DISCRIMINATOR
            && &cp_data[..8] == <BankPosition as Discriminator>::DISCRIMINATOR
            && &mk_data[..8] == <VenueMarket as Discriminator>::DISCRIMINATOR,
        VenueError::InsufficientCollateral
    );

    let coll_bank: &VenueBank =
        bytemuck::from_bytes(&cb_data[8..8 + core::mem::size_of::<VenueBank>()]);
    let coll_pos: &BankPosition =
        bytemuck::from_bytes(&cp_data[8..8 + core::mem::size_of::<BankPosition>()]);
    let market: &VenueMarket =
        bytemuck::from_bytes(&mk_data[8..8 + core::mem::size_of::<VenueMarket>()]);

    require!(
        anchor_lang::address_eq(&coll_pos.owner, owner)
            && anchor_lang::address_eq(&coll_pos.venue_bank, coll_bank_view.address()),
        VenueError::InsufficientCollateral
    );

    let coll_assets = coll_pos.deposit_assets(coll_bank)?;
    let price_raw = market.oracle_price_raw_q64()?;

    // Convert both sides into quote atoms for exact LTV comparison.
    let (coll_val_quote, borrow_val_quote) =
        if anchor_lang::address_eq(&borrow_bank.mint, &market.base_mint)
            && anchor_lang::address_eq(&coll_bank.mint, &market.quote_mint)
        {
            let b_val =
                base_to_quote_notional_ceil(post_borrow_assets, price_raw).map_err(map_math_err)?;
            (coll_assets as u128, b_val as u128)
        } else if anchor_lang::address_eq(&borrow_bank.mint, &market.quote_mint)
            && anchor_lang::address_eq(&coll_bank.mint, &market.base_mint)
        {
            let c_val = blender_math::base_to_quote_notional_floor(coll_assets, price_raw)
                .map_err(map_math_err)?;
            (c_val as u128, post_borrow_assets as u128)
        } else {
            return Err(VenueError::InsufficientCollateral.into());
        };

    let weighted_coll = mul_div_floor_u128(
        coll_val_quote,
        coll_bank.collateral_weight_bps as u128,
        BPS_U128,
    )
    .map_err(map_math_err)?;
    require!(
        weighted_coll >= borrow_val_quote,
        VenueError::InsufficientCollateral
    );
    Ok(())
}

pub fn handle_deposit_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
    validate_owner_token_acc(ctx)?;
    require!(amount > 0, VenueError::ZeroAmount);

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_bank.accrue_interest_to(now_ts)?;

    let actual_in = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_token_account,
        &ctx.accounts.mint,
        &mut ctx.accounts.bank_vault,
        ctx.accounts.owner.to_cpi_handle(),
        amount,
    )?;
    require!(actual_in > 0, VenueError::ZeroAmount);

    let d_idx = ctx.accounts.venue_bank.deposit_index_q64();
    let b_idx = ctx.accounts.venue_bank.borrow_index_q64();
    // Round deposit shares DOWN favoring bank solvency.
    let minted_shares_u128 =
        mul_div_floor_u128(actual_in as u128, Q64_ONE, d_idx).map_err(map_math_err)?;
    let minted_shares = u64::try_from(minted_shares_u128).map_err(|_| VenueError::MathOverflow)?;
    require!(minted_shares > 0, VenueError::ZeroAmount);

    let bank_addr = *ctx.accounts.venue_bank.address();
    let owner_addr = *ctx.accounts.owner.address();

    let bank = &mut ctx.accounts.venue_bank;
    bank.total_deposits = bank
        .total_deposits
        .checked_add(actual_in)
        .ok_or(VenueError::MathOverflow)?;
    let total_deposits = bank.total_deposits;
    let total_borrows = bank.total_borrows;

    let pos = &mut ctx.accounts.bank_position;
    pos.deposit_shares = pos
        .deposit_shares
        .checked_add(minted_shares)
        .ok_or(VenueError::MathOverflow)?;
    pos.set_last_deposit_index_q64(d_idx);
    pos.set_last_borrow_index_q64(b_idx);
    pos.last_update_ts = now_ts;

    emit!(BankUpdatedEvent {
        venue_bank: bank_addr,
        owner: owner_addr,
        action: BANK_ACTION_DEPOSIT,
        amount: actual_in,
        total_deposits,
        total_borrows,
    });

    Ok(())
}

pub fn handle_borrow_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
    validate_owner_token_acc(ctx)?;
    require!(amount > 0, VenueError::ZeroAmount);

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_bank.accrue_interest_to(now_ts)?;

    require!(
        ctx.accounts.bank_vault.amount() >= amount,
        VenueError::InsufficientLiquidity
    );

    let new_total_borrows = ctx
        .accounts
        .venue_bank
        .total_borrows
        .checked_add(amount)
        .ok_or(VenueError::MathOverflow)?;

    let max_borrows = mul_div_floor_u128(
        ctx.accounts.venue_bank.total_deposits as u128,
        ctx.accounts.venue_bank.max_utilization_bps as u128,
        BPS_U128,
    )
    .map_err(map_math_err)?;
    require!(
        (new_total_borrows as u128) <= max_borrows,
        VenueError::UtilizationExceeded
    );

    let b_idx = ctx.accounts.venue_bank.borrow_index_q64();
    let d_idx = ctx.accounts.venue_bank.deposit_index_q64();
    // Round borrow shares UP favoring bank solvency.
    let added_shares_u128 =
        mul_div_ceil_u128(amount as u128, Q64_ONE, b_idx).map_err(map_math_err)?;
    let added_shares = u64::try_from(added_shares_u128).map_err(|_| VenueError::MathOverflow)?;
    require!(added_shares > 0, VenueError::ZeroAmount);

    let new_pos_borrow_shares = ctx
        .accounts
        .bank_position
        .borrow_shares
        .checked_add(added_shares)
        .ok_or(VenueError::MathOverflow)?;
    let post_borrow_assets_u128 =
        mul_div_ceil_u128(new_pos_borrow_shares as u128, b_idx, Q64_ONE).map_err(map_math_err)?;
    let post_borrow_assets =
        u64::try_from(post_borrow_assets_u128).map_err(|_| VenueError::MathOverflow)?;

    let owner_addr_check = *ctx.accounts.owner.address();
    let borrow_bank_copy = *ctx.accounts.venue_bank;
    check_optional_cross_bank_collateral(
        &owner_addr_check,
        &borrow_bank_copy,
        post_borrow_assets,
        ctx.remaining_accounts(),
    )?;

    let bank_addr = *ctx.accounts.venue_bank.address();
    let owner_addr = *ctx.accounts.owner.address();
    let mint_bytes = ctx.accounts.venue_bank.mint;
    let bump = [ctx.accounts.venue_bank.bump];
    let seeds: [&[u8]; 3] = [b"venue_bank", mint_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    let total_deposits;
    {
        let bank = &mut ctx.accounts.venue_bank;
        bank.total_borrows = new_total_borrows;
        total_deposits = bank.total_deposits;

        let pos = &mut ctx.accounts.bank_position;
        pos.borrow_shares = new_pos_borrow_shares;
        pos.set_last_deposit_index_q64(d_idx);
        pos.set_last_borrow_index_q64(b_idx);
        pos.last_update_ts = now_ts;
    }

    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.bank_vault,
        &ctx.accounts.mint,
        &mut ctx.accounts.owner_token_account,
        ctx.accounts.venue_bank.to_cpi_handle(),
        &signer_seeds,
        amount,
    )?;

    emit!(BankUpdatedEvent {
        venue_bank: bank_addr,
        owner: owner_addr,
        action: BANK_ACTION_BORROW,
        amount,
        total_deposits,
        total_borrows: new_total_borrows,
    });

    Ok(())
}

pub fn handle_repay_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
    validate_owner_token_acc(ctx)?;
    require!(amount > 0, VenueError::ZeroAmount);

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_bank.accrue_interest_to(now_ts)?;

    let current_debt = ctx
        .accounts
        .bank_position
        .borrow_assets(&ctx.accounts.venue_bank)?;
    require!(current_debt > 0, VenueError::InsufficientBankBalance);
    let transfer_amt = amount.min(current_debt);

    let actual_in = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.owner_token_account,
        &ctx.accounts.mint,
        &mut ctx.accounts.bank_vault,
        ctx.accounts.owner.to_cpi_handle(),
        transfer_amt,
    )?;
    require!(actual_in > 0, VenueError::ZeroAmount);

    let b_idx = ctx.accounts.venue_bank.borrow_index_q64();
    let d_idx = ctx.accounts.venue_bank.deposit_index_q64();
    let burned_shares = if actual_in >= current_debt {
        ctx.accounts.bank_position.borrow_shares
    } else {
        // Round burned debt shares DOWN favoring bank solvency.
        let s = mul_div_floor_u128(actual_in as u128, Q64_ONE, b_idx).map_err(map_math_err)?;
        (s as u64).min(ctx.accounts.bank_position.borrow_shares)
    };

    let bank_addr = *ctx.accounts.venue_bank.address();
    let owner_addr = *ctx.accounts.owner.address();

    let bank = &mut ctx.accounts.venue_bank;
    bank.total_borrows = bank.total_borrows.saturating_sub(actual_in);
    let total_deposits = bank.total_deposits;
    let total_borrows = bank.total_borrows;

    let pos = &mut ctx.accounts.bank_position;
    pos.borrow_shares = pos.borrow_shares.saturating_sub(burned_shares);
    pos.set_last_deposit_index_q64(d_idx);
    pos.set_last_borrow_index_q64(b_idx);
    pos.last_update_ts = now_ts;

    emit!(BankUpdatedEvent {
        venue_bank: bank_addr,
        owner: owner_addr,
        action: BANK_ACTION_REPAY,
        amount: actual_in,
        total_deposits,
        total_borrows,
    });

    Ok(())
}

pub fn handle_withdraw_bank(ctx: &mut Context<BankActionAccounts>, amount: u64) -> Result<()> {
    validate_owner_token_acc(ctx)?;
    require!(amount > 0, VenueError::ZeroAmount);

    let now_ts = Clock::get()?.unix_timestamp;
    ctx.accounts.venue_bank.accrue_interest_to(now_ts)?;

    let max_withdrawable = ctx
        .accounts
        .bank_position
        .deposit_assets(&ctx.accounts.venue_bank)?;
    require!(
        amount <= max_withdrawable,
        VenueError::InsufficientBankBalance
    );
    require!(
        ctx.accounts.bank_vault.amount() >= amount,
        VenueError::InsufficientLiquidity
    );

    let new_total_deposits = ctx
        .accounts
        .venue_bank
        .total_deposits
        .checked_sub(amount)
        .ok_or(VenueError::InsufficientBankBalance)?;
    require!(
        new_total_deposits >= ctx.accounts.venue_bank.total_borrows,
        VenueError::UtilizationExceeded
    );

    let d_idx = ctx.accounts.venue_bank.deposit_index_q64();
    let b_idx = ctx.accounts.venue_bank.borrow_index_q64();
    // Round burned deposit shares UP favoring bank solvency.
    let shares_to_burn_u128 =
        mul_div_ceil_u128(amount as u128, Q64_ONE, d_idx).map_err(map_math_err)?;
    let shares_to_burn = (u64::try_from(shares_to_burn_u128).map_err(|_| VenueError::MathOverflow)?)
        .min(ctx.accounts.bank_position.deposit_shares);

    let bank_addr = *ctx.accounts.venue_bank.address();
    let owner_addr = *ctx.accounts.owner.address();
    let mint_bytes = ctx.accounts.venue_bank.mint;
    let bump = [ctx.accounts.venue_bank.bump];
    let seeds: [&[u8]; 3] = [b"venue_bank", mint_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    let total_borrows;
    {
        let bank = &mut ctx.accounts.venue_bank;
        bank.total_deposits = new_total_deposits;
        total_borrows = bank.total_borrows;

        let pos = &mut ctx.accounts.bank_position;
        pos.deposit_shares = pos
            .deposit_shares
            .checked_sub(shares_to_burn)
            .ok_or(VenueError::InsufficientBankBalance)?;
        pos.set_last_deposit_index_q64(d_idx);
        pos.set_last_borrow_index_q64(b_idx);
        pos.last_update_ts = now_ts;
    }

    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.bank_vault,
        &ctx.accounts.mint,
        &mut ctx.accounts.owner_token_account,
        ctx.accounts.venue_bank.to_cpi_handle(),
        &signer_seeds,
        amount,
    )?;

    emit!(BankUpdatedEvent {
        venue_bank: bank_addr,
        owner: owner_addr,
        action: BANK_ACTION_WITHDRAW,
        amount,
        total_deposits: new_total_deposits,
        total_borrows,
    });

    Ok(())
}
