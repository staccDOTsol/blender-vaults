use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    self, Mint, TokenAccount, TokenInterface, TransferChecked,
};

use crate::errors::VenueError;

/// Transfers `amount` into `to` (vault) via `transfer_checked` and returns the exact
/// received delta `after - before`, protecting custody against Token-2022 `TransferFeeConfig`.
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
        VenueError::AliasedAccounts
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
        .ok_or_else(|| VenueError::MathOverflow.into())
}

/// Transfers `amount` out of a PDA-owned vault to `to` via `transfer_checked`.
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
        VenueError::AliasedAccounts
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
