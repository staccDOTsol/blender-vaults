//! Live borrow-safe Pinocchio CPI client for `blender_venue` (`B4XVbbeyZD1x6WS7ZBLH68uFySYDsa94TRtJFr3UnDQw`),
//! matching `packages/sdk/src/instructions/venue.ts` and `docs/architecture.md` §5.1 byte-for-byte.

use anchor_lang::prelude::*;
use anchor_lang::unchecked_invoke_signed_fixed;
use pinocchio::{instruction::InstructionAccount, AccountView};

/// `#[discrim = 2] accrue_funding()`
#[inline(never)]
pub fn cpi_accrue_funding(venue_program: &Address, venue_market: &AccountView) -> Result<()> {
    let data = [2u8];
    let mut vm = *venue_market;
    let metas = [InstructionAccount::writable(venue_market.address())];
    let handles = [CpiHandle::writable(&mut vm)];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, &[])?;
    Ok(())
}

/// `#[discrim = 3] init_perp_position()`
/// Accounts: `[payer(ws), owner(rs), venue_market(ro), perp_position(w), system_program(ro)]`
#[inline(never)]
pub fn cpi_init_perp_position<'a>(
    venue_program: &Address,
    payer: &AccountView,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    perp_position: &AccountView,
    system_program: &AccountView,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let data = [3u8];
    let mut payer_v = *payer;
    let vm_v = *venue_market;
    let mut pp_v = *perp_position;
    let sys_v = *system_program;
    let metas = [
        InstructionAccount::writable_signer(payer.address()),
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::readonly(venue_market.address()),
        InstructionAccount::writable(perp_position.address()),
        InstructionAccount::readonly(system_program.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut payer_v),
        owner,
        CpiHandle::readonly(&vm_v),
        CpiHandle::writable(&mut pp_v),
        CpiHandle::readonly(&sys_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 4] deposit_perp_margin(amount: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_deposit_perp_margin<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    perp_position: &AccountView,
    perp_vault: &AccountView,
    owner_quote_account: &AccountView,
    quote_mint: &AccountView,
    quote_token_program: &AccountView,
    amount: u64,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let mut data = [0u8; 9];
    data[0] = 4;
    data[1..9].copy_from_slice(&amount.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut pp_v = *perp_position;
    let mut pv_v = *perp_vault;
    let mut oq_v = *owner_quote_account;
    let qm_v = *quote_mint;
    let tp_v = *quote_token_program;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(perp_position.address()),
        InstructionAccount::writable(perp_vault.address()),
        InstructionAccount::writable(owner_quote_account.address()),
        InstructionAccount::readonly(quote_mint.address()),
        InstructionAccount::readonly(quote_token_program.address()),
    ];
    let handles = [
        owner,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut pp_v),
        CpiHandle::writable(&mut pv_v),
        CpiHandle::writable(&mut oq_v),
        CpiHandle::readonly(&qm_v),
        CpiHandle::readonly(&tp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 5] withdraw_perp_margin(amount: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_withdraw_perp_margin<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    perp_position: &AccountView,
    perp_vault: &AccountView,
    owner_quote_account: &AccountView,
    quote_mint: &AccountView,
    quote_token_program: &AccountView,
    amount: u64,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let mut data = [0u8; 9];
    data[0] = 5;
    data[1..9].copy_from_slice(&amount.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut pp_v = *perp_position;
    let mut pv_v = *perp_vault;
    let mut oq_v = *owner_quote_account;
    let qm_v = *quote_mint;
    let tp_v = *quote_token_program;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(perp_position.address()),
        InstructionAccount::writable(perp_vault.address()),
        InstructionAccount::writable(owner_quote_account.address()),
        InstructionAccount::readonly(quote_mint.address()),
        InstructionAccount::readonly(quote_token_program.address()),
    ];
    let handles = [
        owner,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut pp_v),
        CpiHandle::writable(&mut pv_v),
        CpiHandle::writable(&mut oq_v),
        CpiHandle::readonly(&qm_v),
        CpiHandle::readonly(&tp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 6] modify_perp_position(delta_base: i64, max_slippage_bps: u16)`
#[inline(never)]
pub fn cpi_modify_perp_position<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    perp_position: &AccountView,
    delta_base: i64,
    max_slippage_bps: u16,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if delta_base == 0 {
        return Ok(());
    }
    let mut data = [0u8; 11];
    data[0] = 6;
    data[1..9].copy_from_slice(&delta_base.to_le_bytes());
    data[9..11].copy_from_slice(&max_slippage_bps.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut pp_v = *perp_position;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(perp_position.address()),
    ];
    let handles = [
        owner,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut pp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 7] spot_swap(amount_in: u64, base_to_quote: bool, min_amount_out: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_spot_swap<'a>(
    venue_program: &Address,
    trader: CpiHandle<'a>,
    venue_market: &AccountView,
    base_vault: &AccountView,
    quote_vault: &AccountView,
    trader_base_account: &AccountView,
    trader_quote_account: &AccountView,
    base_mint: &AccountView,
    quote_mint: &AccountView,
    base_token_program: &AccountView,
    quote_token_program: &AccountView,
    amount_in: u64,
    base_to_quote: bool,
    min_amount_out: u64,
    trader_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if amount_in == 0 {
        return Ok(());
    }
    let mut data = [0u8; 18];
    data[0] = 7;
    data[1..9].copy_from_slice(&amount_in.to_le_bytes());
    data[9] = u8::from(base_to_quote);
    data[10..18].copy_from_slice(&min_amount_out.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut bv_v = *base_vault;
    let mut qv_v = *quote_vault;
    let mut tb_v = *trader_base_account;
    let mut tq_v = *trader_quote_account;
    let bm_v = *base_mint;
    let qm_v = *quote_mint;
    let btp_v = *base_token_program;
    let qtp_v = *quote_token_program;
    let metas = [
        InstructionAccount::readonly_signer(trader.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(base_vault.address()),
        InstructionAccount::writable(quote_vault.address()),
        InstructionAccount::writable(trader_base_account.address()),
        InstructionAccount::writable(trader_quote_account.address()),
        InstructionAccount::readonly(base_mint.address()),
        InstructionAccount::readonly(quote_mint.address()),
        InstructionAccount::readonly(base_token_program.address()),
        InstructionAccount::readonly(quote_token_program.address()),
    ];
    let handles = [
        trader,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut bv_v),
        CpiHandle::writable(&mut qv_v),
        CpiHandle::writable(&mut tb_v),
        CpiHandle::writable(&mut tq_v),
        CpiHandle::readonly(&bm_v),
        CpiHandle::readonly(&qm_v),
        CpiHandle::readonly(&btp_v),
        CpiHandle::readonly(&qtp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, trader_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 8] init_lp_position(sqrt_price_lower_x64: [u8; 16], sqrt_price_upper_x64: [u8; 16])`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_init_lp_position<'a>(
    venue_program: &Address,
    payer: &AccountView,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    lp_position: &AccountView,
    system_program: &AccountView,
    sqrt_price_lower_x64: u128,
    sqrt_price_upper_x64: u128,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = [0u8; 33];
    data[0] = 8;
    data[1..17].copy_from_slice(&sqrt_price_lower_x64.to_le_bytes());
    data[17..33].copy_from_slice(&sqrt_price_upper_x64.to_le_bytes());

    let mut payer_v = *payer;
    let vm_v = *venue_market;
    let mut lp_v = *lp_position;
    let sys_v = *system_program;
    let metas = [
        InstructionAccount::writable_signer(payer.address()),
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::readonly(venue_market.address()),
        InstructionAccount::writable(lp_position.address()),
        InstructionAccount::readonly(system_program.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut payer_v),
        owner,
        CpiHandle::readonly(&vm_v),
        CpiHandle::writable(&mut lp_v),
        CpiHandle::readonly(&sys_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 9] add_lp_liquidity(liquidity_delta: [u8; 16], max_base_in: u64, max_quote_in: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_add_lp_liquidity<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    lp_position: &AccountView,
    base_vault: &AccountView,
    quote_vault: &AccountView,
    owner_base_account: &AccountView,
    owner_quote_account: &AccountView,
    base_mint: &AccountView,
    quote_mint: &AccountView,
    base_token_program: &AccountView,
    quote_token_program: &AccountView,
    liquidity_delta: u128,
    max_base_in: u64,
    max_quote_in: u64,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if liquidity_delta == 0 {
        return Ok(());
    }
    let mut data = [0u8; 33];
    data[0] = 9;
    data[1..17].copy_from_slice(&liquidity_delta.to_le_bytes());
    data[17..25].copy_from_slice(&max_base_in.to_le_bytes());
    data[25..33].copy_from_slice(&max_quote_in.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut lp_v = *lp_position;
    let mut bv_v = *base_vault;
    let mut qv_v = *quote_vault;
    let mut ob_v = *owner_base_account;
    let mut oq_v = *owner_quote_account;
    let bm_v = *base_mint;
    let qm_v = *quote_mint;
    let btp_v = *base_token_program;
    let qtp_v = *quote_token_program;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(lp_position.address()),
        InstructionAccount::writable(base_vault.address()),
        InstructionAccount::writable(quote_vault.address()),
        InstructionAccount::writable(owner_base_account.address()),
        InstructionAccount::writable(owner_quote_account.address()),
        InstructionAccount::readonly(base_mint.address()),
        InstructionAccount::readonly(quote_mint.address()),
        InstructionAccount::readonly(base_token_program.address()),
        InstructionAccount::readonly(quote_token_program.address()),
    ];
    let handles = [
        owner,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut lp_v),
        CpiHandle::writable(&mut bv_v),
        CpiHandle::writable(&mut qv_v),
        CpiHandle::writable(&mut ob_v),
        CpiHandle::writable(&mut oq_v),
        CpiHandle::readonly(&bm_v),
        CpiHandle::readonly(&qm_v),
        CpiHandle::readonly(&btp_v),
        CpiHandle::readonly(&qtp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 10] remove_lp_liquidity(liquidity_delta: [u8; 16], min_base_out: u64, min_quote_out: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_remove_lp_liquidity<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    lp_position: &AccountView,
    base_vault: &AccountView,
    quote_vault: &AccountView,
    owner_base_account: &AccountView,
    owner_quote_account: &AccountView,
    base_mint: &AccountView,
    quote_mint: &AccountView,
    base_token_program: &AccountView,
    quote_token_program: &AccountView,
    liquidity_delta: u128,
    min_base_out: u64,
    min_quote_out: u64,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if liquidity_delta == 0 {
        return Ok(());
    }
    let mut data = [0u8; 33];
    data[0] = 10;
    data[1..17].copy_from_slice(&liquidity_delta.to_le_bytes());
    data[17..25].copy_from_slice(&min_base_out.to_le_bytes());
    data[25..33].copy_from_slice(&min_quote_out.to_le_bytes());

    let mut vm_v = *venue_market;
    let mut lp_v = *lp_position;
    let mut bv_v = *base_vault;
    let mut qv_v = *quote_vault;
    let mut ob_v = *owner_base_account;
    let mut oq_v = *owner_quote_account;
    let bm_v = *base_mint;
    let qm_v = *quote_mint;
    let btp_v = *base_token_program;
    let qtp_v = *quote_token_program;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::writable(venue_market.address()),
        InstructionAccount::writable(lp_position.address()),
        InstructionAccount::writable(base_vault.address()),
        InstructionAccount::writable(quote_vault.address()),
        InstructionAccount::writable(owner_base_account.address()),
        InstructionAccount::writable(owner_quote_account.address()),
        InstructionAccount::readonly(base_mint.address()),
        InstructionAccount::readonly(quote_mint.address()),
        InstructionAccount::readonly(base_token_program.address()),
        InstructionAccount::readonly(quote_token_program.address()),
    ];
    let handles = [
        owner,
        CpiHandle::writable(&mut vm_v),
        CpiHandle::writable(&mut lp_v),
        CpiHandle::writable(&mut bv_v),
        CpiHandle::writable(&mut qv_v),
        CpiHandle::writable(&mut ob_v),
        CpiHandle::writable(&mut oq_v),
        CpiHandle::readonly(&bm_v),
        CpiHandle::readonly(&qm_v),
        CpiHandle::readonly(&btp_v),
        CpiHandle::readonly(&qtp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 11] recenter_lp_range(new_sqrt_lower: [u8; 16], new_sqrt_upper: [u8; 16])`
#[inline(never)]
pub fn cpi_recenter_lp_range<'a>(
    venue_program: &Address,
    owner: CpiHandle<'a>,
    venue_market: &AccountView,
    lp_position: &AccountView,
    new_sqrt_lower: u128,
    new_sqrt_upper: u128,
    owner_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = [0u8; 33];
    data[0] = 11;
    data[1..17].copy_from_slice(&new_sqrt_lower.to_le_bytes());
    data[17..33].copy_from_slice(&new_sqrt_upper.to_le_bytes());

    let vm_v = *venue_market;
    let mut lp_v = *lp_position;
    let metas = [
        InstructionAccount::readonly_signer(owner.address()),
        InstructionAccount::readonly(venue_market.address()),
        InstructionAccount::writable(lp_position.address()),
    ];
    let handles = [
        owner,
        CpiHandle::readonly(&vm_v),
        CpiHandle::writable(&mut lp_v),
    ];
    unchecked_invoke_signed_fixed(venue_program, &data, &metas, &handles, owner_signer_seeds)?;
    Ok(())
}
