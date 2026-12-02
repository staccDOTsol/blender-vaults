//! Universal SPL Token & Token-2022 zero-copy Anchor v2 / Pinocchio helpers:
//! - Strict Token / Token-2022 program pinning (blocks spoofed `noop.so` CPIs)
//! - Borrow-safe `CpiHandle` + `unchecked_invoke_signed_fixed` (zero `AccountBorrowFailed`!)
//! - Pre/post balance-delta safe `token_transfer_checked_delta` (Token-2022 `TransferFeeConfig` safe!)
//! - Self-aliasing rejection (`src == dst`)
//! - PDA Token-2022 Mint initialization with `MetadataPointer` (`W7`) & `freeze_authority = None`
//! - PDA Token Account initialization auto-sizing `TransferFeeAmount` & `TransferHookAccount` TLV extensions

use anchor_lang::prelude::*;
use anchor_lang::unchecked_invoke_signed_fixed;
use pinocchio::{instruction::InstructionAccount, AccountView};

use crate::errors::VaultError;
use crate::state::{SYSTEM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID};

pub const SPL_MINT_BASE_LEN: usize = 82;
pub const SPL_TOKEN_ACCOUNT_BASE_LEN: usize = 165;
pub const T22_TLV_START: usize = 166;
/// Token-2022 Mint + MetadataPointer (165 base+pad + 1 AccountType + 4 TLV header + 64 payload = 234).
pub const T22_MINT_METADATA_POINTER_LEN: usize = 234;

const EXT_TRANSFER_FEE_CONFIG: u16 = 1;
const EXT_TRANSFER_HOOK: u16 = 14;
const EXT_PAUSABLE: u16 = 27;

#[inline]
pub fn is_supported_token_program(program: &Address) -> bool {
    anchor_lang::address_eq(program, &TOKEN_PROGRAM_ID)
        || anchor_lang::address_eq(program, &TOKEN_2022_PROGRAM_ID)
}

#[derive(Clone, Copy, Debug)]
pub struct ParsedMintInfo {
    pub supply: u64,
    pub decimals: u8,
    pub is_initialized: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct ParsedTokenAccountInfo {
    pub mint: Address,
    pub owner: Address,
    pub amount: u64,
}

pub fn read_mint_info(
    mint: &AccountView,
    expected_token_program: &Address,
) -> Result<ParsedMintInfo> {
    require!(
        is_supported_token_program(expected_token_program)
            && mint.owned_by(expected_token_program),
        VaultError::InvalidTokenProgram
    );
    let data = mint.try_borrow()?;
    require!(data.len() >= SPL_MINT_BASE_LEN, VaultError::InvalidTokenProgram);
    let supply = u64::from_le_bytes(data[36..44].try_into().unwrap());
    let decimals = data[44];
    let is_initialized = data[45] != 0;
    require!(is_initialized, VaultError::InvalidTokenProgram);
    Ok(ParsedMintInfo {
        supply,
        decimals,
        is_initialized,
    })
}

pub fn read_token_account(
    acc: &AccountView,
    expected_token_program: &Address,
    expected_mint: &Address,
    expected_owner: Option<&Address>,
) -> Result<ParsedTokenAccountInfo> {
    require!(
        is_supported_token_program(expected_token_program)
            && acc.owned_by(expected_token_program),
        VaultError::InvalidTokenProgram
    );
    let data = acc.try_borrow()?;
    require!(
        data.len() >= SPL_TOKEN_ACCOUNT_BASE_LEN,
        VaultError::InvalidTokenProgram
    );
    let mut mint_b = [0u8; 32];
    mint_b.copy_from_slice(&data[0..32]);
    let mint = Address::from(mint_b);
    let mut owner_b = [0u8; 32];
    owner_b.copy_from_slice(&data[32..64]);
    let owner = Address::from(owner_b);
    let amount = u64::from_le_bytes(data[64..72].try_into().unwrap());
    require!(
        anchor_lang::address_eq(&mint, expected_mint),
        VaultError::InvalidTokenProgram
    );
    if let Some(exp_owner) = expected_owner {
        require!(
            anchor_lang::address_eq(&owner, exp_owner),
            VaultError::Unauthorized
        );
    }
    Ok(ParsedTokenAccountInfo {
        mint,
        owner,
        amount,
    })
}

#[inline]
pub fn read_token_balance(acc: &AccountView) -> Result<u64> {
    let data = acc.try_borrow()?;
    require!(
        data.len() >= SPL_TOKEN_ACCOUNT_BASE_LEN,
        VaultError::InvalidTokenProgram
    );
    Ok(u64::from_le_bytes(data[64..72].try_into().unwrap()))
}

/// Computes exact required token account byte length for `mint` (auto-sizing Token-2022 TLV extensions).
pub fn required_token_account_len(mint: &AccountView, token_program: &Address) -> Result<usize> {
    if !anchor_lang::address_eq(token_program, &TOKEN_2022_PROGRAM_ID) {
        return Ok(SPL_TOKEN_ACCOUNT_BASE_LEN);
    }
    let data = mint.try_borrow()?;
    if data.len() <= T22_TLV_START {
        return Ok(SPL_TOKEN_ACCOUNT_BASE_LEN);
    }
    let mut ext_bytes = 0usize;
    let mut o = T22_TLV_START;
    while o + 4 <= data.len() {
        let ext_type = u16::from_le_bytes([data[o], data[o + 1]]);
        let ext_len = u16::from_le_bytes([data[o + 2], data[o + 3]]) as usize;
        if ext_type == 0 || o + 4 + ext_len > data.len() {
            break;
        }
        match ext_type {
            EXT_TRANSFER_FEE_CONFIG => ext_bytes += 4 + 8, // TransferFeeAmount
            EXT_TRANSFER_HOOK => ext_bytes += 4 + 1,       // TransferHookAccount
            EXT_PAUSABLE => ext_bytes += 4,                // PausableAccount
            _ => {}
        }
        o += 4 + ext_len;
    }
    if ext_bytes == 0 {
        Ok(SPL_TOKEN_ACCOUNT_BASE_LEN)
    } else {
        Ok(T22_TLV_START + ext_bytes)
    }
}

/// System Program `CreateAccount` for a PDA.
#[inline(never)]
pub fn system_create_pda_account(
    payer: &AccountView,
    new_account: &AccountView,
    space: usize,
    owner_program: &Address,
    pda_seeds: &[&[u8]],
) -> Result<()> {
    let lamports = Rent::get()?.try_minimum_balance(space)?;
    let mut data = [0u8; 52];
    data[0..4].copy_from_slice(&0u32.to_le_bytes()); // CreateAccount
    data[4..12].copy_from_slice(&lamports.to_le_bytes());
    data[12..20].copy_from_slice(&(space as u64).to_le_bytes());
    data[20..52].copy_from_slice(owner_program.as_ref());

    let mut payer_v = *payer;
    let mut new_v = *new_account;
    let metas = [
        InstructionAccount::writable_signer(payer.address()),
        InstructionAccount::writable_signer(new_account.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut payer_v),
        CpiHandle::writable(&mut new_v),
    ];
    let signer_seeds: &[&[&[u8]]] = if pda_seeds.is_empty() {
        &[]
    } else {
        &[pda_seeds]
    };
    unchecked_invoke_signed_fixed(&SYSTEM_PROGRAM_ID, &data, &metas, &handles, signer_seeds)?;
    Ok(())
}

/// Creates a PDA mint owned by `token_program` (`freeze_authority = None`, `mint_authority = authority`).
/// When `token_program == TOKEN_2022_PROGRAM_ID`, attaches the `MetadataPointer` extension (`W7`).
#[inline(never)]
pub fn create_pda_mint(
    payer: &AccountView,
    mint: &AccountView,
    token_program: &Address,
    mint_authority: &Address,
    decimals: u8,
    mint_seeds: &[&[u8]],
) -> Result<()> {
    require!(
        is_supported_token_program(token_program),
        VaultError::InvalidTokenProgram
    );
    let is_t22 = anchor_lang::address_eq(token_program, &TOKEN_2022_PROGRAM_ID);
    let space = if is_t22 {
        T22_MINT_METADATA_POINTER_LEN
    } else {
        SPL_MINT_BASE_LEN
    };
    system_create_pda_account(payer, mint, space, token_program, mint_seeds)?;

    if is_t22 {
        // Token-2022 MetadataPointer::Initialize (disc=39, sub=0, authority=mint_authority, metadata=mint)
        let mut mp_data = [0u8; 66];
        mp_data[0] = 39;
        mp_data[1] = 0;
        mp_data[2..34].copy_from_slice(mint_authority.as_ref());
        mp_data[34..66].copy_from_slice(mint.address().as_ref());
        let mut mint_v = *mint;
        let metas = [InstructionAccount::writable(mint.address())];
        let handles = [CpiHandle::writable(&mut mint_v)];
        unchecked_invoke_signed_fixed(token_program, &mp_data, &metas, &handles, &[])?;
    }

    // InitializeMint2 (disc=20, decimals: u8, mint_authority: [u8; 32], freeze_option: 0)
    let mut init_data = [0u8; 67];
    init_data[0] = 20;
    init_data[1] = decimals;
    init_data[2..34].copy_from_slice(mint_authority.as_ref());
    init_data[34] = 0; // freeze_authority = None
    let mut mint_v = *mint;
    let metas = [InstructionAccount::writable(mint.address())];
    let handles = [CpiHandle::writable(&mut mint_v)];
    unchecked_invoke_signed_fixed(token_program, &init_data, &metas, &handles, &[])?;
    Ok(())
}

/// Creates a PDA token account auto-sized for Token-2022 extensions and calls `InitializeAccount3`.
#[inline(never)]
pub fn create_pda_token_account(
    payer: &AccountView,
    token_account: &AccountView,
    mint: &AccountView,
    token_program: &Address,
    owner: &Address,
    account_seeds: &[&[u8]],
) -> Result<()> {
    require!(
        is_supported_token_program(token_program),
        VaultError::InvalidTokenProgram
    );
    let space = required_token_account_len(mint, token_program)?;
    system_create_pda_account(payer, token_account, space, token_program, account_seeds)?;
    let mut data = [0u8; 33];
    data[0] = 18; // InitializeAccount3
    data[1..33].copy_from_slice(owner.as_ref());
    let mut acc_v = *token_account;
    let mint_v = *mint;
    let metas = [
        InstructionAccount::writable(token_account.address()),
        InstructionAccount::readonly(mint.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut acc_v),
        CpiHandle::readonly(&mint_v),
    ];
    unchecked_invoke_signed_fixed(token_program, &data, &metas, &handles, &[])?;
    Ok(())
}

/// Borrow-safe SPL Token / Token-2022 `TransferChecked` rejecting aliased accounts (`src == dst`)
/// and returning exact received delta (`dst_after - dst_before`) for Token-2022 `TransferFeeConfig` safety.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
pub fn token_transfer_checked_delta<'a>(
    token_program: &Address,
    source: &AccountView,
    mint: &AccountView,
    destination: &AccountView,
    authority: CpiHandle<'a>,
    amount: u64,
    decimals: u8,
    signer_seeds: &[&[&[u8]]],
) -> Result<u64> {
    require!(
        is_supported_token_program(token_program),
        VaultError::InvalidTokenProgram
    );
    require!(
        !anchor_lang::address_eq(source.address(), destination.address()),
        VaultError::AliasedAccounts
    );
    if amount == 0 {
        return Ok(0);
    }
    let before = read_token_balance(destination)?;
    let mut data = [0u8; 10];
    data[0] = 12; // TransferChecked
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    data[9] = decimals;

    let mut src_v = *source;
    let mint_v = *mint;
    let mut dst_v = *destination;
    let metas = [
        InstructionAccount::writable(source.address()),
        InstructionAccount::readonly(mint.address()),
        InstructionAccount::writable(destination.address()),
        InstructionAccount::readonly_signer(authority.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut src_v),
        CpiHandle::readonly(&mint_v),
        CpiHandle::writable(&mut dst_v),
        authority,
    ];
    unchecked_invoke_signed_fixed(token_program, &data, &metas, &handles, signer_seeds)?;
    let after = read_token_balance(destination)?;
    after
        .checked_sub(before)
        .ok_or_else(|| VaultError::MathOverflow.into())
}

/// Borrow-safe SPL Token / Token-2022 `MintTo`.
#[inline(never)]
pub fn token_mint_to<'a>(
    token_program: &Address,
    mint: &AccountView,
    destination: &AccountView,
    authority: CpiHandle<'a>,
    amount: u64,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require!(
        is_supported_token_program(token_program),
        VaultError::InvalidTokenProgram
    );
    if amount == 0 {
        return Ok(());
    }
    let mut data = [0u8; 9];
    data[0] = 7; // MintTo
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    let mut mint_v = *mint;
    let mut dst_v = *destination;
    let metas = [
        InstructionAccount::writable(mint.address()),
        InstructionAccount::writable(destination.address()),
        InstructionAccount::readonly_signer(authority.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut mint_v),
        CpiHandle::writable(&mut dst_v),
        authority,
    ];
    unchecked_invoke_signed_fixed(token_program, &data, &metas, &handles, signer_seeds)?;
    Ok(())
}

/// Borrow-safe SPL Token / Token-2022 `Burn`.
#[inline(never)]
pub fn token_burn<'a>(
    token_program: &Address,
    account: &AccountView,
    mint: &AccountView,
    authority: CpiHandle<'a>,
    amount: u64,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require!(
        is_supported_token_program(token_program),
        VaultError::InvalidTokenProgram
    );
    if amount == 0 {
        return Ok(());
    }
    let mut data = [0u8; 9];
    data[0] = 8; // Burn
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    let mut acc_v = *account;
    let mut mint_v = *mint;
    let metas = [
        InstructionAccount::writable(account.address()),
        InstructionAccount::writable(mint.address()),
        InstructionAccount::readonly_signer(authority.address()),
    ];
    let handles = [
        CpiHandle::writable(&mut acc_v),
        CpiHandle::writable(&mut mint_v),
        authority,
    ];
    unchecked_invoke_signed_fixed(token_program, &data, &metas, &handles, signer_seeds)?;
    Ok(())
}
