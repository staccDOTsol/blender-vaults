use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    self, Burn, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked,
};

use crate::errors::BinaryError;

/// Transfers `amount` into `to` (escrow or AMM vault) via `transfer_checked` and returns
/// the exact received balance delta `after - before` (Token-2022 `TransferFeeConfig` safe!).
pub fn transfer_in_delta<'a>(
    token_program: &'a Interface<TokenInterface>,
    from: &'a mut InterfaceAccount<TokenAccount>,
    mint: &'a InterfaceAccount<Mint>,
    to: &'a mut InterfaceAccount<TokenAccount>,
    authority: CpiHandle<'a>,
    amount: u64,
) -> Result<u64> {
    if amount == 0 {
        return Ok(0);
    }
    require!(
        !anchor_lang::address_eq(from.address(), to.address()),
        BinaryError::AliasedAccounts
    );
    let before = to.amount();
    let decimals = mint.decimals();
    let cpi_accounts = TransferChecked {
        from: from.try_to_cpi_handle_mut()?,
        mint: mint.to_cpi_handle(),
        to: to.try_to_cpi_handle_mut()?,
        authority,
    };
    let cpi_ctx = CpiContext::<_, 4>::new(token_program.address(), cpi_accounts);
    token_interface::transfer_checked(cpi_ctx, amount, decimals)?;
    to.revalidate_after_cpi()?;
    let after = to.amount();
    after
        .checked_sub(before)
        .ok_or_else(|| BinaryError::MathOverflow.into())
}

/// Transfers `amount` out of a market PDA vault to `to` via `transfer_checked`.
pub fn transfer_out_signed<'a>(
    token_program: &'a Interface<TokenInterface>,
    from: &'a mut InterfaceAccount<TokenAccount>,
    mint: &'a InterfaceAccount<Mint>,
    to: &'a mut InterfaceAccount<TokenAccount>,
    authority: CpiHandle<'a>,
    signer_seeds: &'a [&'a [&'a [u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    require!(
        !anchor_lang::address_eq(from.address(), to.address()),
        BinaryError::AliasedAccounts
    );
    let decimals = mint.decimals();
    let cpi_accounts = TransferChecked {
        from: from.try_to_cpi_handle_mut()?,
        mint: mint.to_cpi_handle(),
        to: to.try_to_cpi_handle_mut()?,
        authority,
    };
    let cpi_ctx =
        CpiContext::<_, 4>::new_with_signer(token_program.address(), cpi_accounts, signer_seeds);
    token_interface::transfer_checked(cpi_ctx, amount, decimals)?;
    Ok(())
}

/// Mints `amount` of an outcome mint (`pass_mint` / `fail_mint`) signed by the `BinaryMarket` PDA.
pub fn mint_to_signed<'a>(
    token_program: &'a Interface<TokenInterface>,
    mint: &'a mut InterfaceAccount<Mint>,
    to: &'a mut InterfaceAccount<TokenAccount>,
    authority: CpiHandle<'a>,
    signer_seeds: &'a [&'a [&'a [u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let cpi_accounts = MintTo {
        mint: mint.try_to_cpi_handle_mut()?,
        to: to.try_to_cpi_handle_mut()?,
        authority,
    };
    let cpi_ctx =
        CpiContext::<_, 3>::new_with_signer(token_program.address(), cpi_accounts, signer_seeds);
    token_interface::mint_to(cpi_ctx, amount)?;
    Ok(())
}

/// Burns `amount` directly signed by the token holder (or Vault PDA via CPI) — ZERO delegate hack!
pub fn burn_direct<'a>(
    token_program: &'a Interface<TokenInterface>,
    from: &'a mut InterfaceAccount<TokenAccount>,
    mint: &'a mut InterfaceAccount<Mint>,
    authority: CpiHandle<'a>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let cpi_accounts = Burn {
        from: from.try_to_cpi_handle_mut()?,
        mint: mint.try_to_cpi_handle_mut()?,
        authority,
    };
    let cpi_ctx = CpiContext::<_, 3>::new(token_program.address(), cpi_accounts);
    token_interface::burn(cpi_ctx, amount)?;
    Ok(())
}

/// Burns `amount` from a PDA-owned AMM vault signed by `BinaryMarket` PDA.
pub fn burn_signed<'a>(
    token_program: &'a Interface<TokenInterface>,
    from: &'a mut InterfaceAccount<TokenAccount>,
    mint: &'a mut InterfaceAccount<Mint>,
    authority: CpiHandle<'a>,
    signer_seeds: &'a [&'a [&'a [u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let cpi_accounts = Burn {
        from: from.try_to_cpi_handle_mut()?,
        mint: mint.try_to_cpi_handle_mut()?,
        authority,
    };
    let cpi_ctx =
        CpiContext::<_, 3>::new_with_signer(token_program.address(), cpi_accounts, signer_seeds);
    token_interface::burn(cpi_ctx, amount)?;
    Ok(())
}
