//! Live borrow-safe Pinocchio CPI client for `blender_binary` (`B4st1ZkyyT3M8Zzrk3txBuVUgbxR8qn7Gx6oQgFHDMWK`),
//! matching `packages/sdk/src/instructions/binary.ts` and `docs/architecture.md` §5.2 byte-for-byte.

use anchor_lang::prelude::*;
use anchor_lang::unchecked_invoke_signed_fixed;
use pinocchio::{instruction::InstructionAccount, AccountView};

/// `#[discrim = 5] buy_outcome_amm(collateral_in: u64, buy_pass: bool, min_outcome_out: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_buy_outcome_amm<'a>(
    binary_program: &Address,
    trader: CpiHandle<'a>,
    binary_market: &AccountView,
    collateral_mint: &AccountView,
    collateral_escrow: &AccountView,
    pass_mint: &AccountView,
    fail_mint: &AccountView,
    amm_pass_vault: &AccountView,
    amm_fail_vault: &AccountView,
    trader_collateral_account: &AccountView,
    trader_outcome_account: &AccountView,
    token_program: &AccountView,
    collateral_in: u64,
    buy_pass: bool,
    min_outcome_out: u64,
    trader_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = [0u8; 18];
    data[0] = 5;
    data[1..9].copy_from_slice(&collateral_in.to_le_bytes());
    data[9] = u8::from(buy_pass);
    data[10..18].copy_from_slice(&min_outcome_out.to_le_bytes());

    let mut bm_v = *binary_market;
    let cm_v = *collateral_mint;
    let mut ce_v = *collateral_escrow;
    let mut pm_v = *pass_mint;
    let mut fm_v = *fail_mint;
    let mut ap_v = *amm_pass_vault;
    let mut af_v = *amm_fail_vault;
    let mut tc_v = *trader_collateral_account;
    let mut to_v = *trader_outcome_account;
    let tp_v = *token_program;

    let metas = [
        InstructionAccount::readonly_signer(trader.address()),
        InstructionAccount::writable(binary_market.address()),
        InstructionAccount::readonly(collateral_mint.address()),
        InstructionAccount::writable(collateral_escrow.address()),
        InstructionAccount::writable(pass_mint.address()),
        InstructionAccount::writable(fail_mint.address()),
        InstructionAccount::writable(amm_pass_vault.address()),
        InstructionAccount::writable(amm_fail_vault.address()),
        InstructionAccount::writable(trader_collateral_account.address()),
        InstructionAccount::writable(trader_outcome_account.address()),
        InstructionAccount::readonly(token_program.address()),
    ];
    let handles = [
        trader,
        CpiHandle::writable(&mut bm_v),
        CpiHandle::readonly(&cm_v),
        CpiHandle::writable(&mut ce_v),
        CpiHandle::writable(&mut pm_v),
        CpiHandle::writable(&mut fm_v),
        CpiHandle::writable(&mut ap_v),
        CpiHandle::writable(&mut af_v),
        CpiHandle::writable(&mut tc_v),
        CpiHandle::writable(&mut to_v),
        CpiHandle::readonly(&tp_v),
    ];
    unchecked_invoke_signed_fixed(binary_program, &data, &metas, &handles, trader_signer_seeds)?;
    Ok(())
}

/// `#[discrim = 9] redeem_settled(amount: u64)`
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn cpi_redeem_settled<'a>(
    binary_program: &Address,
    holder: CpiHandle<'a>,
    binary_market: &AccountView,
    collateral_mint: &AccountView,
    collateral_escrow: &AccountView,
    winning_mint: &AccountView,
    holder_winning_account: &AccountView,
    holder_collateral_account: &AccountView,
    token_program: &AccountView,
    amount: u64,
    holder_signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut data = [0u8; 9];
    data[0] = 9;
    data[1..9].copy_from_slice(&amount.to_le_bytes());

    let mut bm_v = *binary_market;
    let cm_v = *collateral_mint;
    let mut ce_v = *collateral_escrow;
    let mut wm_v = *winning_mint;
    let mut hw_v = *holder_winning_account;
    let mut hc_v = *holder_collateral_account;
    let tp_v = *token_program;

    let metas = [
        InstructionAccount::readonly_signer(holder.address()),
        InstructionAccount::writable(binary_market.address()),
        InstructionAccount::readonly(collateral_mint.address()),
        InstructionAccount::writable(collateral_escrow.address()),
        InstructionAccount::writable(winning_mint.address()),
        InstructionAccount::writable(holder_winning_account.address()),
        InstructionAccount::writable(holder_collateral_account.address()),
        InstructionAccount::readonly(token_program.address()),
    ];
    let handles = [
        holder,
        CpiHandle::writable(&mut bm_v),
        CpiHandle::readonly(&cm_v),
        CpiHandle::writable(&mut ce_v),
        CpiHandle::writable(&mut wm_v),
        CpiHandle::writable(&mut hw_v),
        CpiHandle::writable(&mut hc_v),
        CpiHandle::readonly(&tp_v),
    ];
    unchecked_invoke_signed_fixed(binary_program, &data, &metas, &handles, holder_signer_seeds)?;
    Ok(())
}
