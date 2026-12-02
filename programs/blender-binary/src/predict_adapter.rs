extern crate alloc;

use alloc::vec::Vec;
use anchor_lang::prelude::*;
use pinocchio::cpi::{CpiAccount, invoke_signed_unchecked};
use pinocchio::instruction::{InstructionAccount, InstructionView};

use crate::errors::BinaryError;

/// Canonical `$PREDICT` `pm-AMM` Program ID (Devnet / Localnet Spark Bounty Target).
pub const PREDICT_PM_AMM_PROGRAM_ID: Address =
    anchor_lang::address!("EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV");

/// Canonical `$PREDICT` Devnet `USDG` Token-2022 collateral mint.
pub const PREDICT_DEVNET_USDG_MINT: Address =
    anchor_lang::address!("4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7");

/// Exact Anchor 8-byte instruction discriminators (`sha256("global:<ix>")[..8]`).
pub const PREDICT_BUY_OUTCOME_TOKENS_DISCRIM: [u8; 8] = [115, 202, 117, 135, 242, 211, 9, 175];
pub const PREDICT_SELL_OUTCOME_TOKENS_DISCRIM: [u8; 8] = [1, 132, 105, 40, 1, 201, 62, 103];
pub const PREDICT_SWAP_DISCRIM: [u8; 8] = [248, 198, 158, 145, 225, 117, 135, 200];

/// Encodes `$PREDICT` `pm-AMM` `buy_outcome_tokens(collateral_in, buy_yes, min_outcome_out)` wire payload.
#[inline]
pub fn encode_buy_outcome_tokens_data(
    collateral_in: u64,
    buy_yes: bool,
    min_outcome_out: u64,
) -> [u8; 25] {
    let mut data = [0u8; 25];
    data[0..8].copy_from_slice(&PREDICT_BUY_OUTCOME_TOKENS_DISCRIM);
    data[8..16].copy_from_slice(&collateral_in.to_le_bytes());
    data[16] = u8::from(buy_yes);
    data[17..25].copy_from_slice(&min_outcome_out.to_le_bytes());
    data
}

/// Executes a raw zero-copy Pinocchio CPI to `$PREDICT` `pm-AMM` forwarding `accounts`.
pub fn invoke_predict_buy_outcome(
    predict_program: &AccountView,
    accounts: &[AccountView],
    collateral_in: u64,
    buy_yes: bool,
    min_outcome_out: u64,
) -> Result<()> {
    require!(
        anchor_lang::address_eq(predict_program.address(), &PREDICT_PM_AMM_PROGRAM_ID),
        BinaryError::InvalidExternalProgram
    );
    require!(!accounts.is_empty(), BinaryError::InvalidExternalProgram);

    let data = encode_buy_outcome_tokens_data(collateral_in, buy_yes, min_outcome_out);

    let mut metas: Vec<InstructionAccount> = Vec::with_capacity(accounts.len());
    let mut cpi_accounts: Vec<core::mem::MaybeUninit<CpiAccount>> =
        Vec::with_capacity(accounts.len());
    // SAFETY: MaybeUninit elements are initialized immediately in the loop below.
    unsafe { cpi_accounts.set_len(accounts.len()) };

    for (acc, slot) in accounts.iter().zip(cpi_accounts.iter_mut()) {
        metas.push(InstructionAccount::new(
            acc.address(),
            acc.is_writable(),
            acc.is_signer(),
        ));
        CpiAccount::init_from_account_view(acc, slot);
    }

    let ix = InstructionView {
        program_id: predict_program.address(),
        data: &data,
        accounts: &metas,
    };

    // SAFETY: Every `CpiAccount` slot was initialized from a valid live `AccountView`.
    unsafe {
        let slice = core::slice::from_raw_parts(
            cpi_accounts.as_ptr() as *const CpiAccount,
            accounts.len(),
        );
        invoke_signed_unchecked(&ix, slice, &[]);
    }

    Ok(())
}
